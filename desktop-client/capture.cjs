const fs = require('node:fs');

async function main() {
  const port = process.argv[2] || '9222';
  const targetUrl = process.argv[3];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('No page target found.');

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let sequence = 0;
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const onMessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        socket.removeEventListener('message', onMessage);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      };
      socket.addEventListener('message', onMessage);
      socket.send(JSON.stringify({ id, method, params }));
    });

  await call('Page.enable');
  if (targetUrl) {
    await call('Page.navigate', { url: targetUrl });
    await new Promise((resolve) => setTimeout(resolve, 3500));
  }
  const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const output = process.argv[4] || 'client-preview.png';
  fs.writeFileSync(output, Buffer.from(result.data, 'base64'));
  socket.close();
  console.log(`Saved ${output}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
