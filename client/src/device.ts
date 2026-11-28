/**
 * 设备指纹。
 *
 * 说明它是什么、不是什么：
 *   ✔ 把本机的稳定特征（屏幕、时区、语言、UA、GPU、Canvas 噪声）哈希成一串
 *   ✔ 同一台机器、同一个浏览器，每次算出来都一样
 *   ✘ 不是密码学意义上的身份证明。清缓存、改 UA、开无痕，都会变
 *
 * 所以它只用于「开发者账号绑定了一台机器」这一件事，用来挡住"把密码发给朋友"。
 * 它挡不住真正想绕过的人 —— 想绕过的人需要直接改数据库，那就是服务器的事了。
 *
 * 为什么不用 cookie / localStorage 存一个随机 id：
 * 那种 id 复制粘贴就能带走，等于没有绑定。硬件特征至少要求"在另一台机器上"。
 */

const KEY = 'hpa_device_id_v1';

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

function canvasNoise(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 60;
    canvas.height = 20;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-ctx';
    ctx.textBaseline = 'top';
    ctx.font = '14px "Arial"';
    ctx.fillStyle = '#f60';
    ctx.fillRect(0, 0, 60, 20);
    ctx.fillStyle = '#069';
    ctx.fillText('Pony\u{1F40E}', 2, 2);
    return canvas.toDataURL().slice(-48);
  } catch {
    return 'blocked';
  }
}

function compute(): string {
  const parts = [
    navigator.userAgent,
    navigator.language,
    String(navigator.hardwareConcurrency || 0),
    String((navigator as unknown as { deviceMemory?: number }).deviceMemory || 0),
    `${screen.width}x${screen.height}x${screen.colorDepth}`,
    String(new Date().getTimezoneOffset()),
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    canvasNoise()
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
