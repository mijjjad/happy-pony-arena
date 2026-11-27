/**
 * 桌面客户端桥接。
 *
 * 玩家不需要额外下载任何东西：读注册表的模块就在平台软件本体里。
 * 浏览器打开时这个桥不存在，页面据此降级为「请用桌面客户端」。
 */

export type LocalMatch = {
  ts: number;
  modeId: number | null;
  result: number;
  c: number | null;
  rawP: number | null;
  score: number;
  kills: number;
  deaths: number | null;
  team: number | null;
  rows: number;
  teams: number[];
};

export type LocalTournament = {
  key: string;
  type: string | null;
  season: number | null;
  po: number | null;
  maxPo: number | null;
  pl: number | null;
  lg: number | null;
  pt: number | null;
  cfa: number | null;
};

export type LocalReadResult =
  | {
      ok: true;
      reader: number;
      capturedAt: number;
      uid: string;
      playerName: string | null;
      gameVersion: string | null;
      historyKey: string | null;
      matches: LocalMatch[];
      tournaments: LocalTournament[];
    }
  | { ok: false; error: string };

type Bridge = {
  readLocalResults?: (limit?: number) => Promise<LocalReadResult>;
  localReaderAvailable?: () => Promise<{ available: boolean; platform: string }>;
  openExternal?: (url: string) => Promise<{ ok: boolean }>;
  version?: () => Promise<string>;
};

function bridge(): Bridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { happyPonyDesktop?: Bridge }).happyPonyDesktop ?? null;
}

export function isDesktop(): boolean {
  return Boolean(bridge()?.readLocalResults);
}

export async function readLocalResults(): Promise<LocalReadResult> {
  const b = bridge();
  if (!b?.readLocalResults) {
    return { ok: false, error: 'This is the browser version, which cannot read local results. Open the desktop client.' };
  }
  try {
    return await b.readLocalResults();
  } catch (error) {
    return { ok: false, error: (error as Error).message || 'Could not read local results.' };
  }
}