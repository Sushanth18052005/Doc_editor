import sanitizeHtml from 'sanitize-html';

import {
  BLOCK_CSS, CELL_CSS, cleanStyle, LIST_CSS, LIST_ITEM_CSS, ROW_CSS, TABLE_CSS, TEXT_CSS,
} from './editor/css';
import { isEmbeddedImage, isSafeImageSrc, isSafeLink } from './editor/safe-urls';

const ALLOWED_TAGS = [
  'p', 'br', 'h1', 'h2', 'h3', 'strong', 'em', 'u', 's', 'mark', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
  'hr', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'span', 'sup', 'sub', 'colgroup', 'col',
];

const STYLES: Record<string, readonly string[]> = {
  p: BLOCK_CSS, h1: BLOCK_CSS, h2: BLOCK_CSS, h3: BLOCK_CSS, span: TEXT_CSS, ul: LIST_CSS, ol: LIST_CSS, li: LIST_ITEM_CSS,
  table: TABLE_CSS, tr: ROW_CSS, td: CELL_CSS, th: CELL_CSS, col: ['width'],
};
const BLOCK_ATTRIBUTES = ['data-align', 'data-page-break', 'style'];

function sanitizeOptions(allowEmbeddedImages: boolean): sanitizeHtml.IOptions {
  return {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      code: ['class'],
      ol: ['start', 'style'],
      ul: ['style'],
      li: ['style'],
      p: BLOCK_ATTRIBUTES,
      h1: BLOCK_ATTRIBUTES,
      h2: BLOCK_ATTRIBUTES,
      h3: BLOCK_ATTRIBUTES,
      span: ['style', 'data-float'],
      img: ['src', 'alt', 'title', 'width', 'height', 'data-inline'],
      table: ['style'],
      tr: ['style'],
      col: ['style'],
      th: ['colspan', 'rowspan', 'colwidth', 'style'],
      td: ['colspan', 'rowspan', 'colwidth', 'style'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: allowEmbeddedImages ? ['https', 'data'] : ['https'] },
    allowProtocolRelative: false,
    // Styles are checked by cleanStyle below, against the same list the editor uses.
    parseStyleAttributes: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      h4: 'h3',
      h5: 'h3',
      h6: 'h3',
      b: 'strong',
      i: 'em',
      del: 's',
      strike: 's',
      ol: (tagName, attribs) => ({
        tagName,
        attribs: (/^\d{1,6}$/.test(attribs.start ?? '') && attribs.start !== '1'
          ? { start: attribs.start, style: attribs.style }
          : { style: attribs.style }) as sanitizeHtml.Attributes,
      }),
      a: (tagName, attribs) => {
        // Relative and in-page links have nowhere to go here. Dropping the tag keeps the words.
        if (!isSafeLink(attribs.href)) return { tagName: 'span', attribs: {} };
        return {
          tagName,
          attribs: {
            href: attribs.href,
            ...(attribs.title ? { title: attribs.title } : {}),
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
          },
        };
      },
      '*': (tagName, attribs) => {
        const { style, ...rest } = attribs;
        const clean = style ? cleanStyle(style, STYLES[tagName] ?? []) : null;
        return { tagName, attribs: clean ? { ...rest, style: clean } : rest };
      },
    },
    exclusiveFilter: (frame) =>
      frame.tag === 'img' &&
      !isSafeImageSrc(frame.attribs.src) &&
      !(allowEmbeddedImages && isEmbeddedImage(frame.attribs.src)),
  };
}

export function sanitizeDocumentHtml(input: unknown, { allowEmbeddedImages = false } = {}): string {
  if (typeof input !== 'string') return '';
  const clean = sanitizeHtml(input, sanitizeOptions(allowEmbeddedImages)).trim();
  if (/<(img|hr|table)\b/i.test(clean)) return clean;
  const hasText = clean.replace(/<[^>]+>/g, '').replace(/&nbsp;|\u00a0/gi, ' ').trim() !== '';
  return hasText ? clean : '';
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Returns real text, not HTML. Escape it again before putting it into markup. */
export function htmlToPlainText(html: string): string {
  const withBreaks = html
    .replace(/<\/(p|h[1-6]|li|blockquote|pre|tr)>/gi, '$&\n')
    .replace(/<\/(td|th)>/gi, '$& ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n');
  const text = sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {}, disallowedTagsMode: 'discard' });
  return decodeEntities(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function excerptFromPlainText(text: string, maxLength = 180): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength).trimEnd()}…`;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
