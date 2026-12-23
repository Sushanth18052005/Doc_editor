import { canDeleteAttachment, canDeleteDocument, canEdit, canManageSharing, canUploadAttachment, canView, isShareRole } from '@/lib/access';
import { ATTACHMENT_EXTENSIONS, LIMITS } from '@/lib/constants';
import { countWords, fileExtension, normalizeTitle } from '@/lib/format';
import { cleanFilename } from '@/lib/import';
import { cleanPageStyle, type PageStyle } from '@/lib/editor/css';
import { newId } from '@/lib/ids';
import { excerptFromPlainText, htmlToPlainText, sanitizeDocumentHtml } from '@/lib/sanitize';
import type {
  AccessLevel,
  Attachment,
  Collaborator,
  DocumentDetail,
  DocumentListResult,
  DocumentSummary,
  ShareRole,
  User,
} from '@/lib/types';

import { findUserById } from './auth';
import { dbAll, dbBatch, dbGet, dbRun } from './db';
import { AppError } from './errors';

interface DocCoreRow {
  id: string;
  title: string;
  content_html: string;
  page_style: string | null;
  plain_text: string;
  word_count: number;
  owner_id: string;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  owner_name: string;
  owner_email: string;
  owner_title: string;
  owner_color: string;
  updated_by_name: string | null;
  updated_by_color: string | null;
}

interface ShareRoleRow {
  role: ShareRole;
}

interface SummaryRow {
  id: string;
  title: string;
  excerpt: string;
  word_count: number;
  created_at: string;
  updated_at: string;
  doc_owner_id: string;
  owner_name: string;
  owner_email: string;
  owner_title: string;
  owner_color: string;
  share_role: ShareRole | null;
  updated_by_id: string | null;
  updated_by_name: string | null;
  updated_by_color: string | null;
  collaborator_count: number;
  attachment_count: number;
}

interface CollaboratorRow {
  user_id: string;
  name: string;
  email: string;
  title: string;
  color: string;
  role: ShareRole;
  share_id: string;
  shared_at: string;
}

interface AttachmentMetaRow {
  id: string;
  document_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  uploaded_by: string;
  uploader_name: string;
  uploader_color: string;
}

interface AttachmentDownloadRow {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  data: unknown;
  owner_id: string;
  share_role: ShareRole | null;
}

const PRESENCE_WINDOW_MS = 12_000;

const DOC_CORE_SELECT = `
  SELECT d.id, d.title, d.content_html, d.page_style, d.plain_text, d.word_count, d.owner_id, d.version,
         d.created_at, d.updated_at, d.updated_by,
         u.name AS owner_name, u.email AS owner_email, u.title AS owner_title, u.color AS owner_color,
         ub.name AS updated_by_name, ub.color AS updated_by_color
  FROM documents d
  JOIN users u ON u.id = d.owner_id
  LEFT JOIN users ub ON ub.id = d.updated_by
  WHERE d.id = ?
`;

function titleFromInput(raw: unknown, fallback = 'Untitled document'): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'Title must be text.', 'INVALID_TITLE');
  }
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return normalizeTitle(fallback);
  if (collapsed.length > LIMITS.titleMax) {
    throw new AppError(400, `Title must be ${LIMITS.titleMax} characters or fewer.`, 'TITLE_TOO_LONG');
  }
  return collapsed;
}

function validateContentHtml(raw: unknown): { html: string; plain: string; wordCount: number } {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'Document content must be HTML text.', 'INVALID_CONTENT');
  }
  if (Buffer.byteLength(raw, 'utf8') > LIMITS.contentMaxBytes) {
    throw new AppError(413, 'Document content is too large (limit is about 1 MB).', 'CONTENT_TOO_LARGE');
  }
  const html = sanitizeDocumentHtml(raw);
  if (Buffer.byteLength(html, 'utf8') > LIMITS.contentMaxBytes) {
    throw new AppError(413, 'Document content is too large (limit is about 1 MB).', 'CONTENT_TOO_LARGE');
  }
  const plain = htmlToPlainText(html);
  return { html, plain, wordCount: countWords(plain) };
}

async function getCoreForUser(
  docId: string,
  userId: string,
): Promise<{ row: DocCoreRow; access: AccessLevel } | null> {
  const [row, share] = await Promise.all([
    dbGet<DocCoreRow>(DOC_CORE_SELECT, [docId]),
    dbGet<ShareRoleRow>('SELECT role FROM document_shares WHERE document_id = ? AND user_id = ? LIMIT 1', [
      docId,
      userId,
    ]),
  ]);
  if (!row) return null;
  const access: AccessLevel = row.owner_id === userId ? 'owner' : (share?.role ?? 'none');
  if (!canView(access)) return null;
  return { row, access };
}

export function readPageStyle(json: string | null): PageStyle | null {
  return json ? cleanPageStyle(JSON.parse(json)) : null;
}

export async function getAccess(docId: string, userId: string): Promise<AccessLevel> {
  const row = await dbGet<{ owner_id: string; role: ShareRole | null }>(
    `SELECT d.owner_id, s.role FROM documents d
     LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = ? WHERE d.id = ?`,
    [userId, docId],
  );
  if (!row) return 'none';
  return row.owner_id === userId ? 'owner' : (row.role ?? 'none');
}

function ownerFromCore(row: DocCoreRow): User {
  return {
    id: row.owner_id,
    name: row.owner_name,
    email: row.owner_email,
    title: row.owner_title,
    color: row.owner_color,
  };
}

function metaFromAttachmentRow(row: AttachmentMetaRow): Attachment {
  return {
    id: row.id,
    documentId: row.document_id,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    createdAt: row.created_at,
    uploadedBy: {
      id: row.uploaded_by,
      name: row.uploader_name,
      color: row.uploader_color,
    },
  };
}

async function getCollaborators(docId: string, owner: User): Promise<Collaborator[]> {
  const rows = await dbAll<CollaboratorRow>(
    `SELECT u.id AS user_id, u.name, u.email, u.title, u.color, ds.role, ds.id AS share_id, ds.created_at AS shared_at
     FROM document_shares ds
     JOIN users u ON u.id = ds.user_id
     WHERE ds.document_id = ?
     ORDER BY ds.created_at ASC`,
    [docId],
  );
  const collaborators: Collaborator[] = [
    {
      userId: owner.id,
      name: owner.name,
      email: owner.email,
      title: owner.title,
      color: owner.color,
      role: 'owner',
      shareId: null,
      sharedAt: null,
    },
  ];
  for (const row of rows) {
    collaborators.push({
      userId: row.user_id,
      name: row.name,
      email: row.email,
      title: row.title,
      color: row.color,
      role: row.role,
      shareId: row.share_id,
      sharedAt: row.shared_at,
    });
  }
  return collaborators;
}

async function listAttachmentMeta(documentId: string): Promise<Attachment[]> {
  const rows = await dbAll<AttachmentMetaRow>(
    `SELECT a.id, a.document_id, a.filename, a.mime_type, a.size_bytes, a.created_at,
            a.uploaded_by, u.name AS uploader_name, u.color AS uploader_color
     FROM attachments a
     JOIN users u ON u.id = a.uploaded_by
     WHERE a.document_id = ?
     ORDER BY a.created_at DESC`,
    [documentId],
  );
  return rows.map(metaFromAttachmentRow);
}

async function buildDocumentDetail(
  row: DocCoreRow,
  access: AccessLevel,
): Promise<DocumentDetail> {
  const owner = ownerFromCore(row);
  const [collaborators, attachments] = await Promise.all([
    getCollaborators(row.id, owner),
    listAttachmentMeta(row.id),
  ]);
  return {
    id: row.id,
    title: row.title,
    contentHtml: row.content_html,
    pageStyle: readPageStyle(row.page_style),
    owner,
    access,
    version: Number(row.version),
    wordCount: Number(row.word_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy:
      row.updated_by && row.updated_by_name
        ? { id: row.updated_by, name: row.updated_by_name, color: row.updated_by_color ?? '#6D6A61' }
        : null,
    collaborators,
    attachments,
  };
}

function summaryFromRow(row: SummaryRow): DocumentSummary {
  const access: AccessLevel = row.share_role ?? 'owner';
  return {
    id: row.id,
    title: row.title,
    excerpt: excerptFromPlainText(row.excerpt ?? '', 180),
    owner: {
      id: row.doc_owner_id,
      name: row.owner_name,
      email: row.owner_email,
      title: row.owner_title,
      color: row.owner_color,
    },
    access,
    present: [],
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    updatedBy:
      row.updated_by_id && row.updated_by_name
        ? { id: row.updated_by_id, name: row.updated_by_name, color: row.updated_by_color ?? '#6D6A61' }
        : null,
    collaboratorCount: Number(row.collaborator_count ?? 0),
    attachmentCount: Number(row.attachment_count ?? 0),
    wordCount: Number(row.word_count ?? 0),
  };
}

export async function listDocumentsForUser(userId: string): Promise<DocumentListResult> {
  const rows = await dbAll<SummaryRow>(
    `SELECT d.id, d.title, substr(d.plain_text, 1, 400) AS excerpt, d.word_count,
            d.created_at, d.updated_at, d.owner_id AS doc_owner_id,
            u.name AS owner_name, u.email AS owner_email, u.title AS owner_title, u.color AS owner_color,
            ms.role AS share_role,
            d.updated_by AS updated_by_id, ub.name AS updated_by_name, ub.color AS updated_by_color,
            (SELECT COUNT(*) FROM document_shares s2 WHERE s2.document_id = d.id) AS collaborator_count,
            (SELECT COUNT(*) FROM attachments a WHERE a.document_id = d.id) AS attachment_count
     FROM documents d
     JOIN users u ON u.id = d.owner_id
     LEFT JOIN document_shares ms ON ms.document_id = d.id AND ms.user_id = ?
     LEFT JOIN users ub ON ub.id = d.updated_by
     WHERE d.owner_id = ? OR ms.user_id IS NOT NULL
     ORDER BY d.updated_at DESC`,
    [userId, userId],
  );

  const present = await dbAll<{ document_id: string; id: string; name: string; color: string }>(
    `SELECT DISTINCT p.document_id, u.id, u.name, u.color
     FROM presence p JOIN users u ON u.id = p.user_id
     WHERE p.seen_at > ? AND p.user_id <> ?`,
    [Date.now() - PRESENCE_WINDOW_MS, userId],
  );
  const presentIn = (docId: string) =>
    present
      .filter((person) => person.document_id === docId)
      .map(({ id, name, color }) => ({ id, name, color }));

  const owned: DocumentSummary[] = [];
  const shared: DocumentSummary[] = [];
  for (const row of rows) {
    if (row.doc_owner_id === userId) {
      owned.push({ ...summaryFromRow({ ...row, share_role: null }), present: presentIn(row.id) });
    } else {
      shared.push({ ...summaryFromRow(row), present: presentIn(row.id) });
    }
  }
  return { owned, shared };
}

export async function getDocumentForUser(docId: string, userId: string): Promise<DocumentDetail | null> {
  const found = await getCoreForUser(docId, userId);
  if (!found) return null;
  return buildDocumentDetail(found.row, found.access);
}

interface EmbeddedImage {
  id: string;
  filename: string;
  bytes: Uint8Array;
}

/** Imported Word files carry pictures inside the HTML. Move them out into attachments. */
function extractEmbeddedImages(raw: unknown): { html: string; images: EmbeddedImage[] } {
  const images: EmbeddedImage[] = [];
  if (typeof raw !== 'string') {
    throw new AppError(400, 'Document content must be HTML text.', 'INVALID_CONTENT');
  }
  const html = sanitizeDocumentHtml(raw, { allowEmbeddedImages: true }).replace(
    /src="data:image\/(png|jpe?g|gif|webp);base64,([^"]+)"/gi,
    (_match, type: string, data: string) => {
      const id = newId('att');
      const extension = type.toLowerCase().replace('jpeg', 'jpg');
      images.push({ id, filename: `picture-${images.length + 1}.${extension}`, bytes: Buffer.from(data, 'base64') });
      return `src="/api/attachments/${id}"`;
    },
  );
  return { html, images };
}

async function insertImages(user: User, docId: string, images: EmbeddedImage[]): Promise<void> {
  const now = new Date().toISOString();
  await dbBatch(
    images.map((image) => ({
      sql: `INSERT INTO attachments (id, document_id, uploaded_by, filename, mime_type, size_bytes, data, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        image.id,
        docId,
        user.id,
        image.filename,
        MIME_BY_EXTENSION[fileExtension(image.filename)],
        image.bytes.byteLength,
        image.bytes,
        now,
      ],
    })),
  );
}

/** Used when importing into a document that already exists. */
export async function prepareImport(
  user: User,
  docId: string,
  input: { html?: unknown; pageStyle?: unknown },
): Promise<string> {
  const access = await getAccess(docId, user.id);
  if (access === 'none') {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canEdit(access)) throw new AppError(403, 'You have view-only access to this document.', 'VIEW_ONLY');
  const { html, images } = extractEmbeddedImages(input.html);
  const content = validateContentHtml(html);
  await insertImages(user, docId, images);
  const pageStyle = cleanPageStyle(input.pageStyle);
  await dbRun('UPDATE documents SET page_style = ? WHERE id = ?', [pageStyle && JSON.stringify(pageStyle), docId]);
  return content.html;
}

export async function createDocument(
  user: User,
  input: { title?: unknown; contentHtml?: unknown; pageStyle?: unknown },
): Promise<DocumentDetail> {
  const title = titleFromInput(input.title ?? 'Untitled document', 'Untitled document');
  const id = newId('doc');
  const { html, images } = extractEmbeddedImages(input.contentHtml ?? '');
  const content = validateContentHtml(html);
  const pageStyle = cleanPageStyle(input.pageStyle);
  const now = new Date().toISOString();
  await dbRun(
    `INSERT INTO documents
      (id, title, content_html, plain_text, word_count, owner_id, version, created_at, updated_at, updated_by, page_style)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    [
      id, title, content.html, content.plain, content.wordCount, user.id, now, now, user.id,
      pageStyle && JSON.stringify(pageStyle),
    ],
  );
  await insertImages(user, id, images);
  const created = await getDocumentForUser(id, user.id);
  if (!created) {
    throw new AppError(500, 'The document was created but could not be loaded.', 'CREATE_FAILED');
  }
  return created;
}

/** Content is saved through live sync (see collab.ts); this only changes the title. */
export async function renameDocument(user: User, docId: string, rawTitle: unknown): Promise<string> {
  const access = await getAccess(docId, user.id);
  if (access === 'none') {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canEdit(access)) {
    throw new AppError(403, 'You have view-only access to this document.', 'VIEW_ONLY');
  }
  const title = titleFromInput(rawTitle);
  await dbRun('UPDATE documents SET title = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ?', [
    title,
    new Date().toISOString(),
    user.id,
    docId,
  ]);
  return title;
}

export async function deleteDocument(user: User, docId: string): Promise<void> {
  const found = await getCoreForUser(docId, user.id);
  if (!found) {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canDeleteDocument(found.access)) {
    throw new AppError(403, 'Only the document owner can delete it.', 'OWNER_ONLY');
  }
  await dbBatch([
    { sql: 'DELETE FROM attachments WHERE document_id = ?', args: [docId] },
    { sql: 'DELETE FROM document_shares WHERE document_id = ?', args: [docId] },
    { sql: 'DELETE FROM document_updates WHERE document_id = ?', args: [docId] },
    { sql: 'DELETE FROM document_versions WHERE document_id = ?', args: [docId] },
    { sql: 'DELETE FROM presence WHERE document_id = ?', args: [docId] },
    { sql: 'DELETE FROM documents WHERE id = ?', args: [docId] },
  ]);
}

export async function shareDocument(
  user: User,
  docId: string,
  input: { userId?: unknown; role?: unknown },
): Promise<DocumentDetail> {
  const found = await getCoreForUser(docId, user.id);
  if (!found) {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canManageSharing(found.access)) {
    throw new AppError(403, 'Only the document owner can change sharing.', 'OWNER_ONLY');
  }
  if (typeof input.userId !== 'string' || !input.userId) {
    throw new AppError(400, 'Choose a teammate to share with.', 'INVALID_USER');
  }
  if (!isShareRole(input.role)) {
    throw new AppError(400, 'Share role must be either editor or viewer.', 'INVALID_ROLE');
  }
  if (input.userId === user.id) {
    throw new AppError(400, 'You already own this document.', 'ALREADY_OWNER');
  }
  const target = await findUserById(input.userId);
  if (!target) {
    throw new AppError(404, 'That teammate does not exist.', 'USER_NOT_FOUND');
  }
  await dbRun(
    `INSERT INTO document_shares (id, document_id, user_id, role, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role`,
    [newId('shr'), docId, target.id, input.role, new Date().toISOString()],
  );
  const updated = await getDocumentForUser(docId, user.id);
  if (!updated) throw new AppError(500, 'Could not reload sharing settings.', 'SHARE_FAILED');
  return updated;
}

/** Lets someone take a document that was shared with them off their own list. */
export async function leaveDocument(user: User, docId: string): Promise<void> {
  const result = await dbRun('DELETE FROM document_shares WHERE document_id = ? AND user_id = ?', [docId, user.id]);
  if (result.rowsAffected === 0) {
    throw new AppError(404, 'This document is not shared with you.', 'SHARE_NOT_FOUND');
  }
}

export async function removeShare(user: User, docId: string, shareId: string): Promise<DocumentDetail> {
  const found = await getCoreForUser(docId, user.id);
  if (!found) {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canManageSharing(found.access)) {
    throw new AppError(403, 'Only the document owner can change sharing.', 'OWNER_ONLY');
  }
  const result = await dbRun('DELETE FROM document_shares WHERE id = ? AND document_id = ?', [shareId, docId]);
  if (result.rowsAffected === 0) {
    throw new AppError(404, 'That share no longer exists.', 'SHARE_NOT_FOUND');
  }
  const updated = await getDocumentForUser(docId, user.id);
  if (!updated) throw new AppError(500, 'Could not reload sharing settings.', 'SHARE_FAILED');
  return updated;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.csv': 'text/csv',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
};

export async function addAttachment(
  user: User,
  docId: string,
  file: { filename: string; mimeType: string; bytes: Uint8Array },
): Promise<Attachment> {
  const found = await getCoreForUser(docId, user.id);
  if (!found) {
    throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
  }
  if (!canUploadAttachment(found.access)) {
    throw new AppError(403, 'Viewers cannot upload files to this document.', 'VIEW_ONLY');
  }
  const filename = cleanFilename(file.filename);
  const ext = fileExtension(filename);
  if (!(ATTACHMENT_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new AppError(415, 'Unsupported attachment type. Use PDF, image, TXT, MD, DOCX, CSV, XLSX, or ZIP.', 'UNSUPPORTED_FILE');
  }
  if (file.bytes.byteLength === 0) {
    throw new AppError(422, 'That file is empty.', 'EMPTY_FILE');
  }
  if (file.bytes.byteLength > LIMITS.attachmentMaxBytes) {
    throw new AppError(413, 'File is larger than the 4 MB attachment limit.', 'FILE_TOO_LARGE');
  }
  const id = newId('att');
  // The type comes from the extension, never from the browser, because pictures are shown inline.
  const mimeType = MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
  await dbRun(
    `INSERT INTO attachments (id, document_id, uploaded_by, filename, mime_type, size_bytes, data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, docId, user.id, filename, mimeType, file.bytes.byteLength, file.bytes, new Date().toISOString()],
  );
  const meta = await dbGet<AttachmentMetaRow>(
    `SELECT a.id, a.document_id, a.filename, a.mime_type, a.size_bytes, a.created_at,
            a.uploaded_by, u.name AS uploader_name, u.color AS uploader_color
     FROM attachments a JOIN users u ON u.id = a.uploaded_by
     WHERE a.id = ?`,
    [id],
  );
  if (!meta) throw new AppError(500, 'The file was uploaded but could not be loaded.', 'UPLOAD_FAILED');
  return metaFromAttachmentRow(meta);
}

function toBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (value instanceof ArrayBuffer) return Buffer.from(new Uint8Array(value));
  if (Array.isArray(value)) return Buffer.from(value as number[]);
  if (typeof value === 'string') return Buffer.from(value, 'base64');
  return Buffer.alloc(0);
}

export async function getAttachmentDownload(
  user: User,
  attachmentId: string,
): Promise<{ filename: string; mimeType: string; bytes: Buffer } | null> {
  const row = await dbGet<AttachmentDownloadRow>(
    `SELECT a.id, a.filename, a.mime_type, a.size_bytes, a.data,
            d.owner_id AS owner_id, ms.role AS share_role
     FROM attachments a
     JOIN documents d ON d.id = a.document_id
     LEFT JOIN document_shares ms ON ms.document_id = a.document_id AND ms.user_id = ?
     WHERE a.id = ?
     LIMIT 1`,
    [user.id, attachmentId],
  );
  if (!row) return null;
  const access: AccessLevel = row.owner_id === user.id ? 'owner' : (row.share_role ?? 'none');
  if (!canView(access)) return null;
  return { filename: row.filename, mimeType: row.mime_type, bytes: toBuffer(row.data) };
}

export async function removeAttachment(user: User, attachmentId: string): Promise<void> {
  const row = await dbGet<{
    id: string;
    document_id: string;
    uploaded_by: string;
    owner_id: string;
    share_role: ShareRole | null;
  }>(
    `SELECT a.id, a.document_id, a.uploaded_by, d.owner_id AS owner_id, ms.role AS share_role
     FROM attachments a
     JOIN documents d ON d.id = a.document_id
     LEFT JOIN document_shares ms ON ms.document_id = a.document_id AND ms.user_id = ?
     WHERE a.id = ?`,
    [user.id, attachmentId],
  );
  if (!row) {
    throw new AppError(404, 'File not found or you no longer have access.', 'ATTACHMENT_NOT_FOUND');
  }
  const access: AccessLevel = row.owner_id === user.id ? 'owner' : (row.share_role ?? 'none');
  if (!canView(access)) {
    throw new AppError(404, 'File not found or you no longer have access.', 'ATTACHMENT_NOT_FOUND');
  }
  if (!canDeleteAttachment(access, user.id, row.uploaded_by)) {
    throw new AppError(403, 'Only the owner or the person who uploaded this file can remove it.', 'FORBIDDEN');
  }
  const usedInText = await dbGet(
    'SELECT 1 AS found FROM documents WHERE id = ? AND instr(content_html, ?) > 0',
    [row.document_id, `/api/attachments/${attachmentId}`],
  );
  if (usedInText) {
    throw new AppError(409, 'This picture is used in the document. Delete it from the text first.', 'FILE_IN_USE');
  }
  await dbRun('DELETE FROM attachments WHERE id = ?', [attachmentId]);
}
