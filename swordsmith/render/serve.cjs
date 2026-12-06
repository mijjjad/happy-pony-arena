/* 本地静态服务器（仅用于本机预览/截图，不参与交付） */
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8',
  '.glsl': 'text/plain',
};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  /* 根路径必须「重定向」而不是直接返回 index.html：
     页面里的 main.js / vendor/ 都是相对路径，从 / 打开会去请求 /main.js（404），
     结果就是一个空壳子 —— canvas 停在 300x150，一件武器都不加载。 */
  if (p === '/') {
    res.writeHead(302, { Location: '/preview/' + (req.url.includes('?') ? req.url.slice(1) : '') });
    return res.end();
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found: ' + p); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
});
const port = Number(process.env.PORT || 4173);
server.listen(port, '0.0.0.0', () => console.log('serving ' + root + ' on http://0.0.0.0:' + port));
