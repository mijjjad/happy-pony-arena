import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { TierBase, TierSummary } from '../api';
import { useLang } from '../i18n';
import { Art } from './Art';

const AVATAR_COUNT = 16;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function VoxelAvatar({ username, size = 32 }: { username: string; size?: number }) {
  const index = username.toLowerCase() === 'pony' ? 1 : (hashString(username) % AVATAR_COUNT) + 1;
  const fileName = `avatar-${String(index).padStart(2, '0')}.webp`;

  return (
    <span className="avatar" style={{ width: size, height: size }} aria-hidden="true">
      <img src={`/avatars/${fileName}`} alt="" width={size} height={size} decoding="async" draggable={false} />
    </span>
  );
}

const SHIELD = [
  '...#######...',
  '..#########..',
  '.###########.',
  '#############',
  '#############',
  '#############',
  '#############',
  '#############',
  '.###########.',
  '..#########..',
  '...#######...',
  '....#####....',
  '.....###.....'
];

const TIER_LETTERS: Record<string, string[]> = {
  bronze: ['#####', '#...#', '#...#', '#####', '#...#', '#...#', '#####'],
  silver: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  gold: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  platinum: ['#####', '#...#', '#...#', '#####', '#....', '#....', '#....'],
  diamond: ['#####', '#...#', '#...#', '#...#', '#...#', '#...#', '#####'],
  master: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  legend: ['#....', '#....', '#....', '#....', '#....', '#....', '#####']
};

function mixColor(hex: string, target: string, amount: number): string {
  const parse = (value: string) => [1, 3, 5].map((index) => parseInt(value.slice(index, index + 2), 16));
  const [r1, g1, b1] = parse(hex);
  const [r2, g2, b2] = parse(target);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * amount).toString(16).padStart(2, '0');
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

export function VoxelBadge({
  tier,
  size = 52,
  animated = false
}: {
  tier: Pick<TierBase, 'key' | 'name' | 'color'>;
  size?: number;
  animated?: boolean;
}) {
  const glyph = TIER_LETTERS[tier.key] || TIER_LETTERS.bronze;
  const base = tier.color;
  const light = mixColor(base, '#ffffff', 0.18);
  const dark = mixColor(base, '#05060a', 0.24);
  const edge = mixColor(base, '#05060a', 0.58);
  const cells: { x: number; y: number; fill: string; index: number; isGlyph: boolean }[] = [];

  const solid = (x: number, y: number) =>
    y >= 0 && y < SHIELD.length && x >= 0 && x < SHIELD[y].length && SHIELD[y][x] === '#';

  for (let y = 0; y < SHIELD.length; y += 1) {
    for (let x = 0; x < SHIELD[y].length; x += 1) {
      if (!solid(x, y)) continue;

      const isBorder = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || !solid(x, y + 1);
      const glyphOn = y >= 2 && y <= 8 && x >= 4 && x <= 8 && glyph[y - 2][x - 4] === '#';
      let fill = base;

      if (isBorder) {
        fill = edge;
      } else if (glyphOn) {
        fill = '#07080a';
      } else if (x <= 3) {
        fill = light;
      } else if (x >= 9) {
        fill = dark;
      } else if ((x + y) % 2 === 0) {
        fill = mixColor(base, '#ffffff', 0.05);
      }

      cells.push({ x, y, fill, index: y * SHIELD.length + x, isGlyph: glyphOn });
    }
  }

  /**
   * 大尺寸用画，小尺寸用程序生成的像素盾。
   *
   * 不是不一致，是两种媒体的正确用法：38px 的列表行里，八位点阵比手绘徽章更清楚、
   * 更省字节；74px 的主页头像旁，手绘徽章才有细节可看。配色来自 ranks.js，
   * 所以徽章永远跟着段位定义走，不会因为换图而对不上。
   */
  const art = size >= 64 ? `/tiers/${tier.key}.webp` : null;

  const svg = (
    <svg viewBox={`0 0 ${SHIELD[0].length} ${SHIELD.length}`} width={size} height={size} shapeRendering="crispEdges">
      {cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          className={animated ? 'vox-cell' : undefined}
          style={animated ? { animationDelay: `${cell.index * 0.9}ms` } : undefined}
          x={cell.x}
          y={cell.y}
          width={1}
          height={1}
          fill={cell.fill}
        />
      ))}
    </svg>
  );

  if (art) {
    return (
      <span className="vox-badge has-art" style={{ width: size, height: size }} aria-label={`${tier.name} rank insignia`}>
        <Art className="tier-art" src={art} fallback={svg} />
      </span>
    );
  }

  return (
    <span
      className={`vox-badge ${animated ? 'vox-badge-animated' : ''}`}
      style={{ width: size, height: size }}
      aria-label={`${tier.name} rank insignia`}
    >
      {svg}
    </span>
  );
}

export function TierPill({ tier, muted = false }: { tier: Pick<TierBase, 'key' | 'name' | 'color'>; muted?: boolean }) {
  return (
    <span className={`tier-pill ${muted ? 'tier-pill-muted' : ''}`} style={{ '--tier-color': tier.color } as CSSProperties}>
      <span className="tier-dot" />
      {tier.name}
    </span>
  );
}

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <img
      className="brand-mark"
      src="/brand/pony-icon-128.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

export function TierBar({ tier }: { tier: TierSummary }) {
  const { t } = useLang();
  return (
    <div className="tier-bar" style={{ '--tier-color': tier.color } as CSSProperties}>
      <div className="tier-bar-track">
        <div className="tier-bar-fill" style={{ width: `${Math.min(100, Math.max(2, tier.progress * 100))}%` }} />
      </div>
      <div className="tier-bar-caption">
        {tier.max === null ? (
          <span>{t('common.topTier')}</span>
        ) : (
          <span>{t('common.toNextTier', { n: tier.toNext, tier: tier.nextName ?? '' })}</span>
        )}
        <span className="mono">{tier.min}{tier.max === null ? '+' : `–${tier.max}`}</span>
      </div>
    </div>
  );
}

export function VoxelLoader({ label = 'Loading' }: { label?: string }) {
  const id = useId();
  return (
    <div className="voxel-loader" role="status">
      <svg viewBox="0 0 8 8" width="34" height="34" shapeRendering="crispEdges">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
          <rect key={`${id}-${index}`} x={index} y={index} width={1} height={1} fill="#ff5a1f" className="loader-cell" style={{ animationDelay: `${index * 90}ms` }} />
        ))}
      </svg>
      <span>{label}</span>
    </div>
  );
}
