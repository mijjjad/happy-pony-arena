import { useLang } from '../i18n';
import type { Badge } from '../api';

/**
 * 徽章墙。
 *
 * 每个徽章是一枚手绘的像素几何标记，不是图标库里的通用形状 —— 这是
 * docs/DECORATION.md 里那条「无 AI 味」的要求在徽章上的落实：
 * 形状简单、网格对齐、只用品牌色，不做渐变光晕堆叠。
 *
 * 未获得的徽章仍然显示，但压暗并把进度写在下面。理由：一枚空槽比一句话
 * 「你还没有徽章」更能告诉玩家下一步该做什么。
 */

/**
 * 每个徽章一枚 8×8 网格的手绘标记。
 *
 * 为什么是 8×8 而不是更小：26px 渲染时 7×7 的稀疏点阵会糊成一团色块
 * （实测截图里 First Blood 看着像加号、Unbroken 和 Untouchable 几乎一样）。
 * 8×8 且形状差异集中在轮廓上，缩到 24px 仍能分辨。
 *
 * 形状之间刻意区分轮廓，不做「都是向上折线」这种省事做法。
 */
const ICONS: Record<string, [number, number][]> = {
  // 向上的箭头 + 底横：第一次登上榜单
  'first-blood': [
    [3,1],[4,1],[2,2],[3,2],[4,2],[5,2],[3,3],[4,3],[3,4],[4,4],[3,5],[4,5],[1,6],[2,6],[3,6],[4,6],[5,6],[6,6]
  ],
  // 字母 C 的实心像素：一百胜
  century: [
    [2,1],[3,1],[4,1],[5,1],[1,2],[2,2],[1,3],[2,3],[1,4],[2,4],[1,5],[2,5],[2,6],[3,6],[4,6],[5,6]
  ],
  // 三根断开的刻度（"连"到第 10 格）：连胜
  streak10: [
    [1,1],[1,2],[1,3],[1,4],[1,5],[1,6],
    [3,2],[3,3],[3,4],[3,5],[3,6],
    [5,3],[5,4],[5,5],[5,6],
    [7,4],[7,5],[7,6]
  ],
  // 实心王冠：25 连胜，与上面刻意完全不像
  streak25: [
    [0,2],[1,2],[0,3],[1,3],[2,3],[1,4],[2,4],[3,4],
    [3,1],[4,1],[3,2],[4,2],[4,3],
    [5,2],[6,2],[6,3],[7,2],[7,3],
    [0,5],[1,5],[2,5],[3,5],[4,5],[5,5],[6,5],[7,5],
    [0,6],[1,6],[2,6],[3,6],[4,6],[5,6],[6,6],[7,6]
  ],
  // 三角山峰 + 峰顶旗：2050
  peak2050: [
    [3,0],[4,0],[3,1],[4,1],[3,2],[2,3],[3,3],[4,3],[1,4],[2,4],[3,4],[4,4],[5,4],[0,5],[1,5],[2,5],[3,5],[4,5],[5,5],[6,5],
    [0,6],[1,6],[2,6],[3,6],[4,6],[5,6],[6,6],[7,6]
  ],
  // 空心方框（"场"的容器）：百场
  'iron-100': [
    [1,1],[2,1],[3,1],[4,1],[5,1],[6,1],
    [1,2],[6,2],[1,3],[6,3],[1,4],[6,4],[1,5],[6,5],
    [1,6],[2,6],[3,6],[4,6],[5,6],[6,6]
  ],
  // 三道斜线刃：千击
  'kills-1000': [
    [1,1],[2,2],[3,3],[1,4],[2,5],[3,6],
    [4,1],[5,2],[6,3],[4,4],[5,5],[6,6],
    [6,0],[7,1],[6,2]
  ]
};

function BadgeMark({ kind, earned }: { kind: string; earned: boolean }) {
  const cells = ICONS[kind];
  if (!cells) {
    return <span className="badge-mark badge-mark-fallback">{earned ? '★' : '·'}</span>;
  }
  return (
    <svg className="badge-mark" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      {cells.map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="1" height="1" fill="currentColor" />
      ))}
    </svg>
  );
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en', { day: '2-digit', month: 'short', year: 'numeric' })
    .format(d)
    .toUpperCase();
}

export function BadgeWall({ badges }: { badges: Badge[] }) {
  const { t, lang } = useLang();
  if (!badges.length) return null;

  const earnedCount = badges.filter((b) => b.earned).length;

  return (
    <div className="badge-wall">
      <div className="badge-wall-head">
        <span className="panel-label">{t('badges.title')}</span>
        <span className="badge-wall-count mono">
          {earnedCount} / {badges.length}
        </span>
      </div>

      <div className="badge-grid">
        {badges.map((badge) => {
          const label = lang === 'zh' ? t(`badges.${badge.kind}.label`) : badge.label;
          const detail = lang === 'zh' ? t(`badges.${badge.kind}.detail`) : badge.detail;
          const pctDone =
            badge.goal && badge.goal > 0 ? Math.min(1, badge.progress / badge.goal) : badge.earned ? 1 : 0;

          return (
            <article
              key={badge.kind}
              className={`badge badge-${badge.tier} ${badge.earned ? 'is-earned' : 'is-locked'}`}
              title={detail}
            >
              <div className="badge-icon-wrap">
                <BadgeMark kind={badge.kind} earned={badge.earned} />
              </div>

              <div className="badge-body">
                <span className="badge-label">{label}</span>
                <span className="badge-detail">{detail}</span>

                {badge.earned ? (
                  <span className="badge-date mono">{fmtDate(badge.earnedAt!)}</span>
                ) : (
                  <span className="badge-progress">
                    <span className="badge-progress-track">
                      <span className="badge-progress-fill" style={{ width: `${pctDone * 100}%` }} />
                    </span>
                    <span className="badge-progress-num mono">
                      {badge.goal ? `${badge.progress} / ${badge.goal}` : t('badges.locked')}
                    </span>
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
