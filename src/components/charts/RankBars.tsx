// ランキングの横棒（1色）。値は棒の先に書く。
import type { ReactNode } from 'react';

export interface RankRow {
  id: string;
  label: ReactNode;
  value: number;
  valueText: string;
  sub: ReactNode; // 時点・換算レートなど
  title: string; // 読み上げ・マウスを重ねたときの説明
}

export function RankBars({ rows, caption }: { rows: RankRow[]; caption: string }) {
  const min = Math.min(0, ...rows.map((r) => r.value));
  const max = Math.max(0, ...rows.map((r) => r.value));
  const span = max - min || 1;
  const zero = ((0 - min) / span) * 100;
  return (
    <ol aria-label={caption} className="space-y-1">
      {rows.map((r, i) => {
        const w = (Math.abs(r.value) / span) * 100;
        const left = r.value >= 0 ? zero : zero - w;
        return (
          <li
            key={r.id}
            tabIndex={0}
            title={r.title}
            aria-label={r.title}
            className="group grid grid-cols-[2rem_minmax(7rem,13rem)_1fr] md:grid-cols-[2.25rem_15rem_1fr] items-center gap-x-3 rounded-lg px-1.5 py-1.5 hover:bg-chip focus-visible:bg-chip outline-none"
          >
            <span className="text-right font-bold tabular-nums text-muted">{i + 1}</span>
            <span className="min-w-0 truncate font-semibold">{r.label}</span>
            <span className="min-w-0">
              <span className="relative block h-[18px]">
                {min < 0 && <span className="absolute inset-y-[-3px] w-px bg-[var(--viz-axis)]" style={{ left: `${zero}%` }} />}
                <span
                  className="absolute inset-y-0 bg-[var(--viz-1)] group-hover:brightness-110"
                  style={{
                    left: `calc(${left}% * 0.62)`,
                    width: `max(2px, calc(${w}% * 0.62))`,
                    borderRadius: r.value >= 0 ? '0 4px 4px 0' : '4px 0 0 4px',
                  }}
                />
                <span
                  className="absolute top-1/2 -translate-y-1/2 pl-2 whitespace-nowrap text-[13px] font-semibold"
                  style={{ left: `calc(${r.value >= 0 ? left + w : zero}% * 0.62)` }}
                >
                  {r.valueText}
                </span>
              </span>
              <span className="block text-[11px] text-faint mt-0.5 truncate">{r.sub}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
