// One-off: load the merged build in a real Chromium window, dump text and screenshots.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');

const OUT = 'C:/Users/Colorful/DoubaoWork/chats/2026-11-27/new-chat-2';
const PAGES = [
  ['http://127.0.0.1:27313/', 'home'],
  ['http://127.0.0.1:27313/shop', 'shop'],
  ['http://127.0.0.1:27313/client', 'client'],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1440,
    height: 950,
    webPreferences: { contextIsolation: true },
  });

  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 2) errors.push(msg.slice(0, 200));
  });

  for (const [url, name] of PAGES) {
    try {
      await win.loadURL(url);
      await new Promise((r) => setTimeout(r, 1500));
      const info = await win.webContents.executeJavaScript(`(() => ({
        title: document.title,
        text: document.body.innerText.replace(/\\n+/g, ' | ').slice(0, 420),
        dark: getComputedStyle(document.body).backgroundColor,
        links: [...document.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(Boolean).slice(0, 12),
      }))()`);
      console.log(`\n=== ${name} (${url}) ===`);
      console.log(JSON.stringify(info, null, 1));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(`${OUT}/shot-${name}.png`, img.toPNG());
    } catch (e) {
      console.log(`\n=== ${name} FAILED: ${e.message}`);
    }
  }

  console.log('\n=== console errors ===');
  console.log(errors.length ? errors.join('\n') : '(none)');
  app.quit();
});
