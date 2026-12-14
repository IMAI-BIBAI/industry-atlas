// ランキング（業界ランキング・国別ランキング）。対象範囲・時点・通貨・換算レートを必ず表示する。
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFinanceData } from '../hooks/useFinanceData';
import { Flag } from '../components/common/Flag';
import { RankBars, type RankRow } from '../components/charts/RankBars';
import { FinanceNotes, Segmented, selectCls } from '../components/finance/FinanceParts';
import type { Company, MetricKey, QuantityValue } from '../types/data';
import { asOfText, convert, fmtQ, fmtValue, latestOf, METRICS, metricOf, rateText, yearOf, type Converted, type DisplayCcy } from '../utils/finance';

type View = 'company' | 'country';
interface Entry {
  c: Company;
  q: QuantityValue;
  conv: Converted;
}

export function RankingPage() {
  const [sp, setSp] = useSearchParams();
  const { byIndustry, fx, countryName, error } = useFinanceData();
  const indId = sp.get('industry') ?? byIndustry?.[0]?.industry.industryId ?? '';
  const metric = (sp.get('metric') as MetricKey) || 'revenue';
  const ccy = (sp.get('ccy') as DisplayCcy) === 'USD' ? 'USD' : 'JPY'; // 円が基準
  const view: View = sp.get('view') === 'country' ? 'country' : 'company';
  const country = sp.get('country') ?? '';
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
  };

  const ind = byIndustry?.find((b) => b.industry.industryId === indId) ?? byIndustry?.[0];
  const m = metricOf(metric);

  const calc = useMemo(() => {
    if (!ind) return null;
    const pool = ind.companies.filter((c) => !country || c.headquartersCountry === country);
    const ranked: Entry[] = [];
    const noValue: Company[] = [];
    const noRate: { c: Company; q: QuantityValue }[] = [];
    for (const c of pool) {
      const q = latestOf(c, metric);
      if (!q) {
        noValue.push(c);
        continue;
      }
      const conv = convert(q, m.money ? ccy : 'ORIG', fx);
      if (!conv) noRate.push({ c, q });
      else ranked.push({ c, q, conv });
    }
    ranked.sort((a, b) => b.conv.value - a.conv.value);
    const years = ranked.map((e) => yearOf(e.q.asOf));
    return { pool, ranked, noValue, noRate, yMin: Math.min(...years), yMax: Math.max(...years) };
  }, [ind, country, metric, m.money, ccy, fx]);

  // 国別：国ごとの合計（値のある企業だけ）
  const byCountry = useMemo(() => {
    if (!calc || !ind) return [];
    const g = new Map<string, { total: number; members: Entry[]; onMap: number }>();
    for (const c of ind.companies) {
      const k = c.headquartersCountry;
      if (!g.has(k)) g.set(k, { total: 0, members: [], onMap: 0 });
      g.get(k)!.onMap++;
    }
    for (const e of calc.ranked) {
      const x = g.get(e.c.headquartersCountry)!;
      x.total += e.conv.value;
      x.members.push(e);
    }
    return [...g.entries()].filter(([, x]) => x.members.length).sort((a, b) => b[1].total - a[1].total);
  }, [calc, ind]);

  const countriesOnMap = useMemo(() => [...new Set(ind?.companies.map((c) => c.headquartersCountry) ?? [])].sort((a, b) => countryName(a).localeCompare(countryName(b), 'ja')), [ind, countryName]);

  const ccyJaLabel = m.money ? (ccy === 'USD' ? '米ドル' : '円') : '';
  const rows: RankRow[] =
    view === 'company'
      ? (calc?.ranked ?? []).map((e) => {
          const vt = fmtValue(e.conv.value, e.conv.ccy, m.money);
          const sub = [asOfText(e.q), e.conv.rate ? `元の値 ${fmtQ(e.q)}・${rateText(e.conv.rate)}` : null].filter(Boolean).join('　');
          return {
            id: e.c.companyId,
            value: e.conv.value,
            valueText: vt,
            sub,
            title: `${e.c.nameJa}：${vt}（${sub}）`,
            label: (
              <Link to={`/compare?ids=${e.c.companyId}`} className="inline-flex items-center gap-2 hover:text-accent min-w-0" title="企業比較で開く">
                <Flag code={e.c.headquartersCountry} className="!w-5 !h-3.5 shrink-0" />
                <span className="truncate">{e.c.nameJa}</span>
              </Link>
            ),
          };
        })
      : byCountry.map(([code, x]) => {
          const vt = fmtValue(x.total, m.money ? ccy : '', m.money);
          const sub = `${x.members.length}社の合計（地図に載っている${x.onMap}社のうち値がある企業）：${x.members.map((e) => e.c.nameJa).join('、')}`;
          return {
            id: code,
            value: x.total,
            valueText: vt,
            sub,
            title: `${countryName(code)}：${vt}（${sub}）`,
            label: (
              <span className="inline-flex items-center gap-2 min-w-0">
                <Flag code={code} className="!w-5 !h-3.5 shrink-0" />
                <span className="truncate">{countryName(code)}</span>
              </span>
            ),
          };
        });

  const caption = `${ind?.industry.nameJa ?? ''}の${m.labelJa}ランキング（${view === 'company' ? '企業' : '国別'}）`;

  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-5">
        <div>
          <p className="text-xs text-muted mb-1">ホーム / ランキング</p>
          <h1 className="text-2xl font-bold">ランキング</h1>
        </div>
        {error && <p className="text-red-600">{error}</p>}

        {/* 絞り込み（1行・全体に効く） */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Segmented<View>
            label="種類"
            value={view}
            onChange={(v) => set('view', v === 'company' ? '' : v)}
            options={[
              { key: 'company', labelJa: '業界ランキング' },
              { key: 'country', labelJa: '国別ランキング' },
            ]}
          />
          <label className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted">業界</span>
            <select className={selectCls} value={ind?.industry.industryId ?? ''} onChange={(e) => set('industry', e.target.value)}>
              {byIndustry?.map((b) => (
                <option key={b.industry.industryId} value={b.industry.industryId}>{b.industry.nameJa}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted">指標</span>
            <select className={selectCls} value={metric} onChange={(e) => set('metric', e.target.value === 'revenue' ? '' : e.target.value)}>
              {METRICS.map((x) => (
                <option key={x.key} value={x.key}>{x.labelJa}</option>
              ))}
            </select>
          </label>
          {view === 'company' && (
            <label className="flex items-center gap-2">
              <span className="text-xs font-bold text-muted">本社の国</span>
              <select className={selectCls} value={country} onChange={(e) => set('country', e.target.value)}>
                <option value="">すべて</option>
                {countriesOnMap.map((c) => (
                  <option key={c} value={c}>{countryName(c)}</option>
                ))}
              </select>
            </label>
          )}
          {m.money && (
            <Segmented<'USD' | 'JPY'>
              label="通貨"
              value={ccy}
              onChange={(v) => set('ccy', v === 'JPY' ? '' : v)}
              options={[
                { key: 'JPY', labelJa: '円' },
                { key: 'USD', labelJa: '米ドル' },
              ]}
            />
          )}
        </div>

        {calc && ind && (
          <section className="rounded-2xl border border-accent/30 bg-accent/5 px-5 py-4 text-sm leading-relaxed">
            <h2 className="font-bold mb-1.5">このランキングの対象範囲</h2>
            <ul className="space-y-0.5 text-ink-2">
              <li>
                ・対象：<b>{ind.industry.nameJa}の業界地図に載っている{ind.companies.length}社</b>
                {view === 'company' && country && <>のうち、本社が<b>{countryName(country)}</b>の{calc.pool.length}社</>}
                （業界全体の全企業ではありません）
              </li>
              <li>
                ・順位に入った企業：<b>{calc.ranked.length}社</b>（{m.labelJa}の値があり{m.money ? '、換算できた' : ''}企業）
                {view === 'country' && <>。国ごとに、その国に本社がある企業の値を合計</>}
              </li>
              {calc.ranked.length > 0 && (
                <li>
                  ・値の時点：<b>{calc.yMin === calc.yMax ? `${calc.yMin}年` : `${calc.yMin}〜${calc.yMax}年`}</b>
                  {calc.yMin !== calc.yMax && '（企業ごとに最新の値の時点が違うため、同じ年どうしの比較ではありません）'}
                </li>
              )}
              {m.money ? (
                <li>
                  ・通貨：<b>{ccyJaLabel}</b>に換算（各社の値の時点の年の平均レート、FRB G.5A）
                </li>
              ) : (
                <li>・単位：人（換算なし）</li>
              )}
              <li>・データ：日本企業は有価証券報告書（EDINET）の値、ほかの企業は Wikidata の登録値（決算書の値ではありません）。各社の時点の欄に「（有報）」とあるものが有価証券報告書の値です</li>
            </ul>
          </section>
        )}

        <section className="glass rounded-2xl border border-line p-4 md:p-5">
          <h2 className="font-bold mb-3">
            {caption}
            {m.money && <span className="ml-2 text-xs font-normal text-muted">単位：{ccyJaLabel}</span>}
          </h2>
          {!byIndustry ? (
            <p className="text-muted text-sm">読み込み中…</p>
          ) : rows.length ? (
            <RankBars rows={rows} caption={caption} />
          ) : (
            <p className="text-muted text-sm">条件に合う値がありません。</p>
          )}
          {calc && (calc.noValue.length > 0 || calc.noRate.length > 0) && (
            <div className="mt-4 pt-3 border-t border-line text-xs text-muted leading-relaxed space-y-1">
              {calc.noValue.length > 0 && (
                <p>
                  <b className="text-ink-2">順位に入っていない企業（{m.labelJa}が未取得）{calc.noValue.length}社：</b>
                  {calc.noValue.map((c) => c.nameJa).join('、')}
                </p>
              )}
              {calc.noRate.length > 0 && (
                <p>
                  <b className="text-ink-2">順位に入っていない企業（その年の換算レートなし）：</b>
                  {calc.noRate.map((x) => `${x.c.nameJa}（${fmtQ(x.q)}・${asOfText(x.q)}）`).join('、')}
                </p>
              )}
            </div>
          )}
        </section>

        <FinanceNotes fx={fx} />
      </div>
    </main>
  );
}
