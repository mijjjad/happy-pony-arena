import { useEffect, useState } from 'react';
import { api } from '../api';

/**
 * 装饰品（Pony Shop 的东西）在页面上的呈现。
 *
 * 服务端只给"佩戴了哪几件"，样式在这里落地。所有效果都是纯视觉：
 * 边框、标题、背景、名字光晕。任何一项都不能传达"更强"，
 * 否则就违反"只卖装饰不卖战力"的规则。
 */

export type CosmeticItem = {
  key: string;
  kind: 'avatar_frame' | 'title' | 'background' | 'glow';
  name: string;
  rarity: string;
  preview: string | null;
};

export type WornCosmetics = {
  avatar_frame: CosmeticItem | null;
  title: CosmeticItem | null;
  background: CosmeticItem | null;
  glow: CosmeticItem | null;
};

export const EMPTY_WORN: WornCosmetics = {
  avatar_frame: null,
  title: null,
  background: null,
  glow: null
};

/** 读取某个玩家佩戴的装饰。失败时安静降级为空，不阻塞资料页。 */
export function useWornCosmetics(username: string | undefined) {
  const [worn, setWorn] = useState<WornCosmetics>(EMPTY_WORN);

  useEffect(() => {
    if (!username) return;
    let alive = true;
    api
      .get<{ worn: WornCosmetics }>(`/api/shop/worn/${encodeURIComponent(username)}`)
      .then((result) => {
        if (alive) setWorn(result.worn || EMPTY_WORN);
      })
      .catch(() => {
        if (alive) setWorn(EMPTY_WORN);
      });
    return () => {
      alive = false;
    };
  }, [username]);

  return worn;
}

/** 把槽位值映射成 class，CSS 里按 key 定义每一件的外观。 */
export function frameClass(worn: WornCosmetics) {
  return worn.avatar_frame ? `frame-${worn.avatar_frame.key.replace(/^frame-/, '')}` : '';
}

export function glowClass(worn: WornCosmetics) {
  return worn.glow ? `glow-${worn.glow.key.replace(/^glow-/, '')}` : '';
}

export function backgroundStyle(worn: WornCosmetics): React.CSSProperties | undefined {
  const preview = worn.background?.preview;
  if (!preview) return undefined;
  return { backgroundImage: preview, backgroundSize: 'cover' };
}
