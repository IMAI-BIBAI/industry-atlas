// 確認待ち一覧：承認・却下（1件ずつ・まとめて）。決めた内容は data/master/decisions.json に残り、次の収集でも確認待ちに戻らない。
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Btn, Card, useToast } from './ui';
import { loadFile, saveFile, todayIso, useFile, type DecisionsFile, type MasterCompany, type MasterFile, type ReviewFile } from './api';
import { Flag } from '../components/common/Flag';
import type { Relationship } from '../types/data';
import { RELATION_STYLES } from '../utils/relations';
import { LineSample } from '../components/graph/Legend';

type Item = { key: string } & Record<string, unknown>;

// 関係性の候補 → 元帳の1件（確認済み）。比率の定義は候補では分からないので unknown のまま。
function toRelationship(it: Item): Relationship {
  return {
    relationshipId: `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    fromCompanyId: String(it.fromCompanyId),
    toCompanyId: String(it.toCompanyId),
    type: it.type as Relationship['type'],
    direction: it.direction as Relationship['direction'],
    ownershipPercent: (it.ownershipPercent as number | null) ?? null,
    ownershipBasis: (it.ownershipBasis as Relationship['ownershipBasis']) ?? null,
    labelJa: String(it.labelJa),
    announcedAt: null,
    validFrom: (it.validFrom as string | null) ?? null,
    validTo: (it.validTo as string | null) ?? null,
    verificationStatus: 'verified',
    publicationStatus: 'verified',
    sourceRefs: (it.sourceRefs as string[]) ?? [],
    verifiedAt: todayIso(),
    fromExternal: (it.fromExternal as Relationship['fromExternal']) ?? null,
    toExternal: (it.toExternal as Relationship['toExternal']) ?? null,
    origin: it.origin as Relationship['origin'],
    noteJa: ((it.evidenceJa as string[]) ?? []).join(' / ') || null,
  };
}

const TABS = [
  { id: 'identity', label: '識別の確認', approveJa: '確認した（このままでよい）', descJa: '取得元とマスターの内容が食い違っている企業です。内容を確かめて、問題が無ければ「承認」、マスターを直す必要があれば「企業」の画面で直してから承認してください。' },
  { id: 'classification', label: '業界分類の確認', approveJa: '今の分類でよい', descJa: '取得元の業種が、掲載中の業界と合わない企業です。今の分類でよければ承認。分類を変えるときは「業界・地図の配置」で移してください。' },
  { id: 'duplicates', label: '重複の可能性', approveJa: '別の企業（重複ではない）', descJa: '同じ識別子・名前を持つ企業です。別の企業なら承認、本当に重複していれば片方を非公開にしてください。' },
  { id: 'relationships', label: '関係性の候補', approveJa: '確認した（元帳に入れて公開する）', descJa: 'Wikidata・GLEIF の記述から作った企業間関係の候補です（自動では公開しません）。出典を開き、公式の情報（IR・プレスリリース・有価証券報告書）と合うか確かめてから承認してください。承認すると「関係性」の元帳に確認済みで入り、次の書き出しで地図に載ります。終わった関係・比率の定義・公式の出典は「関係性」の画面で直せます。' },
  { id: 'new-company-candidates', label: '新しい企業の候補', approveJa: 'マスターに追加', descJa: 'Wikidata で半導体産業に分類された上場企業のうち、まだ地図に無い企業です。承認するとマスターに「非公開」で追加されます。地図の分野に配置してから公開してください。' },
  { id: 'anomalies', label: '値の急な変化', approveJa: '新しい値は正しい（次の収集から使う）', descJa: '前回の取得から10倍以上・10分の1以下に変わった財務の値です。公開には前回の値を使っています。公式の資料（IR・決算書）で新しい値を確かめ、正しければ「承認」（次の収集から新しい値を使います）、誤りなら「却下」（前回の値のまま）。' },
  { id: 'decided', label: '決定済み', approveJa: '', descJa: 'これまでに承認・却下したものです。取り消すと、次の確認で再び確認待ちに出ます。' },
] as const;

export function ReviewPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('identity');
  const decisions = useFile<DecisionsFile>('decisions');
  const master = useFile<MasterFile>('master');
  const files = {
    identity: useFile<ReviewFile<Item>>('review/identity'),
    classification: useFile<ReviewFile<Item>>('review/classification'),
    duplicates: useFile<ReviewFile<Item>>('review/duplicates'),
    relationships: useFile<ReviewFile<Item>>('review/relationships'),
    'new-company-candidates': useFile<ReviewFile<Item>>('review/new-company-candidates'),
    anomalies: useFile<ReviewFile<Item>>('review/anomalies'),
  };
  const toast = useToast();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const decided = decisions.data?.items ?? {};
  const name = (id: string) => master.data?.companies.find((c) => c.companyId === id)?.nameJa ?? id;
  const t = TABS.find((x) => x.id === tab)!;
  const items: Item[] = useMemo(() => {
    if (tab === 'decided') return Object.entries(decided).map(([key, d]) => ({ key, ...d }) as Item);
    // 書き出し前でも、決めた項目はすぐ一覧から消す
    return (files[tab].data?.items ?? []).filter((it) => !decided[it.key]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, decided, files.identity.data, files.classification.data, files.duplicates.data, files.relationships.data, files['new-company-candidates'].data, files.anomalies.data]);

  const pendingCount = (id: keyof typeof files) => (files[id].data?.items ?? []).filter((it) => !decided[it.key]).length;

  const decide = async (keys: string[], decision: 'approved' | 'rejected') => {
    if (!decisions.data || !master.data || keys.length === 0) return;
    setSaving(true);
    try {
      const next = { items: { ...decisions.data.items } };
      for (const k of keys) next.items[k] = { decision, at: todayIso() };
      // 新しい企業の候補を承認したら、マスターに非公開で追加する
      if (tab === 'new-company-candidates' && decision === 'approved') {
        const added = addCandidates(master.data, items.filter((it) => keys.includes(it.key)));
        await saveFile('master', added.file, `新しい企業 ${added.names.join('、')} をマスターに追加（非公開）`);
        master.setData(added.file);
      }
      // 関係性の候補を承認したら、業界ごとの元帳に確認済みで入れる
      if (tab === 'relationships' && decision === 'approved') {
        const chosen = items.filter((it) => keys.includes(it.key));
        for (const ind of [...new Set(chosen.map((it) => String(it.industryId ?? 'semiconductor')))]) {
          const ledger = await loadFile<Relationship[]>(`relationships/${ind}`);
          const add = chosen.filter((it) => String(it.industryId ?? 'semiconductor') === ind).map(toRelationship);
          await saveFile(`relationships/${ind}`, [...ledger, ...add], `関係性の候補 ${add.length}件を確認済みで追加（${add.map((r) => `(${r.fromExternal?.nameJa ?? name(r.fromCompanyId)}→${r.toExternal?.nameJa ?? name(r.toCompanyId)})`).join('、')}）`);
        }
      }
      await saveFile('decisions', next, `確認待ち ${keys.length}件を${decision === 'approved' ? '承認' : '却下'}（${t.label}）`);
      decisions.setData(next);
      setSel(new Set());
      toast(`${keys.length}件を${decision === 'approved' ? '承認' : '却下'}しました`);
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setSaving(false);
    }
  };

  const undo = async (keys: string[]) => {
    if (!decisions.data) return;
    const next = { items: { ...decisions.data.items } };
    for (const k of keys) delete next.items[k];
    await saveFile('decisions', next, `決定 ${keys.length}件を取り消し`);
    decisions.setData(next);
    setSel(new Set());
    toast(`${keys.length}件の決定を取り消しました`);
  };

  const all = items.length > 0 && items.every((it) => sel.has(it.key));
  const toggle = (k: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {TABS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => {
              setTab(x.id);
              setSel(new Set());
            }}
            className={`px-3.5 py-1.5 rounded-full text-sm border ${tab === x.id ? 'bg-ink text-inverse border-ink font-semibold' : 'bg-surface border-line text-ink-2 hover:border-line-strong'}`}
          >
            {x.label}
            <span className="ml-1.5 text-xs opacity-70">{x.id === 'decided' ? Object.keys(decided).length : pendingCount(x.id)}</span>
          </button>
        ))}
      </div>

      <Card
        title={t.label}
        actions={
          tab === 'decided' ? (
            <Btn disabled={sel.size === 0 || saving} onClick={() => undo([...sel])}>選んだものを取り消す（{sel.size}）</Btn>
          ) : (
            <>
              <Btn kind="ok" disabled={sel.size === 0 || saving} onClick={() => decide([...sel], 'approved')}>
                選んだものを承認（{sel.size}）
              </Btn>
              <Btn kind="danger" disabled={sel.size === 0 || saving} onClick={() => decide([...sel], 'rejected')}>
                選んだものを却下（{sel.size}）
              </Btn>
            </>
          )
        }
      >
        <p className="text-sm text-ink-2 leading-relaxed mb-4">{t.descJa}</p>
        {items.length === 0 ? (
          <p className="text-sm text-faint py-6 text-center">確認待ちはありません。</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-b border-line">
                <th className="py-2 w-8">
                  <input type="checkbox" checked={all} onChange={() => setSel(all ? new Set() : new Set(items.map((it) => it.key)))} className="accent-accent w-4 h-4" aria-label="すべて選ぶ" />
                </th>
                <th className="py-2 pr-3">内容</th>
                <th className="py-2 w-56 text-right">{tab === 'decided' ? '' : '1件ずつ'}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.key} className="border-b border-line-soft align-top">
                  <td className="py-2.5">
                    <input type="checkbox" checked={sel.has(it.key)} onChange={() => toggle(it.key)} className="accent-accent w-4 h-4" />
                  </td>
                  <td className="py-2.5 pr-3">
                    <ItemView tab={tab} it={it} master={master.data?.companies ?? []} />
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                    {tab === 'decided' ? (
                      <Btn onClick={() => undo([it.key])}>取り消す</Btn>
                    ) : (
                      <>
                        <Btn kind="ok" disabled={saving} onClick={() => decide([it.key], 'approved')} title={t.approveJa}>
                          承認
                        </Btn>
                        <Btn kind="danger" disabled={saving} onClick={() => decide([it.key], 'rejected')}>
                          却下
                        </Btn>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab !== 'decided' && <p className="text-[11px] text-faint mt-3">承認＝「{t.approveJa}」。一覧は「ホーム」の「収集を実行」または「確認だけ行う」で作り直されます。</p>}
      </Card>
    </div>
  );
}

function ItemView({ tab, it, master }: { tab: string; it: Item; master: MasterCompany[] }) {
  const name = (id: unknown) => master.find((c) => c.companyId === id)?.nameJa ?? String(id);
  const link = (id: unknown) => (
    <Link to={`/admin/companies/${id}`} className="font-bold text-accent hover:underline">
      {name(id)}
    </Link>
  );
  switch (tab) {
    case 'identity':
      return (
        <>
          {link(it.companyId)}
          <p className="text-ink-2 mt-0.5">{String(it.issueJa)}</p>
        </>
      );
    case 'classification':
      return (
        <>
          {link(it.companyId)} <Badge>{String(it.industryId)}</Badge>
          <p className="text-ink-2 mt-0.5">取得元の業種：{((it.wikidataIndustries as string[]) ?? []).join('、')}</p>
        </>
      );
    case 'duplicates':
      return (
        <>
          <Badge tone="warn">{String(it.kind)}</Badge> <span className="font-mono text-xs">{String(it.value)}</span>
          <p className="mt-0.5 space-x-3">{(it.companyIds as string[]).map((id) => <span key={id}>{link(id)}</span>)}</p>
        </>
      );
    case 'relationships': {
      const side = (id: unknown, ext: unknown) => {
        const e = ext as Relationship['fromExternal'];
        return e ? (
          <span>
            <b>{e.nameJa}</b> <Badge>地図外</Badge>
          </span>
        ) : (
          link(id)
        );
      };
      const type = it.type as Relationship['type'];
      return (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <LineSample type={type} />
            <Badge tone="accent">{RELATION_STYLES[type].labelJa}</Badge>
            {side(it.fromCompanyId, it.fromExternal)}
            <span className="text-faint">{it.direction === 'both' ? '⇔' : '→'}</span>
            {side(it.toCompanyId, it.toExternal)}
            {it.ownershipPercent != null && <Badge>比率 {String(it.ownershipPercent)}%（定義不明）</Badge>}
            {it.validTo ? <Badge tone="warn">終了 {String(it.validTo)}</Badge> : null}
            {it.validFrom ? <span className="text-xs text-muted">開始 {String(it.validFrom)}</span> : null}
          </div>
          <ul className="text-xs text-ink-2 mt-1 space-y-0.5">
            {((it.evidenceJa as string[]) ?? []).map((e) => <li key={e}>・{e}</li>)}
          </ul>
          <p className="text-xs mt-0.5 space-x-2">
            {((it.sourceRefs as string[]) ?? []).map((s) => (
              <a key={s} href={s} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline break-all">{s.replace(/^https?:\/\//, '')}</a>
            ))}
          </p>
        </div>
      );
    }
    case 'new-company-candidates':
      return (
        <div className="flex items-start gap-2">
          {it.country ? <Flag code={String(it.country)} className="mt-1" /> : <Badge>国不明</Badge>}
          <div>
            <b>{String(it.labelJa ?? it.labelEn)}</b> <span className="text-muted">{it.labelJa ? String(it.labelEn ?? '') : ''}</span>
            <p className="text-xs text-muted mt-0.5">
              証券コード：{((it.tickers as string[]) ?? []).join('、') || '—'}　LEI：{String(it.lei ?? '—')}
              <a href={`https://www.wikidata.org/wiki/${it.qid}`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                Wikidata {String(it.qid)}
              </a>
            </p>
          </div>
        </div>
      );
    case 'anomalies': {
      type V = { value?: number; currency?: string; asOf?: string } | null;
      const fmt = (v: V) => (v?.value != null ? `${v.value.toLocaleString('ja-JP')} ${v.currency ?? ''}（${v.asOf ?? '時点不明'}）` : '—');
      const FIELD_JA: Record<string, string> = { revenue: '売上高', operatingIncome: '営業利益', netIncome: '純利益', totalAssets: '総資産' };
      return (
        <div>
          <b>{String(it.nameJa)}</b> <Badge tone="warn">{FIELD_JA[String(it.field)] ?? String(it.field)}</Badge> <Badge>{String(it.source)}</Badge>
          <p className="text-xs text-ink-2 mt-1">
            前回（公開中）：{fmt(it.previous as V)}
            <br />
            今回：{fmt(it.current as V)}　<span className="text-muted">前回の {String(it.ratio)} 倍</span>
          </p>
          <a href={`https://www.wikidata.org/wiki/${it.itemId}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">
            Wikidata {String(it.itemId)}
          </a>
        </div>
      );
    }
    default:
      return (
        <>
          <span className="font-mono text-xs break-all">{it.key}</span>
          <p className="text-xs text-muted">
            {it.decision === 'approved' ? <Badge tone="ok">承認</Badge> : <Badge tone="danger">却下</Badge>} {String(it.at)}
          </p>
        </>
      );
  }
}

// 候補をマスターに追加する（非公開）。企業IDは c-000001 形式の続き番号。
function addCandidates(file: MasterFile, items: Item[]): { file: MasterFile; names: string[] } {
  const companies = [...file.companies];
  let n = Math.max(0, ...companies.map((c) => Number(c.companyId.replace(/\D/g, '')) || 0));
  const names: string[] = [];
  for (const it of items) {
    if (companies.some((c) => c.ids.wikidata === it.qid)) continue;
    n += 1;
    const nameEn = String(it.labelEn ?? it.labelJa ?? it.qid);
    companies.push({
      companyId: `c-${String(n).padStart(6, '0')}`,
      nameJa: String(it.labelJa ?? it.labelEn ?? it.qid),
      nameEn,
      aliases: [],
      headquartersCountry: String(it.country ?? 'ZZ'),
      listingStatus: 'listed',
      listings: ((it.tickers as string[]) ?? []).map((t) => ({ ticker: t, market: '（要確認）' })),
      keywordsJa: [],
      industryIds: ['semiconductor'],
      ids: { wikidata: String(it.qid), wikidataMatch: 'admin', wikidataNote: '新しい企業の候補から管理者が追加', lei: (it.lei as string) ?? null, secCik: null, edinetCode: null },
      dataOrigin: 'wikidata-candidate',
      publish: false,
    });
    names.push(nameEn);
  }
  return { file: { ...file, updatedAt: todayIso(), companies }, names };
}
