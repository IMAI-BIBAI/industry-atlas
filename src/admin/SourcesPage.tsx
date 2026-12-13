// 情報源管理台帳（要件 31.2・第7段階）。海外の情報源もここで追加する。
// 再配布が allowed の情報源だけが公開用データに使われる（build.py）。条件を確かめていない情報源は unknown のままにする。
import { useMemo, useState } from 'react';
import { Badge, Btn, Card, Field, inputCls, Text, useToast } from './ui';
import { saveFile, todayIso, useFile } from './api';

export interface SourceEntry {
  sourceId: string;
  provider: string;
  regionJa?: string | null;
  documentUrl: string;
  apiUrl?: string | null;
  licenseId: string | null;
  licenseUrl: string | null;
  free?: boolean | null;
  apiKeyRequired?: boolean | null;
  accessLimitJa?: string | null;
  autoFetch?: 'auto' | 'manual' | 'none' | null;
  modificationAllowed?: boolean | null;
  redistributionStatus: 'allowed' | 'restricted' | 'unknown';
  attributionJa?: string | null;
  itemsJa?: string | null;
  updateFrequencyJa?: string | null;
  checkedAt?: string | null;
  adoption?: 'adopted' | 'candidate' | 'rejected';
  noteJa?: string | null;
}
export interface SourcesFile {
  noteJa: string;
  sources: SourceEntry[];
}

export const REDIST_JA = { allowed: '再配布できる', restricted: '転載・再配布の制限あり', unknown: '未確認' } as const;
const ADOPT_JA = { adopted: '採用', candidate: '候補', rejected: '不採用' } as const;
const AUTO_JA = { auto: '自動取得', manual: '手入力（管理ツール）', none: '取得しない' } as const;
const isUrl = (u?: string | null) => !u || /^https?:\/\//.test(u);

function problems(s: SourceEntry, all: SourceEntry[]): string[] {
  const p: string[] = [];
  if (!/^src-[a-z0-9-]+$/.test(s.sourceId)) p.push('ID は「src-」で始まる半角英小文字・数字・ハイフン');
  if (all.filter((x) => x.sourceId === s.sourceId).length > 1) p.push('ID が重複しています');
  if (!s.provider.trim()) p.push('提供元が空です');
  if (!s.documentUrl || !isUrl(s.documentUrl)) p.push('公式 URL は http(s)');
  if (!isUrl(s.apiUrl) || !isUrl(s.licenseUrl)) p.push('URL は http(s)');
  if (s.redistributionStatus === 'allowed' && (!s.licenseUrl || !s.checkedAt)) p.push('「再配布できる」にするには利用規約の URL と確認日が必要');
  return p;
}

export function SourcesPage() {
  const toast = useToast();
  const file = useFile<SourcesFile>('sources');
  const [edit, setEdit] = useState<{ index: number | null; s: SourceEntry } | null>(null);
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const xs = file.data?.sources ?? [];
    const k = q.trim().toLowerCase();
    return xs.map((s, i) => ({ s, i })).filter(({ s }) => !k || `${s.sourceId} ${s.provider} ${s.regionJa ?? ''} ${s.itemsJa ?? ''}`.toLowerCase().includes(k));
  }, [file.data, q]);

  const save = async (next: SourceEntry[], note: string) => {
    if (!file.data) return;
    try {
      await saveFile('sources', { ...file.data, sources: next }, note);
      file.setData({ ...file.data, sources: next });
      toast('保存しました。次の「公開用データを書き出す」から反映されます');
      setEdit(null);
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
  };

  const blank: SourceEntry = {
    sourceId: 'src-',
    provider: '',
    regionJa: '',
    documentUrl: '',
    apiUrl: null,
    licenseId: null,
    licenseUrl: null,
    free: true,
    apiKeyRequired: false,
    accessLimitJa: null,
    autoFetch: 'manual',
    modificationAllowed: null,
    redistributionStatus: 'unknown',
    attributionJa: null,
    itemsJa: '',
    updateFrequencyJa: null,
    checkedAt: null,
    adoption: 'candidate',
    noteJa: '',
  };

  if (file.error) return <Card title="情報源">{file.error}</Card>;
  if (!file.data) return <Card title="情報源">読み込み中…</Card>;

  return (
    <div className="grid gap-5">
      <Card
        title={`情報源管理台帳（${file.data.sources.length}件）`}
        actions={<Btn kind="primary" onClick={() => setEdit({ index: null, s: { ...blank } })}>＋ 情報源を追加</Btn>}
      >
        <p className="text-xs text-muted leading-relaxed mb-3">
          利用条件を確かめて「再配布できる」にした情報源だけが、公開サイトに使われます。条件が分からない情報源は「未確認」のままにしてください（公開しません）。
          海外の開示機関・統計機関もここで追加し、自動取得する場合は取得処理（scripts/pipeline）を別に作ります。
        </p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前・地域・項目で絞り込み" className={`${inputCls} max-w-sm mb-3`} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-line">
                <th className="py-2 pr-3">提供元</th>
                <th className="py-2 pr-3">地域</th>
                <th className="py-2 pr-3">再配布</th>
                <th className="py-2 pr-3">採用</th>
                <th className="py-2 pr-3">取得</th>
                <th className="py-2 pr-3">確認日</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map(({ s, i }) => (
                <tr key={s.sourceId + i} className="border-b border-line-soft align-top">
                  <td className="py-2 pr-3">
                    <a href={s.documentUrl} target="_blank" rel="noopener noreferrer" className="font-semibold hover:text-accent">{s.provider}</a>
                    <span className="block text-[11px] text-faint font-mono">{s.sourceId}</span>
                    {s.itemsJa && <span className="block text-[11px] text-muted">{s.itemsJa}</span>}
                  </td>
                  <td className="py-2 pr-3 text-xs">{s.regionJa}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={s.redistributionStatus === 'allowed' ? 'ok' : s.redistributionStatus === 'restricted' ? 'danger' : 'warn'}>{REDIST_JA[s.redistributionStatus]}</Badge>
                    {s.licenseId && <span className="block text-[11px] text-muted mt-0.5">{s.licenseId}</span>}
                  </td>
                  <td className="py-2 pr-3 text-xs">{s.adoption ? ADOPT_JA[s.adoption] : '—'}</td>
                  <td className="py-2 pr-3 text-xs">{s.autoFetch ? AUTO_JA[s.autoFetch] : '—'}{s.apiKeyRequired && <span className="block text-faint">キーが必要</span>}</td>
                  <td className="py-2 pr-3 text-xs whitespace-nowrap">{s.checkedAt ?? '—'}</td>
                  <td className="py-2 text-right">
                    <Btn onClick={() => setEdit({ index: i, s: { ...s } })}>編集</Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {edit && (
        <SourceEdit
          value={edit.s}
          isNew={edit.index == null}
          problemsOf={(s) => problems(s, edit.index == null ? [...file.data!.sources, s] : file.data!.sources.map((x, i) => (i === edit.index ? s : x)))}
          onCancel={() => setEdit(null)}
          onSave={(s) => {
            const next = edit.index == null ? [...file.data!.sources, s] : file.data!.sources.map((x, i) => (i === edit.index ? s : x));
            save(next, `情報源を${edit.index == null ? '追加' : '更新'}：${s.provider}（${REDIST_JA[s.redistributionStatus]}）`);
          }}
        />
      )}
    </div>
  );
}

function SourceEdit({ value, isNew, problemsOf, onSave, onCancel }: { value: SourceEntry; isNew: boolean; problemsOf: (s: SourceEntry) => string[]; onSave: (s: SourceEntry) => void; onCancel: () => void }) {
  const [s, setS] = useState(value);
  const up = <K extends keyof SourceEntry>(k: K, v: SourceEntry[K]) => setS((x) => ({ ...x, [k]: v }));
  const str = (k: keyof SourceEntry) => ((s[k] as string | null | undefined) ?? '');
  const txt = (k: keyof SourceEntry) => (v: string) => up(k, (v.trim() ? v : null) as never);
  const p = problemsOf(s);
  const bool = (k: 'free' | 'apiKeyRequired' | 'modificationAllowed', label: string) => (
    <Field label={label}>
      <select className={inputCls} value={s[k] == null ? '' : s[k] ? 'yes' : 'no'} onChange={(e) => up(k, e.target.value === '' ? null : e.target.value === 'yes')}>
        <option value="">未確認</option>
        <option value="yes">はい</option>
        <option value="no">いいえ</option>
      </select>
    </Field>
  );
  return (
    <Card title={isNew ? '情報源を追加' : `情報源を編集：${value.provider}`}>
      <div className="grid md:grid-cols-3 gap-4">
        <Field label="情報源 ID" hint="例：src-companies-house（あとから変えない）">
          <Text value={s.sourceId} onChange={(v) => up('sourceId', v.trim())} mono />
        </Field>
        <Field label="提供元">
          <Text value={s.provider} onChange={(v) => up('provider', v)} />
        </Field>
        <Field label="国・地域">
          <Text value={str('regionJa')} onChange={txt('regionJa')} placeholder="例：英国" />
        </Field>
        <Field label="公式 URL">
          <Text value={s.documentUrl} onChange={(v) => up('documentUrl', v.trim())} mono />
        </Field>
        <Field label="API 仕様の URL">
          <Text value={str('apiUrl')} onChange={txt('apiUrl')} mono />
        </Field>
        <Field label="利用規約の URL">
          <Text value={str('licenseUrl')} onChange={txt('licenseUrl')} mono />
        </Field>
        <Field label="ライセンス" hint="例：CC-BY-4.0、OGL-UK-3.0、US-Gov-Public-Domain">
          <Text value={str('licenseId')} onChange={txt('licenseId')} />
        </Field>
        <Field label="再配布（公開してよいか）" hint="「再配布できる」だけが公開に使われる">
          <select className={inputCls} value={s.redistributionStatus} onChange={(e) => up('redistributionStatus', e.target.value as SourceEntry['redistributionStatus'])}>
            {Object.entries(REDIST_JA).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="利用条件を確認した日">
          <div className="flex gap-2">
            <Text value={str('checkedAt')} onChange={txt('checkedAt')} placeholder="YYYY-MM-DD" />
            <Btn onClick={() => up('checkedAt', todayIso())}>今日</Btn>
          </div>
        </Field>
        {bool('free', '無料で使えるか')}
        {bool('apiKeyRequired', 'API キーが必要か')}
        {bool('modificationAllowed', '加工（換算・集計）してよいか')}
        <Field label="取得のしかた">
          <select className={inputCls} value={s.autoFetch ?? 'none'} onChange={(e) => up('autoFetch', e.target.value as SourceEntry['autoFetch'])}>
            {Object.entries(AUTO_JA).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="採用状況">
          <select className={inputCls} value={s.adoption ?? 'candidate'} onChange={(e) => up('adoption', e.target.value as SourceEntry['adoption'])}>
            {Object.entries(ADOPT_JA).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="更新頻度">
          <Text value={str('updateFrequencyJa')} onChange={txt('updateFrequencyJa')} placeholder="例：毎月" />
        </Field>
        <Field label="アクセス制限">
          <Text value={str('accessLimitJa')} onChange={txt('accessLimitJa')} placeholder="例：1分600回まで" />
        </Field>
        <Field label="出典表示の条件">
          <Text value={str('attributionJa')} onChange={txt('attributionJa')} />
        </Field>
        <Field label="取得できる項目">
          <Text value={str('itemsJa')} onChange={txt('itemsJa')} />
        </Field>
      </div>
      <div className="mt-4">
        <Field label="メモ（確認した内容・使わない理由など）">
          <textarea value={str('noteJa')} onChange={(e) => txt('noteJa')(e.target.value)} rows={3} className={inputCls} />
        </Field>
      </div>
      {p.length > 0 && (
        <ul className="mt-3 text-sm text-red-500 list-disc pl-5">
          {p.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 mt-4">
        <Btn kind="primary" disabled={p.length > 0} onClick={() => onSave(s)}>保存</Btn>
        <Btn onClick={onCancel}>やめる</Btn>
      </div>
    </Card>
  );
}
