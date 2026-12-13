// 世界比較（要件 8.7・第7段階）。国別の掲載企業数・産業規模・経済指標を、世界地図・横棒・推移で比べる。
// - 統計の単位・年・定義・出典を必ず表示する。国どうしは同じ年の値で比べる（年がそろわない国は「この年の値なし」）。
// - 掲載企業数を、その国に実在する企業の総数として扱わない。
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFinanceData } from '../hooks/useFinanceData';
import { useJson } from '../hooks/useJson';
import { Flag } from '../components/common/Flag';
import { RankBars, type RankRow } from '../components/charts/RankBars';
import { WorldMap, type MapValue } from '../components/charts/WorldMap';
import { CompareLines, type LineSeries } from '../components/charts/CompareLines';
import { TableView } from '../components/charts/ChartParts';
import { Segmented, selectCls } from '../components/finance/FinanceParts';
import { DataAsOf } from '../components/common/DataAsOf';
import type { Company, IndustryStats, WorldStats, YearValues } from '../types/data';
import { ccyJa, convert, fmtValue, latestOf } from '../utils/finance';
import { at, cagr, commonYear, fmtStat, fromLocal, fromUsd, pctText, type StatCcy } from '../utils/stats';

const COLORS = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)'];
type Scope = 'all' | 'map';

interface Metric {
  key: string;
  labelJa: string;
  groupJa: string;
  unit: 'USD' | 'LOCAL' | '%' | 'persons' | 'companies';
  definitionJa: string;
  sourceJa: string;
  sourceUrl: string | null;
  originJa?: string | null;
  worldShare: boolean;
  byCountry: Record<string, YearValues>; // ISO2 → 年 → 値（単位は unit のまま）
}

export function WorldPage() {
  const [sp, setSp] = useSearchParams();
  const { byIndustry, fx: fxG5a, countryName, error } = useFinanceData();
  const world = useJson<WorldStats>('stats/world.json');
  const indId = sp.get('industry') ?? byIndustry?.[0]?.industry.industryId ?? 'semiconductor';
  const istats = useJson<IndustryStats>(`stats/industries/${indId}.json`);
  const ind = byIndustry?.find((b) => b.industry.industryId === indId) ?? byIndustry?.[0];
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k === 'metric') n.delete('year');
    setSp(n, { replace: true });
  };
  const ccy: StatCcy = sp.get('ccy') === 'USD' ? 'USD' : 'JPY';
  const scope: Scope = sp.get('scope') === 'map' ? 'map' : 'all';

  // 国の一覧（ISO2 → 名前・数字コード）
  const cmap = useMemo(() => new Map((world.data?.countries ?? []).map((c) => [c.iso2, c])), [world.data]);
  const nameJa = (iso2: string) => countryName(iso2) !== iso2 ? countryName(iso2) : (cmap.get(iso2)?.nameJa ?? iso2);
  const onMap = useMemo(() => {
    const m = new Map<string, Company[]>();
    for (const c of ind?.companies ?? []) m.set(c.headquartersCountry, [...(m.get(c.headquartersCountry) ?? []), c]);
    return m;
  }, [ind]);

  // 選べる指標
  const metrics = useMemo<Metric[]>(() => {
    const out: Metric[] = [];
    if (ind) {
      const byCountry: Record<string, YearValues> = {};
      const y = String(new Date().getFullYear());
      onMap.forEach((cs, iso2) => (byCountry[iso2] = { [y]: cs.length }));
      out.push({
        key: 'companies',
        labelJa: '掲載企業数',
        groupJa: 'この業界地図',
        unit: 'companies',
        definitionJa: `${ind.industry.nameJa}の業界地図に載っている企業の数（本社の国別）。その国に実在する企業の総数ではありません。`,
        sourceJa: 'この業界地図（管理者が選んだ掲載企業）',
        sourceUrl: null,
        worldShare: false,
        byCountry,
      });
    }
    const st = istats.data?.stan;
    if (st) {
      for (const m of st.measures) {
        const v = st.values[m.id];
        if (!v) continue;
        out.push({
          key: `stan:${m.id}`,
          labelJa: `${m.labelJa}（${istats.data!.isic}）`,
          groupJa: `産業規模：${istats.data!.isicLabelJa ?? ''}`,
          unit: m.id === 'EMP' ? 'persons' : 'LOCAL',
          definitionJa: `${m.definitionJa}${istats.data!.isicNoteJa ? ' ' + istats.data!.isicNoteJa : ''}`,
          sourceJa: st.datasetJa,
          sourceUrl: st.datasetUrl,
          worldShare: false,
          byCountry: v,
        });
      }
    }
    for (const w of world.data?.indicators ?? []) {
      out.push({
        key: `wb:${w.id}`,
        labelJa: w.labelJa,
        groupJa: '国の経済指標（全産業共通）',
        unit: w.unit,
        definitionJa: w.definitionJa,
        sourceJa: `${world.data!.datasetJa}「${w.nameEn ?? w.id}」`,
        sourceUrl: w.url,
        originJa: w.originJa,
        worldShare: w.worldShare,
        byCountry: world.data!.values[w.id] ?? {},
      });
    }
    return out;
  }, [ind, onMap, istats.data, world.data]);

  const metric = metrics.find((m) => m.key === sp.get('metric')) ?? metrics.find((m) => m.key === 'stan:P1') ?? metrics[0];
  const money = metric?.unit === 'USD' || metric?.unit === 'LOCAL';
  const fx = world.data?.fx ?? {};

  // 年（多くの国でそろう新しい年が既定）
  const years = useMemo(() => {
    if (!metric) return [];
    return [...new Set(Object.values(metric.byCountry).flatMap((yv) => Object.keys(yv).map(Number)))].sort((a, b) => b - a);
  }, [metric]);
  const defYear = metric ? commonYear(metric.byCountry) : null;
  const year = Number(sp.get('year')) && years.includes(Number(sp.get('year'))) ? Number(sp.get('year')) : defYear;

  // 表示単位に直した値（換算できない国は noRate に入れる）
  const calc = useMemo(() => {
    if (!metric || year == null) return null;
    const rows: { iso2: string; value: number; raw: number; note: string }[] = [];
    const noValue: string[] = [];
    const noRate: string[] = [];
    const pool = Object.keys(metric.byCountry).filter((c) => scope === 'all' || onMap.has(c));
    for (const iso2 of pool) {
      const raw = at(metric.byCountry[iso2], year);
      if (raw == null) {
        noValue.push(iso2);
        continue;
      }
      let value = raw;
      let note = '';
      if (metric.unit === 'LOCAL') {
        const c = fromLocal(raw, iso2, year, fx, ccy);
        if (!c) {
          noRate.push(iso2);
          continue;
        }
        value = c.value;
        const cur = cmap.get(iso2)?.currency ?? '';
        note =
          iso2 === (ccy === 'JPY' ? 'JP' : 'US')
            ? ''
            : `元の値 ${cur ? fmtValue(raw, cur) : `${raw.toLocaleString('ja-JP', { maximumSignificantDigits: 4 })}（自国通貨）`}` +
              (iso2 === 'US' ? '' : `・1ドル=${c.rate.toLocaleString('ja-JP', { maximumSignificantDigits: 6 })}${cur ? ccyJa(cur) : ''}`);
      } else if (metric.unit === 'USD') {
        const v = fromUsd(raw, year, fx, ccy);
        if (v == null) {
          noRate.push(iso2);
          continue;
        }
        value = v;
      }
      rows.push({ iso2, value, raw, note });
    }
    rows.sort((a, b) => b.value - a.value);
    // 地図に企業が載っている国で、指標そのものに値が無い国（台湾・中国など）
    const missingOnMap = [...onMap.keys()].filter((c) => !metric.byCountry[c]);
    return { rows, noValue, noRate, missingOnMap };
  }, [metric, year, scope, onMap, fx, ccy, cmap]);

  const unitOut = money ? ccy : metric?.unit === 'persons' ? 'persons' : metric?.unit === 'companies' ? 'companies' : '%';
  const fmt = (v: number) => fmtStat(v, unitOut);
  const worldTotal = metric?.worldShare && year != null ? at(world.data?.world[metric.key.slice(3)], year) : null;
  const subOf = (iso2: string, raw: number, note: string) => {
    const parts: string[] = [];
    if (metric?.unit === 'companies') {
      parts.push((onMap.get(iso2) ?? []).map((c) => c.nameJa).join('、'));
    } else {
      if (worldTotal) parts.push(`世界の ${((raw / worldTotal) * 100).toFixed(1)}%`);
      const g = cagr(metric!.byCountry[iso2], year!, 5);
      if (g) parts.push(`5年の年平均成長率 ${pctText(g.rate)}（${g.from}→${g.to}年、${metric!.unit === 'LOCAL' ? '自国通貨' : metric!.unit === 'USD' ? '米ドル' : '値'}ベース）`);
      if (note) parts.push(note);
    }
    return parts.join('　');
  };

  const rankRows: RankRow[] = (calc?.rows ?? []).slice(0, scope === 'all' ? 25 : 50).map((r) => {
    const vt = fmt(r.value);
    const sub = subOf(r.iso2, r.raw, r.note);
    return {
      id: r.iso2,
      value: r.value,
      valueText: vt,
      sub,
      title: `${nameJa(r.iso2)}：${vt}（${year}年。${sub}）`,
      label: (
        <span className="inline-flex items-center gap-2 min-w-0">
          <Flag code={r.iso2} className="!w-5 !h-3.5 shrink-0" />
          <span className="truncate">{nameJa(r.iso2)}</span>
          {onMap.has(r.iso2) && scope === 'all' && metric?.unit !== 'companies' && <span className="text-[10px] text-accent font-bold shrink-0" title="この業界地図に企業が載っている国">掲載</span>}
        </span>
      ),
    };
  });

  // 地図の値（数字コードで結び付ける）
  const byNumeric = useMemo(() => {
    const m = new Map<string, MapValue>();
    for (const r of calc?.rows ?? []) {
      const num = cmap.get(r.iso2)?.numeric;
      if (num) m.set(num, { value: r.value, valueText: fmt(r.value), sub: `${metric?.unit === 'companies' ? '' : `${year}年`}${subOf(r.iso2, r.raw, r.note) ? '　' + subOf(r.iso2, r.raw, r.note) : ''}` });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calc, cmap, year, ccy]);
  const numToIso2 = useMemo(() => new Map((world.data?.countries ?? []).filter((c) => c.numeric).map((c) => [c.numeric!, c.iso2])), [world.data]);
  const highlight = useMemo(() => new Set([...onMap.keys()].map((c) => cmap.get(c)?.numeric).filter((x): x is string => !!x)), [onMap, cmap]);

  // 推移（4か国まで。既定は、地図に企業が載っている国のうち値の大きい4か国）
  const picked = (sp.get('countries') ?? '').split(',').filter(Boolean).slice(0, 4);
  const trendCountries = picked.length
    ? picked
    : (calc?.rows ?? []).filter((r) => onMap.has(r.iso2)).slice(0, 4).map((r) => r.iso2);
  const trendYears = [...years].reverse();
  const series: LineSeries[] = metric && metric.unit !== 'companies'
    ? trendCountries.map((iso2, i) => {
        const pts = new Map<number, { value: number; valueText: string; sub: string }>();
        for (const y of trendYears) {
          const raw = at(metric.byCountry[iso2], y);
          if (raw == null) continue;
          const v = metric.unit === 'LOCAL' ? fromLocal(raw, iso2, y, fx, ccy)?.value : metric.unit === 'USD' ? fromUsd(raw, y, fx, ccy) : raw;
          if (v == null) continue;
          pts.set(y, { value: v, valueText: fmt(v), sub: '' });
        }
        return { id: iso2, name: nameJa(iso2), color: COLORS[i], points: pts };
      })
    : [];
  const togglePick = (iso2: string) => {
    const cur = trendCountries;
    const next = cur.includes(iso2) ? cur.filter((c) => c !== iso2) : cur.length >= 4 ? cur : [...cur, iso2];
    set('countries', next.join(','));
  };

  // 国別の主要企業（売上高の大きい順に3社、円換算。値の時点は企業ごと）
  const majors = useMemo(() => {
    return [...onMap.entries()]
      .map(([iso2, cs]) => {
        const ranked = cs
          .map((c) => {
            const q = latestOf(c, 'revenue');
            const v = q ? convert(q, 'JPY', fxG5a) : null;
            return { c, v: v?.value ?? null };
          })
          .sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
        return { iso2, count: cs.length, top: ranked.slice(0, 3) };
      })
      .sort((a, b) => b.count - a.count);
  }, [onMap, fxG5a]);

  const caption = metric ? `${metric.labelJa}の国別比較（${metric.unit === 'companies' ? '現在' : `${year}年`}）` : '';
  const loading = !world.data || !byIndustry;

  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-5">
        <div>
          <p className="text-xs text-muted mb-1">ホーム / 世界比較</p>
          <h1 className="text-2xl font-bold">世界比較</h1>
          <p className="text-sm text-ink-2 mt-1">国ごとの掲載企業数・産業規模・経済指標を、地図とグラフで比べます。国どうしは同じ年の値で比べます。</p>
        </div>
        {(error || world.error) && <p className="text-red-600">{error ?? world.error}</p>}

        {/* 絞り込み（1行・全体に効く） */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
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
            <select className={selectCls} value={metric?.key ?? ''} onChange={(e) => set('metric', e.target.value)}>
              {[...new Set(metrics.map((m) => m.groupJa))].map((g) => (
                <optgroup key={g} label={g}>
                  {metrics.filter((m) => m.groupJa === g).map((m) => (
                    <option key={m.key} value={m.key}>{m.labelJa}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {metric && metric.unit !== 'companies' && (
            <label className="flex items-center gap-2">
              <span className="text-xs font-bold text-muted">年</span>
              <select className={selectCls} value={year ?? ''} onChange={(e) => set('year', e.target.value === String(defYear) ? '' : e.target.value)}>
                {years.map((y) => (
                  <option key={y} value={y}>{y}年{y === defYear ? '（多くの国でそろう最新年）' : ''}</option>
                ))}
              </select>
            </label>
          )}
          <Segmented<Scope>
            label="対象の国"
            value={scope}
            onChange={(v) => set('scope', v === 'all' ? '' : v)}
            options={[
              { key: 'all', labelJa: 'すべての国' },
              { key: 'map', labelJa: '地図に企業が載っている国' },
            ]}
          />
          {money && (
            <Segmented<StatCcy>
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

        {metric && (
          <section className="rounded-2xl border border-accent/30 bg-accent/5 px-5 py-4 text-sm leading-relaxed">
            <h2 className="font-bold mb-1.5">{metric.labelJa}</h2>
            <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 text-ink-2">
              <dt className="text-muted">定義</dt>
              <dd>{metric.definitionJa}</dd>
              <dt className="text-muted">単位</dt>
              <dd>
                {metric.unit === 'LOCAL'
                  ? `${ccy === 'JPY' ? '円' : '米ドル'}（各国の通貨の名目値を、その年の公定為替レートの年平均で換算。World Bank）`
                  : metric.unit === 'USD'
                    ? ccy === 'JPY'
                      ? '円（米ドルの名目値を、その年の円の公定為替レートの年平均で換算。World Bank）'
                      : '米ドル（名目）'
                    : metric.unit === '%'
                      ? '%'
                      : metric.unit === 'persons'
                        ? '人'
                        : '社'}
              </dd>
              {metric.unit !== 'companies' && (
                <>
                  <dt className="text-muted">年</dt>
                  <dd>{year}年（暦年。国によって会計年度の扱いが違う場合があります）</dd>
                </>
              )}
              <dt className="text-muted">出典</dt>
              <dd>
                {metric.sourceUrl ? (
                  <a href={metric.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{metric.sourceJa}</a>
                ) : (
                  metric.sourceJa
                )}
                {metric.originJa && `（${metric.originJa}）`}
                {metric.key.startsWith('wb:') && world.data && `　${world.data.retrievedAt} 取得`}
                {metric.key.startsWith('stan:') && istats.data?.stan && `　${istats.data.stan.retrievedAt} 取得`}
              </dd>
            </dl>
          </section>
        )}

        {loading ? (
          <p className="text-muted text-sm">読み込み中…</p>
        ) : metric && calc ? (
          <>
            <section className="glass rounded-2xl border border-line p-4 md:p-5">
              <h2 className="font-bold mb-3">
                世界地図：{caption}
                <span className="ml-2 text-xs font-normal text-muted">単位：{money ? (ccy === 'JPY' ? '円' : '米ドル') : unitOut === 'persons' ? '人' : unitOut === 'companies' ? '社' : '%'}</span>
              </h2>
              <WorldMap
                byNumeric={byNumeric}
                nameOf={(num, fb) => (numToIso2.get(num) ? nameJa(numToIso2.get(num)!) : fb)}
                highlight={highlight}
                caption={`世界地図：${caption}`}
                legendFmt={fmt}
              />
            </section>

            <section className="glass rounded-2xl border border-line p-4 md:p-5">
              <h2 className="font-bold mb-1">国別比較グラフ：{caption}</h2>
              <p className="text-xs text-muted mb-3">
                {scope === 'all' ? `値の大きい順に上位${Math.min(25, calc.rows.length)}か国（全${calc.rows.length}か国）。` : '地図に企業が載っている国だけ。'}
                {worldTotal != null && `「世界の ○%」は世界全体（${fmt(fromUsd(worldTotal, year!, fx, ccy) ?? worldTotal)}）に占める割合。`}
              </p>
              {rankRows.length ? <RankBars rows={rankRows} caption={caption} /> : <p className="text-sm text-muted">この年の値がありません。</p>}
              <TableView
                caption={caption}
                head={['国', `${metric.labelJa}（${year}年）`, '世界に占める割合', '5年の年平均成長率']}
                rows={calc.rows.map((r) => {
                  const g = cagr(metric.byCountry[r.iso2], year!, 5);
                  return [nameJa(r.iso2), fmt(r.value), worldTotal ? `${((r.raw / worldTotal) * 100).toFixed(1)}%` : '—', g ? pctText(g.rate) : '—'];
                })}
              />
              <div className="mt-4 pt-3 border-t border-line text-xs text-muted leading-relaxed space-y-1">
                {calc.missingOnMap.length > 0 && (
                  <p>
                    <b className="text-ink-2">取得元に値が無い国（地図に企業が載っている国）：</b>
                    {calc.missingOnMap.map(nameJa).join('、')}
                    {metric.key.startsWith('stan:') && '（OECD STAN は OECD 加盟国などだけを収録）'}
                    {metric.key.startsWith('wb:') && calc.missingOnMap.includes('TW') && '（World Bank は台湾を収録していません）'}
                  </p>
                )}
                {calc.noValue.length > 0 && (
                  <p>
                    <b className="text-ink-2">{year}年の値が無い国：</b>
                    {calc.noValue.length}か国{calc.noValue.length <= 12 && `（${calc.noValue.map(nameJa).join('、')}）`}。年を変えると表示される場合があります。
                  </p>
                )}
                {calc.noRate.length > 0 && (
                  <p>
                    <b className="text-ink-2">換算レートが無いため除いた国：</b>
                    {calc.noRate.map(nameJa).join('、')}
                  </p>
                )}
              </div>
            </section>

            {series.length > 0 && (
              <section className="glass rounded-2xl border border-line p-4 md:p-5">
                <h2 className="font-bold mb-1">推移：{metric.labelJa}</h2>
                <p className="text-xs text-muted mb-2">4か国まで選べます。値の無い年は線を切っています（補っていません）。</p>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {[...new Set([...onMap.keys(), ...trendCountries])]
                    .filter((c) => metric.byCountry[c])
                    .map((c) => {
                      const on = trendCountries.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={on}
                          onClick={() => togglePick(c)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line-strong text-muted hover:text-ink'}`}
                        >
                          <Flag code={c} className="!w-4 !h-3" />
                          {nameJa(c)}
                        </button>
                      );
                    })}
                  <select className={`${selectCls} !py-0.5 !text-xs`} value="" onChange={(e) => e.target.value && togglePick(e.target.value)} aria-label="ほかの国を追加">
                    <option value="">ほかの国を追加…</option>
                    {Object.keys(metric.byCountry)
                      .filter((c) => !onMap.has(c))
                      .sort((a, b) => nameJa(a).localeCompare(nameJa(b), 'ja'))
                      .map((c) => (
                        <option key={c} value={c}>{nameJa(c)}</option>
                      ))}
                  </select>
                </div>
                <CompareLines series={series} years={trendYears} caption={`${metric.labelJa}の推移`} />
              </section>
            )}
          </>
        ) : null}

        {/* 国別の主要企業 */}
        {ind && (
          <section className="glass rounded-2xl border border-line p-4 md:p-5">
            <h2 className="font-bold mb-1">国別の掲載企業と主要企業（{ind.industry.nameJa}）</h2>
            <p className="text-xs text-muted mb-3">
              この業界地図に載っている企業を本社の国で分けたものです。<b>掲載企業数は、その国に実在する企業の総数ではありません。</b>
              主要企業は売上高（Wikidata の登録値を円換算、値の時点は企業ごと）の大きい順に3社。
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted border-b border-line">
                    <th className="py-2 pr-3">国</th>
                    <th className="py-2 pr-3 text-right">掲載企業数</th>
                    <th className="py-2">主要企業</th>
                  </tr>
                </thead>
                <tbody>
                  {majors.map((m) => (
                    <tr key={m.iso2} className="border-b border-line-soft">
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <Flag code={m.iso2} className="!w-5 !h-3.5" />
                          {nameJa(m.iso2)}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{m.count}社</td>
                      <td className="py-2">
                        {m.top.map((t, i) => (
                          <span key={t.c.companyId}>
                            {i > 0 && '、'}
                            <Link to={`/compare?ids=${t.c.companyId}`} className="hover:text-accent">{t.c.nameJa}</Link>
                          </span>
                        ))}
                        {m.count > 3 && <span className="text-faint">　ほか{m.count - 3}社</span>}
                        <Link to={`/ranking?industry=${ind.industry.industryId}&country=${m.iso2}`} className="ml-3 text-xs text-accent hover:underline whitespace-nowrap">ランキング →</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 市場シェア・市場規模は業界統計へ */}
        {ind && (
          <section className="glass rounded-2xl border border-line p-4 md:p-5 text-sm">
            <h2 className="font-bold mb-1">国別の市場シェア・世界市場規模</h2>
            <p className="text-ink-2 leading-relaxed">
              市場シェアは、出典で確かめた根拠のある数値だけを載せます。
              {istats.data && istats.data.entries.filter((e) => e.kind === 'market_share').length === 0 && <b>{ind.industry.nameJa}は現在、無料で再配布できる市場シェアが無いため未取得です。</b>}
            </p>
            <Link to={`/industry/${ind.industry.industryId}/stats`} className="inline-block mt-2 text-accent hover:underline">
              {ind.industry.nameJa}の業界統計を見る →
            </Link>
          </section>
        )}

        <section className="glass rounded-2xl border border-line p-5 text-xs text-ink-2 leading-relaxed space-y-2">
          <h2 className="text-sm font-bold text-ink">出典と注意</h2>
          <p>
            <b>国の経済指標：</b>
            <a href="https://data.worldbank.org/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">World Bank, World Development Indicators</a>
            （CC BY 4.0）。円への換算と「世界に占める割合」「成長率」は当サイトで計算しました。
          </p>
          {istats.data?.stan && (
            <p>
              <b>産業規模：</b>
              <a href={istats.data.stan.datasetUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">OECD STAN Database for Structural Analysis（2025年版）</a>
              （CC BY 4.0）。{istats.data.isicLabelJa}。{istats.data.isicNoteJa} 自国通貨の値を World Bank の公定為替レートで換算しました（換算は当サイト）。
            </p>
          )}
          <p>
            <b>国名・地図：</b>
            {world.data?.countryNamesNoteJa} 国の形は Natural Earth（パブリックドメイン）の 1:110m データ（world-atlas）。国境・帰属についての立場を示すものではありません。
          </p>
          <p>
            <b>使っていない統計：</b>品目別の貿易統計（国連 Comtrade）と世界の半導体市場統計（WSTS）は、利用条件で再配布・転載が制限されているため載せていません。
          </p>
          <DataAsOf variant="text" />
        </section>
      </div>
    </main>
  );
}
