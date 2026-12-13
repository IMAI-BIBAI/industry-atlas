// 複数企業の推移（折れ線・4社まで）。軸は1本で、同じ通貨に換算した値だけを描く。
import { useState } from 'react';
import { Key, TableView, Tip, useWidth } from './ChartParts';
import { niceTicks, scaleFor, tickLabel } from '../../utils/finance';

export interface LineSeries {
  id: string;
  name: string;
  color: string;
  // 年 → 値（無い年は線を切る）
  points: Map<number, { value: number; valueText: string; sub: string }>;
}

const H = 280;
const PAD = { top: 16, right: 96, bottom: 26, left: 52 };

export function CompareLines({ series, years, caption }: { series: LineSeries[]; years: number[]; caption: string }) {
  const [ref, width] = useWidth<HTMLDivElement>(700);
  const [hover, setHover] = useState<number | null>(null); // years のインデックス
  const vals = series.flatMap((s) => [...s.points.values()].map((p) => p.value));
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  const scale = scaleFor(Math.max(Math.abs(min), Math.abs(max)));
  const ticks = niceTicks(min, max, 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const right = width < 480 ? 12 : PAD.right; // 狭い画面では右端の名前を出さない（凡例で見分ける）
  const iw = width - PAD.left - right;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (years.length === 1 ? iw / 2 : (i / (years.length - 1)) * iw);
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo)) * ih;
  const every = Math.ceil(years.length / Math.max(1, Math.floor(iw / 44)));

  // 線は連続した年だけをつなぐ
  const paths = series.map((s) => {
    let d = '';
    let prev = false;
    years.forEach((yr, i) => {
      const p = s.points.get(yr);
      if (p) {
        d += `${prev ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
        prev = true;
      } else prev = false;
    });
    return d;
  });

  // 右端の名前ラベル（重なるときは出さず、凡例に任せる）
  const ends = series.map((s) => {
    for (let i = years.length - 1; i >= 0; i--) {
      const p = s.points.get(years[i]);
      if (p) return { i, yy: y(p.value) };
    }
    return null;
  });
  const endYs = ends.filter(Boolean).map((e) => e!.yy);
  const crowded = endYs.some((a, i) => endYs.some((b, j) => i !== j && Math.abs(a - b) < 14));

  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const px = clientX - r.left;
    let best = 0;
    years.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    });
    setHover(best);
  };

  return (
    <div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2 mb-2" aria-label="凡例">
        {series.map((s) => (
          <li key={s.id}>
            <Key color={s.color} />
            {s.name}
          </li>
        ))}
      </ul>
      <div ref={ref} className="relative">
        <svg
          width={width}
          height={H}
          role="img"
          aria-label={caption}
          tabIndex={0}
          className="block overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded"
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(years.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? years.length) - 1));
            if (e.key === 'ArrowRight') setHover((h) => Math.min(years.length - 1, (h ?? -1) + 1));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                {tickLabel(t, scale)}
              </text>
            </g>
          ))}
          {years.map((yr, i) =>
            (i % every === 0 && years.length - 1 - i >= every) || i === years.length - 1 ? (
              <text key={yr} x={x(i)} y={H - 6} textAnchor="middle" className="fill-muted text-[11px] tabular-nums">
                {yr}
              </text>
            ) : null,
          )}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + ih} stroke="var(--viz-axis)" strokeWidth={1} />}
          {series.map((s, k) => (
            <path key={s.id} d={paths[k]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {/* 1年だけの点・終点・選んだ年の点 */}
          {series.map((s) =>
            years.map((yr, i) => {
              const p = s.points.get(yr);
              if (!p) return null;
              const alone = !s.points.has(years[i - 1]) && !s.points.has(years[i + 1]);
              if (!(alone || hover === i)) return null;
              return <circle key={`${s.id}-${yr}`} cx={x(i)} cy={y(p.value)} r={4} fill={s.color} stroke="var(--c-surface-solid)" strokeWidth={2} />;
            }),
          )}
          {!crowded && right > 20 &&
            series.map((s, k) =>
              ends[k] ? (
                <text key={s.id} x={x(ends[k]!.i) + 8} y={ends[k]!.yy} dy="0.32em" className="fill-ink-2 text-[11px] font-semibold">
                  {s.name.length > 9 ? s.name.slice(0, 8) + '…' : s.name}
                </text>
              ) : null,
            )}
        </svg>
        {hover != null && (
          <Tip x={x(hover)} y={PAD.top + 4} width={width} side>
            <b className="block text-ink mb-1">{years[hover]}年</b>
            {series.map((s) => {
              const p = s.points.get(years[hover]);
              return (
                <div key={s.id} className="flex items-baseline gap-2">
                  <Key color={s.color} />
                  <b className="text-ink text-[13px]">{p ? p.valueText : '—'}</b>
                  <span className="text-muted">{s.name}</span>
                </div>
              );
            })}
          </Tip>
        )}
      </div>
      <TableView
        caption={caption}
        head={['年', ...series.map((s) => s.name)]}
        rows={years.map((yr) => [String(yr), ...series.map((s) => s.points.get(yr)?.valueText ?? '—')])}
      />
    </div>
  );
}
