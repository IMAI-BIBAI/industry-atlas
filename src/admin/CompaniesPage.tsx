// 企業管理：一覧・編集・追加・地図への配置・取得値の手動修正
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Btn, Card, Field, IndustryPicker, Text, inputCls, useAdminIndustry, useToast } from './ui';
import { saveFile, todayIso, useFile, type MasterCompany, type MasterFile, type OverridesFile } from './api';
import type { Company, Country, IndustryDetail, IndustryFields, IndustryLayout } from '../types/data';
import { Flag } from '../components/common/Flag';


// 手動修正できる取得値（取得し直しても、この修正が上に重なる）
const OVERRIDABLE: { path: string; label: string; kind: 'text' | 'number' }[] = [
  { path: 'wikidata.headquartersCity', label: '本社所在地', kind: 'text' },
  { path: 'wikidata.foundedYear', label: '設立年', kind: 'number' },
  { path: 'wikidata.website', label: '公式サイト', kind: 'text' },
  { path: 'wikidata.descriptionJa', label: '概要', kind: 'text' },
  { path: 'gleif.legalName', label: '登記上の法人名', kind: 'text' },
];

function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

export function CompaniesPage() {
  const INDUSTRY = useAdminIndustry();
  const master = useFile<MasterFile>('master');
  const layout = useFile<IndustryLayout>(`layout/${INDUSTRY}`);
  const industry = useFile<IndustryDetail>(`industry/${INDUSTRY}`);
  const overrides = useFile<OverridesFile>('overrides');
  const [q, setQ] = useState('');
  const nav = useNavigate();

  const rows = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (master.data?.companies ?? []).filter(
      (c) => !k || [c.nameJa, c.nameEn, c.companyId, ...c.listings.map((l) => l.ticker)].some((x) => x.toLowerCase().includes(k)),
    );
  }, [master.data, q]);

  const groupsOf = (id: string) =>
    (layout.data?.nodes ?? []).filter((n) => n.companyId === id).map((n) => industry.data?.groups.find((g) => g.groupId === n.groupId)?.nameJa ?? n.groupId);

  return (
    <Card
      title={`企業（${master.data?.companies.length ?? '…'}社）`}
      actions={
        <>
          <IndustryPicker />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前・ID・証券コード" className={`${inputCls} !w-56`} />
          <Btn kind="primary" onClick={() => nav(`/admin/companies/new?industry=${INDUSTRY}`)}>
            ＋ 企業を追加
          </Btn>
        </>
      }
    >
      {master.error && <p className="text-red-500 text-sm">{master.error}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted border-b border-line">
            <th className="py-2 pr-3">企業</th>
            <th className="py-2 pr-3">証券コード</th>
            <th className="py-2 pr-3">地図の分野</th>
            <th className="py-2">状態</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const gs = groupsOf(c.companyId);
            const ov = Object.keys(overrides.data?.items[c.companyId] ?? {}).length;
            return (
              <tr key={c.companyId} className="border-b border-line-soft hover:bg-chip/50">
                <td className="py-2 pr-3">
                  <Link to={`/admin/companies/${c.companyId}?industry=${c.industryIds.includes(INDUSTRY) ? INDUSTRY : (c.industryIds[0] ?? INDUSTRY)}`} className="flex items-center gap-2 group">
                    <Flag code={c.headquartersCountry} />
                    <b className="group-hover:text-accent">{c.nameJa}</b>
                    <span className="text-muted text-xs">{c.nameEn}</span>
                    <span className="text-faint text-[11px] font-mono">{c.companyId}</span>
                  </Link>
                </td>
                <td className="py-2 pr-3 font-mono text-xs">{c.listings.map((l) => l.ticker).join('、') || '非上場'}</td>
                <td className="py-2 pr-3 text-xs">{gs.join('、') || <Badge tone="warn">未配置</Badge>}</td>
                <td className="py-2 space-x-1">
                  {!c.publish && <Badge tone="danger">非公開</Badge>}
                  {!c.ids.wikidata && <Badge>Wikidata 未確認</Badge>}
                  {ov > 0 && <Badge tone="accent">手動修正 {ov}</Badge>}
                  {c.dataOrigin === 'manual-sample' && <Badge tone="warn">見本</Badge>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

const blank = (INDUSTRY: string): MasterCompany => ({
  companyId: '',
  nameJa: '',
  nameEn: '',
  aliases: [],
  headquartersCountry: '',
  listingStatus: 'listed',
  listings: [],
  keywordsJa: [],
  industryIds: [INDUSTRY],
  ids: { wikidata: null, wikidataMatch: null, wikidataNote: null, lei: null, secCik: null, edinetCode: null },
  dataOrigin: 'admin',
  publish: false,
});

export function CompanyEditPage() {
  const { companyId = '' } = useParams();
  const INDUSTRY = useAdminIndustry();
  const isNew = companyId === 'new';
  const master = useFile<MasterFile>('master');
  const layout = useFile<IndustryLayout>(`layout/${INDUSTRY}`);
  const fields = useFile<IndustryFields>(`fields/${INDUSTRY}`);
  const industry = useFile<IndustryDetail>(`industry/${INDUSTRY}`);
  const overrides = useFile<OverridesFile>('overrides');
  const published = useFile<Company[]>(`companies/${INDUSTRY}`);
  const countries = useFile<Country[]>('countries');
  const toast = useToast();
  const nav = useNavigate();

  const [c, setC] = useState<MasterCompany | null>(null);
  // 配置：分野ID → 小分類ID（'' は小分類なし）
  const [place, setPlace] = useState<Record<string, string>>({});
  const [ov, setOv] = useState<Record<string, { value: string; reasonJa: string }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!master.data || !layout.data || !fields.data || !overrides.data) return;
    const found = master.data.companies.find((x) => x.companyId === companyId);
    setC(isNew ? blank(INDUSTRY) : found ? structuredClone(found) : null);
    const p: Record<string, string> = {};
    for (const n of layout.data.nodes.filter((n) => n.companyId === companyId)) {
      const f = fields.data.fields.find((f) => f.groupId === n.groupId);
      p[n.groupId] = f?.subgroups.find((s) => s.companyIds.includes(companyId))?.subgroupId ?? '';
    }
    setPlace(p);
    const cur = overrides.data.items[companyId] ?? {};
    setOv(Object.fromEntries(Object.entries(cur).map(([k, o]) => [k, { value: String(o.value ?? ''), reasonJa: o.reasonJa }])));
  }, [master.data, layout.data, fields.data, overrides.data, companyId, isNew]);

  const pub = published.data?.find((x) => x.companyId === companyId);
  if (!c) return <Card>{master.data && !isNew ? '企業が見つかりません。' : '読み込み中…'}</Card>;

  const set = <K extends keyof MasterCompany>(k: K, v: MasterCompany[K]) => setC({ ...c, [k]: v });
  const setId = (k: keyof MasterCompany['ids'], v: string) => setC({ ...c, ids: { ...c.ids, [k]: v.trim() || null } });
  const list = (s: string) => s.split(/[,、]/).map((x) => x.trim()).filter(Boolean);

  const save = async () => {
    if (!master.data || !layout.data || !fields.data || !overrides.data) return;
    const errs: string[] = [];
    if (!c.nameJa.trim()) errs.push('日本語の企業名');
    if (!c.nameEn.trim()) errs.push('英語の企業名');
    if (!/^[A-Z]{2}$/.test(c.headquartersCountry)) errs.push('本社の国（2文字の国コード）');
    for (const [path, o] of Object.entries(ov)) if (o.value.trim() && !o.reasonJa.trim()) errs.push(`手動修正「${OVERRIDABLE.find((x) => x.path === path)?.label}」の理由`);
    if (errs.length) return toast(`入力が足りません：${errs.join('、')}`, 'error');

    // 固定された配置を外そうとしていないか
    const id = isNew ? nextId(master.data) : c.companyId;
    const locked = layout.data.nodes.filter((n) => n.companyId === id && n.locked && !(n.groupId in place));
    if (locked.length) return toast('配置が固定されている分野からは外せません。「業界・地図の配置」で固定を外してください。', 'error');

    setSaving(true);
    try {
      const company = { ...c, companyId: id };
      const companies = isNew ? [...master.data.companies, company] : master.data.companies.map((x) => (x.companyId === id ? company : x));
      await saveFile('master', { ...master.data, updatedAt: todayIso(), companies }, `${isNew ? '企業を追加' : '企業を編集'}：${company.nameJa}（${id}）`);

      // 地図の配置（分野）
      const keep = layout.data.nodes.filter((n) => n.companyId !== id || n.groupId in place);
      const added = Object.keys(place)
        .filter((g) => !keep.some((n) => n.companyId === id && n.groupId === g))
        .map((g) => ({
          nodeId: `n-${id}-${g}`,
          groupId: g,
          companyId: id,
          order: Math.max(0, ...keep.filter((n) => n.groupId === g).map((n) => n.order)) + 1,
          locked: false,
        }));
      const nodes = [...keep, ...added];
      if (JSON.stringify(nodes) !== JSON.stringify(layout.data.nodes)) {
        await saveFile(`layout/${INDUSTRY}`, { ...layout.data, nodes }, `配置を変更：${company.nameJa}`);
      }

      // 小分類
      const nf = structuredClone(fields.data);
      for (const f of nf.fields) {
        for (const s of f.subgroups) s.companyIds = s.companyIds.filter((x) => x !== id);
        const sub = place[f.groupId];
        if (sub) f.subgroups.find((s) => s.subgroupId === sub)?.companyIds.push(id);
      }
      if (JSON.stringify(nf) !== JSON.stringify(fields.data)) {
        await saveFile(`fields/${INDUSTRY}`, nf, `小分類を変更：${company.nameJa}`);
      }

      // 手動修正
      const items = { ...overrides.data.items };
      const mine = Object.fromEntries(
        Object.entries(ov)
          .filter(([, o]) => o.value.trim())
          .map(([path, o]) => {
            const kind = OVERRIDABLE.find((x) => x.path === path)?.kind;
            return [path, { value: kind === 'number' ? Number(o.value) : o.value.trim(), reasonJa: o.reasonJa.trim(), at: todayIso() }];
          }),
      );
      if (Object.keys(mine).length) items[id] = mine;
      else delete items[id];
      if (JSON.stringify(items) !== JSON.stringify(overrides.data.items)) {
        await saveFile('overrides', { items }, `手動修正を更新：${company.nameJa}`);
      }

      toast('保存しました。地図に出すには、ホームの「公開用データを書き出す」を押してください。');
      master.reload();
      layout.reload();
      fields.reload();
      overrides.reload();
      if (isNew) nav(`/admin/companies/${id}?industry=${INDUSTRY}`, { replace: true });
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/admin/companies" className="text-sm text-accent hover:underline">
          ← 企業の一覧
        </Link>
        <h2 className="text-xl font-bold">{isNew ? '企業を追加' : c.nameJa}</h2>
        {!isNew && <span className="font-mono text-xs text-faint">{c.companyId}</span>}
        <div className="ml-auto flex gap-2">
          <Btn kind="primary" disabled={saving} onClick={save}>
            {saving ? '保存中…' : '保存'}
          </Btn>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card title="基本（管理者が決める項目）">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="企業名（日本語）"><Text value={c.nameJa} onChange={(v) => set('nameJa', v)} /></Field>
            <Field label="企業名（英語）"><Text value={c.nameEn} onChange={(v) => set('nameEn', v)} /></Field>
            <Field label="別名" hint="「、」で区切る"><Text value={c.aliases.join('、')} onChange={(v) => set('aliases', list(v))} /></Field>
            <Field label="本社の国">
              <select value={c.headquartersCountry} onChange={(e) => set('headquartersCountry', e.target.value)} className={inputCls}>
                <option value="">選んでください</option>
                {(countries.data ?? []).map((x) => (
                  <option key={x.code} value={x.code}>{x.nameJa}（{x.code}）</option>
                ))}
                {c.headquartersCountry && !countries.data?.some((x) => x.code === c.headquartersCountry) && (
                  <option value={c.headquartersCountry}>{c.headquartersCountry}（一覧に無い国）</option>
                )}
              </select>
            </Field>
            <Field label="上場・非上場">
              <select value={c.listingStatus} onChange={(e) => set('listingStatus', e.target.value as MasterCompany['listingStatus'])} className={inputCls}>
                <option value="listed">上場</option>
                <option value="unlisted">非上場</option>
              </select>
            </Field>
            <Field label="キーワード" hint="「、」で区切る"><Text value={c.keywordsJa.join('、')} onChange={(v) => set('keywordsJa', list(v))} /></Field>
          </div>
          <div className="mt-4">
            <span className="block text-xs font-bold text-muted mb-1">証券コード・市場</span>
            {c.listings.map((l, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input value={l.ticker} onChange={(e) => set('listings', c.listings.map((x, j) => (j === i ? { ...x, ticker: e.target.value } : x)))} placeholder="例：8035" className={`${inputCls} font-mono`} />
                <input value={l.market} onChange={(e) => set('listings', c.listings.map((x, j) => (j === i ? { ...x, market: e.target.value } : x)))} placeholder="例：東証プライム" className={inputCls} />
                <Btn kind="danger" onClick={() => set('listings', c.listings.filter((_, j) => j !== i))}>削除</Btn>
              </div>
            ))}
            <Btn onClick={() => set('listings', [...c.listings, { ticker: '', market: '' }])}>＋ 追加</Btn>
          </div>
          <label className="flex items-center gap-2 mt-5 text-sm font-semibold">
            <input type="checkbox" checked={c.publish} onChange={(e) => set('publish', e.target.checked)} className="accent-accent w-4 h-4" />
            公開する（チェックを外すと地図・検索に出しません）
          </label>
        </Card>

        <Card title="外部の識別子" >
          <p className="text-xs text-muted mb-3 leading-relaxed">取得元とつなぐための番号です。確認できたものだけ入れてください（名前が似ているだけでは入れない）。空欄は「未確認」です。</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Wikidata ID" hint="例：Q182477"><Text mono value={c.ids.wikidata ?? ''} onChange={(v) => setId('wikidata', v)} /></Field>
            <Field label="LEI（法人識別子）" hint="入れると Wikidata の LEI より優先"><Text mono value={c.ids.lei ?? ''} onChange={(v) => setId('lei', v)} /></Field>
            <Field label="SEC の CIK" hint="米国上場企業"><Text mono value={c.ids.secCik ?? ''} onChange={(v) => setId('secCik', v)} /></Field>
            <Field label="EDINET コード" hint="日本の上場企業（例：E02688）"><Text mono value={c.ids.edinetCode ?? ''} onChange={(v) => setId('edinetCode', v)} /></Field>
          </div>
          <Field label="対応のメモ">
            <Text value={c.ids.wikidataNote ?? ''} onChange={(v) => setC({ ...c, ids: { ...c.ids, wikidataNote: v || null } })} />
          </Field>
        </Card>

        <Card title="地図への配置（分野・小分類）">
          <p className="text-xs text-muted mb-3">チェックした分野の枠に表示します。1社を複数の分野に置けます。並び順は「業界・地図の配置」で変えられます。</p>
          <div className="grid gap-2">
            {(industry.data?.groups ?? []).map((g) => {
              const f = fields.data?.fields.find((x) => x.groupId === g.groupId);
              const on = g.groupId in place;
              const locked = layout.data?.nodes.some((n) => n.companyId === c.companyId && n.groupId === g.groupId && n.locked);
              return (
                <div key={g.groupId} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                  <label className="flex items-center gap-2 flex-1 text-sm">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        const n = { ...place };
                        if (on) delete n[g.groupId];
                        else n[g.groupId] = '';
                        setPlace(n);
                      }}
                      className="accent-accent w-4 h-4"
                    />
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} />
                    {g.nameJa}
                    {locked && <Badge tone="accent">固定</Badge>}
                  </label>
                  {on && f && (
                    <select value={place[g.groupId]} onChange={(e) => setPlace({ ...place, [g.groupId]: e.target.value })} className={`${inputCls} !w-52`}>
                      <option value="">小分類を選ぶ</option>
                      {f.subgroups.map((s) => (
                        <option key={s.subgroupId} value={s.subgroupId}>{s.nameJa}</option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <Card title="取得値の手動修正">
          <p className="text-xs text-muted mb-3 leading-relaxed">
            取得元の値が誤っているときに使います。修正は別のファイル（data/master/overrides.json）に残り、3か月ごとに取得し直しても消えません。空欄にすると修正を取り消します。
          </p>
          <div className="grid gap-3">
            {OVERRIDABLE.map((o) => {
              const cur = getPath(pub, o.path);
              const v = ov[o.path] ?? { value: '', reasonJa: '' };
              return (
                <div key={o.path} className="rounded-lg border border-line p-3">
                  <div className="flex items-baseline justify-between gap-2 mb-1.5">
                    <b className="text-sm">{o.label}</b>
                    <span className="text-[11px] text-faint truncate">取得値：{cur == null || cur === '' ? '未取得' : String(cur)}</span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input value={v.value} onChange={(e) => setOv({ ...ov, [o.path]: { ...v, value: e.target.value } })} placeholder="修正後の値" className={inputCls} />
                    <input value={v.reasonJa} onChange={(e) => setOv({ ...ov, [o.path]: { ...v, reasonJa: e.target.value } })} placeholder="理由・根拠（例：2026年度の有報）" className={inputCls} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

function nextId(m: MasterFile): string {
  const n = Math.max(0, ...m.companies.map((c) => Number(c.companyId.replace(/\D/g, '')) || 0)) + 1;
  return `c-${String(n).padStart(6, '0')}`;
}
