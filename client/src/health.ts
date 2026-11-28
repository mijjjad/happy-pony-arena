import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 服务器在线状态。
 *
 * 这个站点是装在桌面客户端里的，客户端加载的地址是远端。地址一死（隧道换域名、
 * 服务没起来），页面上的表现和"这个号没有比赛"长得一模一样——数据都是空的。
 * 这两件事必须能被区分开，否则每次断线都会被当成"软件坏了"或"我的记录没了"。
 *
 * 这里只做一件事：每 20 秒 ping 一次 /api/health，失败就在顶部挂一条横幅，
 * 恢复就自己收起来。不改任何业务数据、不重试提交、不碰本地采集。
 */

export type ServerState = 'unknown' | 'ok' | 'down';

const POLL_MS = 20_000;
// 断了就快点再看一眼：横幅 5 秒内出现，恢复也 5 秒内收起。
const RETRY_MS = 5_000;
const TIMEOUT_MS = 6_000;
// 一次失败可能只是隧道抖了一下。连续两次才挂横幅，免得把人吓一跳。
const FAILURES_BEFORE_BANNER = 2;

async function ping(signal: AbortSignal) {
  const response = await fetch('/api/health', { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`health ${response.status}`);
  const body = (await response.json()) as { ok?: boolean };
  if (!body?.ok) throw new Error('health not ok');
}

export function useServerHealth() {
  const [state, setState] = useState<ServerState>('unknown');
  const running = useRef(false);
  const failures = useRef(0);
  const alive = useRef(true);
  const timer = useRef<number | undefined>(undefined);

  const check = useCallback(async () => {
    if (running.current) return;
    running.current = true;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS);

    let delay = POLL_MS;
    try {
      await ping(controller.signal);
      failures.current = 0;
      if (alive.current) setState('ok');
    } catch {
      failures.current += 1;
      delay = RETRY_MS;
      if (alive.current && failures.current >= FAILURES_BEFORE_BANNER) setState('down');
    } finally {
      window.clearTimeout(timeout);
      running.current = false;
      if (alive.current) {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void check(), delay);
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void check();

    // 系统从断网恢复时立刻重试，不用等下一个 20 秒。
    const onOnline = () => {
      window.clearTimeout(timer.current);
      void check();
    };
    window.addEventListener('online', onOnline);

    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
      window.removeEventListener('online', onOnline);
    };
  }, [check]);

  return { state, checkNow: check };
}
