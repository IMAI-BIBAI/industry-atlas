// 業界統計（要件 8.8・19章・第7段階）。世界市場規模・推移・成長率・生産量・販売量・輸出入額・市場シェア・国別統計。
// - 統計の単位・年・定義・出典を必ず表示する。取得できないものは「未取得」とその理由を書く（0 や推測で埋めない）。
// - 市場シェアは出典で確かめた根拠のある数値だけ。掲載企業の売上高合計を市場規模・シェアとして扱わない。
import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useJson } from '../hooks/useJson';
import { useFinanceData } from '../hooks/useFinanceData';
import { Flag } from '../components/common/Flag';
import { RankBars, type RankRow } from '../components/charts/RankBars';
import { CompareLines, type LineSeries } from '../components/charts/CompareLines';
import { TableView } from '../components/charts/ChartParts';
import { Segmented } from '../components/finance/FinanceParts';
import { DataAsOf } from '../components/common/DataAsOf';
import type { IndustryDetail, IndustryStats, SourceSummary, StatEntry, WorldStats } from '../types/data';
import { convert, latestOf, yearOf } from '../utils/finance';
import { at, cagr, commonYear, fmtStat, fromLocal, pctText, SHARE_BASIS_JA, STAT_KIND_JA, type StatCcy } from '../utils/stats';
import { formatAsOf } from '../utils/format';

type Measure = 'P1' | 'B1G' | 'EMP';

export function IndustryStatsPage() {
  const { industryId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const detail = useJson<IndustryDetail>(`industries/${industryId}.json`);
  const stats = useJson<IndustryStats>(`stats/industries/${industryId}.json`);
  const world = useJson<WorldStats>('stats/world.json');
  const sources = useJson<SourceSummary[]>('sources/index.json');
  const { byIndustry, fx: fxG5a, countryName } = useFinanceData();
  const companies = byIndustry?.find((b) => b.industry.industryId === industryId)?.companies ?? [];
  const ccy: StatCcy = sp.get('ccy') === 'USD' ? 'USD' : 'JPY';
  const measure = (['P1', 'B1G', 'EMP'].includes(sp.get('m') ?? '') ? sp.get('m') : 'P1') as Measure;
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
  };
  const cmap = useMemo(() => new Map((world.data?.countries ?? []).map((c) => [c.iso2, c])), [world.data]);
  const nameJa = (iso2: string) => (countryName(iso2) !== iso2 ? countryName(iso2) : (cmap.get(iso2)?.nameJa ?? iso2));
  const onMap = new Set(companies.map((c) => c.headquartersCountry));
  const srcName = (id: string) => sources.data?.find((s) => s.sourceId === id)?.provider ?? id;

  const entries = stats.data?.entries ?? [];
  const byKind = (k: StatEntry['kind']) => entries.filter((e) => e.kind === k);
  const fx = world.data?.fx ?? {};
  const ind = detail.data;

  // ---- 国別の産業規模（OECD STAN）----
  const stan = stats.data?.stan;
  const mdef = stan?.measures.find((m) => m.id === measure);
  const mvals = stan?.values[measure] ?? {};
  const year = commonYear(mvals);
  const stanRows = useMemo(() => {
    if (!stan || year == null) return { rows: [] as { iso2: string; value: number; raw: number; g: ReturnType<typeof cagr> }[], noValue: [] as string[] };
    const rows = [];
    const noValue = [];
    for (const [iso2, yv] of Object.entries(mvals)) {
      const raw = at(yv, year);
      if (raw == null) {
        noValue.push(iso2);
        continue;
      }
      const v = measure === 'EMP' ? raw : fromLocal(raw, iso2, year, fx, ccy)?.value;
      if (v == null) {
        noValue.push(iso2);
        continue;
      }
      rows.push({ iso2, value: v, raw, g: cagr(yv, year, 5) });
    }
    rows.sort((a, b) => b.value - a.value);
    return { rows, noValue };
  }, [stan, mvals, year, measure, fx, ccy]);
  const unitOut = measure === 'EMP' ? 'persons' : ccy;
  const stanCaption = mdef ? `${mdef.labelJa}（${stats.data?.isic}）の国別比較（${year}年）` : '';
  const stanRank: RankRow[] = stanRows.rows.slice(0, 20).map((r) => {
    const vt = fmtStat(r.value, unitOut);
    const sub = [r.g ? `5年の年平均成長率 ${pctText(r.g.rate)}（${r.g.from}→${r.g.to}年、自国通貨ベース）` : '5年前の値なし', onMap.has(r.iso2) ? '地図に企業が載っている国' : ''].filter(Boolean).join('　');
    return {
      id: r.iso2,
      value: r.value,
      valueText: vt,
      sub,
      title: `${nameJa(r.iso2)}：${vt}（${sub}）`,
      label: (
        <span className="inline-flex items-center gap-2 min-w-0">
          <Flag code={r.iso2} className="!w-5 !h-3.5 shrink-0" />
          <span className="truncate">{nameJa(r.iso2)}</span>
        </span>
      ),
    };
  });
  const stanMissing = [...onMap].filter((c) => !mvals[c]);

  // ---- 世界市場規模（管理者が登録した統計）----
  const market = byKind('market_size').filter((e) => e.scope === 'world').sort((a, b) => a.period.localeCompare(b.period));
  const mLatest = market[market.length - 1];
  const marketSeries: LineSeries[] =
    market.length >= 2
      ? [
          {
            id: 'market',
            name: '世界市場規模',
            color: 'var(--viz-1)',
            points: new Map(market.map((e) => [Number(e.period.slice(0, 4)), { value: e.value, valueText: entryValue(e), sub: '' }])),
          },
        ]
      : [];
  // 間の年も軸に入れる（値の無い年は線を切り、つながっているように見せない）
  const mYs = market.map((e) => Number(e.period.slice(0, 4)));
  const mYears = mYs.length ? Array.from({ length: Math.max(...mYs) - Math.min(...mYs) + 1 }, (_, i) => Math.min(...mYs) + i) : [];
  const mGrowth = market.length >= 2 ? (() => {
    const a = market[market.length - 2];
    const b = market[market.length - 1];
    const gap = Number(b.period.slice(0, 4)) - Number(a.period.slice(0, 4));
    return a.unit === b.unit && (a.currency ?? '') === (b.currency ?? '') && gap > 0 && a.value > 0 ? { rate: (b.value / a.value) ** (1 / gap) - 1, a, b } : null;
  })() : null;

  // ---- 掲載企業内の売上高の比率（市場シェアではない）----
  const inMap = useMemo(() => {
    const xs = companies
      .map((c) => {
        const q = latestOf(c, 'revenue');
        const v = q ? convert(q, 'JPY', fxG5a) : null;
        return q && v ? { c, y: yearOf(q.asOf), v: v.value } : null;
      })
      .filter((x): x is { c: (typeof companies)[number]; y: number; v: number } => !!x);
    // 同じ年の値どうしだけで比べる（いちばん多くの企業がそろう年）
    const cnt = new Map<number, number>();
    xs.forEach((x) => cnt.set(x.y, (cnt.get(x.y) ?? 0) + 1));
    const y = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0];
    const same = xs.filter((x) => x.y === y).sort((a, b) => b.v - a.v);
    const total = same.reduce((s, x) => s + x.v, 0);
    return { year: y, rows: same, total, others: xs.length - same.length, noValue: companies.length - xs.length };
  }, [companies, fxG5a]);

  if (detail.error || stats.error) {
    return <main className="flex-1 grid place-items-center text-muted">{detail.error ?? stats.error}</main>;
  }

  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-5">
        <div>
          <p className="text-xs text-muted mb-1">
            <Link to="/" className="hover:text-ink">ホーム</Link> / <Link to={`/industry/${industryId}`} className="hover:text-ink">{ind?.nameJa ?? industryId}</Link> / 業界統計
          </p>
          <h1 className="text-2xl font-bold">{ind?.nameJa ?? ''}の業界統計</h1>
          <p className="text-sm text-ink-2 mt-1">
            市場規模・生産・輸出入・市場シェア・国別の産業規模。値ごとに単位・年・定義・出典を示します。取得できないものは「未取得」と、その理由を書いています。
          </p>
          <div className="flex flex-wrap gap-3 mt-2 text-sm">
            <Link to={`/industry/${industryId}`} className="text-accent hover:underline">← 業界地図に戻る</Link>
            <Link to={`/world?industry=${industryId}`} className="text-accent hover:underline">世界比較で見る →</Link>
          </div>
        </div>

        {/* 1. 世界市場規模 */}
        <Section title="世界市場規模・推移・成長率">
          {mLatest ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
                <div>
                  <p className="text-xs text-muted">世界市場規模（{periodJa(mLatest.period)}）</p>
                  <p className="text-3xl font-extrabold tabular-nums">{entryValue(mLatest)}</p>
                </div>
                {mGrowth && (
                  <div>
                    <p className="text-xs text-muted">成長率（{periodJa(mGrowth.a.period)}→{periodJa(mGrowth.b.period)}、年平均）</p>
                    <p className="text-xl font-bold tabular-nums">{pctText(mGrowth.rate)}</p>
                  </div>
                )}
              </div>
              {marketSeries.length > 0 && <CompareLines series={marketSeries} years={mYears} caption="世界市場規模の推移" />}
              <EntryTable entries={market} srcName={srcName} nameJa={nameJa} />
            </div>
          ) : (
            <Missing>
              <p>
                <b>未取得</b>：{stats.data?.marketSizeStatusJa ?? '無料で再配布できる市場規模の統計が見つかっていません。'}
              </p>
              <p className="mt-1">掲載企業の売上高の合計は、世界市場規模の代わりにはしていません（掲載企業が業界全体を網羅していないため）。</p>
            </Missing>
          )}
          {(stats.data?.referenceLinks.length ?? 0) > 0 && (
            <div className="mt-4">
              <p className="text-xs font-bold text-muted mb-1">公式の発表（数値はリンク先で確認してください）</p>
              <ul className="text-sm space-y-1.5">
                {stats.data!.referenceLinks.map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{l.labelJa}</a>
                    <span className="block text-xs text-muted">{l.noteJa}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        {/* 2. 国別の産業規模（OECD STAN） */}
        <Section title={`国別の産業規模：${stats.data?.isicLabelJa ?? ''}`}>
          {stan && mdef ? (
            <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-3">
                <Segmented<Measure>
                  label="項目"
                  value={measure}
                  onChange={(v) => set('m', v === 'P1' ? '' : v)}
                  options={stan.measures.map((m) => ({ key: m.id, labelJa: m.labelJa }))}
                />
                {measure !== 'EMP' && (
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
              <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 text-[13px] text-ink-2 mb-4 rounded-xl bg-accent/5 border border-accent/20 px-4 py-3">
                <dt className="text-muted">定義</dt>
                <dd>{mdef.definitionJa}</dd>
                <dt className="text-muted">範囲</dt>
                <dd>
                  <b>{stats.data!.isicNoteJa}</b>
                </dd>
                <dt className="text-muted">単位</dt>
                <dd>{measure === 'EMP' ? '人' : `${ccy === 'JPY' ? '円' : '米ドル'}（${stan.currencyNoteJa}）`}</dd>
                <dt className="text-muted">年</dt>
                <dd>{year}年（多くの国で値がそろう最新年。上位20か国を表示）</dd>
                <dt className="text-muted">出典</dt>
                <dd>
                  <a href={stan.datasetUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{stan.datasetJa}</a>（CC BY 4.0）　{stan.retrievedAt} 取得
                </dd>
              </dl>
              <RankBars rows={stanRank} caption={stanCaption} />
              <TableView
                caption={stanCaption}
                head={['国', `${mdef.labelJa}（${year}年）`, '5年の年平均成長率（自国通貨）']}
                rows={stanRows.rows.map((r) => [nameJa(r.iso2), fmtStat(r.value, unitOut), r.g ? pctText(r.g.rate) : '—'])}
              />
              <p className="mt-3 text-xs text-muted leading-relaxed">
                {stanMissing.length > 0 && <>取得元に値が無い国（地図に企業が載っている国）：{stanMissing.map(nameJa).join('、')}（OECD STAN は OECD 加盟国などだけを収録）。</>}
                {stanRows.noValue.length > 0 && <>{year}年の値または換算レートが無い国：{stanRows.noValue.map(nameJa).join('、')}。</>}
              </p>
            </>
          ) : (
            <Missing>
              <b>未取得</b>：この業界に対応する産業統計がありません。
            </Missing>
          )}
        </Section>

        {/* 3. 生産量・販売量・輸出入額 */}
        <Section title="生産量・販売量・輸出入額">
          {byKind('production').length + byKind('sales').length + byKind('trade').length > 0 ? (
            <EntryTable entries={[...byKind('production'), ...byKind('sales'), ...byKind('trade')]} srcName={srcName} nameJa={nameJa} />
          ) : (
            <Missing>
              <p>
                <b>未取得</b>：再配布できる品目別の統計が見つかっていません。品目別の輸出入額（国連 Comtrade）は利用条件で再配布が制限されています。
                日本国内の生産量（経済産業省 生産動態統計）は、利用条件を確認したあとに管理ツールから登録できます。
              </p>
              <p className="mt-1">
                参考：国全体の ICT 財（半導体を含む電子部品・コンピュータ・通信機器など）の輸出入の割合は
                <Link to={`/world?industry=${industryId}&metric=wb:TX.VAL.ICTG.ZS.UN`} className="text-accent hover:underline mx-1">世界比較</Link>
                で見られます（半導体だけの値ではありません）。
              </p>
            </Missing>
          )}
        </Section>

        {/* 4. 市場シェア */}
        <Section title="市場シェア">
          {byKind('market_share').length > 0 ? (
            <EntryTable entries={byKind('market_share')} srcName={srcName} nameJa={nameJa} share />
          ) : (
            <Missing>
              <b>未取得</b>：出典で確かめられ、無料で再配布できる市場シェアがありません。根拠のない推計は載せません。
            </Missing>
          )}
          {inMap.rows.length > 0 && (
            <details className="mt-4 rounded-xl border border-dashed border-line-strong px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold">
                参考：掲載企業内の売上高の比率（<span className="text-warn">市場シェアではありません</span>）
              </summary>
              <p className="text-xs text-muted mt-2 leading-relaxed">
                この業界地図に載っている企業のうち、{inMap.year}年の売上高がある{inMap.rows.length}社の合計に占める割合です。
                企業全体の売上高で、半導体事業だけの売上高ではありません。掲載していない企業や、他の年の値しかない企業（{inMap.others}社）・値の無い企業（{inMap.noValue}社）は入っていません。
                売上高は Wikidata の登録値（円換算、FRB G.5A の年平均レート）。
              </p>
              <ol className="mt-2 text-sm space-y-0.5">
                {inMap.rows.slice(0, 15).map((x, i) => (
                  <li key={x.c.companyId} className="grid grid-cols-[1.8rem_1fr_auto_auto] gap-3 tabular-nums">
                    <span className="text-muted text-right">{i + 1}</span>
                    <span className="truncate">{x.c.nameJa}</span>
                    <span className="text-muted">{fmtStat(x.v, 'JPY')}</span>
                    <span className="font-semibold w-14 text-right">{((x.v / inMap.total) * 100).toFixed(1)}%</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </Section>

        {/* 5. ほかの統計 */}
        {byKind('other').length > 0 && (
          <Section title="その他の統計">
            <EntryTable entries={byKind('other')} srcName={srcName} nameJa={nameJa} />
          </Section>
        )}

        <section className="glass rounded-2xl border border-line p-5 text-xs text-ink-2 leading-relaxed space-y-2">
          <h2 className="text-sm font-bold text-ink">出典と注意</h2>
          <p>
            統計は、利用条件で再配布が認められている取得元のものだけを載せています。管理者が登録した統計は、出典で確認したもの（確認日つき）だけです。
            取得元ごとの利用条件は下の一覧のとおりです。
          </p>
          {sources.data && (
            <ul className="space-y-1">
              {sources.data
                .filter((s) => ['src-worldbank', 'src-oecd', 'src-un-comtrade', 'src-wsts', 'src-sia', 'src-meti-seidou', 'src-us-census'].includes(s.sourceId) || entries.some((e) => e.sourceId === s.sourceId))
                .map((s) => (
                  <li key={s.sourceId}>
                    <a href={s.documentUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{s.provider}</a>
                    ：{s.redistributionStatus === 'allowed' ? `使用（${s.licenseId ?? '利用条件確認済み'}）` : s.redistributionStatus === 'restricted' ? '不使用（転載・再配布が制限）' : '不使用（利用条件が未確認）'}
                  </li>
                ))}
            </ul>
          )}
          <DataAsOf variant="text" />
        </section>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="glass rounded-2xl border border-line p-4 md:p-5">
      <h2 className="font-bold mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Missing({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl bg-chip px-4 py-3 text-sm text-ink-2 leading-relaxed">{children}</div>;
}

const periodJa = (p: string) => (p.length === 7 ? formatAsOf(`${p}-01`) : `${p}年`);

function entryValue(e: StatEntry): string {
  if (e.unit === 'percent') return `${e.value}%`;
  if (e.unit === 'currency') return fmtStat(e.value, e.currency ?? '');
  return `${e.value.toLocaleString('ja-JP')}${e.unitLabelJa ?? ''}`;
}

/** 管理者が登録した統計の表（値・年・定義・集計方法・出典を1行に） */
function EntryTable({ entries, srcName, nameJa, share }: { entries: StatEntry[]; srcName: (id: string) => string; nameJa: (c: string) => string; share?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted border-b border-line">
            <th className="py-2 pr-3">項目</th>
            {share && <th className="py-2 pr-3">対象</th>}
            <th className="py-2 pr-3">範囲</th>
            <th className="py-2 pr-3 text-right">値</th>
            <th className="py-2 pr-3">時点</th>
            <th className="py-2">定義・出典</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.statId} className="border-b border-line-soft align-top">
              <td className="py-2 pr-3">
                <b>{e.labelJa}</b>
                <span className="block text-[11px] text-muted">{share && e.shareBasis ? SHARE_BASIS_JA[e.shareBasis] : STAT_KIND_JA[e.kind]}</span>
              </td>
              {share && <td className="py-2 pr-3">{e.subjectJa ?? e.companyId ?? (e.countryCode ? nameJa(e.countryCode) : '—')}</td>}
              <td className="py-2 pr-3 whitespace-nowrap">{e.scope === 'world' ? '世界' : nameJa(e.countryCode ?? '')}</td>
              <td className="py-2 pr-3 text-right font-semibold tabular-nums whitespace-nowrap">{entryValue(e)}</td>
              <td className="py-2 pr-3 whitespace-nowrap">{periodJa(e.period)}</td>
              <td className="py-2 text-xs text-ink-2 leading-relaxed">
                {e.definitionJa}
                {e.methodJa && <span className="block text-muted">集計方法：{e.methodJa}</span>}
                <span className="block text-muted">
                  出典：
                  <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{e.sourceTitleJa || srcName(e.sourceId)}</a>
                  {e.publishedAt && `（${e.publishedAt} 公表）`}
                  {e.verifiedAt && `　${e.verifiedAt} 確認`}
                </span>
                {e.noteJa && <span className="block text-muted">{e.noteJa}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
