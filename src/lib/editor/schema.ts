import { Extension, Mark, Node, type Extensions } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import Underline from '@tiptap/extension-underline';
import StarterKit from '@tiptap/starter-kit';

import {
  BLOCK_CSS, CELL_CSS, cleanStyle, LIST_CSS, LIST_ITEM_CSS, parseCss, ROW_CSS, TABLE_CSS, TEXT_CSS, toStyle, type Css,
} from './css';
import { isSafeImageSrc, isSafeLink } from './safe-urls';

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';
export const IMAGE_WIDTHS = ['35%', '65%', '100%'] as const;

const Alignment = Extension.create({
  name: 'alignment',
  addGlobalAttributes() {
    return [
      {
        types: ['heading', 'paragraph'],
        attributes: {
          align: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute('data-align') ?? element.style?.textAlign;
              return ['left', 'center', 'right', 'justify'].includes(value ?? '') ? value : null;
            },
            renderHTML: (attributes: Record<string, unknown>) =>
              
              ['left', 'center', 'right', 'justify'].includes(String(attributes.align))
                ? { 'data-align': attributes.align }
                : {},
          },
        },
      },
    ];
  },
});

/** Formatting that came with the text, mostly from Word. Checked on the way in and on the way out. */
const cssAttribute = (types: string[], allowed: readonly string[]) => ({
  types,
  attributes: {
    css: {
      default: null,
      parseHTML: (element: HTMLElement) => cleanStyle(element.getAttribute('style'), allowed),
      renderHTML: (attributes: Record<string, unknown>) => {
        const style = cleanStyle(attributes.css, allowed);
        return style ? { style } : {};
      },
    },
  },
});

const Formatting = Extension.create({
  name: 'formatting',
  addGlobalAttributes() {
    return [
      cssAttribute(['paragraph', 'heading'], BLOCK_CSS),
      cssAttribute(['bulletList', 'orderedList'], LIST_CSS),
      cssAttribute(['listItem'], LIST_ITEM_CSS),
      cssAttribute(['tableRow'], ROW_CSS),
      cssAttribute(['tableCell', 'tableHeader'], CELL_CSS),
      {
        types: ['paragraph', 'heading'],
        attributes: {
          pageBreak: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-page-break') === 'true' || null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.pageBreak ? { 'data-page-break': 'true' } : {},
          },
        },
      },
    ];
  },
});

const TEXT_ATTRIBUTES: Record<string, string> = Object.fromEntries(
  TEXT_CSS.map((name) => [name.replace(/-(\w)/g, (_match, letter: string) => letter.toUpperCase()), name]),
);

/** Font, size and color. Each is its own attribute, so changing one keeps the others. */
const TextStyle = Mark.create({
  name: 'textStyle',
  addAttributes() {
    return Object.fromEntries(
      Object.entries(TEXT_ATTRIBUTES).map(([name, property]) => [
        name,
        {
          default: null,
          parseHTML: (element: HTMLElement) => parseCss(element.getAttribute('style'), [property])[property] ?? null,
          rendered: false,
        },
      ]),
    );
  },
  parseHTML() {
    return [
      {
        tag: 'span[style]',
        getAttrs: (element) => (cleanStyle((element as HTMLElement).getAttribute('style'), TEXT_CSS) ? null : false),
      },
    ];
  },
  renderHTML({ mark }) {
    const css: Css = {};
    Object.entries(TEXT_ATTRIBUTES).forEach(([name, property]) => {
      if (typeof mark.attrs[name] === 'string') css[property] = mark.attrs[name] as string;
    });
    return ['span', { style: toStyle(parseCss(toStyle(css), TEXT_CSS)) }, 0];
  },
});

/** Text pushed to the right edge by a tab, such as the dates in a résumé. */
const FloatRight = Mark.create({
  name: 'floatRight',
  // Outermost, so differently formatted pieces move together.
  priority: 2_000,
  parseHTML: () => [{ tag: 'span[data-float="right"]' }],
  renderHTML: () => ['span', { 'data-float': 'right' }, 0],
});

const simpleMark = (name: string, tag: string) =>
  Mark.create({ name, parseHTML: () => [{ tag }], renderHTML: () => [tag, 0] });

const pixels = (value: unknown) => {
  const size = Math.round(Number(value));
  return size > 0 && size <= 4_000 ? size : null;
};

/** A picture inside a line of text, as Word places them. */
const InlineImage = Node.create({
  name: 'inlineImage',
  group: 'inline',
  inline: true,
  draggable: true,
  priority: 1_100,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: '' },
      width: { default: null, parseHTML: (element) => pixels(element.getAttribute('width')) },
      height: { default: null, parseHTML: (element) => pixels(element.getAttribute('height')) },
    };
  },
  parseHTML: () => [{ tag: 'img[data-inline]' }],
  renderHTML({ node }) {
    const width = pixels(node.attrs.width);
    const height = pixels(node.attrs.height);
    return [
      'img',
      {
        'data-inline': 'true',
        ...(isSafeImageSrc(node.attrs.src) ? { src: node.attrs.src } : {}),
        alt: String(node.attrs.alt ?? ''),
        ...(width && height ? { width, height } : {}),
      },
    ];
  },
});

/** Keeps the table's own width and draws column widths without needing the browser-only table view. */
const DocumentTable = Table.extend({
  addAttributes() {
    return {
      css: { default: null, parseHTML: (element: HTMLElement) => cleanStyle(element.getAttribute('style'), TABLE_CSS) },
    };
  },
  renderHTML({ node }) {
    const widths: (number | null)[] = [];
    node.firstChild?.forEach((cell) => {
      for (let i = 0; i < Number(cell.attrs.colspan); i += 1) {
        widths.push(pixels((cell.attrs.colwidth as number[] | null)?.[i]));
      }
    });
    const columns = widths.map((width) => ['col', width ? { style: `width: ${width}px` } : {}] as const);
    const style = cleanStyle(node.attrs.css, TABLE_CSS);
    return ['table', style ? { style } : {}, ['colgroup', {}, ...columns], ['tbody', 0]];
  },
});

const DocumentImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        // Collaborators' updates are applied directly, so unsafe sources are dropped at render time too.
        renderHTML: (attributes: Record<string, unknown>) =>
          isSafeImageSrc(attributes.src) ? { src: attributes.src } : {},
      },
      width: {
        default: null,
        renderHTML: (attributes: Record<string, unknown>) =>
          (IMAGE_WIDTHS as readonly unknown[]).includes(attributes.width) ? { width: attributes.width } : {},
      },
    };
  },
});

/** Used by both the browser editor and the server, so both agree on what a document can contain. */
export function documentExtensions(): Extensions {
  return [
    // Undo history comes from the collaboration layer, so undo only reverts your own edits.
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, history: false }),
    Underline,
    Highlight,
    Alignment,
    Formatting,
    TextStyle,
    FloatRight,
    simpleMark('superscript', 'sup'),
    simpleMark('subscript', 'sub'),
    InlineImage,
    DocumentImage,
    DocumentTable.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Link.extend({ inclusive: false }).configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      isAllowedUri: (url) => isSafeLink(url),
      HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
    }),
  ];
}
