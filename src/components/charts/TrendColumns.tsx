// 1社の業績推移（縦棒・1系列）。値は元の通貨のまま。
import { useState } from 'react';
import { barPath, TableView, Tip, useWidth } from './ChartParts';
import { niceTicks, scaleFor, tickLabel } from '../../utils/finance';

export interface TrendPoint {
  label: string; // 年
  value: number | null; // 登録の無い年は null（棒を描かない）
  valueText: string;
  sub: string; // 時点など
}

const H = 170;
const PAD = { top: 22, right: 8, bottom: 24, left: 44 };

export function TrendColumns({ points, caption }: { points: TrendPoint[]; caption: string }) {
  const [ref, width] = useWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);
  const vals = points.flatMap((p) => (p.value == null ? [] : [p.value]));
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  const scale = scaleFor(Math.max(Math.abs(min), Math.abs(max)));
  const ticks = niceTicks(min, max, 3);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const iw = width - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo)) * ih;
  const band = iw / points.length;
  const bw = Math.min(24, Math.max(4, band - 2));
  const zero = y(0);
  // 年の目盛りは間引く（最初・最後と、重ならない間隔）
  const every = Math.ceil(points.length / Math.max(1, Math.floor(iw / 38)));

  return (
    <div>
      <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
        <svg width={width} height={H} role="img" aria-label={caption} className="block overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[10px] tabular-nums">
                {tickLabel(t, scale)}
              </text>
            </g>
          ))}
          {points.map((p, i) => {
            const cx = PAD.left + band * i + band / 2;
            const v = p.value ?? 0;
            const top = Math.min(y(v), zero);
            const h = Math.abs(y(v) - zero);
            const last = i === points.length - 1;
            return (
              <g key={p.label}>
                {p.value != null && <path
                  d={barPath(cx - bw / 2, top, bw, Math.max(h, 1), 4, v >= 0 ? 'top' : 'bottom')}
                  fill="var(--viz-1)"
                  opacity={hover == null || hover === i ? 1 : 0.45}
                />}
                {((i % every === 0 && points.length - 1 - i >= every) || last) && (
                  <text x={cx} y={H - 6} textAnchor="middle" className="fill-muted text-[10px] tabular-nums">
                    {p.label}
                  </text>
                )}
                {last && hover == null && (
                  <text x={cx} y={top - 6} textAnchor={points.length > 1 ? 'end' : 'middle'} dx={points.length > 1 ? bw / 2 : 0} className="fill-ink text-[10px] font-semibold">
                    {p.valueText}
                  </text>
                )}
                {/* 当たり判定は棒より広く（列全体） */}
                <rect
                  x={PAD.left + band * i}
                  y={PAD.top}
                  width={band}
                  height={ih}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${p.label}：${p.valueText}（${p.sub}）`}
                  onPointerEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                />
              </g>
            );
          })}
        </svg>
        {hover != null && (
          <Tip x={PAD.left + band * hover + band / 2} y={Math.min(y(points[hover].value ?? 0), zero)} width={width}>
            <b className="block text-sm text-ink">{points[hover].valueText}</b>
            <span className="text-muted">{points[hover].sub}</span>
          </Tip>
        )}
      </div>
      <TableView caption={caption} head={['年', '値', '時点']} rows={points.map((p) => [p.label, p.valueText, p.sub])} />
    </div>
  );
}
