import { memo } from 'react';
import { Handle, Position, useViewportStore, type Node, type NodeProps } from '@xyflow/react';
import type { Company } from '../../types/data';
import { Flag } from '../common/Flag';
import { tint, tone, withAlpha } from '../../utils/relations';
import { formatAsOf, formatCount, formatMoney } from '../../utils/format';
import { latestOf } from '../../utils/finance';

export type CompanyNodeData = {
  company: Company;
  color: string;
  countryName: string;
  dimmed: boolean;
  highlighted: boolean;
  active: boolean;
};
export type CompanyFlowNode = Node<CompanyNodeData, 'company'>;

const SIDES = [
  { id: 'top', pos: Position.Top },
  { id: 'right', pos: Position.Right },
  { id: 'bottom', pos: Position.Bottom },
  { id: 'left', pos: Position.Left },
];

// 要件書 5.4：拡大率で情報量を変える（縮小＝企業名と国旗／標準＝主要項目／拡大＝事業内容まで）
// 標準表示は全体を見渡す倍率（0.5前後）で読めるよう、文字を大きめにしている。
const zoomLevel = (z: number) => (z < 0.4 ? 'compact' : z > 1.25 ? 'detail' : 'normal');

function CompanyNodeImpl({ data }: NodeProps<CompanyFlowNode>) {
  const level = useViewportStore((s) => zoomLevel(s.transform[2]));
  const { company: c, color, dimmed, highlighted, active } = data;
  const listing = c.listings[0];
  const w = c.wikidata ?? null;
  const revenue = latestOf(c, 'revenue');
  const opIncome = latestOf(c, 'operatingIncome');
  const employees = latestOf(c, 'employees');
  const filed = revenue?.src === 'edinet' ? `有報（${c.edinet?.submitted}提出）` : revenue?.src === 'sec' ? 'SEC' : null;

  const ring = active
    ? `0 0 0 3px ${color}`
    : highlighted
      ? '0 0 0 3px #facc15, 0 6px 18px rgba(250,204,21,0.45)'
      : 'var(--c-shadow)';

  return (
    <div
      className="w-full h-full rounded-[12px] bg-card overflow-hidden transition-[opacity,box-shadow] duration-200"
      style={{
        border: `1px solid ${tint(color, 0.35, 'var(--c-line)')}`,
        boxShadow: ring,
        opacity: dimmed ? 0.22 : 1,
      }}
    >
      {SIDES.map((s) => (
        <Handle key={`s-${s.id}`} id={`s-${s.id}`} type="source" position={s.pos} isConnectable={false} className="!opacity-0 !w-1 !h-1 !min-w-0 !min-h-0 !border-0" />
      ))}
      {SIDES.map((s) => (
        <Handle key={`t-${s.id}`} id={`t-${s.id}`} type="target" position={s.pos} isConnectable={false} className="!opacity-0 !w-1 !h-1 !min-w-0 !min-h-0 !border-0" />
      ))}

      <div className="h-[3px]" style={{ background: `linear-gradient(90deg, ${color}, ${withAlpha(color, 0)})` }} />

      {level === 'compact' ? (
        <div className="h-[calc(100%-3px)] flex flex-col items-center justify-center gap-2 px-2">
          <Flag code={c.headquartersCountry} className="!w-9 !h-6" />
          <span className="text-[22px] font-bold leading-tight text-center line-clamp-2">{c.nameJa}</span>
        </div>
      ) : (
        <div className="px-3 pt-2 pb-2 h-[calc(100%-3px)] flex flex-col">
          <div className="flex items-center gap-2 min-w-0">
            <Flag code={c.headquartersCountry} className={level === 'normal' ? '!w-6 !h-[18px] shrink-0' : 'shrink-0'} />
            <span className={`font-bold truncate ${level === 'normal' ? 'text-[18px] leading-tight' : 'text-[13.5px]'}`}>{c.nameJa}</span>
          </div>

          {level === 'normal' ? (
            <>
              <div className="text-[13px] text-muted truncate leading-tight mt-1">{c.nameEn}</div>
              <div className="text-[13px] text-ink-2 mt-0.5 truncate">
                {listing ? (
                  <>
                    <span className="font-mono font-bold text-ink">{listing.ticker}</span>
                    <span className="text-muted"> {listing.market}</span>
                  </>
                ) : (
                  <span className="text-muted">非上場</span>
                )}
              </div>
              <div className="mt-auto text-[12px] leading-tight border-t border-line-soft pt-1 truncate">
                {revenue ? (
                  <>
                    <span className="text-muted">売上高 </span>
                    <b className="text-ink">{formatMoney(revenue)}</b>
                    <span className="text-faint">（{formatAsOf(revenue.asOf)}）</span>
                  </>
                ) : w?.foundedYear || w?.headquartersCity ? (
                  <span className="text-ink-2">
                    {w.foundedYear ? `設立 ${w.foundedYear}年` : ''}
                    {w.foundedYear && w.headquartersCity ? '・' : ''}
                    {w.headquartersCity ?? ''}
                  </span>
                ) : (
                  <span className="text-faint">財務：取得後表示</span>
                )}
              </div>
            </>
          ) : (
            <div className="mt-1 text-[8.5px] leading-snug text-ink-2 space-y-0.5">
              <div className="text-[10.5px] text-muted truncate leading-tight">{c.nameEn}</div>
              <div className="flex flex-wrap gap-1">
                {c.keywordsJa.map((k) => (
                  <span key={k} className="px-1 rounded" style={{ background: withAlpha(color, 0.14), color: tone(color) }}>
                    {k}
                  </span>
                ))}
              </div>
              <div className="truncate">
                {c.listings.length ? c.listings.map((l) => `${l.ticker}（${l.market}）`).join('・') : '非上場'}
              </div>
              <div className="truncate">
                設立 {w?.foundedYear ? `${w.foundedYear}年` : <span className="text-faint">未取得</span>}
                <span className="text-faint"> ｜ </span>
                従業員 {employees ? `${formatCount(employees)}（${formatAsOf(employees.asOf)}）` : <span className="text-faint">未取得</span>}
              </div>
              <div className="truncate">
                売上高 {revenue ? `${formatMoney(revenue)}（${formatAsOf(revenue.asOf)}）` : <span className="text-faint">未取得</span>}
                <span className="text-faint"> ｜ </span>
                営業利益 {opIncome ? formatMoney(opIncome) : <span className="text-faint">未取得</span>}
              </div>
              <div className="text-faint truncate">{filed ? `出典：財務は${filed}${w ? '・ほかは Wikidata' : ''}` : w ? `出典：Wikidata（${w.retrievedAt}取得）` : '出典：なし（手入力の見本）'}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const CompanyNode = memo(CompanyNodeImpl);
