import JSZip from 'jszip';

import { toStyle, type Css, type PageStyle } from '../editor/css';
import { escapeHtml } from '../sanitize';
import { Numbering, type ListMarker } from './numbering';
import {
  merge, readCell, readParagraph, StyleSheet, type Border, type Borders, type CellProps, type ParagraphProps, type RunProps,
} from './styles';
import { child, childrenOf, find, number, parseXml, value, type Xml } from './xml';

const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;

export interface ConvertedDocument {
  html: string;
  pageStyle: PageStyle;
  /** Things in the file that this editor has no place for. */
  skipped: string[];
}

const px = (twips: number) => `${Math.round((twips / 15) * 100) / 100}px`;
const round = (input: number) => Math.round(input * 1000) / 1000;

/** Word's "single" spacing is the font's own line height, which differs between fonts. */
const LINE_RATIO: Record<string, number> = {
  arial: 1.15, helvetica: 1.15, 'times new roman': 1.15, calibri: 1.22, 'calibri light': 1.22, cambria: 1.17, georgia: 1.136,
  verdana: 1.215, tahoma: 1.207, 'segoe ui': 1.33, garamond: 1.125, 'courier new': 1.133, consolas: 1.17, aptos: 1.28,
  'aptos display': 1.28, 'trebuchet ms': 1.16, 'century gothic': 1.18, 'book antiqua': 1.24,
};
/** Metric-compatible or similar fonts for devices that don't have the original. */
const FALLBACKS: Record<string, string> = {
  calibri: 'Carlito, sans-serif', cambria: 'Caladea, serif', arial: 'Helvetica, sans-serif', aptos: 'Calibri, sans-serif',
  'times new roman': 'Times, serif', georgia: 'serif', garamond: 'serif', 'book antiqua': 'Palatino, serif',
  'courier new': 'Courier, monospace', consolas: 'monospace',
};

function fontFamily(name: string): string {
  const clean = name.replace(/[^\w\s-]/g, '').trim() || 'Arial';
  return `"${clean}", ${FALLBACKS[clean.toLowerCase()] ?? 'sans-serif'}`;
}

function runCss(run: RunProps): Css {
  const css: Css = {};
  if (run.font) css['font-family'] = fontFamily(run.font);
  if (run.size) css['font-size'] = `${run.size}pt`;
  if (run.color) css.color = run.color;
  if (run.background) css['background-color'] = run.background;
  if (run.caps) css['text-transform'] = 'uppercase';
  if (run.smallCaps) css['font-variant'] = 'small-caps';
  if (run.spacing) css['letter-spacing'] = `${run.spacing}pt`;
  return css;
}

const borderCss = (border: Border | null | undefined) =>
  border ? `${Math.round(border.width * 100) / 100}px ${border.style} ${border.color}` : 'none';

function paragraphCss(props: ParagraphProps, font: string | undefined): Css {
  const css: Css = {
    'margin-top': px(props.before ?? 0),
    'margin-bottom': px(props.after ?? 0),
  };
  const line = props.line ?? 240;
  css['line-height'] =
    props.line && props.lineRule !== 'auto'
      ? `${line / 20}pt`
      : String(round((line / 240) * (LINE_RATIO[(font ?? '').toLowerCase()] ?? 1.17)));
  if (props.left) css['margin-left'] = px(props.left);
  if (props.right) css['margin-right'] = px(props.right);
  if (props.firstLine) css['text-indent'] = px(props.firstLine);
  if (props.background) css['background-color'] = props.background;
  (['top', 'right', 'bottom', 'left'] as const).forEach((side) => {
    const border = props.borders?.[side];
    if (border) css[`border-${side}`] = borderCss(border);
  });
  return css;
}

/** Keeps only what differs from the style the element already has. */
function difference(css: Css, base: Css): Css {
  return Object.fromEntries(Object.entries(css).filter(([name, item]) => base[name] !== item));
}

const styleAttribute = (css: Css) => (Object.keys(css).length > 0 ? ` style="${escapeHtml(toStyle(css))}"` : '');

interface Segment {
  html: string;
  run: RunProps;
  href?: string;
  /** Text after a right-aligned tab, as in "Job title -> 2024". */
  floated?: boolean;
  isText: boolean;
}

interface TableContext {
  run: RunProps;
  paragraph: ParagraphProps;
}

interface Block {
  html: string;
  list?: ListMarker & { key: string; level: number; itemCss: Css };
}

class Converter {
  private skipped = new Set<string>();
  /** Set by a page break inside a paragraph; applied to the next one. */
  private breakNext = false;
  private bodyRun: RunProps;
  private bodyParagraph: ParagraphProps;

  constructor(
    private styles: StyleSheet,
    private numbering: Numbering,
    private links: Map<string, string>,
    private images: Map<string, string>,
  ) {
    const normal = styles.paragraph(undefined);
    this.bodyRun = merge(styles.baseRun, normal.run);
    this.bodyParagraph = merge(styles.baseParagraph, normal.paragraph);
  }

  convert(body: Xml): ConvertedDocument {
    const section = child(body, 'w:sectPr') ?? find(body, 'w:sectPr');
    const size = child(section, 'w:pgSz')?.attributes ?? {};
    const margin = child(section, 'w:pgMar')?.attributes ?? {};
    const twips = (input: string | undefined, fallback: number) => Math.abs(number(input) ?? fallback) / 15;
    if (childrenOf(section, 'w:headerReference').length + childrenOf(section, 'w:footerReference').length > 0) {
      this.skipped.add('headers and footers');
    }
    if ((number(value(section, 'w:cols', 'num')) ?? 1) > 1) this.skipped.add('column layout');

    const base = (run: RunProps, paragraph: ParagraphProps, bold: boolean) =>
      toStyle({
        ...runCss(run),
        ...paragraphCss(paragraph, run.font),
        'font-weight': bold ? 'bold' : 'normal',
        ...(run.italic ? { 'font-style': 'italic' } : {}),
        ...(paragraph.align ? { 'text-align': paragraph.align } : {}),
      });
    const html = this.blocks(body.children);
    return {
      html,
      pageStyle: {
        width: twips(size.w, 12240),
        margin: [twips(margin.top, 1440), twips(margin.right, 1440), twips(margin.bottom, 1440), twips(margin.left, 1440)],
        body: base(this.bodyRun, this.bodyParagraph, false),
        headings: [1, 2, 3].map((level) => {
          const { run, paragraph } = this.headingBase(level);
          return base(run, paragraph, Boolean(run.bold));
        }) as PageStyle['headings'],
      },
      skipped: [...this.skipped],
    };
  }

  private headingBase(level: number) {
    const style = this.styles.headingStyle(level);
    return {
      run: merge(this.styles.baseRun, style.run),
      paragraph: merge(this.styles.baseParagraph, style.paragraph),
    };
  }

  private blocks(nodes: Xml[], table?: TableContext): string {
    const flat = this.unwrap(nodes);
    const blocks: Block[] = [];
    flat.forEach((node, index) => {
      if (node.name === 'w:p') blocks.push(this.paragraph(node, flat[index - 1], flat[index + 1], table));
      else if (node.name === 'w:tbl') blocks.push({ html: this.table(node) });
    });
    return this.assemble(blocks);
  }

  /** Content controls and accepted changes wrap normal content. */
  private unwrap(nodes: Xml[]): Xml[] {
    return nodes.flatMap((node) => {
      if (node.name === 'w:sdt') return this.unwrap(child(node, 'w:sdtContent')?.children ?? []);
      if (node.name === 'w:ins' || node.name === 'w:smartTag' || node.name === 'w:customXml') return this.unwrap(node.children);
      return [node];
    });
  }

  /** Word stores list items as separate paragraphs. HTML needs them nested. */
  private assemble(blocks: Block[]): string {
    let html = '';
    const open: { key: string; level: number; tag: string; left: number }[] = [];
    const closeOne = () => {
      html += `</li></${open.pop()?.tag}>`;
    };
    blocks.forEach((block) => {
      const { list } = block;
      if (!list) {
        while (open.length > 0) closeOne();
        html += block.html;
        return;
      }
      while (open.length > 0 && open[open.length - 1].level > list.level) closeOne();
      const current = open[open.length - 1];
      const tag = list.ordered ? 'ol' : 'ul';
      const item = `<li${styleAttribute({
        ...list.itemCss,
        ...(list.custom ? { 'list-style-type': `"${list.text.replace(/["\\<>{}]/g, '').slice(0, 20)}  "` } : {}),
      })}>`;
      if (current && current.level === list.level && current.key === list.key) {
        html += `</li>${item}`;
      } else {
        if (current && current.level === list.level) closeOne();
        const parentLeft = open[open.length - 1]?.left ?? 0;
        const left = list.left ?? parentLeft + 720;
        const start = list.ordered && list.start !== 1 ? ` start="${list.start}"` : '';
        html += `<${tag}${start}${styleAttribute({
          'list-style-type': list.type,
          'padding-left': px(Math.max(left - parentLeft, 0)),
        })}>${item}`;
        open.push({ key: list.key, level: list.level, tag, left });
      }
      html += block.html;
    });
    while (open.length > 0) closeOne();
    return html;
  }

  private paragraph(node: Xml, previous?: Xml, next?: Xml, table?: TableContext): Block {
    const properties = child(node, 'w:pPr');
    const styleId = value(properties, 'w:pStyle');
    const style = this.styles.paragraph(styleId);
    const direct = readParagraph(properties);
    const run = merge(this.styles.baseRun, table?.run, style.run);
    const props = merge(this.styles.baseParagraph, table?.paragraph, style.paragraph, direct);

    if (props.contextual) {
      const sameStyle = (other?: Xml) =>
        other?.name === 'w:p' && (value(child(other, 'w:pPr'), 'w:pStyle') ?? undefined) === styleId;
      if (sameStyle(previous)) props.before = 0;
      if (sameStyle(next)) props.after = 0;
    }

    const breakBefore = this.breakNext || props.pageBreakBefore;
    this.breakNext = false;
    const segments = this.inline(node, run, props);
    const text = segments.filter((segment) => segment.isText);
    const outline = style.heading ?? (props.outline !== undefined && props.outline < 9 ? props.outline + 1 : undefined);
    const heading = outline && text.length > 0 && !table ? Math.min(outline, 3) : undefined;

    let list: Block['list'];
    let prefix = '';
    if (props.numId && props.numId !== '0') {
      const marker = this.numbering.next(props.numId, props.level ?? 0);
      const left = direct.left ?? marker?.left ?? props.left;
      if (marker && heading) {
        // A heading can't sit inside a list here, so its number becomes part of the text.
        prefix = marker.ordered ? `${escapeHtml(marker.text)} ` : '';
        props.left = direct.left ?? marker.left;
        props.firstLine = direct.firstLine ?? marker.firstLine;
      } else if (marker) {
        list = { ...marker, left, key: props.numId, level: props.level ?? 0, itemCss: {} };
        props.left = undefined;
        props.firstLine = undefined;
      }
    }

    const tag = heading ? `h${heading}` : 'p';
    const base = heading ? this.headingBase(heading) : { run: this.bodyRun, paragraph: this.bodyParagraph };
    const baseCss = { ...runCss(base.run), ...paragraphCss(base.paragraph, base.run.font) };

    // Formatting shared by the whole paragraph goes on the paragraph. An empty one keeps its height this way.
    const markRun = merge(run, this.runProps(child(properties, 'w:rPr')));
    const shared: RunProps = {};
    (['font', 'size', 'color'] as const).forEach((key) => {
      const values = new Set(text.map((segment) => segment.run[key]));
      const only = values.size === 1 ? [...values][0] : text.length === 0 ? markRun[key] : run[key];
      (shared as Record<string, unknown>)[key] = only;
    });
    const blockCss = difference({ ...runCss(shared), ...paragraphCss(props, shared.font) }, baseCss);
    // Word formats the bullet or number like the paragraph mark, not like the text after it.
    if (list) {
      const { font, size, color = '#000000' } = markRun;
      list.itemCss = difference(runCss({ font, size, color }), runCss(this.bodyRun));
    }

    const inheritsBold = Boolean(base.run.bold && heading);
    const inheritsItalic = Boolean(base.run.italic);
    const content = this.renderSegments(segments, runCss(shared), inheritsBold, inheritsItalic);
    const align = props.align && props.align !== (base.paragraph.align ?? 'left') ? ` data-align="${props.align}"` : '';
    const pageBreak = breakBefore ? ' data-page-break="true"' : '';
    return { html: `<${tag}${align}${pageBreak}${styleAttribute(blockCss)}>${prefix}${content}</${tag}>`, list };
  }

  private runProps(node: Xml | undefined): RunProps {
    return merge(this.styles.character(value(node, 'w:rStyle')), this.styles.readRun(node));
  }

  private inline(paragraph: Xml, base: RunProps, props: ParagraphProps): Segment[] {
    const segments: Segment[] = [];
    const hasRightTab = props.tabs?.some((tab) => tab.type === 'right' || tab.type === 'end') ?? false;
    let floated = false;
    const visit = (nodes: Xml[], href?: string) => {
      this.unwrap(nodes).forEach((node) => {
        if (node.name === 'w:hyperlink') {
          visit(node.children, this.links.get(node.attributes['r:id']) ?? href);
        } else if (node.name === 'w:fldSimple') {
          visit(node.children, href);
        } else if (node.name === 'w:r') {
          const run = merge(base, this.runProps(child(node, 'w:rPr')));
          const add = (html: string, isText: boolean) => segments.push({ html, run, href, floated, isText });
          this.flattenAlternates(node.children).forEach((item) => {
            if (item.name === 'w:t') {
              // Repeated spaces would otherwise collapse into one.
              if (item.text) add(escapeHtml(item.text).replace(/ {2}/g, ' \u00a0'), true);
            } else if (item.name === 'w:tab') {
              if (hasRightTab) floated = true;
              else add('\u2003\u2003\u2003', true);
            } else if (item.name === 'w:br' || item.name === 'w:cr') {
              if (item.attributes.type === 'page') this.breakNext = true;
              else add('<br>', false);
              floated = false;
            } else if (item.name === 'w:noBreakHyphen') add('\u2011', true);
            else if (item.name === 'w:drawing' || item.name === 'w:pict') {
              const image = this.image(item);
              if (image) add(image, false);
            } else if (item.name === 'w:footnoteReference' || item.name === 'w:endnoteReference') this.skipped.add('footnotes');
            else if (item.name === 'w:object') this.skipped.add('embedded objects');
          });
        } else if (node.name === 'm:oMath' || node.name === 'm:oMathPara') this.skipped.add('equations');
      });
    };
    visit(paragraph.children);
    return segments;
  }

  private flattenAlternates(nodes: Xml[]): Xml[] {
    return nodes.flatMap((node) =>
      node.name === 'mc:AlternateContent' ? (child(node, 'mc:Choice') ?? child(node, 'mc:Fallback'))?.children ?? [] : [node],
    );
  }

  private image(node: Xml): string | null {
    const id =
      find(node, 'a:blip')?.attributes['r:embed'] ?? find(node, 'v:imagedata')?.attributes['r:id'];
    const source = id && this.images.get(id);
    if (!source) {
      this.skipped.add(find(node, 'w:txbxContent') ? 'text boxes' : 'drawings and shapes');
      return null;
    }
    const extent = find(node, 'wp:extent')?.attributes;
    const width = number(extent?.cx);
    const height = number(extent?.cy);
    const description = find(node, 'wp:docPr')?.attributes.descr ?? '';
    const size = width && height ? ` width="${Math.round(width / 9525)}" height="${Math.round(height / 9525)}"` : '';
    return `<img data-inline="true" src="${source}" alt="${escapeHtml(description)}"${size}>`;
  }

  private renderSegments(segments: Segment[], block: Css, inheritsBold: boolean, inheritsItalic: boolean): string {
    const render = (segment: Segment) => {
      const { run } = segment;
      if (!segment.isText) return segment.html;
      const css = difference(runCss(run), block);
      if (inheritsBold && !run.bold) css['font-weight'] = 'normal';
      if (inheritsItalic && !run.italic) css['font-style'] = 'normal';
      let html = segment.html;
      if (run.vertical === 'super') html = `<sup>${html}</sup>`;
      if (run.vertical === 'sub') html = `<sub>${html}</sub>`;
      if (run.strike) html = `<s>${html}</s>`;
      if (run.underline) html = `<u>${html}</u>`;
      if (run.italic && !inheritsItalic) html = `<em>${html}</em>`;
      if (run.bold && !inheritsBold) html = `<strong>${html}</strong>`;
      if (Object.keys(css).length > 0) html = `<span${styleAttribute(css)}>${html}</span>`;
      if (segment.href) html = `<a href="${escapeHtml(segment.href)}">${html}</a>`;
      return html;
    };
    // Word splits text into many runs with the same formatting. Joining them keeps documents small.
    const joined: Segment[] = [];
    segments.forEach((segment) => {
      const last = joined[joined.length - 1];
      const same =
        last?.isText && segment.isText && last.href === segment.href && last.floated === segment.floated &&
        JSON.stringify(last.run) === JSON.stringify(segment.run);
      if (same) last.html += segment.html;
      else joined.push({ ...segment });
    });
    const inline = joined.filter((segment) => !segment.floated).map(render).join('');
    const floated = joined.filter((segment) => segment.floated).map(render).join('');
    return floated ? `${inline}<span data-float="right">${floated}</span>` : inline;
  }

  private table(node: Xml): string {
    const properties = child(node, 'w:tblPr');
    const style = this.styles.table(value(properties, 'w:tblStyle'));
    const tableCell = merge<CellProps>(
      { margins: { top: 0, right: 108, bottom: 0, left: 108 } },
      style.cell,
      readCell(properties),
    );
    const grid = childrenOf(child(node, 'w:tblGrid'), 'w:gridCol').map((column) => number(column.attributes.w) ?? 0);
    const look = child(properties, 'w:tblLook')?.attributes ?? {};
    const mask = parseInt(look.val ?? '04A0', 16);
    const on = (name: string, bit: number, inverted = false) => {
      const flag = look[name] !== undefined ? look[name] === '1' || look[name] === 'true' : (mask & bit) !== 0;
      return inverted ? !flag : flag;
    };
    const uses = {
      firstRow: on('firstRow', 0x20), lastRow: on('lastRow', 0x40), firstCol: on('firstColumn', 0x80),
      lastCol: on('lastColumn', 0x100), rows: on('noHBand', 0x200, true), columns: on('noVBand', 0x400, true),
    };
    const rows = childrenOf({ ...node, children: this.unwrap(node.children) }, 'w:tr').map((row) => {
      let column = number(value(child(row, 'w:trPr'), 'w:gridBefore')) ?? 0;
      const cells = childrenOf({ ...row, children: this.unwrap(row.children) }, 'w:tc').map((cell) => {
        const cellProperties = child(cell, 'w:tcPr');
        const span = number(value(cellProperties, 'w:gridSpan')) ?? 1;
        const merged = child(cellProperties, 'w:vMerge');
        const entry = {
          cell, cellProperties, span, column,
          continues: Boolean(merged && merged.attributes.val !== 'restart'),
          starts: merged?.attributes.val === 'restart',
        };
        column += span;
        return entry;
      });
      return { row, cells };
    });
    const columns = Math.max(grid.length, ...rows.map(({ cells }) => cells.reduce((sum, cell) => sum + cell.span, 0)));

    const html = rows.map(({ row, cells }, rowIndex) => {
      const rendered = cells.map((entry) => {
        if (entry.continues) return '';
        let rowSpan = 1;
        if (entry.starts) {
          while (rows[rowIndex + rowSpan]?.cells.some((cell) => cell.column === entry.column && cell.continues)) rowSpan += 1;
        }
        const last = { row: rowIndex + rowSpan === rows.length, column: entry.column + entry.span === columns };
        const bandRow = rowIndex - (uses.firstRow ? 1 : 0);
        const bandColumn = entry.column - (uses.firstCol ? 1 : 0);
        const conditions = [
          uses.columns && bandColumn >= 0 && (bandColumn % 2 === 0 ? 'band1Vert' : 'band2Vert'),
          uses.rows && bandRow >= 0 && (bandRow % 2 === 0 ? 'band1Horz' : 'band2Horz'),
          uses.firstCol && entry.column === 0 && 'firstCol',
          uses.lastCol && last.column && 'lastCol',
          uses.firstRow && rowIndex === 0 && 'firstRow',
          uses.lastRow && last.row && 'lastRow',
        ].filter((name): name is string => Boolean(name)).map((name) => style.condition(name));

        const outer = tableCell.borders ?? {};
        const inherited: Borders = {
          top: rowIndex === 0 ? outer.top : outer.insideH,
          bottom: last.row ? outer.bottom : outer.insideH,
          left: entry.column === 0 ? outer.left : outer.insideV,
          right: last.column ? outer.right : outer.insideV,
        };
        const props = merge<CellProps>(
          { ...tableCell, borders: inherited },
          ...conditions.map((condition) => condition.cell),
          readCell(entry.cellProperties),
        );
        const css: Css = {};
        if (props.background) css['background-color'] = props.background;
        if (props.vertical) css['vertical-align'] = props.vertical;
        (['top', 'right', 'bottom', 'left'] as const).forEach((side) => {
          if (props.borders?.[side]) css[`border-${side}`] = borderCss(props.borders[side]);
          css[`padding-${side}`] = px(props.margins?.[side] ?? 0);
        });
        const widths = Array.from({ length: entry.span }, (_item, offset) => Math.round((grid[entry.column + offset] ?? 0) / 15));
        const attributes = [
          entry.span > 1 ? ` colspan="${entry.span}"` : '',
          rowSpan > 1 ? ` rowspan="${rowSpan}"` : '',
          widths.every(Boolean) ? ` colwidth="${widths.join(',')}"` : '',
        ].join('');
        const context: TableContext = {
          run: merge(style.run, ...conditions.map((condition) => condition.run)),
          paragraph: merge(style.paragraph, ...conditions.map((condition) => condition.paragraph)),
        };
        return `<td${attributes}${styleAttribute(css)}>${this.blocks(entry.cell.children, context) || '<p></p>'}</td>`;
      });
      const height = number(value(child(row, 'w:trPr'), 'w:trHeight'));
      return `<tr${styleAttribute(height ? { height: px(height) } : {})}>${rendered.join('')}</tr>`;
    });

    const css: Css = {};
    const width = child(properties, 'w:tblW')?.attributes;
    const gridWidth = grid.reduce((sum, column) => sum + column, 0);
    if (width?.type === 'pct') css.width = `${Math.min((number(width.w?.replace('%', '')) ?? 5000) / (width.w?.endsWith('%') ? 1 : 50), 100)}%`;
    else css.width = gridWidth ? px(gridWidth) : '100%';
    const align = value(properties, 'w:jc');
    if (align === 'center' || align === 'right' || align === 'end') css['margin-left'] = 'auto';
    if (align === 'center') css['margin-right'] = 'auto';
    const indent = number(child(properties, 'w:tblInd')?.attributes.w);
    if (!align && indent) css['margin-left'] = px(indent);
    return `<table${styleAttribute(css)}><tbody>${html.join('')}</tbody></table>`;
  }
}

const IMAGE_TYPES: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp' };

/** Reads a .docx and reproduces its formatting as closely as an editable web document allows. */
export async function convertDocx(bytes: Uint8Array): Promise<ConvertedDocument> {
  const zip = await JSZip.loadAsync(bytes);
  // A tiny zip can unpack to gigabytes. The library keeps the real sizes on a private field.
  const unpacked = Object.values(zip.files).reduce(
    (sum, file) => sum + ((file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0,
  );
  if (unpacked > MAX_UNPACKED_BYTES) throw new Error('The unpacked document is too large.');

  const read = async (path: string) => parseXml(await zip.file(path)?.async('string'));
  const [document, styles, numbering, relationships, theme] = await Promise.all([
    read('word/document.xml'),
    read('word/styles.xml'),
    read('word/numbering.xml'),
    read('word/_rels/document.xml.rels'),
    read('word/theme/theme1.xml'),
  ]);
  const body = child(document, 'w:body');
  if (!body) throw new Error('This file has no document body.');

  const links = new Map<string, string>();
  const images = new Map<string, string>();
  await Promise.all(
    (relationships?.children ?? []).map(async ({ attributes }) => {
      if (attributes.Type?.endsWith('/hyperlink')) links.set(attributes.Id, attributes.Target);
      if (!attributes.Type?.endsWith('/image')) return;
      const type = IMAGE_TYPES[attributes.Target.split('.').pop()?.toLowerCase() ?? ''];
      const path = attributes.Target.startsWith('/') ? attributes.Target.slice(1) : `word/${attributes.Target}`;
      const data = type && (await zip.file(path)?.async('base64'));
      if (data) images.set(attributes.Id, `data:image/${type};base64,${data}`);
    }),
  );
  return new Converter(new StyleSheet(styles, theme), new Numbering(numbering), links, images).convert(body);
}
