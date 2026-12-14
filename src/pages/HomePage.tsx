import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useJson } from '../hooks/useJson';
import { useFinanceData } from '../hooks/useFinanceData';
import type { Company, IndustryCategory, Manifest } from '../types/data';
import { Flag } from '../components/common/Flag';
import { SampleBanner } from '../components/common/Header';
import { DataAsOf, formatYearMonth } from '../components/common/DataAsOf';

const REGIONS = [
  { code: 'JP', label: '日本' },
  { code: 'US', label: '米国' },
  { code: 'CN', label: '中国' },
  { code: 'TW', label: '台湾' },
  { code: 'KR', label: '韓国' },
  { code: 'EU', label: '欧州' },
  { code: 'IN', label: 'インド' },
];

export function HomePage() {
  const { data: industries } = useJson<IndustryCategory[]>('industries/index.json');
  // 公開中のすべての業界の企業（同じ企業が複数の業界に載るときは、最初の業界だけ）
  const { byIndustry } = useFinanceData();
  const companies = useMemo(() => {
    const seen = new Set<string>();
    const out: { c: Company; industryId: string }[] = [];
    for (const { industry, companies: cs } of byIndustry ?? []) {
      for (const c of cs) {
        if (seen.has(c.companyId)) continue;
        seen.add(c.companyId);
        out.push({ c, industryId: industry.industryId });
      }
    }
    return out;
  }, [byIndustry]);
  const semiCount = byIndustry?.find((x) => x.industry.industryId === 'semiconductor')?.companies.length;
  const { data: manifest } = useJson<Manifest>('manifest.json');
  const [q, setQ] = useState('');

  const results = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return { industries: [], companies: [] };
    return {
      industries: (industries ?? []).filter(
        (i) => i.nameJa.toLowerCase().includes(k) || i.nameEn.toLowerCase().includes(k) || i.examples.some((e) => e.toLowerCase().includes(k)),
      ),
      companies: companies.filter(
        ({ c }) =>
          c.nameJa.toLowerCase().includes(k) ||
          c.nameEn.toLowerCase().includes(k) ||
          c.aliases.some((a) => a.toLowerCase().includes(k)) ||
          c.listings.some((l) => l.ticker.toLowerCase().includes(k)),
      ),
    };
  }, [q, industries, companies]);

  return (
    <main className="flex-1 overflow-auto">
      <SampleBanner />
      {/* ヒーロー */}
      <section className="relative">
        <div className="max-w-6xl mx-auto px-6 pt-12 pb-14">
          <p className="text-accent text-sm font-semibold tracking-widest mb-2">INDUSTRY ATLAS</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-4">
            <h1 className="text-4xl md:text-5xl font-extrabold text-grad w-fit pb-1">世界の業界地図</h1>
            <DataAsOf size="xl" />
          </div>
          <p className="text-ink-2 max-w-2xl leading-relaxed">
            世界の産業構造・主要企業・企業間の関係を、事業分野ごとの地図で調べられます。
            掲載する情報には出典と基準日を付け、確認できない情報は推測で埋めません。
          </p>
          <div className="relative mt-7 max-w-2xl">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="業界名・企業名・証券コード・ティッカーで検索（例：TSMC、8035、メモリー）"
              className="w-full rounded-xl px-5 py-3.5 text-ink bg-surface-solid border border-line shadow-lg outline-none focus:ring-4 focus:ring-accent/25"
            />
            {q.trim() && (
              <div className="absolute left-0 right-0 mt-2 bg-surface-solid border border-line text-ink rounded-xl shadow-xl max-h-80 overflow-auto z-10">
                {results.industries.length + results.companies.length === 0 && (
                  <p className="px-5 py-4 text-sm text-muted">該当する業界・企業はありません（第1段階は半導体の掲載企業のみ検索できます）。</p>
                )}
                {results.industries.map((i) => (
                  <Link
                    key={i.industryId}
                    to={i.status === 'available' ? `/industry/${i.industryId}` : '/industries'}
                    className="flex items-center justify-between px-5 py-2.5 hover:bg-chip border-b border-line-soft"
                  >
                    <span>
                      <span className="text-xs text-accent font-semibold mr-2">業界</span>
                      {i.nameJa}
                    </span>
                    {i.status !== 'available' && <span className="text-xs text-faint">準備中</span>}
                  </Link>
                ))}
                {results.companies.map(({ c, industryId }) => (
                  <Link
                    key={c.companyId}
                    to={`/industry/${industryId}?q=${encodeURIComponent(c.nameJa)}`}
                    className="flex items-center gap-3 px-5 py-2.5 hover:bg-chip border-b border-line-soft"
                  >
                    <span className="text-xs text-emerald-600 font-semibold">企業</span>
                    <Flag code={c.headquartersCountry} />
                    <span className="font-medium">{c.nameJa}</span>
                    <span className="text-xs text-muted">{c.nameEn}</span>
                    <span className="ml-auto text-xs text-muted">{c.listings[0]?.ticker ?? '非上場'}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-6 py-10 grid gap-10">
        {/* 注目業界 */}
        <section>
          <SectionTitle>注目業界</SectionTitle>
          <Link
            to="/industry/semiconductor"
            className="group grid md:grid-cols-[1fr_320px] rounded-2xl overflow-hidden glass border border-line shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition"
          >
            <div className="p-6">
              <p className="text-xs font-semibold text-accent mb-1">業界地図を公開中</p>
              <h3 className="text-xl font-bold mb-2">世界の半導体業界地図</h3>
              <p className="text-sm text-ink-2 leading-relaxed mb-4">
                設計・ファウンドリー・製造装置・材料・メモリーなど8分野、{semiCount ?? '…'}社を配置しています。
              </p>
              <span className="inline-block px-4 py-2 rounded-lg btn-grad text-sm font-semibold">
                地図を開く →
              </span>
            </div>
            <MiniPreview />
          </Link>
        </section>

        {/* 業界カテゴリー */}
        <section>
          <div className="flex items-end justify-between">
            <SectionTitle>業界カテゴリー</SectionTitle>
            <Link to="/industries" className="text-sm text-accent hover:underline mb-3">
              すべて見る →
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {(industries ?? []).filter((i) => i.initialTarget).map((i) => (
              <IndustryTile key={i.industryId} item={i} />
            ))}
          </div>
        </section>

        {/* 国・地域 */}
        <section>
          <SectionTitle>国・地域から探す</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {REGIONS.map((r) => (
              <Link
                key={r.code}
                // 欧州は国の集まりなので、地図に企業が載っている国を一覧で見る
                to={r.code === 'EU' ? '/world?scope=map' : `/world?countries=${r.code}`}
                title={`世界比較で${r.label}の統計を見る`}
                className="flex items-center gap-2 px-4 py-2 rounded-full bg-surface border border-line text-sm text-ink-2 hover:border-accent hover:text-ink"
              >
                <Flag code={r.code} />
                {r.label}
              </Link>
            ))}
          </div>
        </section>

        <div className="grid md:grid-cols-3 gap-4">
          <InfoCard title="データ更新情報">
            {manifest ? (
              <ul className="text-sm space-y-1.5 text-ink-2">
                <li>データ基準：{formatYearMonth(manifest.dataAsOf)}時点（{manifest.updateIntervalJa}に更新）</li>
                <li>データ版：{manifest.dataVersion}</li>
                <li>作成日：{manifest.generatedAt}</li>
                <li className="text-warn">状態：サンプル（出典確認前）</li>
                <li>
                  <Link to="/updates" className="text-accent hover:underline">更新履歴を見る</Link>
                </li>
              </ul>
            ) : (
              <p className="text-sm text-faint">読み込み中…</p>
            )}
          </InfoCard>
          <InfoCard title="お気に入り">
            <p className="text-sm text-muted">お気に入りの企業・業界はここに表示します（第10段階）。</p>
          </InfoCard>
          <InfoCard title="閲覧履歴">
            <p className="text-sm text-muted">最近見た業界・企業はここに表示します（第10段階）。</p>
          </InfoCard>
        </div>

        <footer className="text-xs text-muted leading-relaxed border-t border-line pt-6 space-y-2">
          <DataAsOf variant="text" />
          掲載情報の正確性・完全性は保証しません。掲載企業が業界全体を網羅しているとは限りません。
          投資の売買を推奨するものではありません。重要な判断の際は各社・各機関の公式情報をご確認ください。
        </footer>
      </div>
    </main>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-lg font-bold mb-3 flex items-center gap-2 before:w-1 before:h-5 before:bg-accent before:rounded">{children}</h2>;
}

function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="glass rounded-2xl border border-line p-5">
      <h3 className="font-bold text-sm mb-3">{title}</h3>
      {children}
    </div>
  );
}

export function IndustryTile({ item }: { item: IndustryCategory }) {
  const available = item.status === 'available';
  const body = (
    <>
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="font-bold">{item.nameJa}</span>
        {available ? (
          <span className="shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0.5 rounded bg-accent/15 text-accent font-semibold">公開中</span>
        ) : (
          <span className="shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0.5 rounded bg-chip text-muted">準備中</span>
        )}
      </div>
      <p className="text-xs text-muted leading-relaxed">{item.examples.join('・')}</p>
    </>
  );
  return available ? (
    <Link to={`/industry/${item.industryId}`} className="block rounded-xl p-4 glass border border-accent/30 hover:border-accent/60 hover:shadow-sm">
      {body}
    </Link>
  ) : (
    <div className="rounded-xl p-4 bg-surface/60 border border-line text-ink-2">{body}</div>
  );
}

// ホームの注目業界に出す、地図の縮小見本（色の帯だけ）
function MiniPreview() {
  const colors = ['#0891b2', '#2563eb', '#16a34a', '#0d9488', '#e11d48', '#d97706', '#ea580c', '#9333ea'];
  return (
    <div className="bg-surface-2 p-4 grid grid-cols-4 gap-2 border-l border-line-soft">
      {colors.map((c) => (
        <div key={c} className="rounded-md p-1.5" style={{ background: `${c}18`, border: `1px solid ${c}66` }}>
          <div className="h-1.5 w-8 rounded mb-1.5" style={{ background: c }} />
          {[0, 1, 2].map((k) => (
            <div key={k} className="h-3 rounded-sm bg-surface mb-1" style={{ border: `1px solid ${c}44` }} />
          ))}
        </div>
      ))}
    </div>
  );
}
