import type { DOMOutputSpec, Mark, Node } from '@tiptap/pm/model';

const VOID_TAGS = new Set(['br', 'col', 'hr', 'img']);

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Turns one element description into its opening and closing HTML, split where the content goes. */
function split(spec: DOMOutputSpec): [string, string] {
  if (!Array.isArray(spec)) throw new Error('Only array output is supported here.');
  const [tag, ...rest] = spec as [string, ...unknown[]];
  const first = rest[0];
  const hasAttributes = typeof first === 'object' && first !== null && !Array.isArray(first);
  const attributes = Object.entries(hasAttributes ? (first as Record<string, unknown>) : {})
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([name, value]) => ` ${name}="${escape(String(value))}"`)
    .join('');
  let before = `<${tag}${attributes}>`;
  let after = '';
  let passedContent = false;
  rest.slice(hasAttributes ? 1 : 0).forEach((item) => {
    if (item === 0) {
      passedContent = true;
      return;
    }
    const [open, close] = split(item as DOMOutputSpec);
    if (passedContent) after += open + close;
    else if (hasHole(item)) {
      before += open;
      after += close;
      passedContent = true;
    } else before += open + close;
  });
  return [before, VOID_TAGS.has(tag) ? '' : `${after}</${tag}>`];
}

const hasHole = (spec: unknown): boolean => Array.isArray(spec) && spec.some((item) => item === 0 || hasHole(item));

function content(parent: Node): string {
  let html = '';
  let open: { mark: Mark; close: string }[] = [];
  parent.forEach((node) => {
    // Neighbours that share formatting stay inside the same element.
    let shared = 0;
    while (shared < open.length && node.marks[shared]?.eq(open[shared].mark)) shared += 1;
    while (open.length > shared) html += open.pop()?.close;
    node.marks.slice(shared).forEach((mark) => {
      const [before, close] = split(mark.type.spec.toDOM!(mark, true));
      html += before;
      open = [...open, { mark, close }];
    });
    html += nodeToHtml(node);
  });
  while (open.length > 0) html += open.pop()?.close;
  return html;
}

/**
 * Writes a document as HTML on the server. TipTap's own server renderer goes through a small DOM
 * that loses inline styles, and those hold the fonts, sizes and spacing from Word files.
 */
export function nodeToHtml(node: Node): string {
  if (node.isText) return escape(node.text ?? '');
  if (!node.type.spec.toDOM) return content(node);
  const [before, after] = split(node.type.spec.toDOM(node));
  return before + (node.isLeaf ? '' : content(node)) + after;
}
