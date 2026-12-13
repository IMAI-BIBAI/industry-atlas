// 統計の登録（第7段階）。市場規模・生産量・販売量・輸出入額・市場シェアなどを、出典で確かめて登録する。
// 公開されるのは build.py の条件（確認済み・出典 URL・再配布できる情報源・定義・単位・年）を満たすものだけ。
// 下の entryProblems は scripts/pipeline/stats.py の entry_problems と同じ決まり。
import { useEffect, useMemo, useState } from 'react';
import { Badge, Btn, Card, Field, inputCls, Text, useToast } from './ui';
import { loadFile, saveFile, todayIso, useFile, type MasterFile } from './api';
import type { IndustryCategory, StatEntry } from '../types/data';
import { REDIST_JA, type SourcesFile } from './SourcesPage';
import { SHARE_BASIS_JA, STAT_KIND_JA } from '../utils/stats';

type Entry = StatEntry & { status: 'pending' | 'verified' | 'rejected' };

export function entryProblems(e: Entry, sources: SourcesFile['sources']): string[] {
  const p: string[] = [];
  if (e.status !== 'verified') p.push('未確認');
  if (typeof e.value !== 'number' || Number.isNaN(e.value)) p.push('値がない');
  if (!/^\d{4}(-\d{2})?$/.test(e.period ?? '')) p.push('年（時点）がない');
  if (e.unit === 'currency' && !/^[A-Z]{3}$/.test(e.currency ?? '')) p.push('通貨がない');
  if ((e.unit === 'count' || e.unit === 'other') && !(e.unitLabelJa ?? '').trim()) p.push('単位の名前がない');
  if (!(e.definitionJa ?? '').trim()) p.push('定義がない');
  if (!/^https?:\/\//.test(e.sourceUrl ?? '')) p.push('出典 URL がない');
  const src = sources.find((s) => s.sourceId === e.sourceId);
  if (!src) p.push('情報源が台帳にない');
  else if (src.redistributionStatus !== 'allowed') p.push('情報源の再配布が未確認・不可');
  if (e.kind === 'market_share') {
    if (e.unit !== 'percent' || !(e.value >= 0 && e.value <= 100)) p.push('シェアは 0〜100 の %');
    if (!e.shareBasis) p.push('シェアの種類がない');
    if (!(e.subjectJa || e.companyId || e.countryCode)) p.push('誰のシェアかがない');
  }
  if (e.scope === 'country' && !/^[A-Z]{2}$/.test(e.countryCode ?? '')) p.push('国がない');
  return p;
}

const STATUS_JA = { pending: '確認中', verified: '確認済み', rejected: '使わない' } as const;

export function StatsPage() {
  const toast = useToast();
  const cats = useFile<IndustryCategory[]>('industries');
  const sources = useFile<SourcesFile>('sources');
  const master = useFile<MasterFile>('master');
  const [ind, setInd] = useState('semiconductor');
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [edit, setEdit] = useState<{ index: number | null; e: Entry } | null>(null);
  useEffect(() => {
    setRows(null);
    loadFile<Entry[]>(`statistics/${ind}`).then(setRows, (e) => toast(String(e.message), 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ind]);
  const srcs = sources.data?.sources ?? [];
  const companies = useMemo(() => (master.data?.companies ?? []).filter((c) => c.industryIds.includes(ind)), [master.data, ind]);

  const save = async (next: Entry[], note: string) => {
    try {
      await saveFile(`statistics/${ind}`, next, note);
      setRows(next);
      setEdit(null);
      toast('保存しました。次の「公開用データを書き出す」から反映されます');
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
  };

  const blank = (): Entry => ({
    statId: `stat-${ind}-${Date.now().toString(36)}`,
    kind: 'market_size',
    labelJa: '',
    scope: 'world',
    countryCode: null,
    companyId: null,
    subjectJa: null,
    shareBasis: null,
    period: '',
    value: NaN,
    unit: 'currency',
    currency: 'USD',
    unitLabelJa: null,
    definitionJa: '',
    methodJa: null,
    sourceId: '',
    sourceUrl: '',
    sourceTitleJa: null,
    publishedAt: null,
    verifiedAt: null,
    noteJa: null,
    status: 'pending',
  });

  return (
    <div className="grid gap-5">
      <Card
        title="統計の登録（市場規模・生産量・販売量・輸出入・市場シェア）"
        actions={
          <>
            <select className={inputCls + ' !w-auto'} value={ind} onChange={(e) => setInd(e.target.value)} aria-label="業界">
              {(cats.data ?? []).filter((c) => c.status === 'available').map((c) => (
                <option key={c.industryId} value={c.industryId}>{c.nameJa}</option>
              ))}
            </select>
            <Btn kind="primary" onClick={() => setEdit({ index: null, e: blank() })}>＋ 統計を登録</Btn>
          </>
        }
      >
        <ul className="text-xs text-muted leading-relaxed mb-3 list-disc pl-5 space-y-0.5">
          <li>公式の発表・統計で数値を確かめてから「確認済み」にしてください。公開されるのは、確認済み・出典 URL あり・情報源が「再配布できる」・定義と単位と年があるものだけです。</li>
          <li>市場シェアは、シェアの種類（売上高・生産量・出荷台数・販売台数）と、誰のシェアかが必須です。掲載企業の売上高から計算した比率は市場シェアとして登録しないでください。</li>
          <li>情報源が台帳に無いときは、先に「情報源」の画面で追加し、利用条件を確かめてください。</li>
        </ul>
        {!rows ? (
          <p className="text-sm text-faint">読み込み中…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-faint">まだ登録はありません。</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-line">
                <th className="py-2 pr-3">項目</th>
                <th className="py-2 pr-3 text-right">値</th>
                <th className="py-2 pr-3">時点</th>
                <th className="py-2 pr-3">状態</th>
                <th className="py-2 pr-3">公開</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((e, i) => {
                const p = entryProblems(e, srcs);
                return (
                  <tr key={e.statId} className="border-b border-line-soft align-top">
                    <td className="py-2 pr-3">
                      <b>{e.labelJa || '（名前なし）'}</b>
                      <span className="block text-[11px] text-muted">{STAT_KIND_JA[e.kind]}{e.kind === 'market_share' && e.shareBasis ? `・${SHARE_BASIS_JA[e.shareBasis]}` : ''}</span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{typeof e.value !== 'number' || Number.isNaN(e.value) ? '—' : e.value.toLocaleString('ja-JP')}{e.unit === 'percent' ? '%' : e.unit === 'currency' ? ` ${e.currency}` : e.unitLabelJa ?? ''}</td>
                    <td className="py-2 pr-3">{e.period}</td>
                    <td className="py-2 pr-3"><Badge tone={e.status === 'verified' ? 'ok' : e.status === 'rejected' ? 'muted' : 'warn'}>{STATUS_JA[e.status]}</Badge></td>
                    <td className="py-2 pr-3 text-xs">{p.length ? <span className="text-muted">しない（{p.join('・')}）</span> : <Badge tone="accent">公開する</Badge>}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <Btn onClick={() => setEdit({ index: i, e: { ...e } })}>編集</Btn>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {edit && rows && (
        <StatEdit
          value={edit.e}
          isNew={edit.index == null}
          sources={srcs}
          companies={companies.map((c) => ({ id: c.companyId, name: c.nameJa }))}
          onCancel={() => setEdit(null)}
          onDelete={
            edit.index == null
              ? undefined
              : () => {
                  if (window.confirm('この統計を消しますか？（前の版は data/master/backups に残ります）')) save(rows.filter((_, i) => i !== edit.index), `統計を削除：${edit.e.labelJa}`);
                }
          }
          onSave={(e) => {
            const next = edit.index == null ? [...rows, e] : rows.map((x, i) => (i === edit.index ? e : x));
            save(next, `統計を${edit.index == null ? '登録' : '更新'}：${e.labelJa}（${STATUS_JA[e.status]}）`);
          }}
        />
      )}
    </div>
  );
}

function StatEdit({
  value,
  isNew,
  sources,
  companies,
  onSave,
  onCancel,
  onDelete,
}: {
  value: Entry;
  isNew: boolean;
  sources: SourcesFile['sources'];
  companies: { id: string; name: string }[];
  onSave: (e: Entry) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [e, setE] = useState(value);
  // 値が空のとき、保存した JSON では null になる
  const [valueText, setValueText] = useState(typeof value.value !== 'number' || Number.isNaN(value.value) ? '' : String(value.value));
  const up = <K extends keyof Entry>(k: K, v: Entry[K]) => setE((x) => ({ ...x, [k]: v }));
  const s = (k: keyof Entry) => ((e[k] as string | null | undefined) ?? '');
  const t = (k: keyof Entry) => (v: string) => up(k, (v.trim() ? v : null) as never);
  const p = entryProblems(e, sources).filter((x) => x !== '未確認');
  const src = sources.find((x) => x.sourceId === e.sourceId);
  return (
    <Card title={isNew ? '統計を登録' : `統計を編集：${value.labelJa}`}>
      <div className="grid md:grid-cols-3 gap-4">
        <Field label="種類">
          <select className={inputCls} value={e.kind} onChange={(ev) => {
            const k = ev.target.value as Entry['kind'];
            setE((x) => ({ ...x, kind: k, ...(k === 'market_share' ? { unit: 'percent' as const, currency: null } : {}) }));
          }}>
            {Object.entries(STAT_KIND_JA).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="項目名" hint="例：世界の半導体市場規模、日本の集積回路の生産金額">
          <Text value={e.labelJa} onChange={(v) => up('labelJa', v)} />
        </Field>
        <Field label="範囲">
          <div className="flex gap-2">
            <select className={inputCls} value={e.scope} onChange={(ev) => up('scope', ev.target.value as Entry['scope'])}>
              <option value="world">世界</option>
              <option value="country">国</option>
            </select>
            {e.scope === 'country' && <Text value={s('countryCode')} onChange={(v) => up('countryCode', v.toUpperCase().slice(0, 2) || null)} placeholder="JP" mono />}
          </div>
        </Field>
        {e.kind === 'market_share' && (
          <>
            <Field label="シェアの種類">
              <select className={inputCls} value={e.shareBasis ?? ''} onChange={(ev) => up('shareBasis', (ev.target.value || null) as Entry['shareBasis'])}>
                <option value="">選ぶ</option>
                {Object.entries(SHARE_BASIS_JA).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </Field>
            <Field label="誰のシェアか（地図の企業）">
              <select className={inputCls} value={e.companyId ?? ''} onChange={(ev) => up('companyId', ev.target.value || null)}>
                <option value="">地図の企業ではない</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="誰のシェアか（名前）" hint="例：TSMC、日本企業の合計">
              <Text value={s('subjectJa')} onChange={t('subjectJa')} />
            </Field>
          </>
        )}
        <Field label="値" hint="元の資料の数字をそのまま（単位を下で選ぶ）。10億ドルなら 1000000000">
          <Text value={valueText} onChange={(v) => { setValueText(v); up('value', v.trim() === '' ? NaN : Number(v.replace(/,/g, ''))); }} mono />
        </Field>
        <Field label="単位">
          <div className="flex gap-2">
            <select className={inputCls} value={e.unit} onChange={(ev) => up('unit', ev.target.value as Entry['unit'])}>
              <option value="currency">金額</option>
              <option value="percent">%</option>
              <option value="count">数量</option>
              <option value="other">その他</option>
            </select>
            {e.unit === 'currency' && <Text value={s('currency')} onChange={(v) => up('currency', v.toUpperCase().slice(0, 3) || null)} placeholder="USD" mono />}
            {(e.unit === 'count' || e.unit === 'other') && <Text value={s('unitLabelJa')} onChange={t('unitLabelJa')} placeholder="個・台・トン" />}
          </div>
        </Field>
        <Field label="時点" hint="年（2025）または年月（2025-06）">
          <Text value={e.period} onChange={(v) => up('period', v.trim())} placeholder="2025" mono />
        </Field>
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-4">
        <Field label="定義（何を数えた値か）" hint="例：半導体デバイスの世界の販売額（出荷ベース）。企業全体の売上か、特定事業かも書く">
          <textarea className={inputCls} rows={3} value={e.definitionJa} onChange={(ev) => up('definitionJa', ev.target.value)} />
        </Field>
        <Field label="集計方法（分かれば）" hint="例：会員企業の報告を集計、推計を含む">
          <textarea className={inputCls} rows={3} value={s('methodJa')} onChange={(ev) => t('methodJa')(ev.target.value)} />
        </Field>
      </div>
      <div className="grid md:grid-cols-3 gap-4 mt-4">
        <Field label="情報源（台帳）">
          <select className={inputCls} value={e.sourceId} onChange={(ev) => up('sourceId', ev.target.value)}>
            <option value="">選ぶ</option>
            {sources.map((x) => (
              <option key={x.sourceId} value={x.sourceId}>{x.provider}（{REDIST_JA[x.redistributionStatus]}）</option>
            ))}
          </select>
          {src && src.redistributionStatus !== 'allowed' && <span className="block text-[11px] text-warn mt-1">この情報源は再配布の確認がまだ（または不可）なので、確認済みにしても公開されません。</span>}
        </Field>
        <Field label="出典 URL（数値が載っているページ）">
          <Text value={e.sourceUrl} onChange={(v) => up('sourceUrl', v.trim())} mono />
        </Field>
        <Field label="出典の名前" hint="例：生産動態統計 2025年年報">
          <Text value={s('sourceTitleJa')} onChange={t('sourceTitleJa')} />
        </Field>
        <Field label="公表日">
          <Text value={s('publishedAt')} onChange={t('publishedAt')} placeholder="YYYY-MM-DD" mono />
        </Field>
        <Field label="状態">
          <div className="flex gap-2">
            <select className={inputCls} value={e.status} onChange={(ev) => {
              const st = ev.target.value as Entry['status'];
              setE((x) => ({ ...x, status: st, verifiedAt: st === 'verified' ? (x.verifiedAt ?? todayIso()) : x.verifiedAt }));
            }}>
              {Object.entries(STATUS_JA).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
        </Field>
        <Field label="確認日">
          <Text value={s('verifiedAt')} onChange={t('verifiedAt')} placeholder="YYYY-MM-DD" mono />
        </Field>
      </div>
      <div className="mt-4">
        <Field label="メモ（公開サイトにも出ます）">
          <Text value={s('noteJa')} onChange={t('noteJa')} />
        </Field>
      </div>
      {p.length > 0 && (
        <p className="mt-3 text-sm text-warn">このままでは公開されません：{p.join('・')}（下書きとして保存はできます）</p>
      )}
      <div className="flex gap-2 mt-4">
        <Btn kind="primary" disabled={!e.labelJa.trim()} onClick={() => onSave(e)}>保存</Btn>
        <Btn onClick={onCancel}>やめる</Btn>
        {onDelete && (
          <span className="ml-auto">
            <Btn kind="danger" onClick={onDelete}>削除</Btn>
          </span>
        )}
      </div>
    </Card>
  );
}
