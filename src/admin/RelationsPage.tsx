// 関係性の編集（元帳 data/master/relationships/<業界>.json）。
// 公開されるのは「確認済み」で http(s) の出典があるものだけ（build.py が書き出す）。未確認のものはこの画面の中に留まる。
import { useEffect, useMemo, useState } from 'react';
import { Badge, Btn, Card, Field, IndustryPicker, inputCls, useAdminIndustry, useToast } from './ui';
import { saveFile, todayIso, useFile, type MasterCompany, type MasterFile } from './api';
import type { DataStatus, ExternalParty, OwnershipBasis, Relationship, RelationType } from '../types/data';
import { RELATION_ORDER, RELATION_STYLES } from '../utils/relations';
import { LineSample } from '../components/graph/Legend';
import { extractRelations, type Extracted } from './extract';

const STATUS: { v: DataStatus; label: string }[] = [
  { v: 'pending', label: '確認待ち' },
  { v: 'verified', label: '確認済み' },
  { v: 'restricted', label: '非公開' },
  { v: 'sample', label: '見本' },
];
const BASIS: { v: OwnershipBasis | ''; label: string }[] = [
  { v: '', label: '（比率なし）' },
  { v: 'shares', label: '株式の保有比率' },
  { v: 'voting', label: '議決権の比率' },
  { v: 'unknown', label: '定義不明（要確認）' },
];
const EXT = '__external__';

const blank = (): Relationship => ({
  relationshipId: '',
  fromCompanyId: '',
  toCompanyId: '',
  type: 'trade',
  direction: 'from_to',
  ownershipPercent: null,
  ownershipBasis: null,
  labelJa: '',
  announcedAt: null,
  validFrom: null,
  validTo: null,
  verificationStatus: 'pending',
  publicationStatus: 'pending',
  sourceRefs: [],
  verifiedAt: null,
  fromExternal: null,
  toExternal: null,
  origin: 'manual',
  noteJa: null,
});

const isUrl = (s: string) => /^https?:\/\//.test(s);
/** 公開されるか（build.py の判定と同じ） */
const willPublish = (r: Relationship) => r.verificationStatus === 'verified' && r.publicationStatus !== 'restricted' && r.sourceRefs.some(isUrl);
const isPast = (r: Relationship) => !!r.validTo && r.validTo <= todayIso();
const announcedOnly = (r: Relationship) => !!r.announcedAt && !r.validFrom;

type Filter = 'all' | 'verified' | 'pending' | 'sample' | 'past';

export function RelationsPage() {
  const INDUSTRY = useAdminIndustry();
  const file = useFile<Relationship[]>(`relationships/${INDUSTRY}`);
  const master = useFile<MasterFile>('master');
  const toast = useToast();
  const [rows, setRows] = useState<Relationship[] | null>(null);
  const [edit, setEdit] = useState<Relationship | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    if (file.data) setRows(structuredClone(file.data));
  }, [file.data]);

  const companies = useMemo(() => [...(master.data?.companies ?? [])].sort((a, b) => a.nameJa.localeCompare(b.nameJa, 'ja')), [master.data]);
  const name = (id: string, ext?: ExternalParty | null) => ext?.nameJa ?? companies.find((c) => c.companyId === id)?.nameJa ?? id;

  const persist = async (next: Relationship[], note: string) => {
    try {
      await saveFile(`relationships/${INDUSTRY}`, next, note);
      setRows(next);
      file.setData(next);
      toast('保存しました。地図に反映するには「ホーム」で書き出してください');
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
  };

  const submit = async () => {
    if (!edit || !rows) return;
    const sourceRefs = edit.sourceRefs.map((s) => s.trim()).filter(Boolean);
    const errs = [];
    const fromOk = edit.fromCompanyId && (!edit.fromCompanyId.startsWith('x-') || edit.fromExternal?.nameJa?.trim());
    const toOk = edit.toCompanyId && (!edit.toCompanyId.startsWith('x-') || edit.toExternal?.nameJa?.trim());
    if (!fromOk || !toOk) errs.push('2つの企業（地図外の相手は名前も）');
    if (edit.fromCompanyId === edit.toCompanyId) errs.push('別々の企業');
    if (edit.fromCompanyId.startsWith('x-') && edit.toCompanyId.startsWith('x-')) errs.push('少なくとも片方は地図の企業');
    if (!edit.labelJa.trim()) errs.push('線に出す名前');
    if (edit.verificationStatus === 'verified' && sourceRefs.length === 0) errs.push('確認済みにするには出典');
    if (edit.ownershipPercent != null && (edit.ownershipPercent < 0 || edit.ownershipPercent > 100)) errs.push('出資比率は 0〜100');
    if (edit.ownershipPercent != null && !edit.ownershipBasis) errs.push('出資比率の定義（株式か議決権か）');
    if (sourceRefs.some((s) => !isUrl(s))) errs.push('出典は http(s) の URL');
    if (edit.validFrom && edit.validTo && edit.validTo < edit.validFrom) errs.push('終わりは始まりより後');
    if (errs.length) return toast(`入力を確かめてください：${errs.join('、')}`, 'error');
    const isNew = !edit.relationshipId;
    const r: Relationship = {
      ...edit,
      sourceRefs,
      relationshipId: edit.relationshipId || `r-${Date.now().toString(36)}`,
      publicationStatus: edit.verificationStatus,
      verifiedAt: edit.verificationStatus === 'verified' ? edit.verifiedAt ?? todayIso() : null,
      fromExternal: edit.fromCompanyId.startsWith('x-') ? edit.fromExternal : null,
      toExternal: edit.toCompanyId.startsWith('x-') ? edit.toExternal : null,
    };
    const next = isNew ? [...rows, r] : rows.map((x) => (x.relationshipId === r.relationshipId ? r : x));
    await persist(next, `関係性を${isNew ? '追加' : '編集'}：${name(r.fromCompanyId, r.fromExternal)} → ${name(r.toCompanyId, r.toExternal)}（${r.labelJa}）`);
    setEdit(null);
  };

  if (!rows) return <Card>読み込み中…</Card>;
  const counts = {
    all: rows.length,
    verified: rows.filter((r) => r.verificationStatus === 'verified').length,
    pending: rows.filter((r) => r.verificationStatus === 'pending').length,
    sample: rows.filter((r) => r.verificationStatus === 'sample').length,
    past: rows.filter(isPast).length,
  };
  const shown = rows.filter((r) =>
    filter === 'all' ? true : filter === 'past' ? isPast(r) : r.verificationStatus === filter,
  );
  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'すべて' },
    { id: 'verified', label: '確認済み' },
    { id: 'pending', label: '確認待ち' },
    { id: 'past', label: '過去の関係' },
    { id: 'sample', label: '見本' },
  ];

  return (
    <div className="grid gap-5">
      <Card title={`関係性の元帳（${rows.length}件・公開 ${rows.filter(willPublish).length}件）`} actions={<><IndustryPicker /><Btn kind="primary" onClick={() => setEdit(blank())}>＋ 関係を追加</Btn></>}>
        <p className="text-xs text-muted mb-3 leading-relaxed">
          地図に載るのは「確認済み」で出典（http の URL）があるものだけです。確認待ち・見本・非公開はこの画面の中だけに残ります。
          Wikidata・GLEIF から見つかった候補は「確認待ち」の画面の「関係性の候補」に出ます。
        </p>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1 rounded-full text-xs border ${filter === f.id ? 'bg-ink text-inverse border-ink font-semibold' : 'bg-surface border-line text-ink-2'}`}
            >
              {f.label} <span className="opacity-70">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-line">
                <th className="py-2 pr-3">種類</th>
                <th className="py-2 pr-3">関係</th>
                <th className="py-2 pr-3">期間</th>
                <th className="py-2 pr-3">出典</th>
                <th className="py-2 pr-3">状態</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.relationshipId} className="border-b border-line-soft align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className="flex items-center gap-2"><LineSample type={r.type} />{RELATION_STYLES[r.type].labelJa}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <b>{name(r.fromCompanyId, r.fromExternal)}</b>
                    {r.fromExternal && <span className="text-[10px] text-faint">（地図外）</span>} {r.direction === 'both' ? '⇔' : '→'}{' '}
                    <b>{name(r.toCompanyId, r.toExternal)}</b>
                    {r.toExternal && <span className="text-[10px] text-faint">（地図外）</span>}
                    <span className="text-muted">
                      （{r.labelJa}
                      {r.ownershipPercent != null ? `・${r.ownershipPercent}%${r.ownershipBasis === 'voting' ? '（議決権）' : r.ownershipBasis === 'shares' ? '（株式）' : '（定義不明）'}` : ''}）
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-xs whitespace-nowrap">
                    {announcedOnly(r) && <Badge tone="warn">発表のみ {r.announcedAt}</Badge>}
                    {r.validFrom && <span className="block">{r.validFrom} から</span>}
                    {r.validTo && <span className="block">{r.validTo} まで</span>}
                    {!r.validFrom && !r.validTo && !r.announcedAt && <span className="text-faint">—</span>}
                  </td>
                  <td className="py-2 pr-3 text-xs">{r.sourceRefs.length ? `${r.sourceRefs.length}件` : <span className="text-faint">なし</span>}</td>
                  <td className="py-2 pr-3 space-y-1">
                    <Badge tone={r.verificationStatus === 'verified' ? 'ok' : r.verificationStatus === 'sample' ? 'warn' : 'muted'}>
                      {STATUS.find((s) => s.v === r.verificationStatus)?.label ?? r.verificationStatus}
                    </Badge>
                    <div>{willPublish(r) ? <Badge tone="accent">公開</Badge> : <Badge>非公開</Badge>}</div>
                    {isPast(r) && <Badge>過去</Badge>}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap space-x-1.5">
                    <Btn onClick={() => setEdit(structuredClone(r))}>編集</Btn>
                    {!r.validTo && (
                      <Btn
                        onClick={() => {
                          const d = window.prompt('関係が終わった日（YYYY-MM-DD）', todayIso());
                          if (d && /^\d{4}-\d{2}-\d{2}$/.test(d))
                            persist(rows.map((x) => (x.relationshipId === r.relationshipId ? { ...x, validTo: d } : x)), `関係性を過去の関係に変更（${d} まで）：${name(r.fromCompanyId, r.fromExternal)} → ${name(r.toCompanyId, r.toExternal)}`);
                        }}
                      >
                        過去にする
                      </Btn>
                    )}
                    <Btn
                      kind="danger"
                      onClick={() => {
                        if (window.confirm(`「${name(r.fromCompanyId, r.fromExternal)} → ${name(r.toCompanyId, r.toExternal)}」を削除しますか？`))
                          persist(rows.filter((x) => x.relationshipId !== r.relationshipId), `関係性を削除：${name(r.fromCompanyId, r.fromExternal)} → ${name(r.toCompanyId, r.toExternal)}`);
                      }}
                    >
                      削除
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {edit && <EditCard edit={edit} setEdit={setEdit} companies={companies} onSubmit={submit} />}

      <TextExtractCard
        companies={companies}
        onAdd={async (r, url) => {
          await persist(
            [...rows, { ...blank(), ...r, relationshipId: `r-${Date.now().toString(36)}`, sourceRefs: [url], origin: 'text', verificationStatus: 'pending', publicationStatus: 'pending' }],
            `発表文から関係性の候補を追加（確認待ち）：${name(r.fromCompanyId!)} → ${name(r.toCompanyId!)}`,
          );
        }}
      />
    </div>
  );
}

function PartySelect({ label, id, ext, companies, onChange }: { label: string; id: string; ext: ExternalParty | null | undefined; companies: MasterCompany[]; onChange: (id: string, ext: ExternalParty | null) => void }) {
  const external = id.startsWith('x-');
  return (
    <Field label={label}>
      <select
        value={external ? EXT : id}
        onChange={(e) => (e.target.value === EXT ? onChange(`x-${Date.now().toString(36)}`, ext ?? { nameJa: '', nameEn: null, url: null }) : onChange(e.target.value, null))}
        className={inputCls}
      >
        <option value="">選んでください</option>
        {companies.map((c) => <option key={c.companyId} value={c.companyId}>{c.nameJa}{c.publish ? '' : '（非公開）'}</option>)}
        <option value={EXT}>地図に無い相手…</option>
      </select>
      {external && (
        <div className="grid gap-1.5 mt-1.5">
          <input placeholder="名前（日本語）" value={ext?.nameJa ?? ''} onChange={(e) => onChange(id, { ...(ext ?? { nameJa: '' }), nameJa: e.target.value })} className={inputCls} />
          <input placeholder="参照先 URL（Wikidata・GLEIF など。任意）" value={ext?.url ?? ''} onChange={(e) => onChange(id, { ...(ext ?? { nameJa: '' }), url: e.target.value || null })} className={`${inputCls} font-mono text-xs`} />
        </div>
      )}
    </Field>
  );
}

function EditCard({ edit, setEdit, companies, onSubmit }: { edit: Relationship; setEdit: (r: Relationship | null) => void; companies: MasterCompany[]; onSubmit: () => void }) {
  return (
    <Card title={edit.relationshipId ? '関係を編集' : '関係を追加'} actions={<><Btn onClick={() => setEdit(null)}>やめる</Btn><Btn kind="primary" onClick={onSubmit}>保存</Btn></>}>
      <div className="grid md:grid-cols-3 gap-3">
        <PartySelect label="元の企業（親会社・出資元・供給元）" id={edit.fromCompanyId} ext={edit.fromExternal} companies={companies} onChange={(id, ext) => setEdit({ ...edit, fromCompanyId: id, fromExternal: ext })} />
        <PartySelect label="先の企業（子会社・出資先・納入先）" id={edit.toCompanyId} ext={edit.toExternal} companies={companies} onChange={(id, ext) => setEdit({ ...edit, toCompanyId: id, toExternal: ext })} />
        <Field label="種類">
          <select value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as RelationType })} className={inputCls}>
            {RELATION_ORDER.map((t) => <option key={t} value={t}>{RELATION_STYLES[t].labelJa}</option>)}
          </select>
        </Field>
        <Field label="向き">
          <select value={edit.direction} onChange={(e) => setEdit({ ...edit, direction: e.target.value as Relationship['direction'] })} className={inputCls}>
            <option value="from_to">元 → 先</option>
            <option value="both">お互い（⇔）</option>
          </select>
        </Field>
        <Field label="線に出す名前" hint="例：製造受託、装置供給、出資">
          <input value={edit.labelJa} onChange={(e) => setEdit({ ...edit, labelJa: e.target.value })} className={inputCls} />
        </Field>
        <Field label="確認の状態" hint="確認済み＋出典ありで公開">
          <select value={edit.verificationStatus} onChange={(e) => setEdit({ ...edit, verificationStatus: e.target.value as DataStatus })} className={inputCls}>
            {STATUS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="出資比率（%）" hint="出資・親子のときだけ。推測で入れない">
          <input type="number" step="0.01" value={edit.ownershipPercent ?? ''} onChange={(e) => setEdit({ ...edit, ownershipPercent: e.target.value === '' ? null : Number(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="出資比率の定義">
          <select value={edit.ownershipBasis ?? ''} onChange={(e) => setEdit({ ...edit, ownershipBasis: (e.target.value || null) as OwnershipBasis | null })} className={inputCls}>
            {BASIS.map((b) => <option key={b.v} value={b.v}>{b.label}</option>)}
          </select>
        </Field>
        <Field label="発表日" hint="発表だけでまだ始まっていなければ「始まり」は空欄">
          <input type="date" value={edit.announcedAt ?? ''} onChange={(e) => setEdit({ ...edit, announcedAt: e.target.value || null })} className={inputCls} />
        </Field>
        <Field label="始まり（買収なら完了日）">
          <input type="date" value={edit.validFrom ?? ''} onChange={(e) => setEdit({ ...edit, validFrom: e.target.value || null })} className={inputCls} />
        </Field>
        <Field label="終わり" hint="続いているなら空欄。入れると過去の関係">
          <input type="date" value={edit.validTo ?? ''} onChange={(e) => setEdit({ ...edit, validTo: e.target.value || null })} className={inputCls} />
        </Field>
      </div>
      <div className="grid md:grid-cols-2 gap-3 mt-3">
        <Field label="出典（URL を1行に1つ）" hint="有価証券報告書・IR・プレスリリースなど。公式の出典を優先">
          <textarea rows={3} value={edit.sourceRefs.join('\n')} onChange={(e) => setEdit({ ...edit, sourceRefs: e.target.value.split('\n') })} className={`${inputCls} font-mono text-xs`} />
        </Field>
        <Field label="メモ（公開画面には出しません）">
          <textarea rows={3} value={edit.noteJa ?? ''} onChange={(e) => setEdit({ ...edit, noteJa: e.target.value || null })} className={inputCls} />
        </Field>
      </div>
    </Card>
  );
}

// 発表文（ニュースリリースなど）を貼り付けて、キーワードと企業名から関係の候補を作る（要件 16.2）。
// AI は使わず、決まった語の一致だけで判断する。キーワードだけの候補は公開できない（16.3）ので「確認待ち」で入れる。
function TextExtractCard({ companies, onAdd }: { companies: MasterCompany[]; onAdd: (r: Partial<Relationship>, url: string) => Promise<void> }) {
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [res, setRes] = useState<Extracted | null>(null);
  const toast = useToast();
  return (
    <Card title="発表文から関係の候補を作る">
      <p className="text-xs text-muted mb-3 leading-relaxed">
        企業の公式発表（ニュースリリース・IR）の URL と本文を貼り付けると、「業務提携」「出資」「合弁会社」などの語と、地図の企業名を探して候補を出します。
        語の一致だけで判断するので、必ず本文を読んで確かめてください。追加した候補は「確認待ち」になり、確認済みにするまで公開されません。
      </p>
      <div className="grid gap-3">
        <Field label="発表の URL（出典になります）">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={`${inputCls} font-mono text-xs`} />
        </Field>
        <Field label="本文">
          <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} className={inputCls} />
        </Field>
        <div>
          <Btn kind="primary" disabled={!text.trim()} onClick={() => setRes(extractRelations(text, companies))}>候補を探す</Btn>
        </div>
      </div>
      {res && (
        <div className="mt-4 grid gap-3 text-sm">
          <div>
            <b className="text-xs text-muted">見つかった語</b>
            <p className="mt-1 flex flex-wrap gap-1.5">
              {res.keywords.length ? res.keywords.map((k) => <Badge key={k.word} tone="accent">{k.word}（{RELATION_STYLES[k.type].labelJa}）</Badge>) : <span className="text-faint">なし</span>}
            </p>
            {res.percents.length > 0 && <p className="text-xs text-ink-2 mt-1">比率らしい数字：{res.percents.join('、')}（定義は本文で確認）</p>}
          </div>
          <div>
            <b className="text-xs text-muted">見つかった地図の企業</b>
            <p className="mt-1">{res.companies.length ? res.companies.map((c) => c.nameJa).join('、') : <span className="text-faint">なし（地図に無い企業は「関係を追加」で手入力してください）</span>}</p>
          </div>
          {res.pairs.length > 0 && (
            <table className="w-full text-sm">
              <tbody>
                {res.pairs.map((p) => (
                  <tr key={`${p.from.companyId}-${p.to.companyId}-${p.type}`} className="border-b border-line-soft">
                    <td className="py-2 pr-3"><span className="flex items-center gap-2"><LineSample type={p.type} />{RELATION_STYLES[p.type].labelJa}</span></td>
                    <td className="py-2 pr-3"><b>{p.from.nameJa}</b> {p.direction === 'both' ? '⇔' : '→'} <b>{p.to.nameJa}</b></td>
                    <td className="py-2 text-right">
                      <Btn
                        disabled={!isUrl(url.trim())}
                        title={isUrl(url.trim()) ? '' : '発表の URL を入れてください'}
                        onClick={async () => {
                          await onAdd({ fromCompanyId: p.from.companyId, toCompanyId: p.to.companyId, type: p.type, direction: p.direction, labelJa: RELATION_STYLES[p.type].labelJa, noteJa: `発表文のキーワード：${p.word}` }, url.trim());
                          toast('確認待ちで追加しました');
                        }}
                      >
                        確認待ちで追加
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Card>
  );
}
