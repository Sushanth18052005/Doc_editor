/**
 * The formatting a document may carry. Values are checked in three places: import, saving, and
 * rendering in the editor (collaborators' changes arrive there directly).
 */
const LENGTH = /^-?\d{1,4}(\.\d{1,3})?(px|pt|em|%)$|^0$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const BORDER = /^(none|\d{1,2}(\.\d{1,2})?px (solid|dashed|dotted|double) #[0-9a-f]{6})$/i;

const VALIDATORS: Record<string, RegExp> = {
  'font-family': /^[\w\s"',-]{1,160}$/,
  'font-size': LENGTH,
  'font-weight': /^(normal|bold)$/,
  'font-style': /^(normal|italic)$/,
  'font-variant': /^small-caps$/,
  'text-transform': /^uppercase$/,
  'letter-spacing': LENGTH,
  color: COLOR,
  'background-color': COLOR,
  'line-height': /^(normal|\d(\.\d{1,3})?|\d{1,3}(\.\d{1,2})?(pt|px))$/,
  'margin-top': LENGTH,
  'margin-bottom': LENGTH,
  'margin-left': /^(auto|-?\d{1,4}(\.\d{1,2})?px)$/,
  'margin-right': /^(auto|-?\d{1,4}(\.\d{1,2})?px)$/,
  'text-indent': LENGTH,
  'text-align': /^(left|center|right|justify)$/,
  'padding-top': LENGTH,
  'padding-right': LENGTH,
  'padding-bottom': LENGTH,
  'padding-left': LENGTH,
  'border-top': BORDER,
  'border-right': BORDER,
  'border-bottom': BORDER,
  'border-left': BORDER,
  'vertical-align': /^(top|middle|bottom)$/,
  'list-style-type':
    /^(none|disc|circle|square|decimal|decimal-leading-zero|lower-alpha|upper-alpha|lower-roman|upper-roman|"[^"\\<>{}]{1,24}")$/,
  width: LENGTH,
  height: LENGTH,
};

const BORDERS = ['border-top', 'border-right', 'border-bottom', 'border-left'];
const PADDING = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'];
const FONT = ['font-family', 'font-size', 'color'];

export const TEXT_CSS = [
  ...FONT, 'font-weight', 'font-style', 'font-variant', 'text-transform', 'letter-spacing', 'background-color',
];
export const BLOCK_CSS = [
  ...FONT, 'line-height', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'text-indent',
  'background-color', ...BORDERS, ...PADDING,
];
export const LIST_CSS = ['list-style-type', 'padding-left', 'margin-left'];
export const LIST_ITEM_CSS = [...FONT, 'list-style-type', 'font-weight'];
export const TABLE_CSS = ['width', 'margin-left', 'margin-right'];
export const ROW_CSS = ['height'];
export const CELL_CSS = ['background-color', 'vertical-align', ...BORDERS, ...PADDING];
const PAGE_CSS = [...BLOCK_CSS, 'font-weight', 'font-style', 'text-align', 'text-transform', 'font-variant'];

export type Css = Record<string, string>;

export function parseCss(style: string | null | undefined, allowed: readonly string[]): Css {
  const result: Css = {};
  if (typeof style !== 'string') return result;
  for (const part of style.slice(0, 2_000).split(';')) {
    const colon = part.indexOf(':');
    const name = part.slice(0, colon).trim().toLowerCase();
    const value = toHex(part.slice(colon + 1).trim());
    if (colon > 0 && allowed.includes(name) && VALIDATORS[name]?.test(value)) result[name] = value;
  }
  return result;
}

/** Browsers report colors as rgb(); one form keeps comparisons simple. */
function toHex(value: string): string {
  const match = value.match(/^rgb\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/);
  if (!match) return value;
  return `#${match.slice(1).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0')).join('')}`;
}

export function toStyle(css: Css): string {
  return Object.entries(css)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ');
}

export function cleanStyle(style: unknown, allowed: readonly string[]): string | null {
  return toStyle(parseCss(style as string, allowed)) || null;
}

/** Page size and base styles taken from a Word file. Documents written here don't have one. */
export interface PageStyle {
  width: number;
  /** Top, right, bottom, left, in pixels. */
  margin: [number, number, number, number];
  body: string;
  headings: [string, string, string];
}

const inRange = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

export function cleanPageStyle(input: unknown): PageStyle | null {
  if (typeof input !== 'object' || input === null) return null;
  const { width, margin, body, headings } = input as Partial<PageStyle>;
  if (!inRange(width, 2_000) || !Array.isArray(margin) || margin.length !== 4) return null;
  if (!margin.every((value) => inRange(value, 400)) || !Array.isArray(headings)) return null;
  return {
    width: Math.max(300, Math.round(width as number)),
    margin: margin.map(Math.round) as PageStyle['margin'],
    body: cleanStyle(body, PAGE_CSS) ?? '',
    headings: [0, 1, 2].map((index) => cleanStyle(headings[index], PAGE_CSS) ?? '') as PageStyle['headings'],
  };
}

/** Safe to place in a <style> element: every value has passed the checks above. */
export function pageStyleSheet(page: PageStyle, scope: string): string {
  const [top, right, bottom, left] = page.margin;
  return [
    `${scope} { --page-width: ${page.width}px; --page-top: ${top}px; --page-right: ${right}px; --page-bottom: ${bottom}px; --page-left: ${left}px; }`,
    `${scope} .doc-prose { ${page.body} }`,
    ...page.headings.map((css, index) => `${scope} .doc-prose h${index + 1} { ${css} }`),
  ].join('\n');
}
