// グラフの共通部品（幅の測定・ツールチップ・表で見る）
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function useWidth<T extends HTMLElement>(initial = 600) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** 棒の形。データ側の端だけ角を丸める（基準線側は四角）。 */
export function barPath(x: number, y: number, w: number, h: number, r: number, end: 'top' | 'bottom' | 'right' | 'left') {
  if (w <= 0 || h <= 0) return '';
  const vertical = end === 'top' || end === 'bottom';
  r = Math.max(0, Math.min(r, vertical ? h : w, (vertical ? w : h) / 2));
  switch (end) {
    case 'top':
      return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
    case 'bottom':
      return `M${x},${y}H${x + w}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x + r}Q${x},${y + h} ${x},${y + h - r}Z`;
    case 'right':
      return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
    case 'left':
      return `M${x + w},${y}V${y + h}H${x + r}Q${x},${y + h} ${x},${y + h - r}V${y + r}Q${x},${y} ${x + r},${y}Z`;
  }
}

/** グラフ上の吹き出し。値を先に大きく、説明は小さく。 */
export function Tip({ x, y, width, side, children }: { x: number; y: number; width: number; side?: boolean; children: ReactNode }) {
  const left = Math.min(Math.max(x, 8), width - 8);
  // side：縦線の横に出す（折れ線）。それ以外：棒の上に出す。
  const style = side
    ? { left: x > width / 2 ? x - 12 : x + 12, top: y, transform: x > width / 2 ? 'translateX(-100%)' : 'none' }
    : { left, top: y - 8, transform: `translate(${x < 110 ? '-10%' : x > width - 110 ? '-90%' : '-50%'}, -100%)` };
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 rounded-lg border border-line bg-surface-solid px-3 py-2 text-xs shadow-xl whitespace-nowrap"
      style={style}
    >
      {children}
    </div>
  );
}

/** 色の付いた短い線（凡例・吹き出しの見分け用） */
export const Key = ({ color }: { color: string }) => <span className="inline-block w-3 h-[3px] rounded-full align-middle mr-1.5" style={{ background: color }} />;

/** グラフと同じ値を表で見る（ツールチップに頼らない） */
export function TableView({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-accent select-none w-fit">表で見る</summary>
      <div className="overflow-x-auto mt-2">
        <table className="w-full border-collapse tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="text-muted">
              {head.map((h, i) => (
                <th key={i} className={`py-1.5 px-2 font-semibold border-b border-line ${i ? 'text-right' : 'text-left'}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line-soft">
                {r.map((c, j) => (
                  <td key={j} className={`py-1.5 px-2 ${j ? 'text-right' : 'text-left'}`}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
