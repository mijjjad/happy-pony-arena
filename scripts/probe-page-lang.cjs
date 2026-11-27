/**
 * 检查指定页面在中文模式下是否还有整段英文残留。
 * 用法: electron.exe scripts/probe-page-lang.cjs /rules
 */
const { app, BrowserWindow } = require('electron');

const path = process.argv[process.argv.length - 2] || '/rules';
const lang = process.argv[process.argv.length - 1] || 'zh';
const TARGET = `http://127.0.0.1:27311${path}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1280, height: 1000 });
  try {
    await win.loadURL(TARGET);
    await wait(1200);
    await win.webContents.executeJavaScript(`localStorage.setItem('hpa_lang','${lang}')`);
    await win.reload();
    await wait(1300);

    const text = await win.webContents.executeJavaScript('document.body.innerText');
    console.log(`=== ${path} 中文模式全文 ===\n`);
    console.log(text);
    console.log('\n=== 统计 ===');
    console.log('字符数:', text.length);
    console.log('含中文:', /[\u4e00-\u9fff]/.test(text));
  } catch (e) {
    console.log('异常:', e.message);
  } finally {
    win.destroy();
    app.exit(0);
  }
});
