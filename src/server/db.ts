import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { createClient, type Client, type InStatement, type InValue, type Row } from '@libsql/client';

import { seedDatabase } from './seed';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content_html TEXT NOT NULL DEFAULT '',
    plain_text TEXT NOT NULL DEFAULT '',
    word_count INTEGER NOT NULL DEFAULT 0,
    owner_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS document_shares (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
    created_at TEXT NOT NULL,
    UNIQUE (document_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    uploaded_by TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    data BLOB NOT NULL,
    created_at TEXT NOT NULL
  )`,
  // Append-only log of Yjs updates. AUTOINCREMENT keeps sequence numbers rising after compaction.
  `CREATE TABLE IF NOT EXISTS document_updates (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id TEXT NOT NULL,
    data BLOB NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS document_versions (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    content_html TEXT NOT NULL,
    word_count INTEGER NOT NULL,
    saved_by TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS presence (
    document_id TEXT NOT NULL,
    client_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    cursor TEXT,
    seen_at INTEGER NOT NULL,
    edited_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (document_id, client_id)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_updates_document ON document_updates (document_id, seq)',
  'CREATE INDEX IF NOT EXISTS idx_versions_document ON document_versions (document_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents (owner_id)',
  'CREATE INDEX IF NOT EXISTS idx_shares_user ON document_shares (user_id)',
  'CREATE INDEX IF NOT EXISTS idx_shares_document ON document_shares (document_id)',
  'CREATE INDEX IF NOT EXISTS idx_attachments_document ON attachments (document_id)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)',
];

function resolveDatabaseConfig(): { url: string; authToken?: string } {
  const remoteUrl = process.env.TURSO_DATABASE_URL;
  if (remoteUrl) {
    return { url: remoteUrl, authToken: process.env.TURSO_AUTH_TOKEN };
  }
  const url = process.env.DATABASE_URL || 'file:data/ajaia.db';
  return { url, authToken: process.env.DATABASE_AUTH_TOKEN };
}

function ensureLocalDirectory(url: string): void {
  if (!url.startsWith('file:')) return;
  let raw = url.slice('file:'.length).split('?')[0];
  if (!raw || raw === ':memory:' || raw.startsWith(':memory:')) return;
  if (raw.startsWith('//')) {
    raw = raw.slice(2);
    if (/^\/[A-Za-z]:/.test(raw)) raw = raw.slice(1);
  }
  const dir = path.dirname(path.resolve(raw));
  mkdirSync(dir, { recursive: true });
}

let client: Client | null = null;
let readyPromise: Promise<Client> | null = null;

function getClient(): Client {
  if (!client) {
    const config = resolveDatabaseConfig();
    ensureLocalDirectory(config.url);
    client = createClient({ ...config, timeout: 5_000 });
  }
  return client;
}

async function initialize(): Promise<Client> {
  const db = getClient();
  for (const sql of SCHEMA_STATEMENTS) {
    await db.execute(sql);
  }
  const columns = await db.execute('PRAGMA table_info(documents)');
  const added = { content_seq: 'INTEGER NOT NULL DEFAULT 0', page_style: 'TEXT' };
  for (const [name, type] of Object.entries(added)) {
    if (columns.rows.some((row) => row.name === name)) continue;
    await db
      .execute(`ALTER TABLE documents ADD COLUMN ${name} ${type}`)
      .catch((error: unknown) => {
        // Two server instances can start at once; the second finds the column already added.
        if (!String(error).includes('duplicate column')) throw error;
      });
  }
  const countResult = await db.execute('SELECT COUNT(*) AS count FROM users');
  const count = Number(countResult.rows[0]?.count ?? 0);
  if (count === 0) {
    await seedDatabase(db);
  }
  return db;
}

export async function getDb(): Promise<Client> {
  if (!readyPromise) {
    readyPromise = initialize().catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

function rowToObject<T>(columns: string[], row: Row): T {
  const record: Record<string, unknown> = {};
  columns.forEach((column, index) => {
    record[column] = row[index];
  });
  return record as T;
}

export async function dbAll<T>(sql: string, args: InValue[] = []): Promise<T[]> {
  const db = await getDb();
  const result = await db.execute({ sql, args });
  return result.rows.map((row) => rowToObject<T>(result.columns, row));
}

export async function dbGet<T>(sql: string, args: InValue[] = []): Promise<T | null> {
  const rows = await dbAll<T>(sql, args);
  return rows[0] ?? null;
}

export async function dbRun(
  sql: string,
  args: InValue[] = [],
): Promise<{ rowsAffected: number; lastInsertRowid: bigint | undefined }> {
  const db = await getDb();
  const result = await db.execute({ sql, args });
  return { rowsAffected: result.rowsAffected, lastInsertRowid: result.lastInsertRowid };
}

export async function dbBatch(statements: InStatement[]): Promise<void> {
  if (statements.length === 0) return;
  const db = await getDb();
  await db.batch(statements, 'write');
}

export async function pingDatabase(): Promise<boolean> {
  try {
    await dbGet('SELECT 1 AS ok');
    return true;
  } catch {
    return false;
  }
}
