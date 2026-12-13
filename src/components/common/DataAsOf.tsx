import { useJson } from '../../hooks/useJson';
import type { Manifest } from '../../types/data';

// "2026-12" → "2026年12月"
export function formatYearMonth(ym: string): string {
  const [y, m] = ym.split('-');
  return m ? `${y}年${Number(m)}月` : `${y}年`;
}

// 「データ基準：2026年12月時点」の表示。基準月は manifest.json の dataAsOf（更新のたびに書き換わる）。
// variant="chip"：見出しの横などに置く小さな札／"text"：文中に置く1行
// size="lg"：業界地図の題名（text-xl / lg:text-2xl）の横。題名よりやや小さい文字
// size="xl"：ホームの大見出し（text-4xl / md:text-5xl）の横。見出しより少し小さい文字
export function DataAsOf({ variant = 'chip', industryId, size = 'sm' }: { variant?: 'chip' | 'text'; industryId?: string; size?: 'sm' | 'lg' | 'xl' }) {
  const { data: m } = useJson<Manifest>('manifest.json');
  if (!m) return null;
  // 業界ごとの更新日があれば、その月を優先する
  const ind = industryId ? m.industries.find((i) => i.industryId === industryId) : undefined;
  const asOf = ind?.updatedAt ? ind.updatedAt.slice(0, 7) : m.dataAsOf;
  const label = `${formatYearMonth(asOf)}時点`;
  const detail = `データは${m.updateIntervalJa}にまとめて取得・更新します。${
    m.nextUpdatePlanned ? `次回更新の目安：${formatYearMonth(m.nextUpdatePlanned)}。` : ''
  }値ごとの年度・時点は各項目に表示しています。`;

  if (variant === 'text') {
    return (
      <p className="text-xs text-muted leading-relaxed">
        <b className="text-ink-2">データ基準：{label}</b>。{detail}
      </p>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-surface text-ink-2 whitespace-nowrap ${
        size === 'xl'
          ? 'px-5 py-1.5 text-[26px] md:text-[34px] font-semibold'
          : size === 'lg'
            ? 'px-3.5 py-1 text-[15px] lg:text-lg'
            : 'px-2.5 py-1 text-[12px]'
      }`}
      title={detail}
    >
      <span className={`${size === 'xl' ? 'w-3 h-3' : size === 'lg' ? 'w-2 h-2' : 'w-1.5 h-1.5'} rounded-full`} style={{ background: 'linear-gradient(135deg, #8b5cf6, #06b6d4)' }} />
      {/* 札には基準月だけを出す。更新の間隔・次回の目安はマウスを乗せたときの説明（title）に入れている */}
      データ基準：<b className="text-ink">{label}</b>
    </span>
  );
}
