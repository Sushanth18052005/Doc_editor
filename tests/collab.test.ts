import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import { base64ToBytes, bytesToBase64 } from '@/lib/base64';
import type { SyncResult, User } from '@/lib/types';
import { findUserById } from '@/server/auth';
import { getVersionHtml, listVersions, snapshotNow, syncDocument } from '@/server/collab';
import { createDocument, getDocumentForUser, listDocumentsForUser, shareDocument } from '@/server/documents';

let maya: User;
let arun: User;
let sofia: User;

beforeAll(async () => {
  maya = (await findUserById('usr_maya'))!;
  arun = (await findUserById('usr_arun'))!;
  sofia = (await findUserById('usr_sofia'))!;
});

/** A minimal stand-in for the browser's live connection. */
class Client {
  doc = new Y.Doc();
  seq = 0;
  constructor(
    private user: User,
    private docId: string,
  ) {}

  async sync(edit?: (firstText: Y.XmlText) => void, extra = {}): Promise<SyncResult> {
    const before = Y.encodeStateVector(this.doc);
    if (edit) edit((this.doc.getXmlFragment('default').get(0) as Y.XmlElement).get(0) as Y.XmlText);
    const result = await syncDocument(this.user, this.docId, {
      clientId: this.doc.clientID,
      since: this.seq,
      ...(edit ? { update: bytesToBase64(Y.encodeStateAsUpdate(this.doc, before)) } : {}),
      ...extra,
    });
    result.updates.forEach((update) => Y.applyUpdate(this.doc, base64ToBytes(update)));
    this.seq = result.seq;
    return result;
  }

  get text() {
    return this.doc.getXmlFragment('default').toString();
  }
}

async function sharedDoc() {
  const doc = await createDocument(maya, { title: 'Live', contentHtml: '<p>base</p>' });
  await shareDocument(maya, doc.id, { userId: arun.id, role: 'editor' });
  await shareDocument(maya, doc.id, { userId: sofia.id, role: 'viewer' });
  return doc.id;
}

describe('live editing', () => {
  it('merges edits made at the same moment and keeps both', async () => {
    const id = await sharedDoc();
    const a = new Client(maya, id);
    const b = new Client(arun, id);
    await Promise.all([a.sync(), b.sync()]);
    // Both opened an unconverted document at once; the text must not be duplicated.
    expect(a.text).toBe('<paragraph>base</paragraph>');
    expect(b.text).toBe(a.text);

    await Promise.all([a.sync((text) => text.insert(0, 'maya ')), b.sync((text) => text.insert(text.length, ' arun'))]);
    await Promise.all([a.sync(), b.sync()]);
    expect(a.text).toBe('<paragraph>maya base arun</paragraph>');
    expect(b.text).toBe(a.text);
    expect((await getDocumentForUser(id, maya.id))?.contentHtml).toBe('<p>maya base arun</p>');
  });

  it('keeps every edit when the update log is compacted', async () => {
    const id = await sharedDoc();
    const writer = new Client(maya, id);
    const slow = new Client(arun, id);
    await writer.sync();
    await slow.sync();
    for (let i = 0; i < 100; i += 1) await writer.sync((text) => text.insert(text.length, '.'));
    await slow.sync();
    expect(slow.text).toBe(`<paragraph>base${'.'.repeat(100)}</paragraph>`);
    const fresh = new Client(maya, id);
    expect((await fresh.sync()).updates.length).toBeLessThan(80);
    expect(fresh.text).toBe(slow.text);
  });

  it('blocks viewers and outsiders from writing, and rejects damaged data', async () => {
    const id = await sharedDoc();
    const viewer = new Client(sofia, id);
    await viewer.sync();
    await expect(viewer.sync((text) => text.insert(0, 'no '))).rejects.toMatchObject({ status: 403 });
    const jordan = (await findUserById('usr_jordan'))!;
    await expect(new Client(jordan, id).sync()).rejects.toMatchObject({ status: 404 });
    await expect(syncDocument(maya, id, { clientId: 1, update: 'AAECAwQ=' })).rejects.toMatchObject({ status: 400 });
    expect((await getDocumentForUser(id, maya.id))?.contentHtml).toBe('<p>base</p>');
  });

  it('removes unsafe links and pictures from the saved copy', async () => {
    const id = await sharedDoc();
    const client = new Client(arun, id);
    await client.sync();
    await client.sync((text) => {
      text.insert(0, 'click', { link: { href: 'javascript:alert(1)' } });
      const image = new Y.XmlElement('image');
      image.setAttribute('src', 'javascript:alert(1)');
      client.doc.getXmlFragment('default').push([image]);
    });
    const html = (await getDocumentForUser(id, maya.id))!.contentHtml;
    expect(html).toContain('click');
    expect(html).not.toMatch(/javascript|<img|<a /);
  });

  it('shows who is present, using the signed-in identity', async () => {
    const id = await sharedDoc();
    const a = new Client(maya, id);
    const b = new Client(arun, id);
    await b.sync(undefined, { cursor: { anchor: 1 }, name: 'Somebody else' });
    expect((await a.sync()).peers).toMatchObject([{ name: 'Arun Patel', cursor: { anchor: 1 }, typing: false }]);
    await b.sync((text) => text.insert(0, 'x'));
    expect((await a.sync()).peers[0].typing).toBe(true);
    const listed = (await listDocumentsForUser(maya.id)).owned.find((doc) => doc.id === id);
    expect(listed?.present.map((person) => person.name)).toEqual(['Arun Patel']);

    // Maya cannot take over Arun's cursor by reusing his client id.
    await syncDocument(maya, id, { clientId: b.doc.clientID, cursor: { anchor: 9 } });
    expect((await a.sync()).peers[0].name).toBe('Arun Patel');

    await b.sync(undefined, { leaving: true });
    expect((await a.sync()).peers).toEqual([]);
  });

  it('keeps earlier versions that editors can open', async () => {
    const id = await sharedDoc();
    const client = new Client(maya, id);
    await client.sync();
    await client.sync((text) => text.insert(0, 'changed '));
    await snapshotNow(maya, id);
    const versions = await listVersions(arun, id);
    expect(versions).toHaveLength(2);
    expect(await getVersionHtml(arun, id, versions[1].id)).toBe('<p>base</p>');
    await expect(listVersions(sofia, id)).rejects.toMatchObject({ status: 403 });
  });
});
