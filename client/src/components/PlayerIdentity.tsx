import { Link } from 'react-router-dom';
import { VoxelAvatar } from './Voxel';

/**
 * 玩家身份块 —— 头像 + 名字 + 佩戴的称号 / 光晕 + 副标题。
 *
 * 为什么抽出来：这个模式在代码里出现过五次（榜单领奖台、榜单表格行、
 * 赛季榜单、管理后台、资料页头部），其中两处实现了装饰渲染、三处没有。
 * 往比赛流上再写第六份之前先收口，否则同一条信息会长成六种样子。
 *
 * 设计上的克制：
 * - 只负责「这是谁、他戴了什么」，不负责排名、段位、分数、战绩。
 *   那些是调用方的事 —— 领奖台和表格行的其余部分差异太大，硬塞进来会变成
 *   一个二十个 props 的怪物。
 * - 装饰是可选输入。没有装饰的人（后台账号、旧赛季数据）自然就退化成
 *   头像 + 名字，不需要调用方写条件分支。
 */

export type WornBadge = { name: string; key: string } | null | undefined;

/** 与 Cosmetics.glowClass 同一套规则：key 去掉前缀就是 CSS class 后缀。 */
export function glowClassOf(glow: WornBadge): string {
  return glow?.key ? `glow-${glow.key.replace(/^glow-/, '')}` : '';
}

type Props = {
  username: string;
  /** 头像边长。领奖台 72/54、表格行 32、后台 30。 */
  size?: number;
  title?: WornBadge;
  glow?: WornBadge;
  /** 副标题，例如「CN · 12 played」。传字符串数组会自动用 · 连接。 */
  meta?: (string | null | undefined | false)[];
  /** 是否包一层指向资料页的链接。后台那种不想跳转的场景传 false。 */
  linked?: boolean;
  /** 名字超长时截断而不是撑破表格。表格行建议开。 */
  truncate?: boolean;
  className?: string;
};

export function PlayerIdentity({
  username,
  size = 32,
  title,
  glow,
  meta,
  linked = true,
  truncate = false,
  className = ''
}: Props) {
  const name = (
    <span className={`player-cell-line ${truncate ? 'is-truncate' : ''}`}>
      <span className={`player-cell-name ${glowClassOf(glow)}`}>{username}</span>
      {title?.name ? <span className="player-title-chip">{title.name}</span> : null}
    </span>
  );

  const metaText = (meta || []).filter(Boolean).join(' · ');

  const body = (
    <>
      <VoxelAvatar username={username} size={size} />
      <span className="player-cell-id">
        {name}
        {metaText ? <span className="player-cell-country mono">{metaText}</span> : null}
      </span>
    </>
  );

  if (!linked) {
    return <div className={`player-cell ${className}`}>{body}</div>;
  }

  return (
    <Link to={`/players/${username}`} className={`player-cell ${className}`}>
      {body}
    </Link>
  );
}
