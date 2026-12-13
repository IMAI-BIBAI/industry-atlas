// 企業パネルの「売上高の推移」（円に換算、直近12年まで）。各年の値をその年の平均レートで換算する。
import { TrendColumns, type TrendPoint } from '../charts/TrendColumns';
import { useJson } from '../../hooks/useJson';
import type { Company, FxAnnual } from '../../types/data';
import { asOfText, convert, fmtQ, fmtValue, historyOf, rateText, yearOf } from '../../utils/finance';

const SPAN = 12;

export function RevenueTrend({ c }: { c: Company }) {
  const { data: fx } = useJson<FxAnnual>('fx/annual.json');
  const all = historyOf(c, 'revenue');
  // 円に換算できる年だけを使う（レートの無い年は推測で埋めない）
  const conv = all.flatMap((q) => {
    const cv = convert(q, 'JPY', fx);
    return cv ? [{ q, cv }] : [];
  });
  const dropped = all.length - conv.length;
  const byYear = new Map(conv.map((x) => [yearOf(x.q.asOf), x]));
  const last = conv.length ? yearOf(conv[conv.length - 1].q.asOf) : 0;
  const first = conv.length ? Math.max(yearOf(conv[0].q.asOf), last - SPAN + 1) : 0;
  const points: TrendPoint[] = [];
  for (let y = first; conv.length && y <= last; y++) {
    const x = byYear.get(y);
    points.push(
      x
        ? {
            label: String(y),
            value: x.cv.value,
            valueText: fmtValue(x.cv.value, 'JPY'),
            sub: x.cv.rate ? `${asOfText(x.q)}・元の値 ${fmtQ(x.q)}・${rateText(x.cv.rate)}` : asOfText(x.q),
          }
        : { label: String(y), value: null, valueText: '登録なし', sub: '—' },
    );
  }
  const foreign = all.some((q) => q.currency && q.currency !== 'JPY');
  return (
    <section>
      <h3 className="text-xs font-bold text-muted mb-1">
        売上高の推移<span className="font-normal">（円・Wikidata の登録値）</span>
      </h3>
      {conv.length >= 2 ? (
        <>
          <TrendColumns points={points} caption={`${c.nameJa}の売上高の推移（円）`} />
          <p className="text-[11px] text-faint leading-relaxed">
            {foreign && '各年の値をその年の平均レート（FRB）で円に換算しています（為替の動きも含まれます）。'}
            {points.some((p) => p.value == null) && '登録の無い年は空けています（推測で補っていません）。'}
            {dropped > 0 && `換算レートの無い年（${fx ? `${fx.years[0]}年より前など` : ''}）の${dropped}件は表示していません。`}
          </p>
        </>
      ) : (
        <p className="text-xs text-faint py-1.5">
          {all.length === 0 ? '推移の登録はありません。' : conv.length === 1 ? '円に換算できる登録は1年分だけです。' : '円に換算できる年の登録がありません。'}
          決算書の値（EDINET・SEC）の取得後に増える予定です。
        </p>
      )}
    </section>
  );
}
