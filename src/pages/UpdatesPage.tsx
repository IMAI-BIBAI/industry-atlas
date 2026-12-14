// 更新履歴（第8段階）。データを更新した日・変わった内容・前回の値を使った取得元を新しい順に出す。
import { Link } from 'react-router-dom';
import { useJson } from '../hooks/useJson';
import type { Manifest, UpdateHealth, UpdateHistory } from '../types/data';
import { formatYearMonth } from '../components/common/DataAsOf';

const SOURCE_JA: Record<string, string> = {
  wikidata: 'Wikidata',
  gleif: 'GLEIF',
  sec: 'SEC EDGAR',
  edinet: 'EDINET（金融庁）',
  fx: '為替レート（FRB）',
  worldbank: 'World Bank',
  oecd: 'OECD STAN',
};

export function UpdatesPage() {
  const { data: hist, error } = useJson<UpdateHistory>('updates/history.json');
  const { data: health } = useJson<UpdateHealth>('updates/health.json');
  const { data: m } = useJson<Manifest>('manifest.json');

  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        <header>
          <h1 className="text-2xl font-extrabold text-grad">更新履歴</h1>
          <p className="text-sm text-ink-2 mt-2 leading-relaxed">
            データは{m?.updateIntervalJa ?? '約3か月ごと'}に自動で取得し、確認してから公開しています。取得できなかった取得元は、前回取得した値をそのまま表示します（推測では埋めません）。
          </p>
        </header>

        <section className="grid sm:grid-cols-3 gap-3">
          <Fact label="データ基準" value={m ? `${formatYearMonth(m.dataAsOf)}時点` : '—'} />
          <Fact label="次回更新の目安" value={m?.nextUpdatePlanned ? formatYearMonth(m.nextUpdatePlanned) : '—'} />
          <Fact label="最後に確認した日" value={hist?.lastCheckedAt ?? health?.checkedAt ?? '—'} />
        </section>

        {health && (
          <section className="rounded-xl border border-line bg-surface p-4">
            <h2 className="text-sm font-bold mb-2">取得元の点検（{health.checkedAt}）</h2>
            <ul className="flex flex-wrap gap-2 text-xs">
              {Object.entries(health.sources).map(([s, ok]) => (
                <li key={s} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-line">
                  <span aria-hidden className={ok ? 'text-accent' : 'text-warn'}>{ok ? '●' : '▲'}</span>
                  {SOURCE_JA[s] ?? s}：{ok ? '応答あり' : '応答なし'}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="text-lg font-bold mb-3">これまでの更新</h2>
          {error && !hist ? (
            <p className="text-sm text-muted">まだ自動更新の記録はありません。</p>
          ) : !hist ? (
            <p className="text-sm text-faint">読み込み中…</p>
          ) : hist.items.length === 0 ? (
            <p className="text-sm text-muted">まだ更新の記録はありません。</p>
          ) : (
            <ol className="space-y-3">
              {hist.items.map((it) => (
                <li key={`${it.dataVersion}-${it.date}-${it.triggerJa}`} className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-baseline gap-2 mb-2">
                    <b className="text-ink">{it.date}</b>
                    <span className="text-xs px-2 py-0.5 rounded-full border border-line text-ink-2">{it.triggerJa}</span>
                    <span className="text-xs text-muted">データ版 {it.dataVersion}</span>
                  </div>
                  {it.changesJa.length > 0 ? (
                    <ul className="text-sm text-ink-2 space-y-1 list-disc pl-5">
                      {it.changesJa.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted">内容の変更はありません。</p>
                  )}
                  {it.sourceNotes.length > 0 && (
                    <ul className="mt-2 text-xs text-warn space-y-0.5">
                      {it.sourceNotes.map((n) => (
                        <li key={n.source}>
                          ▲ {n.nameJa}：{n.noteJa}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <p className="text-xs text-muted">
          値ごとの取得日・出典は、各画面の項目に表示しています。<Link to="/" className="text-accent hover:underline">ホームへ戻る</Link>
        </p>
      </div>
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-base font-bold text-ink mt-0.5">{value}</div>
    </div>
  );
}
