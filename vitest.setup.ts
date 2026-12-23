import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll } from 'vitest';

// Every test file gets its own throwaway database, never the one in .env.
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
const directory = mkdtempSync(path.join(tmpdir(), 'ajaia-docs-'));
process.env.DATABASE_URL = `file:${path.join(directory, 'test.db').replaceAll('\\', '/')}`;

afterAll(() => {
  // Windows can keep the file locked until the process ends; the temp folder is cleaned up later.
  try {
    rmSync(directory, { recursive: true, force: true });
  } catch {}
});
