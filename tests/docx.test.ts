import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { base64ToBytes, bytesToBase64 } from '@/lib/base64';
import { cleanStyle, pageStyleSheet, TEXT_CSS } from '@/lib/editor/css';
import { parseImportFile, type ParsedImport } from '@/lib/import';
import { sanitizeDocumentHtml } from '@/lib/sanitize';
import { findUserById } from '@/server/auth';
import { syncDocument } from '@/server/collab';
import { createDocument, getDocumentForUser, leaveDocument, shareDocument } from '@/server/documents';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

async function docx(body: string, extra: Record<string, string> = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('word/document.xml', `<w:document ${W}><w:body>${body}</w:body></w:document>`);
  Object.entries(extra).forEach(([path, content]) => zip.file(path, content));
  return zip.generateAsync({ type: 'uint8array' });
}

const STYLES = `<w:styles ${W}>
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
    <w:rPr><w:b/><w:color w:val="2F5496"/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="table" w:styleId="Fancy"><w:name w:val="Fancy"/>
    <w:tblPr><w:tblBorders><w:top w:val="single" w:sz="8" w:color="FF0000"/><w:insideH w:val="single" w:sz="8" w:color="00FF00"/></w:tblBorders></w:tblPr>
    <w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="112233"/></w:tcPr></w:tblStylePr></w:style>
</w:styles>`;
const THEME = `<a:theme xmlns:a="a"><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;
const NUMBERING = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0">
  <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>
  <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl>
  </w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const item = (text: string, level = 0) =>
  `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const cell = (text: string, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;

describe('Word formatting', () => {
  let result: ParsedImport;

  beforeAll(async () => {
    const body = `
      <w:p><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:r><w:t>Report</w:t></w:r></w:p>
      <w:p><w:pPr><w:jc w:val="both"/><w:ind w:left="720" w:firstLine="360"/></w:pPr>
        <w:r><w:t xml:space="preserve">Plain </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Georgia"/><w:color w:val="C00000"/><w:sz w:val="28"/></w:rPr><w:t>styled</w:t></w:r>
        <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
      <w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs></w:pPr><w:r><w:t>Engineer</w:t></w:r><w:r><w:tab/><w:t>2024</w:t></w:r></w:p>
      ${item('One')}${item('Two')}${item('Nested', 1)}<w:p><w:r><w:t>Between</w:t></w:r></w:p>${item('Three')}
      <w:p><w:r><w:br w:type="page"/></w:r></w:p>
      <w:tbl><w:tblPr><w:tblStyle w:val="Fancy"/><w:tblLook w:val="0020"/></w:tblPr><w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="3000"/></w:tblGrid>
        <w:tr>${cell('Wide', '<w:gridSpan w:val="2"/>')}</w:tr>
        <w:tr>${cell('Tall', '<w:vMerge w:val="restart"/>')}${cell('A')}</w:tr>
        <w:tr>${cell('', '<w:vMerge/>')}${cell('B')}</w:tr></w:tbl>
      <w:p><w:r><w:t>After</w:t></w:r></w:p>
      <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1080" w:bottom="1440" w:left="1080"/><w:headerReference/></w:sectPr>`;
    result = await parseImportFile(
      'report.docx',
      await docx(body, { 'word/styles.xml': STYLES, 'word/theme/theme1.xml': THEME, 'word/numbering.xml': NUMBERING }),
    );
  });

  it('takes page size, margins and base fonts from the file', () => {
    expect(result.pageStyle).toMatchObject({ width: 794, margin: [96, 72, 96, 72] });
    expect(result.pageStyle?.body).toContain('font-family: "Calibri"');
    expect(result.pageStyle?.body).toContain('margin-bottom: 10.67px');
    expect(result.pageStyle?.headings[0]).toMatch(/font-size: 16pt; color: #2f5496.*font-weight: bold/);
    expect(result.skipped).toEqual(['headers and footers']);
  });

  it('keeps alignment, indents, fonts, sizes, colors and superscript', () => {
    expect(result.html).toContain('<h1 data-align="center">Report</h1>');
    expect(result.html).toMatch(/<p data-align="justify" style="margin-left: 48px; text-indent: 24px">Plain /);
    expect(result.html).toMatch(/font-size: 14pt; color: #c00000">styled<\/span><sup>2<\/sup>/);
    expect(result.html).toContain('Engineer<span data-float="right">2024</span>');
  });

  it('keeps list numbers, including "1.1" styles and lists that continue', () => {
    expect(result.html).toMatch(/list-style-type: &quot;2\.1 {2}&quot;/);
    expect(result.html).toMatch(/<ol start="3"[^>]*><li[^>]*><p>Three/);
  });

  it('keeps table styles, merged cells and column widths', () => {
    expect(result.html).toMatch(/<td colspan="2" colwidth="100,200" style="background-color: #112233; border-top: 1\.33px solid #ff0000/);
    expect(result.html).toMatch(/color: #ffffff"><strong>Wide<\/strong>/);
    expect(result.html).toMatch(/<td rowspan="2"[^>]*border-top: 1\.33px solid #00ff00/);
  });

  it('still has all of it after someone edits the document live', async () => {
    const maya = (await findUserById('usr_maya'))!;
    const doc = await createDocument(maya, { title: 'Report', contentHtml: result.html, pageStyle: result.pageStyle });
    expect(doc.pageStyle).toEqual(result.pageStyle);
    const first = await syncDocument(maya, doc.id, { clientId: 1 });
    const ydoc = new Y.Doc();
    first.updates.forEach((update) => Y.applyUpdate(ydoc, base64ToBytes(update)));
    const before = Y.encodeStateVector(ydoc);
    ((ydoc.getXmlFragment('default').get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'My ');
    await syncDocument(maya, doc.id, {
      clientId: 1,
      since: first.seq,
      update: bytesToBase64(Y.encodeStateAsUpdate(ydoc, before)),
    });
    const saved = (await getDocumentForUser(doc.id, maya.id))!.contentHtml;
    expect(saved).toContain('My Report');
    ['text-indent: 24px', 'color: #c00000', 'data-float="right"', '<sup>2</sup>', 'rowspan="2"', '#112233', '2.1', 'start="3"', 'data-page-break'].forEach(
      (part) => expect(saved).toContain(part),
    );
  });

  it('falls back to a plain import when the file is unusual', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(parseImportFile('broken.docx', new TextEncoder().encode('not a zip'))).rejects.toMatchObject({ code: 'INVALID_DOCX' });
    error.mockRestore();
  });
});

describe('formatting safety', () => {
  it('only lets known, harmless styles through', () => {
    expect(cleanStyle('color: rgb(255, 0, 0); position: fixed; background-color: url(x); font-size: 12pt', TEXT_CSS)).toBe(
      'color: #ff0000; font-size: 12pt',
    );
    expect(sanitizeDocumentHtml('<p style="margin-top: 4px; background-image: url(//evil)">x</p>')).toBe(
      '<p style="margin-top: 4px">x</p>',
    );
    const sheet = pageStyleSheet({ width: 800, margin: [1, 1, 1, 1], body: 'color: #000000', headings: ['', '', ''] }, '.x');
    expect(sheet).not.toMatch(/[<]|url/);
  });
});

describe('leaving a shared document', () => {
  it('removes it from that person only', async () => {
    const maya = (await findUserById('usr_maya'))!;
    const arun = (await findUserById('usr_arun'))!;
    const doc = await createDocument(maya, { title: 'Leave me' });
    await shareDocument(maya, doc.id, { userId: arun.id, role: 'viewer' });
    await leaveDocument(arun, doc.id);
    await expect(getDocumentForUser(doc.id, arun.id)).resolves.toBeNull();
    await expect(getDocumentForUser(doc.id, maya.id)).resolves.not.toBeNull();
    await expect(leaveDocument(maya, doc.id)).rejects.toMatchObject({ status: 404 });
  });
});
