import { useId } from 'react';
import { EmptyState } from './UI';

type Point = { at: string; elo: number };

export function EloChart({ points, color }: { points: Point[]; color: string }) {
  const uid = useId().replace(/:/g, '');
  if (points.length < 2) {
    return <EmptyState title="No rating history yet" text="ELO is written to the chart after every verified match." />;
  }

  const width = 820;
  const height = 250;
  const left = 46;
  const right = 16;
  const top = 18;
  const bottom = 34;

  const times = points.map((point) => new Date(point.at).getTime());
  const values = points.map((point) => point.elo);
  const timeMin = times[0];
  const timeMax = times[times.length - 1];
  const valueMin = Math.min(...values);
  const valueMax = Math.max(...values);
  const pad = Math.max(14, Math.round((valueMax - valueMin) * 0.18));
  const low = valueMin - pad;
  const high = valueMax + pad;

  const xFor = (time: number) => left + ((time - timeMin) / Math.max(1, timeMax - timeMin)) * (width - left - right);
  const yFor = (value: number) => top + (1 - (value - low) / Math.max(1, high - low)) * (height - top - bottom);

  const coords = points.map((point, index) => ({ x: xFor(times[index]), y: yFor(point.elo), elo: point.elo, at: point.at }));
  const line = coords.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
  const area = `${line} L${coords[coords.length - 1].x.toFixed(1)} ${height - bottom} L${coords[0].x.toFixed(1)} ${height - bottom} Z`;

  const gridValues = [high - (high - low) * 0.16, low + (high - low) * 0.5, low + (high - low) * 0.84];
  const last = coords[coords.length - 1];

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="ELO history chart">
        <defs>
          <linearGradient id={`area-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>

        {gridValues.map((value) => (
          <g key={value}>
            <line
              x1={left}
              x2={width - right}
              y1={yFor(value)}
              y2={yFor(value)}
              stroke="rgba(238,241,246,0.08)"
              strokeDasharray="3 6"
            />
            <text x={8} y={yFor(value) + 4} fill="rgba(139,148,165,0.9)" fontSize="10" fontFamily="monospace">
              {Math.round(value)}
            </text>
          </g>
        ))}

        <path d={area} fill={`url(#area-${uid})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />

        {coords.length <= 40
          ? coords.map((point, index) => (
              <circle key={index} cx={point.x} cy={point.y} r="2" fill="rgba(7,8,10,0.9)" stroke={color} strokeWidth="1" />
            ))
          : null}

        <circle cx={last.x} cy={last.y} r="8" fill={color} opacity="0.18" />
        <circle cx={last.x} cy={last.y} r="3.5" fill={color} />

        <text x={left} y={height - 10} fill="rgba(139,148,165,0.9)" fontSize="10" fontFamily="monospace">
          {new Date(points[0].at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase()}
        </text>
        <text
          x={width - right}
          y={height - 10}
          textAnchor="end"
          fill="rgba(139,148,165,0.9)"
          fontSize="10"
          fontFamily="monospace"
        >
          {new Date(points[points.length - 1].at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase()}
        </text>
      </svg>
    </div>
  );
}
