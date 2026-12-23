import { beforeAll, describe, expect, it } from 'vitest';

import type { User } from '@/lib/types';
import { findUserById } from '@/server/auth';
import {
  addAttachment,
  createDocument,
  deleteDocument,
  getAttachmentDownload,
  getDocumentForUser,
  listDocumentsForUser,
  removeAttachment,
  removeShare,
  renameDocument,
  shareDocument,
} from '@/server/documents';

let maya: User;
let arun: User;
let sofia: User;
let jordan: User;

beforeAll(async () => {
  maya = (await findUserById('usr_maya'))!;
  arun = (await findUserById('usr_arun'))!;
  sofia = (await findUserById('usr_sofia'))!;
  jordan = (await findUserById('usr_jordan'))!;
  expect(maya && arun && sofia && jordan).toBeTruthy();
});

describe('seeded workspace and access visibility', () => {
  it('separates owned and shared documents from the signed-in user perspective', async () => {
    const mayaDocs = await listDocumentsForUser(maya.id);
    expect(mayaDocs.owned.map((doc) => doc.id)).toEqual(['doc_launch_brief', 'doc_product_sync']);
    expect(mayaDocs.shared.map((doc) => doc.id)).toEqual(['doc_onboarding', 'doc_sync_rfc']);
    expect(mayaDocs.shared.map((doc) => doc.access)).toEqual(['viewer', 'editor']);
    expect(mayaDocs.owned.every((doc) => doc.access === 'owner')).toBe(true);
    expect(mayaDocs.shared.find((doc) => doc.id === 'doc_onboarding')?.owner.name).toBe('Sofia Reyes');

    const jordanDocs = await listDocumentsForUser(jordan.id);
    expect(jordanDocs.owned.map((doc) => doc.id)).toEqual(['doc_vendor_checklist']);
    expect(jordanDocs.shared.map((doc) => doc.id)).toEqual(['doc_product_sync']);
    expect(jordanDocs.shared[0]?.access).toBe('editor');
  });

  it('returns full document details with collaborators and attachments', async () => {
    const detail = await getDocumentForUser('doc_launch_brief', maya.id);
    expect(detail?.access).toBe('owner');
    expect(detail?.wordCount).toBeGreaterThan(100);
    expect(detail?.collaborators.map((person) => [person.name, person.role])).toEqual([
      ['Maya Chen', 'owner'],
      ['Arun Patel', 'editor'],
      ['Sofia Reyes', 'viewer'],
    ]);
    expect(detail?.attachments[0]?.filename).toBe('design-partner-shortlist.txt');
    expect(detail?.contentHtml).toContain('<h2>Why this launch matters</h2>');
  });
});

describe('document creation and updates', () => {
  it('creates a sanitized document, normalizes titles, and validates limits', async () => {
    const doc = await createDocument(maya, {
      title: '  A   New   Doc  ',
      contentHtml:
        '<h2 onclick="evil()">Heading</h2><p>Body <script>alert(1)</script><strong>yes</strong></p><img src=x onerror=alert(2)>',
    });
    expect(doc.title).toBe('A New Doc');
    expect(doc.contentHtml).toBe('<h2>Heading</h2><p>Body <strong>yes</strong></p>');
    expect(doc.access).toBe('owner');
    expect(doc.version).toBe(1);
    expect(doc.wordCount).toBe(3);
    expect(doc.collaborators).toHaveLength(1);
    expect(doc.updatedBy?.id).toBe(maya.id);

    const untitled = await createDocument(maya, { title: '   ' });
    expect(untitled.title).toBe('Untitled document');
    expect(untitled.contentHtml).toBe('');

    await expect(createDocument(maya, { title: 'x'.repeat(161) })).rejects.toMatchObject({
      status: 400,
      code: 'TITLE_TOO_LONG',
    });
    await expect(
      createDocument(maya, { contentHtml: `<p>${'a'.repeat(1_100_000)}</p>` }),
    ).rejects.toMatchObject({ status: 413, code: 'CONTENT_TOO_LARGE' });
  });

  it('lets owners and editors rename, but not viewers or outsiders', async () => {
    const doc = await createDocument(maya, { title: 'Access test', contentHtml: '<p>v1</p>' });
    await shareDocument(maya, doc.id, { userId: sofia.id, role: 'viewer' });
    await expect(renameDocument(sofia, doc.id, 'Nope')).rejects.toMatchObject({ status: 403, code: 'VIEW_ONLY' });
    await expect(renameDocument(jordan, doc.id, 'Nope')).rejects.toMatchObject({ status: 404 });

    await shareDocument(maya, doc.id, { userId: sofia.id, role: 'editor' });
    await expect(renameDocument(sofia, doc.id, '  New   name ')).resolves.toBe('New name');
    const renamed = await getDocumentForUser(doc.id, maya.id);
    expect(renamed).toMatchObject({ title: 'New name', contentHtml: '<p>v1</p>' });
    expect(renamed?.updatedBy?.name).toBe('Sofia Reyes');
  });

  it('shows real characters in previews, not HTML codes', async () => {
    const doc = await createDocument(maya, { title: 'R&D', contentHtml: '<p>Kite &amp; Co. &lt;draft&gt;</p>' });
    const list = await listDocumentsForUser(maya.id);
    expect(list.owned.find((item) => item.id === doc.id)?.excerpt).toBe('Kite & Co. <draft>');
  });

  it('moves pictures from an imported file into attachments and protects them while in use', async () => {
    const doc = await createDocument(maya, {
      title: 'With picture',
      contentHtml: '<p>Look</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Chart">',
    });
    const [picture] = doc.attachments;
    expect(picture).toMatchObject({ filename: 'picture-1.png', mimeType: 'image/png' });
    expect(doc.contentHtml).toContain(`src="/api/attachments/${picture.id}"`);
    await expect(removeAttachment(maya, picture.id)).rejects.toMatchObject({ status: 409, code: 'FILE_IN_USE' });
  });
});

describe('sharing lifecycle', () => {
  it('shares, upgrades, removes, and server-checks owner-only management', async () => {
    let doc = await createDocument(maya, { title: 'Share me', contentHtml: '<p>Draft</p>' });
    expect(doc.collaborators).toHaveLength(1);

    doc = await shareDocument(maya, doc.id, { userId: jordan.id, role: 'viewer' });
    expect(doc.collaborators.map((person) => [person.name, person.role])).toEqual([
      ['Maya Chen', 'owner'],
      ['Jordan Lee', 'viewer'],
    ]);

    const jordanList = await listDocumentsForUser(jordan.id);
    expect(jordanList.shared.find((item) => item.id === doc.id)).toMatchObject({
      access: 'viewer',
      title: 'Share me',
    });

    await expect(shareDocument(jordan, doc.id, { userId: sofia.id, role: 'editor' })).rejects.toMatchObject({
      status: 403,
      code: 'OWNER_ONLY',
    });
    await expect(shareDocument(maya, doc.id, { userId: maya.id, role: 'editor' })).rejects.toMatchObject({
      status: 400,
      code: 'ALREADY_OWNER',
    });
    await expect(shareDocument(maya, doc.id, { userId: jordan.id, role: 'admin' })).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ROLE',
    });
    await expect(shareDocument(maya, doc.id, { userId: 'usr_missing', role: 'viewer' })).rejects.toMatchObject({
      status: 404,
      code: 'USER_NOT_FOUND',
    });

    doc = await shareDocument(maya, doc.id, { userId: jordan.id, role: 'editor' });
    expect(doc.collaborators).toHaveLength(2);
    expect(doc.collaborators[1]?.role).toBe('editor');

    const jordanView = await getDocumentForUser(doc.id, jordan.id);
    expect(jordanView?.access).toBe('editor');
    const shareId = doc.collaborators[1]!.shareId!;
    await expect(removeShare(jordan, doc.id, shareId)).rejects.toMatchObject({ status: 403, code: 'OWNER_ONLY' });
    const afterRemove = await removeShare(maya, doc.id, shareId);
    expect(afterRemove.collaborators).toHaveLength(1);
    await expect(getDocumentForUser(doc.id, jordan.id)).resolves.toBeNull();
  });
});

describe('attachments', () => {
  it('lets editors upload, lets anyone with access download, and scopes removal', async () => {
    let doc = await createDocument(maya, { title: 'Files', contentHtml: '<p>Docs</p>' });
    doc = await shareDocument(maya, doc.id, { userId: arun.id, role: 'editor' });
    doc = await shareDocument(maya, doc.id, { userId: jordan.id, role: 'viewer' });

    const bytes = new TextEncoder().encode('hello file');
    const attachment = await addAttachment(arun, doc.id, {
      filename: 'brief.txt',
      mimeType: 'text/plain',
      bytes,
    });
    expect(attachment.filename).toBe('brief.txt');
    expect(attachment.sizeBytes).toBe(bytes.byteLength);
    expect(attachment.uploadedBy.name).toBe('Arun Patel');

    const detail = await getDocumentForUser(doc.id, maya.id);
    expect(detail?.attachments.map((item) => item.id)).toEqual([attachment.id]);

    const ownerDownload = await getAttachmentDownload(maya, attachment.id);
    expect(ownerDownload?.filename).toBe('brief.txt');
    expect(ownerDownload?.bytes.toString('utf8')).toBe('hello file');

    const viewerDownload = await getAttachmentDownload(jordan, attachment.id);
    expect(viewerDownload?.bytes.toString('utf8')).toBe('hello file');

    const outsiderDownload = await getAttachmentDownload(sofia, attachment.id);
    expect(outsiderDownload).toBeNull();

    await expect(
      addAttachment(jordan, doc.id, { filename: 'viewer.txt', mimeType: 'text/plain', bytes }),
    ).rejects.toMatchObject({ status: 403, code: 'VIEW_ONLY' });
    await expect(
      addAttachment(arun, doc.id, { filename: 'malware.exe', mimeType: 'application/octet-stream', bytes }),
    ).rejects.toMatchObject({ status: 415, code: 'UNSUPPORTED_FILE' });
    await expect(
      addAttachment(arun, doc.id, {
        filename: 'too-big.pdf',
        mimeType: 'application/pdf',
        bytes: new Uint8Array(5 * 1024 * 1024 + 1),
      }),
    ).rejects.toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' });

    const ownerUpload = await addAttachment(maya, doc.id, {
      filename: 'owner.pdf',
      mimeType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.4 sample'),
    });
    await expect(removeAttachment(arun, ownerUpload.id)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(removeAttachment(jordan, attachment.id)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await removeAttachment(arun, attachment.id);
    await removeAttachment(maya, ownerUpload.id);
    const empty = await getDocumentForUser(doc.id, maya.id);
    expect(empty?.attachments).toHaveLength(0);
    await expect(getAttachmentDownload(maya, attachment.id)).resolves.toBeNull();
  });
});

describe('deletion', () => {
  it('allows only the owner to delete and removes access for everyone', async () => {
    let doc = await createDocument(maya, { title: 'Delete me' });
    doc = await shareDocument(maya, doc.id, { userId: arun.id, role: 'editor' });
    await addAttachment(maya, doc.id, {
      filename: 'note.txt',
      mimeType: 'text/plain',
      bytes: new TextEncoder().encode('bye'),
    });

    await expect(deleteDocument(arun, doc.id)).rejects.toMatchObject({ status: 403, code: 'OWNER_ONLY' });
    await deleteDocument(maya, doc.id);
    await expect(getDocumentForUser(doc.id, maya.id)).resolves.toBeNull();
    await expect(getDocumentForUser(doc.id, arun.id)).resolves.toBeNull();
    await expect(deleteDocument(maya, doc.id)).rejects.toMatchObject({ status: 404, code: 'DOCUMENT_NOT_FOUND' });
  });
});
