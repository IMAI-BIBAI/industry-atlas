// 企業比較（4社まで）。元の通貨の値・換算後の値・換算レート・時点を並べて表示する。
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFinanceData } from '../hooks/useFinanceData';
import { Flag } from '../components/common/Flag';
import { CompareLines, type LineSeries } from '../components/charts/CompareLines';
import { FinanceNotes, Missing, Segmented, selectCls } from '../components/finance/FinanceParts';
import type { Company, MetricKey } from '../types/data';
import {
  asOfText,
  ccyJa,
  convert,
  DISPLAY_CCY,
  fmtQ,
  fmtValue,
  historyOf,
  latestOf,
  METRICS,
  metricOf,
  pct,
  ratio,
  rateText,
  yearOf,
  yoy,
  type DisplayCcy,
} from '../utils/finance';

const MAX = 4;
// 企業ごとの色は「枠」に固定する（1社を外しても、残りの企業の色は変わらない）
const SLOT_COLORS = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)'];

export function ComparePage() {
  const [sp, setSp] = useSearchParams();
  const { byIndustry, fx, countryName, error } = useFinanceData();
  const slots = (sp.get('ids') ?? '').split(',').slice(0, MAX);
  while (slots.length < MAX) slots.push('');
  const ccyParam = sp.get('ccy') as DisplayCcy;
  const ccy: DisplayCcy = ccyParam === 'USD' || ccyParam === 'ORIG' ? ccyParam : 'JPY'; // 円が基準
  const chartMetric = (sp.get('metric') as MetricKey) || 'revenue';
  const [pick, setPick] = useState('');

  const all = useMemo(() => {
    const m = new Map<string, Company>();
    byIndustry?.forEach((b) => b.companies.forEach((c) => m.has(c.companyId) || m.set(c.companyId, c)));
    return m;
  }, [byIndustry]);

  const chosen = slots.map((id, i) => ({ slot: i, c: id ? all.get(id) : undefined })).filter((x): x is { slot: number; c: Company } => !!x.c);

  const write = (next: string[], extra?: Record<string, string>) => {
    const n = new URLSearchParams(sp);
    const s = next.join(',').replace(/,+$/, '');
    if (s) n.set('ids', s);
    else n.delete('ids');
    Object.entries(extra ?? {}).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    setSp(n, { replace: true });
  };
  const add = (id: string) => {
    if (!id || slots.includes(id)) return;
    const i = slots.indexOf('');
    if (i < 0) return;
    const next = [...slots];
    next[i] = id;
    write(next);
    setPick('');
  };
  const remove = (slot: number) => {
    const next = [...slots];
    next[slot] = '';
    write(next);
  };
  const setParam = (k: string, v: string) => write(slots, { [k]: v });

  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-5">
        <div>
          <p className="text-xs text-muted mb-1">ホーム / 企業比較</p>
          <h1 className="text-2xl font-bold">企業比較</h1>
        </div>
        {error && <p className="text-red-600">{error}</p>}

        {/* 企業の選択と表示通貨 */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex items-center gap-2">
            <select className={`${selectCls} w-64`} value={pick} onChange={(e) => add(e.target.value)} disabled={chosen.length >= MAX} aria-label="比較する企業を追加">
              <option value="">{chosen.length >= MAX ? `比較は${MAX}社までです` : '＋ 企業を追加…'}</option>
              {byIndustry?.map((b) => (
                <optgroup key={b.industry.industryId} label={b.industry.nameJa}>
                  {[...b.companies]
                    .sort((a, z) => a.nameJa.localeCompare(z.nameJa, 'ja'))
                    .map((c) => (
                      <option key={c.companyId} value={c.companyId} disabled={slots.includes(c.companyId)}>
                        {c.nameJa}（{countryName(c.headquartersCountry)}）
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>
          <Segmented<DisplayCcy> label="表示する通貨" value={ccy} onChange={(v) => setParam('ccy', v === 'JPY' ? '' : v)} options={DISPLAY_CCY} />
        </div>

        {chosen.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {chosen.map(({ slot, c }) => (
              <li key={c.companyId} className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface-solid pl-3 pr-1 py-1 text-sm">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: SLOT_COLORS[slot] }} />
                <Flag code={c.headquartersCountry} className="!w-5 !h-3.5" />
                <b>{c.nameJa}</b>
                <button type="button" onClick={() => remove(slot)} className="w-6 h-6 rounded-full text-muted hover:bg-chip hover:text-ink" aria-label={`${c.nameJa}を外す`}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        {!byIndustry ? (
          <p className="text-muted text-sm">読み込み中…</p>
        ) : chosen.length === 0 ? (
          <section className="glass rounded-2xl border border-line p-8 text-center text-sm text-muted">
            比較する企業を上の一覧から選んでください（{MAX}社まで）。業界地図の企業パネルや
            <Link to="/ranking" className="text-accent hover:underline">ランキング</Link>
            からも追加できます。
          </section>
        ) : (
          <>
            <CompareTable chosen={chosen} ccy={ccy} countryName={countryName} fx={fx} />
            <TrendSection chosen={chosen} ccy={ccy} metric={chartMetric} onMetric={(k) => setParam('metric', k === 'revenue' ? '' : k)} fx={fx} />
          </>
        )}

        <FinanceNotes fx={fx} />
      </div>
    </main>
  );
}

type Chosen = { slot: number; c: Company }[];
type Fx = ReturnType<typeof useFinanceData>['fx'];

function CompareTable({ chosen, ccy, countryName, fx }: { chosen: Chosen; ccy: DisplayCcy; countryName: (c: string) => string; fx: Fx }) {
  const money = (c: Company, k: MetricKey): ReactNode => {
    const q = latestOf(c, k);
    if (!q) return <Missing>未取得</Missing>;
    const m = metricOf(k);
    if (!m.money) return <Cell main={fmtQ(q, false)} lines={[asOfText(q)]} />;
    const cv = convert(q, ccy, fx);
    if (!cv) return <Cell main={fmtQ(q)} lines={[asOfText(q), '換算レートなし（元の通貨で表示）']} warn />;
    return <Cell main={fmtValue(cv.value, cv.ccy)} lines={[cv.rate ? `元の値 ${fmtQ(q)}` : null, asOfText(q), cv.rate ? rateText(cv.rate) : null]} />;
  };
  const ratioCell = (c: Company, a: MetricKey, b: MetricKey) => {
    const r = ratio(latestOf(c, a), latestOf(c, b));
    const q = latestOf(c, b);
    return r == null ? <Missing>計算できません</Missing> : <Cell main={`${r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(1)}%`} lines={[q ? asOfText(q) : null]} />;
  };
  const growth = (c: Company) => {
    const g = yoy(historyOf(c, 'revenue'));
    return g ? <Cell main={pct(g.rate)} lines={[`${yearOf(g.from.asOf)}年 → ${yearOf(g.to.asOf)}年（元の通貨）`]} /> : <Missing>計算できません</Missing>;
  };

  const rows: { label: string; note?: string; cell: (c: Company) => ReactNode }[] = [
    { label: '本社所在国', cell: (c) => countryName(c.headquartersCountry) },
    { label: '上場', cell: (c) => (c.listingStatus === 'listed' ? c.listings.map((l) => `${l.ticker}（${l.market}）`).join('、') || '上場' : '非上場') },
    { label: '設立年', cell: (c) => (c.wikidata?.foundedYear ? `${c.wikidata.foundedYear}年` : <Missing>未取得</Missing>) },
    ...METRICS.map((m) => ({ label: m.labelJa, cell: (c: Company) => money(c, m.key) })),
    { label: '営業利益率', note: '営業利益 ÷ 売上高（同じ時点の値どうし）', cell: (c: Company) => ratioCell(c, 'operatingIncome', 'revenue') },
    { label: '純利益率', note: '純利益 ÷ 売上高（同じ時点の値どうし）', cell: (c: Company) => ratioCell(c, 'netIncome', 'revenue') },
    { label: '売上高の伸び', note: '直近2年が続いているときの前年比', cell: growth },
  ];

  return (
    <section className="glass rounded-2xl border border-line p-4 md:p-5">
      <h2 className="font-bold mb-3">
        財務指標の比較
        <span className="ml-2 text-xs font-normal text-muted">
          {ccy === 'ORIG' ? '各社の元の通貨のまま表示' : `${ccy === 'USD' ? '米ドル' : '円'}に換算（各値の時点の年の平均レート）`}
        </span>
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
          <thead>
            <tr>
              <th className="w-32" />
              {chosen.map(({ slot, c }) => (
                <th key={c.companyId} className="text-left font-bold px-3 py-2 border-b border-line-strong align-bottom">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: SLOT_COLORS[slot] }} />
                    {c.nameJa}
                  </span>
                  <span className="block text-[11px] font-normal text-muted">{c.nameEn}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-line-soft align-top">
                <th scope="row" className="text-left text-xs font-bold text-muted px-2 py-2.5">
                  {r.label}
                  {r.note && <span className="block font-normal text-[10px] text-faint leading-snug mt-0.5">{r.note}</span>}
                </th>
                {chosen.map(({ c }) => (
                  <td key={c.companyId} className="px-3 py-2.5">{r.cell(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Cell({ main, lines, warn }: { main: ReactNode; lines: (string | null)[]; warn?: boolean }) {
  return (
    <div>
      <b className="tabular-nums">{main}</b>
      {lines.filter(Boolean).map((l, i) => (
        <span key={i} className={`block text-[11px] leading-snug ${warn && i === lines.filter(Boolean).length - 1 ? 'text-warn' : 'text-faint'}`}>{l}</span>
      ))}
    </div>
  );
}

function TrendSection({ chosen, ccy, metric, onMetric, fx }: { chosen: Chosen; ccy: DisplayCcy; metric: MetricKey; onMetric: (k: MetricKey) => void; fx: Fx }) {
  const m = metricOf(metric);
  // 元の通貨のままでは、通貨が違う企業を1本の軸に並べられない
  const currencies = new Set(chosen.flatMap(({ c }) => historyOf(c, metric).map((q) => q.currency ?? '')));
  const mixed = m.money && ccy === 'ORIG' && currencies.size > 1;
  const target: DisplayCcy = m.money ? ccy : 'ORIG';

  let dropped = 0;
  const series: LineSeries[] = chosen.map(({ slot, c }) => {
    const points = new Map<number, { value: number; valueText: string; sub: string }>();
    for (const q of historyOf(c, metric)) {
      const cv = convert(q, target, fx);
      if (!cv) {
        dropped++;
        continue;
      }
      points.set(yearOf(q.asOf), {
        value: cv.value,
        valueText: fmtValue(cv.value, cv.ccy, m.money),
        sub: cv.rate ? `${asOfText(q)}・元の値 ${fmtQ(q)}・${rateText(cv.rate)}` : asOfText(q),
      });
    }
    return { id: c.companyId, name: c.nameJa, color: SLOT_COLORS[slot], points };
  });
  const ys = series.flatMap((s) => [...s.points.keys()]);
  const years: number[] = [];
  if (ys.length) for (let y = Math.min(...ys); y <= Math.max(...ys); y++) years.push(y);
  const noData = series.filter((s) => s.points.size === 0).map((s) => s.name);
  const unit = m.money ? (target === 'USD' ? '米ドル' : target === 'JPY' ? '円' : ccyJa([...currencies][0])) : '人';

  return (
    <section className="glass rounded-2xl border border-line p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="font-bold">
          業績の推移
          <span className="ml-2 text-xs font-normal text-muted">単位：{unit}</span>
        </h2>
        <div className="ml-auto flex flex-wrap gap-1">
          {METRICS.map((x) => (
            <button
              key={x.key}
              type="button"
              onClick={() => onMetric(x.key)}
              aria-pressed={x.key === metric}
              className={`px-3 py-1 rounded-md text-[13px] font-semibold ${x.key === metric ? 'btn-grad' : 'text-ink-2 hover:bg-chip border border-line'}`}
            >
              {x.labelJa}
            </button>
          ))}
        </div>
      </div>
      {mixed ? (
        <p className="text-sm text-muted py-8 text-center">通貨が違う企業は、元の通貨のままでは1つのグラフに並べられません。上の「表示する通貨」で米ドルか円を選んでください。</p>
      ) : years.length === 0 ? (
        <p className="text-sm text-muted py-8 text-center">選んだ企業には、{m.labelJa}の推移の登録がありません。</p>
      ) : (
        <CompareLines series={series} years={years} caption={`${m.labelJa}の推移（${unit}）`} />
      )}
      <ul className="mt-3 text-[11px] text-faint leading-relaxed space-y-0.5">
        <li>・各年の値は、有価証券報告書（EDINET）の値がある企業はその値（決算期ごと）、ほかの企業は Wikidata に登録がある年だけです。値の無い年は線を切っています（推測で補っていません）。</li>
        {m.money && target !== 'ORIG' && <li>・各年の値を、その年の平均レートで換算しています（為替の動きも推移に含まれます）。</li>}
        {dropped > 0 && <li>・換算レートの無い年の値 {dropped}件は表示していません。</li>}
        {noData.length > 0 && !mixed && (
          <li>
            ・推移の登録なし：
            {noData.map((n, i) => (
              <span key={n}>
                {i > 0 && '、'}
                {n}
              </span>
            ))}
          </li>
        )}
      </ul>
    </section>
  );
}
