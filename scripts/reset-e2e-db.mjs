import { existsSync, rmSync } from 'node:fs';

if (process.env.E2E_BASE_URL) {
  console.log('E2E_BASE_URL is set; leaving its database untouched.');
  process.exit(0);
}

for (const suffix of ['', '-wal', '-shm', '-journal', '-info']) {
  const file = `data/e2e.db${suffix}`;
  if (existsSync(file)) rmSync(file, { force: true });
}
console.log('Reset e2e database.');
