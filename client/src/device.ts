/**
 * 设备指纹。
 *
 * 说明它是什么、不是什么：
 *   ✔ 把本机的稳定特征（屏幕、时区、语言、核数、GPU、Canvas）哈希成一串
 *   ✔ 同一台机器，**浏览器里和桌面客户端里算出同一个码**
 *   ✘ 不是密码学意义上的身份证明。清缓存、改 UA、开无痕，都会变
 *
 * 所以它只用于「开发者账号绑定了一台机器」这一件事，用来挡住"把密码发给朋友"。
 * 它挡不住真正想绕过的人 —— 想绕过的人需要直接改数据库，那就是服务器的事了。
 *
 * 为什么不用 cookie / localStorage 存一个随机 id：
 * 那种 id 复制粘贴就能带走，等于没有绑定。硬件特征至少要求"在另一台机器上"。
 *
 * 为什么 UA 和 Canvas 绝不参与计算 —— 这一条是踩过坑才写下的：
 *
 * 这个码要回答的是「**哪台机器**」，不是「**哪个程序**」。
 *   - UA 里有 `Electron/45.5.0`，浏览器里没有 → 同一台机器被算成两台
 *   - Canvas 输出取决于渲染器和 GPU 驱动 → 换了 Chromium 版本就可能变
 * 两者都会让「浏览器里登录过一次」变成「打开软件 403」。
 * 0.4.0 就是这样把拥有者锁在门外的：他在浏览器里绑了设备，
 * 打开客户端登录，服务端说「这个账号绑在另一台设备上」。
 *
 * 取舍要说清楚：去掉这两个特征会让绑定**变弱** ——
 * 同型号、同时区、同语言、同分辨率的两台机器会撞码。
 * 但撞码的后果是「防不住别人」，保留的后果是「防住了自己」。
 * 后者更严重：一个把自己的主人挡在门外的锁，不是锁，是故障。
 * 真正的防线不在这里，在密码、审计和管理员复核。
 */

const KEY = 'hpa_device_id_v2';  // v2 去掉了 UA，旧值必须作废重算

function hashString(input: string): string {
  // FNV-1a 32 位，两轮不同偏移，拼成 16 位。不是加密，只是稳定的短标识。
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function compute(): string {
  const parts = [
    navigator.language,
    String(navigator.hardwareConcurrency || 0),
    String((navigator as unknown as { deviceMemory?: number }).deviceMemory || 0),
    `${screen.width}x${screen.height}x${screen.colorDepth}`,
    String(new Date().getTimezoneOffset()),
    Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  ];
  // 拼起来太长，先整体哈希一次再喂给第二轮，避免单轮碰撞。
  return `dev-${hashString(parts.join('|'))}${hashString(parts.join('~'))}`;
}

let cached: string | null = null;

export function deviceId(): string {
  if (cached) return cached;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && saved.startsWith('dev-')) {
      cached = saved;
      return cached;
    }
  } catch {
    /* 无痕模式：不缓存，每次现算，仍然稳定 */
  }
  const value = compute();
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* ignore */
  }
  cached = value;
  return cached;
}

// 方便在浏览器控制台里取设备码去做绑定。
(window as unknown as { __hpaDevice: () => string }).__hpaDevice = deviceId;
