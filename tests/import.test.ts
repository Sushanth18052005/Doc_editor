import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentToMarkdown, ImportError, parseImportFile } from '@/lib/import';
import { htmlToPlainText, sanitizeDocumentHtml } from '@/lib/sanitize';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

describe('file import', () => {
  it('turns plain text into safe paragraphs and a title from the filename', async () => {
    const result = await parseImportFile(
      'team-notes.txt',
      new TextEncoder().encode('First line\nstill first paragraph.\n\nSecond paragraph with <script>alert(1)</script>.'),
    );
    expect(result.title).toBe('team-notes');
    expect(result.sourceType).toBe('txt');
    expect(result.html).toBe(
      '<p>First line<br />still first paragraph.</p><p>Second paragraph with &lt;script&gt;alert(1)&lt;/script&gt;.</p>',
    );
    expect(result.html).not.toContain('<script>');
    expect(result.wordCount).toBeGreaterThan(5);
  });

  it('promotes the first Markdown H1 to the document title and strips unsafe markup', async () => {
    const markdown = [
      '# Launch memo',
      '',
      'A **bold** line with [a link](https://example.com) and <script>alert("x")</script>.',
      '',
      '- First point',
      '- Second point',
      '',
      '1. Step one',
      '2. Step two',
    ].join('\n');
    const result = await parseImportFile('memo.md', new TextEncoder().encode(markdown));
    expect(result.title).toBe('Launch memo');
    expect(result.sourceType).toBe('md');
    expect(result.html).not.toMatch(/<h1[\s>]/i);
    expect(result.html).toContain('<strong>bold</strong>');
    expect(result.html).toContain('href="https://example.com"');
    expect(result.html).toContain('rel="noopener noreferrer nofollow"');
    expect(result.html).toContain('<ul>');
    expect(result.html).toContain('<ol>');
    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('alert(');
  });

  it('imports a real DOCX with heading, inline marks, and lists preserved', async () => {
    const result = await parseImportFile('sample.docx', fixture('sample.docx'));
    // Word files keep their first heading in the text, so the name comes from the file.
    expect(result.title).toBe('sample');
    expect(result.html).toContain('Imported Field Notes');
    expect(result.sourceType).toBe('docx');
    expect(result.html).toMatch(/<strong>bold text<\/strong>/);
    expect(result.html).toContain('<em>italic text</em>');
    expect(result.html).toContain('<u>underlined text</u>');
    expect(result.html).toMatch(/<h2[^>]*>Checklist<\/h2>/);
    expect(result.html).toMatch(/<ul/);
    expect(result.html).toMatch(/<ol/);
    expect(result.html).toMatch(/<h3[^>]*>.*Deeper heading.*<\/h3>/);
    expect(result.html).not.toMatch(/<h[46][\s>]/i);
  });

  it('rejects unsupported extensions, empty files, and oversized imports', async () => {
    await expect(parseImportFile('notes.pdf', new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE',
      status: 415,
    });
    await expect(parseImportFile('empty.txt', new Uint8Array())).rejects.toMatchObject({
      code: 'EMPTY_FILE',
      status: 422,
    });
    await expect(
      parseImportFile('huge.txt', new Uint8Array(3 * 1024 * 1024 + 1)),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE', status: 413 });
    await expect(parseImportFile('binary.txt', new Uint8Array([0, 1, 2, 3]))).rejects.toBeInstanceOf(ImportError);
  });

  it('rejects files that contain no readable text after sanitization', async () => {
    await expect(parseImportFile('empty.md', new TextEncoder().encode('#\n\n<script>bad()</script>'))).rejects.toMatchObject({
      code: 'EMPTY_IMPORT',
      status: 422,
    });
  });
});

describe('import keeps what people wrote', () => {
  const importMarkdown = (text: string) => parseImportFile('notes.md', new TextEncoder().encode(text));

  it('uses real characters in titles', async () => {
    expect((await importMarkdown('# R&D: 5 < 6\n\nBody')).title).toBe('R&D: 5 < 6');
  });

  it('keeps the words of links it cannot follow', async () => {
    const { html } = await importMarkdown('See [the guide](docs/guide.md), [top](#top) and [site](https://example.com).');
    expect(htmlToPlainText(html)).toBe('See the guide, top and site.');
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  it('keeps tables, list numbering and heading-only files', async () => {
    const { html } = await importMarkdown('| A | B |\n|---|---|\n| one | two |\n\n3. third\n4. fourth');
    expect(html).toContain('<td>one</td>');
    expect(html).toContain('<ol start="3">');
    expect(documentToMarkdown('T', html)).toContain('| A | B |\n| --- | --- |\n| one | two |');
    expect(await importMarkdown('# Only a title')).toMatchObject({ title: 'Only a title', html: '' });
  });
});

describe('content sanitization and export', () => {
  it('keeps supported rich text and strips scripts, styles, and event handlers', () => {
    const html = sanitizeDocumentHtml(
      '<h2 onclick="evil()">Title</h2><p style="color:red">Hi <strong>there</strong><script>alert(1)</script></p><img src=x onerror=alert(2)><u>under</u>',
    );
    expect(html).toBe('<h2>Title</h2><p>Hi <strong>there</strong></p><u>under</u>');
    expect(sanitizeDocumentHtml('<p><br></p>')).toBe('');
    expect(htmlToPlainText('<h2>Title</h2><p>One <em>two</em></p><ul><li>Three</li></ul>')).toBe(
      'Title\nOne two\nThree',
    );
  });

  it('exports Markdown with the title, list markers, and underline preserved', () => {
    const markdown = documentToMarkdown(
      'Q1 Launch Brief',
      '<h2>What ships</h2><ul><li><strong>Fast</strong> editing</li><li><u>Clean</u> sharing</li></ul><p>Read <a href="https://example.com">more</a>.</p>',
    );
    expect(markdown).toContain('# Q1 Launch Brief');
    expect(markdown).toContain('## What ships');
    expect(markdown).toContain('- **Fast** editing');
    expect(markdown).toContain('<u>Clean</u> sharing');
    expect(markdown).toContain('[more](https://example.com)');
  });
});
