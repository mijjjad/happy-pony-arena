/**
 * 用 Electron 真开页面验证语言切换。
 * 不弹出窗口（show:false），读 DOM 文本判断默认语言与切换结果。
 *   node_modules\electron\dist\electron.exe scripts\probe-lang.cjs
 */
const { app, BrowserWindow } = require('electron');

const TARGET = 'http://127.0.0.1:27311/arena';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { contextIsolation: true } });
  let failed = false;
  try {
    await win.loadURL(TARGET);
    await wait(1200);

    const read = () => win.webContents.executeJavaScript('document.body.innerText.replace(/\\s+/g," ").slice(0,420)');

    const fresh = await win.webContents.executeJavaScript("localStorage.getItem('hpa_lang')");
    console.log('初始 localStorage hpa_lang =', JSON.stringify(fresh));

    const before = await read();
    console.log('\n--- 默认渲染 ---\n' + before);
    const hasCJK = /[\u4e00-\u9fff]/.test(before);
    console.log('\n默认是否含中文：', hasCJK ? '是（异常）' : '否（正确，默认英文）');
    if (hasCJK) failed = true;

    const clicked = await win.webContents.executeJavaScript(
      "(()=>{const b=document.querySelector('.lang-toggle'); if(!b) return 'no-button'; b.click(); return b.textContent;})()"
    );
    console.log('\n切换按钮点击结果 =', JSON.stringify(clicked));
    if (clicked === 'no-button') failed = true;
    await wait(600);

    const after = await read();
    console.log('\n--- 切换后渲染 ---\n' + after);
    const nowCJK = /[\u4e00-\u9fff]/.test(after);
    console.log('\n切换后是否含中文：', nowCJK ? '是（正确）' : '否（异常）');
    if (!nowCJK) failed = true;

    const stored = await win.webContents.executeJavaScript("localStorage.getItem('hpa_lang')");
    console.log('切换后 localStorage hpa_lang =', JSON.stringify(stored));

    // 刷新后应保持中文
    await win.reload();
    await wait(1200);
    const persisted = await read();
    const persistCJK = /[\u4e00-\u9fff]/.test(persisted);
    console.log('\n刷新后是否保持中文：', persistCJK ? '是（正确）' : '否（异常）');
    if (!persistCJK) failed = true;

    // 切回英文
    await win.webContents.executeJavaScript("document.querySelector('.lang-toggle').click()");
    await wait(600);
    const back = await read();
    console.log('\n切回后是否含中文：', /[\u4e00-\u9fff]/.test(back) ? '是（异常）' : '否（正确）');
    if (/[\u4e00-\u9fff]/.test(back)) failed = true;

    console.log('\n结论：', failed ? '存在失败项' : '全部通过');
  } catch (e) {
    console.log('执行异常：', e.message);
    failed = true;
  } finally {
    win.destroy();
    app.exit(failed ? 1 : 0);
  }
});
