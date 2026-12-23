import { child, childrenOf, find, number, toggle, value, type Xml } from './xml';

export interface RunProps {
  font?: string;
  /** Points. */
  size?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  caps?: boolean;
  smallCaps?: boolean;
  vertical?: 'sub' | 'super' | 'baseline';
  background?: string;
  /** Points. */
  spacing?: number;
}

export interface Border {
  width: number;
  style: string;
  color: string;
}
export type Borders = Partial<Record<'top' | 'right' | 'bottom' | 'left' | 'insideH' | 'insideV', Border | null>>;

/** Distances are in twips (1/20 of a point), as in the file. */
export interface ParagraphProps {
  align?: 'left' | 'center' | 'right' | 'justify';
  before?: number;
  after?: number;
  line?: number;
  lineRule?: string;
  left?: number;
  right?: number;
  firstLine?: number;
  background?: string;
  borders?: Borders;
  numId?: string;
  level?: number;
  outline?: number;
  contextual?: boolean;
  pageBreakBefore?: boolean;
  tabs?: { type: string; pos: number }[];
}

export interface CellProps {
  background?: string;
  borders?: Borders;
  margins?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>;
  vertical?: 'top' | 'middle' | 'bottom';
}

interface Style {
  id: string;
  name: string;
  basedOn?: string;
  run: RunProps;
  paragraph: ParagraphProps;
  table: CellProps;
  conditions: Record<string, { run: RunProps; paragraph: ParagraphProps; cell: CellProps }>;
}

/** Later layers win, but only where they say something. */
export function merge<T extends object>(...layers: (T | undefined)[]): T {
  const result = {} as T;
  layers.forEach((layer) => {
    Object.entries(layer ?? {}).forEach(([key, item]) => {
      if (item === undefined) return;
      const current = result[key as keyof T];
      const nested = key === 'borders' || key === 'margins';
      (result as Record<string, unknown>)[key] = nested ? { ...(current as object), ...(item as object) } : item;
    });
  });
  return result;
}

const HIGHLIGHTS: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff',
};

const hex = (input: string | undefined) => (input && /^[0-9a-f]{6}$/i.test(input) ? `#${input.toLowerCase()}` : undefined);

function shading(node: Xml | undefined): string | undefined {
  const shd = child(node, 'w:shd');
  if (!shd) return undefined;
  return shd.attributes.val === 'solid' ? hex(shd.attributes.color) : hex(shd.attributes.fill);
}

function borders(node: Xml | undefined): Borders | undefined {
  if (!node) return undefined;
  const result: Borders = {};
  const names = { 'w:top': 'top', 'w:right': 'right', 'w:end': 'right', 'w:bottom': 'bottom', 'w:left': 'left', 'w:start': 'left', 'w:insideH': 'insideH', 'w:insideV': 'insideV' } as const;
  node.children.forEach((item) => {
    const side = names[item.name as keyof typeof names];
    if (!side) return;
    const kind = item.attributes.val;
    if (!kind || kind === 'nil' || kind === 'none') {
      result[side] = null;
      return;
    }
    const style = kind === 'double' ? 'double' : kind.startsWith('dot') ? 'dotted' : kind.startsWith('dash') ? 'dashed' : 'solid';
    // Border sizes are eighths of a point.
    const width = Math.max(((number(item.attributes.sz) ?? 4) / 8) * (96 / 72), style === 'double' ? 3 : 0.67);
    result[side] = { width: Math.min(width, 12), style, color: hex(item.attributes.color) ?? '#000000' };
  });
  return result;
}

function margins(node: Xml | undefined): CellProps['margins'] {
  if (!node) return undefined;
  const read = (...names: string[]) =>
    names.map((name) => number(child(node, name)?.attributes.w)).find((item) => item !== undefined);
  return Object.fromEntries(
    Object.entries({
      top: read('w:top'),
      right: read('w:right', 'w:end'),
      bottom: read('w:bottom'),
      left: read('w:left', 'w:start'),
    }).filter(([, item]) => item !== undefined),
  );
}

export function readCell(node: Xml | undefined): CellProps {
  const vertical = value(node, 'w:vAlign');
  return {
    background: shading(node),
    borders: borders(child(node, 'w:tcBorders') ?? child(node, 'w:tblBorders')),
    margins: margins(child(node, 'w:tcMar') ?? child(node, 'w:tblCellMar')),
    vertical: vertical === 'center' ? 'middle' : vertical === 'bottom' ? 'bottom' : undefined,
  };
}

export function readParagraph(node: Xml | undefined): ParagraphProps {
  const spacing = child(node, 'w:spacing')?.attributes ?? {};
  const indent = child(node, 'w:ind')?.attributes ?? {};
  const numbering = child(node, 'w:numPr');
  const justify = value(node, 'w:jc');
  const hanging = number(indent.hanging);
  const auto = (flag: string | undefined) => flag === '1' || flag === 'true';
  return {
    align:
      justify === undefined
        ? undefined
        : justify === 'center'
          ? 'center'
          : justify === 'right' || justify === 'end'
            ? 'right'
            : justify === 'both' || justify === 'distribute'
              ? 'justify'
              : 'left',
    before: auto(spacing.beforeAutospacing) ? 280 : number(spacing.before),
    after: auto(spacing.afterAutospacing) ? 280 : number(spacing.after),
    line: number(spacing.line),
    lineRule: spacing.line ? (spacing.lineRule ?? 'auto') : undefined,
    left: number(indent.left ?? indent.start),
    right: number(indent.right ?? indent.end),
    firstLine: hanging !== undefined ? -hanging : number(indent.firstLine),
    background: shading(node),
    borders: borders(child(node, 'w:pBdr')),
    numId: value(numbering, 'w:numId'),
    level: number(value(numbering, 'w:ilvl')),
    outline: number(value(node, 'w:outlineLvl')),
    contextual: toggle(node, 'w:contextualSpacing'),
    pageBreakBefore: toggle(node, 'w:pageBreakBefore'),
    tabs: child(node, 'w:tabs')?.children.map((tab) => ({
      type: tab.attributes.val,
      pos: number(tab.attributes.pos) ?? 0,
    })),
  };
}

export class StyleSheet {
  private paragraphs = new Map<string, Style>();
  private characters = new Map<string, Style>();
  private tables = new Map<string, Style>();
  private themeFonts: Record<string, string> = {};
  private defaultParagraph?: string;
  private defaultTable?: string;
  readonly baseRun: RunProps;
  readonly baseParagraph: ParagraphProps;

  constructor(styles: Xml | null, theme: Xml | null) {
    (['major', 'minor'] as const).forEach((kind) => {
      const font = find(theme, `a:${kind}Font`);
      const face = child(font, 'a:latin')?.attributes.typeface;
      if (face) this.themeFonts[kind] = face;
    });
    const defaults = child(styles, 'w:docDefaults');
    this.baseRun = merge<RunProps>(
      { font: 'Times New Roman', size: 10 },
      this.readRun(child(child(defaults, 'w:rPrDefault'), 'w:rPr')),
    );
    this.baseParagraph = readParagraph(child(child(defaults, 'w:pPrDefault'), 'w:pPr'));
    childrenOf(styles, 'w:style').forEach((node) => {
      const { type, styleId } = node.attributes;
      const style: Style = {
        id: styleId,
        name: (value(node, 'w:name') ?? '').toLowerCase(),
        basedOn: value(node, 'w:basedOn'),
        run: this.readRun(child(node, 'w:rPr')),
        paragraph: readParagraph(child(node, 'w:pPr')),
        table: merge<CellProps>(readCell(child(node, 'w:tblPr')), readCell(child(node, 'w:tcPr'))),
        conditions: Object.fromEntries(
          childrenOf(node, 'w:tblStylePr').map((item) => [
            item.attributes.type,
            {
              run: this.readRun(child(item, 'w:rPr')),
              paragraph: readParagraph(child(item, 'w:pPr')),
              cell: readCell(child(item, 'w:tcPr')),
            },
          ]),
        ),
      };
      const group = type === 'character' ? this.characters : type === 'table' ? this.tables : this.paragraphs;
      if (type === 'numbering') return;
      group.set(styleId, style);
      if (node.attributes.default === '1' || node.attributes.default === 'true') {
        if (type === 'paragraph') this.defaultParagraph = styleId;
        if (type === 'table') this.defaultTable = styleId;
      }
    });
  }

  readRun(node: Xml | undefined): RunProps {
    if (!node) return {};
    const fonts = child(node, 'w:rFonts')?.attributes ?? {};
    const themed = fonts.asciiTheme ?? fonts.hAnsiTheme;
    const vertical = value(node, 'w:vertAlign');
    const color = value(node, 'w:color');
    const highlight = value(node, 'w:highlight');
    const size = number(value(node, 'w:sz'));
    const spacing = number(value(node, 'w:spacing'));
    return {
      font: (themed && this.themeFonts[themed.startsWith('major') ? 'major' : 'minor']) || (fonts.ascii ?? fonts.hAnsi),
      size: size === undefined ? undefined : size / 2,
      color: color === 'auto' ? '#000000' : hex(color),
      bold: toggle(node, 'w:b'),
      italic: toggle(node, 'w:i'),
      underline: toggle(node, 'w:u'),
      strike: toggle(node, 'w:strike') ?? toggle(node, 'w:dstrike'),
      caps: toggle(node, 'w:caps'),
      smallCaps: toggle(node, 'w:smallCaps'),
      vertical: vertical === 'superscript' ? 'super' : vertical === 'subscript' ? 'sub' : vertical ? 'baseline' : undefined,
      background: (highlight && HIGHLIGHTS[highlight]) || shading(node),
      spacing: spacing === undefined ? undefined : spacing / 20,
    };
  }

  private chain(group: Map<string, Style>, id: string | undefined): Style[] {
    const result: Style[] = [];
    const seen = new Set<string>();
    for (let next = id; next && !seen.has(next); ) {
      seen.add(next);
      const style = group.get(next);
      if (!style) break;
      result.unshift(style);
      next = style.basedOn;
    }
    return result;
  }

  paragraph(id: string | undefined) {
    const styles = this.chain(this.paragraphs, id && this.paragraphs.has(id) ? id : this.defaultParagraph);
    const named = [...styles].reverse().map((style) => style.name.match(/^heading (\d)$/)?.[1]);
    const heading = named.find(Boolean);
    return {
      id: id ?? this.defaultParagraph,
      run: merge<RunProps>(...styles.map((style) => style.run)),
      paragraph: merge<ParagraphProps>(...styles.map((style) => style.paragraph)),
      heading: heading ? Number(heading) : undefined,
    };
  }

  headingStyle(level: number) {
    const match = [...this.paragraphs.values()].find((style) => style.name === `heading ${level}`);
    return this.paragraph(match?.id);
  }

  character(id: string | undefined): RunProps {
    return merge<RunProps>(...this.chain(this.characters, id).map((style) => style.run));
  }

  table(id: string | undefined) {
    const styles = this.chain(this.tables, id ?? this.defaultTable);
    return {
      cell: merge<CellProps>(...styles.map((style) => style.table)),
      run: merge<RunProps>(...styles.map((style) => style.run)),
      paragraph: merge<ParagraphProps>(...styles.map((style) => style.paragraph)),
      condition: (name: string) => ({
        run: merge<RunProps>(...styles.map((style) => style.conditions[name]?.run)),
        paragraph: merge<ParagraphProps>(...styles.map((style) => style.conditions[name]?.paragraph)),
        cell: merge<CellProps>(...styles.map((style) => style.conditions[name]?.cell)),
      }),
    };
  }
}
