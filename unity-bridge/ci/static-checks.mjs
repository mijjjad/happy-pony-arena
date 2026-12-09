#!/usr/bin/env node
// unity-bridge/ci/static-checks.mjs
//
// 不需要 Unity、不需要打包、不需要你的电脑：纯文本静态检查。
// 在 GitHub Actions 里 30 秒跑完，任何一个 Pull Request 有毛病都当场红。
//
// 用法（工程根目录）：
//   node .github/unity-bridge/static-checks.mjs
//   node .github/unity-bridge/static-checks.mjs --json out.json --fail-on warn
//
// 检查项：
//   1. class 名与文件名不一致（Unity 挂不上脚本的头号元凶）
//   2. 资源文件缺少 .meta / .meta 缺少对应的资源
//   3. GUID 重复
//   4. .unity / .prefab / .asset / .mat 里引用了工程中不存在的 GUID
//   5. prefab/scene 里出现 "m_Script: {fileID: 0}" 或 guid: 0（丢脚本）
//   6. .cs 里写了 #if UNITY_EDITOR 之外的 UnityEditor 引用（打包会失败）
//   7. 同名 .cs 出现在两个不同目录（Unity 的 assembly 会撞名字）
//
// 只读文件，不写工程。

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt = null) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const jsonOut = opt('--json');
const failOn = opt('--fail-on', 'error'); // 'error' | 'warn' | 'never'
const ROOT = opt('--root', process.cwd());
const ASSETS = path.join(ROOT, 'Assets');

const findings = [];
const add = (severity, code, message) => findings.push({ severity, code, message });
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');

function walk(dir, filter, out = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['Library', 'Temp', 'obj', 'Logs', 'UserSettings', 'Build', 'Builds', 'node_modules'].includes(e.name)) continue;
      if (e.name.startsWith('.')) continue;
      walk(full, filter, out);
    } else if (filter(e.name)) out.push(full);
  }
  return out;
}

const csFiles = walk(ASSETS, (n) => n.endsWith('.cs'));
const metaFiles = walk(ASSETS, (n) => n.endsWith('.meta'));
const serialized = walk(ASSETS, (n) => /\.(unity|prefab|asset|mat|controller|anim|overrideController)$/i.test(n));

if (!fs.existsSync(ASSETS)) {
  console.error(`[static] 找不到 ${ASSETS}。请在 Unity 工程根目录运行，或用 --root 指定。`);
  process.exit(1);
}

// ---------------------------------------------------------------- 1. class/name mismatch
const typeDecl = /(?:^|\n)\s*(?:\[[^\]]*\]\s*)*(?:public\s+|internal\s+|private\s+)?(?:sealed\s+|abstract\s+|partial\s+|static\s+)*(class|struct|interface|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/g;
const classIndex = new Map(); // typename -> [files]

for (const f of csFiles) {
  const base = path.basename(f, '.cs');
  const text = fs.readFileSync(f, 'utf8');
  const names = [];
  let m;
  while ((m = typeDecl.exec(text))) names.push(m[2]);
  for (const n of names) {
    if (!classIndex.has(n)) classIndex.set(n, []);
    classIndex.get(n).push(f);
  }

  // MonoBehaviour / ScriptableObject / EditorWindow 必须是同名文件才挂得上
  const isBehaviour = /:\s*(MonoBehaviour|ScriptableObject|StateMachineBehaviour|EditorWindow|Editor|PropertyDrawer|ScriptedImporter)\b/.test(text);
  if (isBehaviour && !names.includes(base)) {
    add('error', 'script-name-mismatch',
      `${rel(f)}: 文件名 ${base}.cs 与类型名不符（发现 ${names.slice(0, 3).join(', ') || '无'}）。Unity 无法把这个脚本挂到对象上。`);
  }

  // 6. UnityEditor outside #if UNITY_EDITOR in runtime folders
  if (!rel(f).includes('/Editor/') && /using\s+UnityEditor\s*;/.test(text) && !text.includes('UNITY_EDITOR')) {
    add('error', 'editor-using-in-runtime',
      `${rel(f)}: 运行时脚本里 using UnityEditor 且没有 #if UNITY_EDITOR，打包会失败。`);
  }
}

// 7. duplicate type names across assemblies
for (const [name, files] of classIndex) {
  if (files.length > 1) {
    const dirs = [...new Set(files.map((f) => path.dirname(f)))];
    if (dirs.length > 1) {
      add('warn', 'duplicate-type-name',
        `类型 ${name} 在多个目录下重复定义：${files.map(rel).join(' | ')}`);
    }
  }
}

// ---------------------------------------------------------------- 2. .meta pairing
const metaFor = new Set();
for (const m of metaFiles) {
  const asset = m.slice(0, -5);
  metaFor.add(asset.replace(/\\/g, '/'));
  if (!fs.existsSync(asset)) {
    add('warn', 'orphan-meta', `${rel(m)}: 对应的资源不存在（.meta 是孤儿，Unity 会一直重建/报警）。`);
  }
}
const ignoredAsset = (p) => p.endsWith('.meta') || /[/\\]\./.test(p);
for (const a of [...csFiles, ...serialized]) {
  const key = a.replace(/\\/g, '/');
  if (!metaFor.has(key)) {
    add('error', 'missing-meta', `${rel(a)}: 缺少 .meta。新拉下来的工程会重新分配 GUID，引用全断。`);
  }
}

// ---------------------------------------------------------------- 3. duplicate GUIDs
const guidMap = new Map();
for (const m of metaFiles) {
  const head = fs.readFileSync(m, 'utf8').slice(0, 400);
  const g = /^guid:\s*([0-9a-fA-F]+)/m.exec(head);
  if (!g) continue;
  const id = g[1];
  if (!guidMap.has(id)) guidMap.set(id, []);
  guidMap.get(id).push(m);
}
for (const [id, list] of guidMap) {
  if (list.length > 1) add('error', 'duplicate-guid', `GUID ${id} 重复：${list.map(rel).join(' | ')}`);
}

// ---------------------------------------------------------------- 4/5. dangling GUID refs + missing scripts
const known = new Set(guidMap.keys());
for (const f of serialized) {
  const text = fs.readFileSync(f, 'utf8');
  const refs = new Set([...text.matchAll(/guid:\s*([0-9a-fA-F]{32})/g)].map((m) => m[1]));
  so: for (const g of refs) {
    if (!known.has(g)) {
      // 内置资源（unity default resources 等）的 guid 是 0000000000000000f000000000000000 之类的，跳过全 0 前缀
      if (/^0{16}/.test(g)) continue so;
      add('error', 'dangling-guid', `${rel(f)}: 引用了工程里不存在的 GUID ${g}（资源被删或 .meta 没提交）。`);
    }
  }
  if (/m_Script:\s*\{fileID:\s*0\}/.test(text)) {
    add('error', 'missing-script-ref', `${rel(f)}: 有 m_Script fileID: 0 —— 脚本槽已丢（Missing Script）。`);
  }
}

// ---------------------------------------------------------------- report
const counts = findings.reduce((a, f) => ((a[f.severity] = (a[f.severity] || 0) + 1), a), {});
const summary = `[static] error=${counts.error || 0} warn=${counts.warn || 0}`;

const byCode = {};
for (const f of findings) byCode[f.code] = (byCode[f.code] || 0) + 1;
console.log(summary);
for (const [code, n] of Object.entries(byCode).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${code}: ${n}`);
}
for (const f of findings.slice(0, 300)) {
  console.log(`${f.severity === 'error' ? 'x' : '!'} [${f.code}] ${f.message}`);
}
if (findings.length > 300) console.log(`... 还有 ${findings.length - 300} 条未打印`);

if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify({
    ranAt: new Date().toISOString(),
    root: ROOT,
    counts,
    checked: { cs: csFiles.length, meta: metaFiles.length, serialized: serialized.length },
    findings,
  }, null, 2));
  console.log(`[static] json -> ${jsonOut}`);
}

const errors = counts.error || 0;
const warns = counts.warn || 0;
if (failOn === 'never') process.exit(0);
if (failOn === 'error' && errors > 0) process.exit(1);
if (failOn === 'warn' && errors + warns > 0) process.exit(1);
process.exit(0);
