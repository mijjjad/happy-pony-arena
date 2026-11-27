import { useId } from 'react';
import type { CareerPoint } from '../api';
import { useLang } from '../i18n';

/**
 * Monthly career chart.
 *
 * Deliberately NOT the same component as EloChart: that one plots every match
 * and is dense; this one plots one point per month and will only ever have a
 * handful of points. A dense-line renderer would draw a straight line between
 * two months and imply data it does not have.
 *
 * Three states, each rendered honestly:
 *   - 0 months  -> nothing (the caller shows the unranked message)
 *   - 1 month   -> a single solid card, no line, plus "next month you get a comparison"
 *   - 2+ months -> line + dots, with the gap months drawn as gaps, not interpolated
 *
 * A month with no snapshot is a real absence (server was off, or the player had
 * not finished placements). Joining across it would be a lie, so the path is
 * broken into segments and each segment is drawn separately.
 */
export function CareerChart({ points, color }: { points: CareerPoint[]; color: string }) {
  const { t, lang } = useLang();
  const uid = useId().replace(/:/g, '');

  if (points.length === 0) return null;

  const width = 820;
  const height = 250;
  const left = 52;
  const right = 20;
  const top = 24;
  const bottom = 42;

  const values = points.map((p) => p.elo);
  const valueMin = Math.min(...values);
  const valueMax = Math.max(...values);
  const pad = Math.max(18, Math.round((valueMax - valueMin) * 0.25));
  const low = valueMin - pad;
  const high = valueMax + pad;

  // X is ordinal (one slot per month present), Y is absolute ELO.
  const span = Math.max(1, points.length - 1);
  const xFor = (index: number) =>
    points.length === 1
      ? left + (width - left - right) / 2
      : left + (index / span) * (width - left - right);
  const yFor = (value: number) => top + (1 - (value - low) / Math.max(1, high - low)) * (height - top - bottom);

  const coords = points.map((p, i) => ({ x: xFor(i), y: yFor(p.elo), p }));

  const monthLabel = (period: string) => {
    const [y, m] = period.split('-');
    const idx = Number(m) - 1;
    const names = lang === 'zh'
      ? ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return lang === 'zh' ? `${y.slice(2)}年${names[idx]}` : `${names[idx]} '${y.slice(2)}`;
  };

  // Single month: no line, one centred marker and a plain statement.
  if (points.length === 1) {
    const only = coords[0];
    return (
      <div className="career-chart">
        <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img"
             aria-label={`${monthLabel(points[0].period)}: ${points[0].elo} ELO`}>
          <line x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} className="career-axis" />
          <circle cx={only.x} cy={only.y} r={7} fill={color} className="career-dot" />
          <text x={only.x} y={only.y - 18} textAnchor="middle" className="career-value" fill={color}>
            {points[0].elo}
          </text>
          <text x={only.x} y={height - bottom + 22} textAnchor="middle" className="career-month">
            {monthLabel(points[0].period)}
          </text>
        </svg>
        <p className="career-first-month">{t('career.firstMonth')}</p>
      </div>
    );
  }

  // 2+ months. Break the line wherever the month sequence skips, so a missing
  // month reads as a gap instead of a straight segment through it.
  const monthIndex = (period: string) => {
    const [y, m] = period.split('-').map(Number);
    return y * 12 + m;
  };

  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [coords[0]];
  for (let i = 1; i < coords.length; i += 1) {
    const step = monthIndex(coords[i].p.period) - monthIndex(coords[i - 1].p.period);
    if (step === 1) {
      current.push(coords[i]);
    } else {
      segments.push(current);
      current = [coords[i]];
    }
  }
  segments.push(current);

  const paths = segments
    .filter((seg) => seg.length > 1)
    .map((seg) => seg.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' '));

  const last = coords[coords.length - 1];

  return (
    <div className="career-chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img"
           aria-label={t('career.chartAria', { n: points.length })}>
        <defs>
          <linearGradient id={`career-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map((ratio, i) => {
          const y = top + (height - top - bottom) * ratio;
          return <line key={i} x1={left} y1={y} x2={width - right} y2={y} className="career-grid" />;
        })}
        <line x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} className="career-axis" />

        {paths.map((d, i) => (
          <path key={i} d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        ))}

        {coords.map((c, i) => {
          const showLabel = i === 0 || i === coords.length - 1 || coords.length <= 6;
          return (
            <g key={c.p.period}>
              <circle cx={c.x} cy={c.y} r={5.5} fill={color} className="career-dot" />
              {showLabel ? (
                <text x={c.x} y={c.y - 16} textAnchor="middle" className="career-value" fill={color}>
                  {c.p.elo}
                </text>
              ) : null}
              <text x={c.x} y={height - bottom + 22} textAnchor="middle" className="career-month">
                {monthLabel(c.p.period)}
              </text>
            </g>
          );
        })}

        <circle cx={last.x} cy={last.y} r={10} fill="none" stroke={color} strokeOpacity="0.4" strokeWidth="2" />
      </svg>
    </div>
  );
}
