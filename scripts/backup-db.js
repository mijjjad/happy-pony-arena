import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const source = path.resolve(process.argv[2] || 'server/data/pg3d.db');
const destination = path.resolve(
  process.argv[3] || `server/data/backups/pre-3v3-${new Date().toISOString().replace(/[:.]/g, '-')}.db`
);

fs.mkdirSync(path.dirname(destination), { recursive: true });

const db = new Database(source);
await db.backup(destination);
db.close();

console.log(`backup written: ${destination}`);
