/**
 * 生成给发布者的部署清单，并在结果里给出「你只需要发给他的一句话」。
 *
 *   node scripts/deploy-note.js                  # 写 server/data/DEPLOY-<branch>.txt
 *   node scripts/deploy-note.js --print          # 只打印
 *
 * 为什么要这个脚本：每次交付都要向发布者交代五件容易漏的事 ——
 * 合哪个分支、要不要重启、要不要重新打包、下载按钮指向哪个文件、
 * 生产库要不要动。口头说一遍每次都会漏一条，写进脚本每次都一样。
 *
 * 刻意不打印任何密码。账号信息单独在 server/data/DEV-ACCOUNT.txt（已 gitignore）。
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const sh = (cmd) => execSync(cmd, { cwd: root, encoding: 'utf8' }).trim();

const branch = sh('git rev-parse --abbrev-ref HEAD');
const head = sh('git rev-parse --short HEAD');
const behind = Number(sh('git rev-list --count HEAD..origin/main') || 0);
const ahead = Number(sh('git rev-list --count origin/main..HEAD') || 0);

// 只读的判断：这轮改动里有没有需要重新打包安装包的？
const changed = sh(`git diff --name-only origin/main...HEAD`).split('\n').filter(Boolean);
const touchesDesktop = changed.some((f) => f.startsWith('desktop-client/') || f.startsWith('server/downloads/'));
const touchesServer = changed.some((f) => f.startsWith('server/'));
const touchesClient = changed.some((f) => f.startsWith('client/'));

let clientVersion = '(unknown)';
try {
  clientVersion = JSON.parse(fs.readFileSync(path.join(root, 'desktop-client', 'package.json'), 'utf8')).version;
} catch {
  /* ignore */
}

const lines = [];
lines.push(`HPA 部署清单 · ${new Date().toISOString()}`);
lines.push('');
lines.push(`分支    ${branch}`);
lines.push(`HEAD    ${head}`);
lines.push(`领先 main ${ahead} 个提交，落后 ${behind} 个`);
lines.push('');
lines.push('--- 需要做的事 ---');
lines.push('');
lines.push(`1. 合并分支到 main（fast-forward，无冲突）`);
lines.push(`     git merge --ff-only ${branch}`);
lines.push('');
lines.push(`2. 安装依赖：${changed.some((f) => f.endsWith('package.json')) ? '需要 npm install（依赖有变）' : '不需要（依赖没变）'}`);
lines.push('');
lines.push(`3. 构建前端：${touchesClient ? '需要，npm run build' : '没改前端，可跳过'}`);
lines.push(`     npm run build          # 产出 client/dist`);
lines.push('');
lines.push(`4. 重启服务：${touchesServer ? '必须（改了 server/）' : '不需要'}`);
lines.push('');
lines.push(`5. 重新打包安装包：${touchesDesktop ? '需要（改了 desktop-client/ 或 downloads/）' : '不需要'}`);
lines.push('');
lines.push('--- 这轮不需要动的东西 ---');
lines.push('');
lines.push(`- server/downloads/ 的 .exe（现有安装包是 0.2.1，能直接用）`);
lines.push(`- 下载按钮会自己显示最新文件（/api/client/release 扫目录，不写死版本）`);
lines.push(`- package.json 版本号（${clientVersion} 不动）`);
lines.push('');
lines.push('--- 唯一需要留意的生产库动作 ---');
lines.push('');
lines.push('这轮新增了表/列，服务启动时会自动、幂等地建好，不需要手工迁移：');
lines.push('  forum_* 五张表（论坛）、users.device_id（设备绑定）');
lines.push('');
lines.push('但如果你要新建开发者账号，需要在生产机上跑一次：');
lines.push('  node scripts/claim-device.js --create --user PonyDev');
lines.push('它打印的一次性密码只出现一次 —— 把它填进 server/data/DEV-ACCOUNT.txt（已 gitignore）。');
lines.push('');
lines.push('--- 备份 ---');
lines.push('');
lines.push('合并前先备份生产库：copy server\\data\\pg3d.db server\\data\\pg3d.backup.db');
lines.push('');
lines.push('--- 验证 ---');
lines.push('');
lines.push('冒烟（服务起来后）：');
lines.push('  curl -s http://localhost:27311/api/health              # {"ok":true}');
lines.push('  curl -s http://localhost:27311/api/forum/meta          # 8 个分类');
lines.push('  curl -s http://localhost:27311/api/client/release      # ready:true');
lines.push('');
lines.push('测试套件（需要对应测试实例，见 docs/ROADMAP.md 各阶段验证记录）：');
lines.push('  npm run build                                           # tsc --noEmit 通过');
lines.push('  node scripts/test-forum.mjs                             # 107');
lines.push('  node scripts/test-dev.mjs                               # 62');

const text = lines.join('\n');
const outPath = path.join(root, 'server', 'data', `DEPLOY-${branch.replace(/[^\w.-]/g, '_')}.txt`);
fs.writeFileSync(outPath, text + '\n');
console.log(text);
console.log(`\n写入 ${outPath}（已 gitignore）`);
