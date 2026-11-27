import Database from 'better-sqlite3';
import path from 'node:path';

const source = path.resolve(process.argv[2] || 'server/data/pg3d.db');
const db = new Database(source, { readonly: true });

const hasColumn = (table, column) =>
  db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);

const seasonExtra = [
  hasColumn('seasons', 'ruleset') ? 'ruleset' : 'NULL AS ruleset',
  hasColumn('seasons', 'is_public') ? 'is_public' : 'NULL AS is_public'
].join(', ');
const matchPublicExpr = hasColumn('matches', 'is_public') ? 'is_public' : 'NULL';

console.log(
  JSON.stringify(
    {
      database: source,
      users: db
        .prepare("SELECT id,username,role,is_demo FROM users WHERE status='active' AND is_demo=0")
        .all(),
      demoUsers: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status='active' AND is_demo=1").get().n,
      seasons: db.prepare(`SELECT id,number,name,status,${seasonExtra} FROM seasons ORDER BY number`).all(),
      ratings: db.prepare('SELECT season_id, COUNT(*) AS n FROM ratings GROUP BY season_id').all(),
      matchModes: db
        .prepare(`SELECT mode, ${matchPublicExpr} AS is_public, COUNT(*) AS n FROM matches GROUP BY mode, ${matchPublicExpr}`)
        .all(),
      activeSeason: db
        .prepare("SELECT id,number,name,start_at,end_at FROM seasons WHERE status='active' ORDER BY number DESC LIMIT 1")
        .get()
    },
    null,
    2
  )
);
db.close();
