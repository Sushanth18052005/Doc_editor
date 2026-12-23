import { getSchema } from '@tiptap/core';
import { generateJSON } from '@tiptap/html';
import { prosemirrorJSONToYDoc, yDocToProsemirrorJSON } from 'y-prosemirror';
import * as Y from 'yjs';

import { canEdit } from '@/lib/access';
import { base64ToBytes, bytesToBase64 } from '@/lib/base64';
import { LIMITS } from '@/lib/constants';
import { nodeToHtml } from '@/lib/editor/serialize';
import { documentExtensions } from '@/lib/editor/schema';
import { countWords } from '@/lib/format';
import { newId } from '@/lib/ids';
import { htmlToPlainText, sanitizeDocumentHtml } from '@/lib/sanitize';
import type { DocumentVersion, Peer, SyncResult, User } from '@/lib/types';

import { dbAll, dbBatch, dbGet, dbRun } from './db';
import { getAccess, readPageStyle } from './documents';
import { AppError } from './errors';

const FRAGMENT = 'default';
const MAX_UPDATE_BYTES = 3_000_000;
const COMPACT_AFTER_ROWS = 80;
const PRESENT_MS = 12_000;
const TYPING_MS = 4_000;
const VERSION_INTERVAL_MS = 10 * 60_000;
const MAX_VERSIONS = 40;

const extensions = documentExtensions();
const schema = getSchema(extensions);

interface UpdateRow {
  seq: number;
  data: ArrayBuffer | Uint8Array;
}

const toBytes = (data: ArrayBuffer | Uint8Array) => new Uint8Array(data);

function renderHtml(ydoc: Y.Doc): string {
  return sanitizeDocumentHtml(nodeToHtml(schema.nodeFromJSON(yDocToProsemirrorJSON(ydoc, FRAGMENT))));
}

function readUpdates(docId: string, since = 0): Promise<UpdateRow[]> {
  return dbAll<UpdateRow>('SELECT seq, data FROM document_updates WHERE document_id = ? AND seq > ? ORDER BY seq', [
    docId,
    since,
  ]);
}

function buildDoc(rows: UpdateRow[]): Y.Doc {
  const ydoc = new Y.Doc();
  ydoc.transact(() => rows.forEach((row) => Y.applyUpdate(ydoc, toBytes(row.data))));
  return ydoc;
}

/**
 * Converts stored HTML into the first Yjs update. Doing this once, on the server, matters: if two
 * browsers each converted it, merging their copies would duplicate the whole document.
 */
async function ensureSeeded(docId: string): Promise<void> {
  const existing = await dbGet('SELECT 1 AS found FROM document_updates WHERE document_id = ? LIMIT 1', [docId]);
  if (existing) return;
  const doc = await dbGet<{ content_html: string }>('SELECT content_html FROM documents WHERE id = ?', [docId]);
  if (!doc) return;
  const json = generateJSON(doc.content_html || '<p></p>', extensions);
  const seed = Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(schema, json, FRAGMENT));
  await dbRun(
    `INSERT INTO document_updates (document_id, data)
     SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM document_updates WHERE document_id = ?)`,
    [docId, seed, docId],
  );
}

async function compact(docId: string, rows: UpdateRow[], ydoc: Y.Doc): Promise<void> {
  const lastSeq = rows[rows.length - 1].seq;
  // The merged row gets a new, higher seq, so every client picks it up. Re-applying it is harmless.
  await dbBatch([
    {
      sql: 'INSERT INTO document_updates (document_id, data) VALUES (?, ?)',
      args: [docId, Y.encodeStateAsUpdate(ydoc)],
    },
    { sql: 'DELETE FROM document_updates WHERE document_id = ? AND seq <= ?', args: [docId, lastSeq] },
  ]);
}

async function appendUpdate(user: User, docId: string, update: Uint8Array): Promise<void> {
  if (update.byteLength > MAX_UPDATE_BYTES) {
    throw new AppError(413, 'That change is too large to save in one go.', 'CONTENT_TOO_LARGE');
  }
  let rows = await readUpdates(docId);
  let ydoc = buildDoc(rows);
  let html: string;
  try {
    Y.applyUpdate(ydoc, update);
    html = renderHtml(ydoc);
  } catch {
    throw new AppError(400, 'That change could not be read.', 'INVALID_UPDATE');
  }
  if (Buffer.byteLength(html, 'utf8') > LIMITS.contentMaxBytes) {
    throw new AppError(413, 'This document has reached its size limit of about 1 MB of text and formatting.', 'CONTENT_TOO_LARGE');
  }

  const before = await dbGet<{ content_html: string }>('SELECT content_html FROM documents WHERE id = ?', [docId]);
  const inserted = await dbRun('INSERT INTO document_updates (document_id, data) VALUES (?, ?)', [docId, update]);
  const seq = Number(inserted.lastInsertRowid);

  // Someone else may have saved between the read and the insert. Include their change in the HTML copy.
  const lastRead = rows.length > 0 ? rows[rows.length - 1].seq : 0;
  const raced = await dbGet('SELECT 1 AS found FROM document_updates WHERE document_id = ? AND seq > ? AND seq < ?', [
    docId,
    lastRead,
    seq,
  ]);
  if (raced) {
    rows = await readUpdates(docId);
    ydoc = buildDoc(rows);
    html = renderHtml(ydoc);
  } else {
    rows = [...rows, { seq, data: update }];
  }

  if (before && before.content_html !== html) {
    await saveVersion(docId, user.id, before.content_html, VERSION_INTERVAL_MS);
    const plain = htmlToPlainText(html);
    await dbRun(
      `UPDATE documents SET content_html = ?, plain_text = ?, word_count = ?, content_seq = ?,
              version = version + 1, updated_at = ?, updated_by = ?
       WHERE id = ? AND content_seq < ?`,
      [html, plain, countWords(plain), seq, new Date().toISOString(), user.id, docId, seq],
    );
  }
  if (rows.length > COMPACT_AFTER_ROWS) await compact(docId, rows, ydoc);
}

async function saveVersion(docId: string, userId: string, html: string, minGapMs: number): Promise<void> {
  if (!html) return;
  const latest = await dbGet<{ created_at: string; content_html: string }>(
    'SELECT created_at, content_html FROM document_versions WHERE document_id = ? ORDER BY created_at DESC LIMIT 1',
    [docId],
  );
  if (latest?.content_html === html) return;
  if (latest && Date.now() - Date.parse(latest.created_at) < minGapMs) return;
  await dbBatch([
    {
      sql: `INSERT INTO document_versions (id, document_id, content_html, word_count, saved_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [newId('ver'), docId, html, countWords(htmlToPlainText(html)), userId, new Date().toISOString()],
    },
    {
      sql: `DELETE FROM document_versions WHERE document_id = ? AND id NOT IN
            (SELECT id FROM document_versions WHERE document_id = ? ORDER BY created_at DESC LIMIT ?)`,
      args: [docId, docId, MAX_VERSIONS],
    },
  ]);
}

export interface SyncInput {
  since?: unknown;
  clientId?: unknown;
  update?: unknown;
  cursor?: unknown;
  leaving?: unknown;
}

function parseCursor(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const json = JSON.stringify(value);
  return json.length <= 1_000 ? json : null;
}

/** One round trip: save my changes, tell others where I am, and fetch what everyone else did. */
export async function syncDocument(user: User, docId: string, input: SyncInput): Promise<SyncResult> {
  const access = await getAccess(docId, user.id);
  if (access === 'none') {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  const { clientId } = input;
  if (typeof clientId !== 'number' || !Number.isSafeInteger(clientId) || clientId < 0) {
    throw new AppError(400, 'A client id is required.', 'INVALID_CLIENT');
  }
  const since = typeof input.since === 'number' && input.since >= 0 ? Math.floor(input.since) : 0;

  await ensureSeeded(docId);

  let edited = false;
  if (input.update !== undefined) {
    if (!canEdit(access)) throw new AppError(403, 'You have view-only access to this document.', 'VIEW_ONLY');
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(String(input.update));
    } catch {
      throw new AppError(400, 'That change could not be read.', 'INVALID_UPDATE');
    }
    await appendUpdate(user, docId, bytes);
    edited = true;
  }

  const now = Date.now();
  if (input.leaving === true) {
    await dbRun('DELETE FROM presence WHERE document_id = ? AND client_id = ? AND user_id = ?', [
      docId,
      clientId,
      user.id,
    ]);
  } else {
    // The WHERE clause stops one person from taking over another person's cursor.
    await dbRun(
      `INSERT INTO presence (document_id, client_id, user_id, cursor, seen_at, edited_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(document_id, client_id) DO UPDATE SET cursor = excluded.cursor, seen_at = excluded.seen_at,
         edited_at = MAX(edited_at, excluded.edited_at)
       WHERE user_id = excluded.user_id`,
      [docId, clientId, user.id, parseCursor(input.cursor), now, edited ? now : 0],
    );
  }

  const [rows, peerRows, doc] = await Promise.all([
    readUpdates(docId, since),
    dbAll<{ client_id: number; user_id: string; name: string; color: string; cursor: string | null; edited_at: number }>(
      `SELECT p.client_id, p.user_id, u.name, u.color, p.cursor, p.edited_at
       FROM presence p JOIN users u ON u.id = p.user_id
       WHERE p.document_id = ? AND p.client_id <> ? AND p.seen_at > ? ORDER BY p.client_id`,
      [docId, clientId, now - PRESENT_MS],
    ),
    dbGet<{ title: string; page_style: string | null; updated_at: string; updated_by_name: string | null }>(
      `SELECT d.title, d.page_style, d.updated_at, u.name AS updated_by_name
       FROM documents d LEFT JOIN users u ON u.id = d.updated_by WHERE d.id = ?`,
      [docId],
    ),
  ]);
  if (!doc) throw new AppError(404, 'This document was deleted.', 'DOCUMENT_NOT_FOUND');

  const peers: Peer[] = peerRows.map((row) => ({
    clientId: Number(row.client_id),
    userId: row.user_id,
    name: row.name,
    color: row.color,
    cursor: row.cursor ? (JSON.parse(row.cursor) as Record<string, unknown>) : null,
    typing: now - Number(row.edited_at) < TYPING_MS,
  }));

  return {
    seq: rows.length > 0 ? rows[rows.length - 1].seq : since,
    updates: rows.map((row) => bytesToBase64(toBytes(row.data))),
    peers,
    access,
    title: doc.title,
    pageStyle: readPageStyle(doc.page_style),
    updatedAt: doc.updated_at,
    updatedByName: doc.updated_by_name,
  };
}

export async function listVersions(user: User, docId: string): Promise<DocumentVersion[]> {
  await requireEditor(user, docId);
  const rows = await dbAll<{ id: string; word_count: number; created_at: string; name: string | null }>(
    `SELECT v.id, v.word_count, v.created_at, u.name FROM document_versions v
     LEFT JOIN users u ON u.id = v.saved_by WHERE v.document_id = ? ORDER BY v.created_at DESC`,
    [docId],
  );
  return rows.map((row) => ({
    id: row.id,
    wordCount: Number(row.word_count),
    createdAt: row.created_at,
    replacedBy: row.name,
  }));
}

export async function getVersionHtml(user: User, docId: string, versionId: string): Promise<string> {
  await requireEditor(user, docId);
  const row = await dbGet<{ content_html: string }>(
    'SELECT content_html FROM document_versions WHERE id = ? AND document_id = ?',
    [versionId, docId],
  );
  if (!row) throw new AppError(404, 'That version no longer exists.', 'VERSION_NOT_FOUND');
  return row.content_html;
}

/** Called before anything that replaces the whole document, so it can always be undone. */
export async function snapshotNow(user: User, docId: string): Promise<void> {
  await requireEditor(user, docId);
  const doc = await dbGet<{ content_html: string }>('SELECT content_html FROM documents WHERE id = ?', [docId]);
  if (doc) await saveVersion(docId, user.id, doc.content_html, 0);
}

async function requireEditor(user: User, docId: string): Promise<void> {
  const access = await getAccess(docId, user.id);
  if (access === 'none') {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canEdit(access)) throw new AppError(403, 'You have view-only access to this document.', 'VIEW_ONLY');
}
