// 管理者用ツール（第4段階）。開発サーバー（npm run admin）のときだけ開ける。公開サイトには含まれない。
import { useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { Badge, Btn, Card, ToastProvider, useToast } from './ui';
import { getJson, runTask, saveFile, useFile, type ReviewFile } from './api';
import { ReviewPage } from './ReviewPage';
import { CompaniesPage, CompanyEditPage } from './CompaniesPage';
import { LayoutPage } from './LayoutPage';
import { RelationsPage } from './RelationsPage';
import { StatsPage } from './StatsPage';
import { SourcesPage } from './SourcesPage';

const NAV = [
  { to: '/admin', label: 'ホーム', end: true },
  { to: '/admin/review', label: '確認待ち' },
  { to: '/admin/companies', label: '企業' },
  { to: '/admin/layout', label: '業界・地図の配置' },
  { to: '/admin/relations', label: '関係性' },
  { to: '/admin/stats', label: '統計' },
  { to: '/admin/sources', label: '情報源' },
  { to: '/admin/history', label: '変更の記録' },
];

export default function AdminApp() {
  return (
    <ToastProvider>
      <main className="flex-1 overflow-auto">
        <div className="max-w-7xl mx-auto px-6 py-6">
          <div className="flex flex-wrap items-center gap-3 mb-1">
            <h1 className="text-2xl font-extrabold text-grad">管理者用ツール</h1>
            <Badge tone="warn">この PC だけで動く画面です（公開サイトには含まれません）</Badge>
          </div>
          <nav className="flex flex-wrap gap-1 my-4 border-b border-line">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `px-4 py-2 text-sm -mb-px border-b-2 ${isActive ? 'border-accent text-ink font-bold' : 'border-transparent text-muted hover:text-ink'}`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="companies" element={<CompaniesPage />} />
            <Route path="companies/:companyId" element={<CompanyEditPage />} />
            <Route path="layout" element={<LayoutPage />} />
            <Route path="relations" element={<RelationsPage />} />
            <Route path="stats" element={<StatsPage />} />
            <Route path="sources" element={<SourcesPage />} />
            <Route path="history" element={<HistoryPage />} />
          </Routes>
        </div>
      </main>
    </ToastProvider>
  );
}

const REVIEWS = [
  ['identity', '識別の確認'],
  ['classification', '業界分類の確認'],
  ['duplicates', '重複の可能性'],
  ['new-company-candidates', '新しい企業の候補'],
  ['anomalies', '値の急な変化'],
] as const;

type SourceStatus = {
  state?: string;
  stateJa?: string;
  lastSuccess?: string;
  lastAttempt?: string;
  dataRetrievedAt?: string;
  stopped?: boolean;
  stoppedAt?: string;
  messagesJa?: string[];
  consecutiveFailures?: number;
  lastCheck?: { at: string; result: string };
};

// 第8段階：取得元ごとの状態。形式の変化で止まった取得元は、取得処理を直してからここで再開する
function SourceStatusCard() {
  const toast = useToast();
  const st = useFile<{ sources: Record<string, SourceStatus>; updatedAt?: string }>('sourceStatus');
  const rows = Object.entries(st.data?.sources ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const resume = async (src: string) => {
    if (!st.data) return;
    const next = { ...st.data, sources: { ...st.data.sources, [src]: { ...st.data.sources[src], stopped: false } } };
    try {
      await saveFile('sourceStatus', next, `取得元 ${src} の停止を解除`);
      st.setData(next);
      toast(`${src} を再開しました（次の収集から取得します）`);
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
  };
  const tone = (s: SourceStatus) => (s.stopped ? 'danger' : s.state === 'ok' ? 'ok' : s.state === 'skipped' || !s.state ? undefined : 'warn');
  return (
    <Card title="取得元の状態（第8段階）">
      {rows.length === 0 ? (
        <p className="text-sm text-faint">まだ収集の記録がありません。</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted border-b border-line">
              <th className="py-2 pr-3">取得元</th>
              <th className="py-2 pr-3">今回</th>
              <th className="py-2 pr-3">使っているデータの取得日</th>
              <th className="py-2 pr-3">最後に成功</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([src, s]) => (
              <tr key={src} className="border-b border-line-soft align-top">
                <td className="py-2 pr-3 font-mono text-xs">{src}</td>
                <td className="py-2 pr-3">
                  <Badge tone={tone(s)}>{s.stopped ? '停止中' : (s.stateJa ?? '—')}</Badge>
                  {(s.messagesJa ?? []).map((m) => (
                    <p key={m} className="text-xs text-muted mt-0.5">{m}</p>
                  ))}
                </td>
                <td className="py-2 pr-3 text-xs">{s.dataRetrievedAt ?? '—'}</td>
                <td className="py-2 pr-3 text-xs text-muted">{s.lastSuccess ? new Date(s.lastSuccess).toLocaleString('ja-JP') : '—'}</td>
                <td className="py-2 text-right">{s.stopped && <Btn onClick={() => resume(src)}>再開する</Btn>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[11px] text-faint mt-3">
        取得に失敗・回数制限・件数の急減のときは、前回の取得結果を使って続けます。取得元の形式が変わったときは「停止中」になり、取得処理を直すまで取得しません。
      </p>
    </Card>
  );
}

function Dashboard() {
  const toast = useToast();
  const lastBuild = useFile<{ builtAt: string; companies: number; coverage: Record<string, number> } | null>('lastBuild');
  const manifest = useFile<{ dataAsOf: string; generatedAt: string; nextUpdatePlanned?: string }>('manifest');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [report, setReport] = useState<{ name: string | null; text: string }>({ name: null, text: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [output, setOutput] = useState('');

  const refresh = () => {
    Promise.all(REVIEWS.map(([k]) => getJson<ReviewFile<unknown>>(`file?name=review/${k}`).then((f) => [k, f.items.length] as const)))
      .then((xs) => setCounts(Object.fromEntries(xs)))
      .catch(() => {});
    getJson<{ name: string | null; text: string }>('report').then(setReport).catch(() => {});
    lastBuild.reload();
    manifest.reload();
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(refresh, []);

  const run = async (task: 'collect' | 'build' | 'publish', label: string) => {
    setBusy(label);
    setOutput('');
    try {
      const r = await runTask(task);
      setOutput(r.output);
      toast(r.code === 0 ? `${label}：完了しました` : `${label}：エラーで終了しました（下の記録を確認してください）`, r.code === 0 ? 'ok' : 'error');
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setBusy(null);
      refresh();
    }
  };

  return (
    <div className="grid gap-5">
      <div className="grid md:grid-cols-3 gap-5">
        <Card title="公開中のデータ">
          {manifest.data ? (
            <ul className="text-sm space-y-1.5">
              <li>データ基準：<b>{manifest.data.dataAsOf}</b></li>
              <li>書き出し日：{manifest.data.generatedAt}</li>
              <li>次回更新の目安：{manifest.data.nextUpdatePlanned ?? '—'}</li>
            </ul>
          ) : (
            <p className="text-sm text-faint">読み込み中…</p>
          )}
        </Card>
        <Card title="確認待ち">
          <ul className="text-sm space-y-1.5">
            {REVIEWS.map(([k, label]) => (
              <li key={k} className="flex justify-between">
                <span>{label}</span>
                <b className={counts[k] ? 'text-warn' : 'text-faint'}>{counts[k] ?? '—'}件</b>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="前回の書き出し">
          {lastBuild.data ? (
            <ul className="text-sm space-y-1">
              <li>{lastBuild.data.builtAt}（{lastBuild.data.companies}件）</li>
              {Object.entries(lastBuild.data.coverage).slice(0, 6).map(([k, v]) => (
                <li key={k} className="flex justify-between text-xs text-muted">
                  <span>{k.trim()}</span>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-faint">まだありません</p>
          )}
        </Card>
      </div>

      <Card title="データの収集と書き出し（約3か月に1回）">
        <ol className="text-sm text-ink-2 leading-relaxed list-decimal pl-5 mb-4 space-y-1">
          <li>「収集を実行」で各取得元から取り直し、確認待ちを作り直します（公開用データはまだ変わりません）。</li>
          <li>「確認待ち」「企業」の画面で、承認・却下や修正をします。</li>
          <li>「公開用データを書き出す」で、確認して問題が無ければ public/data に書き出します。誤りがあれば書き出しません。</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <Btn kind="plain" disabled={!!busy} onClick={() => run('collect', '収集')}>
            {busy === '収集' ? '収集中…（数分かかります）' : '① 収集を実行'}
          </Btn>
          <Btn kind="plain" disabled={!!busy} onClick={() => run('build', '確認')}>
            {busy === '確認' ? '確認中…' : '確認だけ行う'}
          </Btn>
          <Btn kind="primary" disabled={!!busy} onClick={() => run('publish', '書き出し')}>
            {busy === '書き出し' ? '書き出し中…' : '③ 公開用データを書き出す'}
          </Btn>
        </div>
        {output && <pre className="mt-4 max-h-80 overflow-auto rounded-lg bg-surface-2 border border-line p-3 text-[12px] whitespace-pre-wrap">{output}</pre>}
      </Card>

      <SourceStatusCard />

      <Card title={`最新の結果報告${report.name ? `（${report.name}）` : ''}`}>
        {report.text ? (
          <pre className="max-h-[28rem] overflow-auto text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{report.text}</pre>
        ) : (
          <p className="text-sm text-faint">まだありません</p>
        )}
      </Card>
    </div>
  );
}

function HistoryPage() {
  const [rows, setRows] = useState<{ at: string; file: string; noteJa: string }[] | null>(null);
  useEffect(() => {
    getJson<{ at: string; file: string; noteJa: string }[]>('history').then(setRows).catch(() => setRows([]));
  }, []);
  return (
    <Card title="変更の記録（新しい順・200件まで）">
      <p className="text-xs text-muted mb-3">保存のたびに、前の版を data/master/backups に残しています。</p>
      {!rows ? (
        <p className="text-sm text-faint">読み込み中…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-faint">まだ記録はありません。</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted border-b border-line">
              <th className="py-2 pr-4">日時</th>
              <th className="py-2 pr-4">ファイル</th>
              <th className="py-2">内容</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line-soft">
                <td className="py-2 pr-4 whitespace-nowrap text-muted">{new Date(r.at).toLocaleString('ja-JP')}</td>
                <td className="py-2 pr-4 font-mono text-xs">{r.file}</td>
                <td className="py-2">{r.noteJa}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
