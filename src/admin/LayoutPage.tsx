// 業界管理・地図配置の編集：分野の名前・色・説明・位置、分野内の企業の並び順・固定・分野の移動
import { useEffect, useState } from 'react';
import { Badge, Btn, Card, Field, IndustryPicker, inputCls, useAdminIndustry, useToast } from './ui';
import { saveFile, useFile, type MasterFile } from './api';
import type { IndustryDetail, IndustryLayout, LayoutNode } from '../types/data';
import { Flag } from '../components/common/Flag';


export function LayoutPage() {
  const INDUSTRY = useAdminIndustry();
  const ind = useFile<IndustryDetail>(`industry/${INDUSTRY}`);
  const lay = useFile<IndustryLayout>(`layout/${INDUSTRY}`);
  const master = useFile<MasterFile>('master');
  const toast = useToast();
  const [industry, setIndustry] = useState<IndustryDetail | null>(null);
  const [layout, setLayout] = useState<IndustryLayout | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (ind.data && lay.data) {
      setIndustry(structuredClone(ind.data));
      setLayout(structuredClone(lay.data));
    }
  }, [ind.data, lay.data]);

  if (!industry || !layout) return <Card>読み込み中…</Card>;
  const dirty = JSON.stringify(industry) !== JSON.stringify(ind.data) || JSON.stringify(layout) !== JSON.stringify(lay.data);
  const company = (id: string) => master.data?.companies.find((c) => c.companyId === id);

  const setGroup = (gid: string, patch: Partial<IndustryDetail['groups'][number]>) =>
    setIndustry({ ...industry, groups: industry.groups.map((g) => (g.groupId === gid ? { ...g, ...patch } : g)) });
  const setLg = (gid: string, patch: Partial<IndustryLayout['groups'][number]>) =>
    setLayout({ ...layout, groups: layout.groups.map((g) => (g.groupId === gid ? { ...g, ...patch } : g)) });

  // 分野内の並びを 1,2,3… に振り直す
  const renumber = (nodes: LayoutNode[]) => {
    const out: LayoutNode[] = [];
    for (const g of layout.groups) {
      nodes
        .filter((n) => n.groupId === g.groupId)
        .sort((a, b) => a.order - b.order)
        .forEach((n, i) => out.push({ ...n, order: i + 1 }));
    }
    return out;
  };
  const move = (nodeId: string, dir: -1 | 1) => {
    const n = layout.nodes.find((x) => x.nodeId === nodeId)!;
    const list = layout.nodes.filter((x) => x.groupId === n.groupId).sort((a, b) => a.order - b.order);
    const i = list.findIndex((x) => x.nodeId === nodeId);
    const j = i + dir;
    if (j < 0 || j >= list.length || list[i].locked || list[j].locked) return;
    const swap = new Map([[list[i].nodeId, list[j].order], [list[j].nodeId, list[i].order]]);
    setLayout({ ...layout, nodes: renumber(layout.nodes.map((x) => (swap.has(x.nodeId) ? { ...x, order: swap.get(x.nodeId)! } : x))) });
  };
  const toGroup = (nodeId: string, gid: string) => {
    const n = layout.nodes.find((x) => x.nodeId === nodeId)!;
    if (layout.nodes.some((x) => x.companyId === n.companyId && x.groupId === gid)) return toast('その分野にはすでに置かれています', 'error');
    const order = Math.max(0, ...layout.nodes.filter((x) => x.groupId === gid).map((x) => x.order)) + 1;
    setLayout({ ...layout, nodes: renumber(layout.nodes.map((x) => (x.nodeId === nodeId ? { ...x, groupId: gid, order } : x))) });
  };
  const toggleLock = (nodeId: string) => setLayout({ ...layout, nodes: layout.nodes.map((x) => (x.nodeId === nodeId ? { ...x, locked: !x.locked } : x)) });
  const remove = (nodeId: string) => setLayout({ ...layout, nodes: renumber(layout.nodes.filter((x) => x.nodeId !== nodeId)) });

  const save = async () => {
    setSaving(true);
    try {
      if (JSON.stringify(industry) !== JSON.stringify(ind.data)) await saveFile(`industry/${INDUSTRY}`, industry, '業界・分野の内容を編集');
      if (JSON.stringify(layout) !== JSON.stringify(lay.data)) await saveFile(`layout/${INDUSTRY}`, layout, '地図の配置を編集');
      ind.reload();
      lay.reload();
      toast('保存しました。地図に反映されています（開き直すと見られます）。');
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5">
      <Card
        title={`${industry.nameJa}業界`}
        actions={
          <>
            <IndustryPicker />
            <a href={`#/industry/${INDUSTRY}`} target="_blank" rel="noopener noreferrer" className="px-3.5 py-1.5 rounded-lg text-sm font-semibold border border-line-strong bg-surface-solid hover:bg-chip">
              地図で確認 ↗
            </a>
            <Btn onClick={() => { setIndustry(structuredClone(ind.data!)); setLayout(structuredClone(lay.data!)); }} disabled={!dirty}>
              元に戻す
            </Btn>
            <Btn kind="primary" onClick={save} disabled={!dirty || saving}>
              {saving ? '保存中…' : dirty ? '保存' : '変更なし'}
            </Btn>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="地図の題名"><input value={industry.titleJa} onChange={(e) => setIndustry({ ...industry, titleJa: e.target.value })} className={inputCls} /></Field>
          <Field label="業界の説明"><input value={industry.descriptionJa} onChange={(e) => setIndustry({ ...industry, descriptionJa: e.target.value })} className={inputCls} /></Field>
        </div>
        <p className="text-xs text-muted mt-3 leading-relaxed">
          「固定」にした企業は、並べ替え・分野の移動・外す操作ができなくなります（自動の配置や誤操作で動かないようにするため）。分野の位置は「列・行」で決まり、0 から数えます。
        </p>
      </Card>

      <div className="grid lg:grid-cols-2 gap-5">
        {industry.groups.map((g) => {
          const lg = layout.groups.find((x) => x.groupId === g.groupId);
          const nodes = layout.nodes.filter((n) => n.groupId === g.groupId).sort((a, b) => a.order - b.order);
          return (
            <Card
              key={g.groupId}
              title={
                <span className="flex items-center gap-2">
                  <input type="color" value={g.color} onChange={(e) => setGroup(g.groupId, { color: e.target.value })} className="w-7 h-7 rounded cursor-pointer bg-transparent" title="分野の色" />
                  {g.nameJa} <span className="text-xs text-faint font-mono">{g.groupId}</span>
                </span>
              }
            >
              <div className="grid grid-cols-2 gap-2 mb-2">
                <input value={g.nameJa} onChange={(e) => setGroup(g.groupId, { nameJa: e.target.value })} className={inputCls} placeholder="分野名（日本語）" />
                <input value={g.nameEn} onChange={(e) => setGroup(g.groupId, { nameEn: e.target.value })} className={inputCls} placeholder="分野名（英語）" />
              </div>
              <textarea value={g.descriptionJa} onChange={(e) => setGroup(g.groupId, { descriptionJa: e.target.value })} rows={2} className={`${inputCls} mb-2`} placeholder="分野の説明" />
              {lg && (
                <div className="flex gap-3 text-xs text-muted items-center mb-3">
                  {(['col', 'row', 'cols'] as const).map((k) => (
                    <label key={k} className="flex items-center gap-1">
                      {{ col: '列', row: '行', cols: '枠内の列数' }[k]}
                      <input type="number" min={k === 'cols' ? 1 : 0} max={k === 'cols' ? 4 : 9} value={lg[k]} onChange={(e) => setLg(g.groupId, { [k]: Math.max(k === 'cols' ? 1 : 0, Number(e.target.value)) })} className={`${inputCls} !w-16 !py-1`} />
                    </label>
                  ))}
                </div>
              )}
              <ul className="divide-y divide-line-soft border-y border-line-soft">
                {nodes.map((n, i) => {
                  const c = company(n.companyId);
                  return (
                    <li key={n.nodeId} className="flex items-center gap-2 py-1.5 text-sm">
                      <span className="w-5 text-right text-xs text-faint">{n.order}</span>
                      {c && <Flag code={c.headquartersCountry} />}
                      <span className="flex-1 truncate">
                        {c?.nameJa ?? n.companyId}
                        {c && !c.publish && <Badge tone="danger">非公開</Badge>}
                      </span>
                      <button type="button" disabled={n.locked || i === 0} onClick={() => move(n.nodeId, -1)} className="px-1.5 text-muted hover:text-ink disabled:opacity-25" title="上へ">▲</button>
                      <button type="button" disabled={n.locked || i === nodes.length - 1} onClick={() => move(n.nodeId, 1)} className="px-1.5 text-muted hover:text-ink disabled:opacity-25" title="下へ">▼</button>
                      <select disabled={n.locked} value="" onChange={(e) => e.target.value && toGroup(n.nodeId, e.target.value)} className="text-xs rounded border border-line bg-surface-solid px-1 py-0.5 disabled:opacity-30" title="別の分野へ移す">
                        <option value="">移す…</option>
                        {industry.groups.filter((x) => x.groupId !== g.groupId).map((x) => (
                          <option key={x.groupId} value={x.groupId}>{x.nameJa}</option>
                        ))}
                      </select>
                      <button type="button" onClick={() => toggleLock(n.nodeId)} className={`text-xs px-2 py-0.5 rounded ${n.locked ? 'bg-accent/15 text-accent font-bold' : 'text-faint hover:text-ink'}`} title="配置を固定する">
                        {n.locked ? '固定中' : '固定'}
                      </button>
                      <button type="button" disabled={n.locked} onClick={() => remove(n.nodeId)} className="text-xs text-red-500 px-1 disabled:opacity-25" title="この分野から外す">外す</button>
                    </li>
                  );
                })}
                {nodes.length === 0 && <li className="py-2 text-xs text-faint">企業はありません</li>}
              </ul>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
