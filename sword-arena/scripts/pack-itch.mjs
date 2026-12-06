import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const htmlPath = path.join(distDir, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

// Inline CSS
html = html.replace(
  /<link[^>]+rel="stylesheet"[^>]+href="\.\/assets\/([^"]+)"[^>]*>/g,
  (_m, file) => {
    const css = fs.readFileSync(path.join(distDir, 'assets', file), 'utf8');
    return `<style>\n${css}\n</style>`;
  }
);

// Inline JS module
html = html.replace(
  /<script[^>]+src="\.\/assets\/([^"]+)"[^>]*><\/script>/g,
  (_m, file) => {
    const js = fs.readFileSync(path.join(distDir, 'assets', file), 'utf8');
    // Escape closing script tags safely
    const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
    return `<script type="module">\n${safeJs}\n</script>`;
  }
);

const outFile = path.join(distDir, 'iron-vow-standalone.html');
fs.writeFileSync(outFile, html, 'utf8');
const kb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`Built standalone single-file HTML for itch.io / EXE: ${outFile} (${kb} KB)`);
