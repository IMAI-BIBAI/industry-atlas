// 企業比較・ランキングで共通の部品
import type { ReactNode } from 'react';
import type { FxAnnual } from '../../types/data';
import { DataAsOf } from '../common/DataAsOf';

/** 少数の選択肢を並べたボタン */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { key: T; labelJa: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-bold text-muted whitespace-nowrap">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line-strong bg-surface-solid p-0.5">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={value === o.key}
            onClick={() => onChange(o.key)}
            className={`px-3 py-1 rounded-md text-[13px] font-semibold whitespace-nowrap ${value === o.key ? 'btn-grad' : 'text-ink-2 hover:bg-chip'}`}
          >
            {o.labelJa}
          </button>
        ))}
      </div>
    </div>
  );
}

export const selectCls = 'rounded-lg border border-line-strong bg-surface-solid px-3 py-1.5 text-sm outline-none focus:border-accent';

/** 財務・為替の出典と注意 */
export function FinanceNotes({ fx, extra }: { fx: FxAnnual | null; extra?: ReactNode }) {
  return (
    <section className="glass rounded-2xl border border-line p-5 text-xs text-ink-2 leading-relaxed space-y-2">
      <h2 className="text-sm font-bold text-ink">出典と注意</h2>
      <p>
        <b>財務・従業員数：</b>
        日本企業は、
        <a href="https://disclosure2.edinet-fsa.go.jp/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">EDINET</a>
        （金融庁、公共データ利用規約 PDL1.0）の有価証券報告書の値（連結、無い会社は単体）を使い、「○年○月期（有報）」と表示します。
        決算期は企業ごとに違います。営業利益は直近2期分、ほかは直近5期分です。
        決算書の値が無い企業は、
        <a href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Wikidata</a>
        （CC0）に登録された値です（決算書から直接取得した値ではありません。年は Wikidata の「時点」）。
      </p>
      <p>
        <b>為替レート：</b>
        <a href="https://www.federalreserve.gov/releases/g5a/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
          米国連邦準備制度理事会（FRB）G.5A
        </a>
        の年平均レート（米国政府の公表データ）。値の時点の年の平均レートで換算します（例：2024年12月時点の値 → 2024年平均）。
        {fx && (
          <>
            {' '}収録：{fx.years[0]}〜{fx.years[fx.years.length - 1]}年、{fx.retrievedAt} 取得。レートの無い年・通貨は換算せず「換算レートなし」と表示します。
          </>
        )}
        円への換算は、米ドルに対する両方のレートから計算しています。
      </p>
      {extra}
      <DataAsOf variant="text" />
    </section>
  );
}

export function Missing({ children }: { children: ReactNode }) {
  return <span className="text-faint">{children}</span>;
}
