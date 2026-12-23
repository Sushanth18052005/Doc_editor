import * as mammoth from 'mammoth';
import { marked } from 'marked';
import TurndownService from 'turndown';

import { LIMITS } from './constants';
import { convertDocx } from './docx/convert';
import { cleanPageStyle, type PageStyle } from './editor/css';
import { fileBaseName, normalizeTitle } from './format';
import { escapeHtml, htmlToPlainText, sanitizeDocumentHtml } from './sanitize';

export interface ParsedImport {
  title: string;
  html: string;
  sourceType: 'txt' | 'md' | 'docx';
  wordCount: number;
  /** Page size and base fonts, for Word files. */
  pageStyle: PageStyle | null;
  /** Parts of the file that could not be brought in. */
  skipped: string[];
}

export class ImportError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'IMPORT_FAILED') {
    super(message);
    this.name = 'ImportError';
    this.status = status;
    this.code = code;
  }
}

export function cleanFilename(input: string): string {
  const base = input.split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  return cleaned.slice(0, 180) || 'file';
}

function decodeText(bytes: Uint8Array): string {
  if (bytes.includes(0)) {
    throw new ImportError('This file looks binary. Upload a UTF-8 .txt or .md file.', 415, 'UNSUPPORTED_FILE');
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function textToHtml(text: string): string {
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function stripLeadingH1(html: string, fallbackTitle: string): { title: string; html: string; foundTitle: boolean } {
  const match = html.match(/^\s*<h1[^>]*>([\s\S]*?)<\/h1>\s*/i);
  if (!match) return { title: fallbackTitle, html, foundTitle: false };
  const headingText = htmlToPlainText(match[1]).replace(/\s+/g, ' ').trim();
  if (!headingText) return { title: fallbackTitle, html, foundTitle: false };
  return {
    title: normalizeTitle(headingText, fallbackTitle),
    html: html.slice(match[0].length),
    foundTitle: true,
  };
}

function checkSize(html: string): void {
  // Pictures are stored separately, so they don't count toward the text limit.
  if (Buffer.byteLength(html.replace(/src="data:[^"]+"/g, ''), 'utf8') > LIMITS.contentMaxBytes) {
    throw new ImportError(
      'That document has too much text to import. The limit is about 1 MB including formatting.',
      413,
      'IMPORT_TOO_LARGE',
    );
  }
}

function finalize(html: string, filename: string, sourceType: ParsedImport['sourceType']): ParsedImport {
  const options = { allowEmbeddedImages: true };
  const sanitized = sanitizeDocumentHtml(html, options);
  const baseTitle = fileBaseName(filename);
  const { title, html: bodyHtml, foundTitle } = stripLeadingH1(sanitized, baseTitle);
  const finalHtml = sanitizeDocumentHtml(bodyHtml, options);
  if (!finalHtml && !foundTitle) {
    throw new ImportError('No readable text was found in that file.', 422, 'EMPTY_IMPORT');
  }
  checkSize(finalHtml);
  const plain = htmlToPlainText(finalHtml);
  return {
    title,
    html: finalHtml,
    sourceType,
    wordCount: plain ? plain.split(/\s+/).length : 0,
    pageStyle: null,
    skipped: [],
  };
}

export async function parseImportFile(filename: string, bytes: Uint8Array): Promise<ParsedImport> {
  const safeName = cleanFilename(filename);
  const ext = safeName.includes('.') ? safeName.slice(safeName.lastIndexOf('.')).toLowerCase() : '';

  if (!['.txt', '.md', '.markdown', '.docx'].includes(ext)) {
    throw new ImportError(
      'Unsupported import type. Use .txt, .md, or .docx.',
      415,
      'UNSUPPORTED_FILE',
    );
  }
  if (bytes.byteLength === 0) {
    throw new ImportError('That file is empty.', 422, 'EMPTY_FILE');
  }
  if (bytes.byteLength > LIMITS.importMaxBytes) {
    throw new ImportError('File is larger than the 3 MB import limit.', 413, 'FILE_TOO_LARGE');
  }

  if (ext === '.txt') {
    return finalize(textToHtml(decodeText(bytes)), safeName, 'txt');
  }

  if (ext === '.md' || ext === '.markdown') {
    const markdown = decodeText(bytes);
    if (!markdown.trim()) {
      throw new ImportError('No readable text was found in that file.', 422, 'EMPTY_IMPORT');
    }
    const rawHtml = await marked.parse(markdown, { async: true, gfm: true, breaks: false });
    return finalize(rawHtml, safeName, 'md');
  }

  try {
    const converted = await convertDocx(bytes);
    const html = sanitizeDocumentHtml(converted.html, { allowEmbeddedImages: true });
    checkSize(html);
    const plain = htmlToPlainText(html);
    if (!html) throw new ImportError('No readable text was found in that file.', 422, 'EMPTY_IMPORT');
    return {
      // The first heading stays in the text, exactly where Word shows it.
      title: fileBaseName(safeName),
      html,
      sourceType: 'docx',
      wordCount: plain ? plain.split(/\s+/).length : 0,
      pageStyle: cleanPageStyle(converted.pageStyle),
      skipped: converted.skipped,
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    console.error('[import] Falling back to a plain Word import:', error);
  }

  // Unusual files still come in, with structure but without their exact formatting.
  try {
    const result = await mammoth.convertToHtml(
      { buffer: Buffer.from(bytes) },
      // Word underline is ignored by default; Title styles become the document title.
      { styleMap: ['u => u', "p[style-name='Title'] => h1:fresh"] },
    );
    return finalize(result.value, safeName, 'docx');
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(
      'We could not read that Word document. Make sure it is a valid .docx file.',
      422,
      'INVALID_DOCX',
    );
  }
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
  strongDelimiter: '**',
});

turndown.addRule('underline', {
  filter: ['u'],
  replacement: (content) => `<u>${content}</u>`,
});

turndown.addRule('strikethrough', {
  filter: ['s', 'del'],
  replacement: (content) => `~~${content}~~`,
});

turndown.addRule('listItem', {
  filter: 'li',
  replacement: (content, node, options) => {
    const parent = node.parentNode as HTMLElement | null;
    let prefix = `${options.bulletListMarker} `;
    if (parent?.nodeName === 'OL') {
      const start = parent.getAttribute('start');
      const index = Array.prototype.indexOf.call(parent.children, node);
      prefix = `${start ? Number(start) + index : index + 1}. `;
    }
    const indent = ' '.repeat(prefix.length);
    const body = content
      .replace(/^\n+/, '')
      .replace(/\n(?=[^\n])/g, `\n${indent}`)
      .replace(/\n+$/, '');
    const next = node.nextSibling;
    const suffix = next && !/\n$/.test(body) ? '\n' : '';
    return `${prefix}${body}${suffix}`;
  },
});

turndown.addRule('table', {
  filter: 'table',
  replacement: (_content, node) => {
    const rows = Array.from((node as HTMLElement).querySelectorAll('tr')).map((row) =>
      Array.from(row.children).map((cell) =>
        (cell.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim(),
      ),
    );
    if (rows.length === 0) return '';
    const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
    return `\n\n${[line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n')}\n\n`;
  },
});

export function documentToMarkdown(title: string, contentHtml: string, baseUrl = ''): string {
  const body = turndown.turndown(contentHtml.replace(/src="\/api\//g, `src="${baseUrl}/api/`)).trim();
  const heading = `# ${normalizeTitle(title)}`;
  return body ? `${heading}\n\n${body}\n` : `${heading}\n`;
}
