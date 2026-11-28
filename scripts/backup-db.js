import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

// 生产环境的库在 DB_PATH 指的地方，不在仓库里。没给参数时按这个顺序找。
const source = path.resolve(process.argv[2] || process.env.DB_PATH || 'server/data/pg3d.db');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.resolve(
  process.argv[3] || path.join(path.dirname(source), 'backups', `pg3d-${stamp}.db`)
);

fs.mkdirSync(path.dirname(destination), { recursive: true });

const db = new Database(source);
await db.backup(destination);
db.close();

console.log(`backup written: ${destination}`);
