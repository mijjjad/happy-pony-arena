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

/**
 * 商店里真正有画的那几件。
 *
 * 服务端继续拥有目录（名字、价格、稀有度），像素画由前端按 key 对应——
 * 这样加一张图不用改表、不用迁移、也不用碰测试。
 * key 不在表里 = 回落到原来的 CSS 外观，不会出现破图。
 */
export const COSMETIC_ART: Record<string, string> = {
  'frame-gold-ring': '/shop/frame-gold-ring.webp',
  'frame-violet-pulse': '/shop/frame-violet-pulse.webp',
  'frame-pixel-halo': '/shop/frame-pixel-halo.webp',
  'frame-founder-pixel': '/shop/frame-founder-pixel.svg',
  'bg-dusk-field': '/shop/bg-dusk-field.webp',
  'bg-neon-stable': '/shop/bg-neon-stable.webp'
};

export function cosmeticArt(key: string | undefined | null): string | null {
  return key ? COSMETIC_ART[key] ?? null : null;
}

export function backgroundStyle(worn: WornCosmetics): React.CSSProperties | undefined {
  const bg = worn.background;
  if (!bg) return undefined;
  const art = cosmeticArt(bg.key);
  if (art) {
    return { backgroundImage: `url(${art})`, backgroundSize: 'cover', backgroundPosition: 'center' };
  }
  if (!bg.preview) return undefined;
  return { backgroundImage: bg.preview, backgroundSize: 'cover' };
}
