// 関係性の一覧（地図以外でも関係を確かめられるように。要件 29.4）。
// 向き・出資比率とその定義・時期（発表のみ／現在／過去）・出典を必ず出す。
import type { Company, Relationship } from '../../types/data';
import { BASIS_JA, RELATION_STYLES, relationState, STATE_JA } from '../../utils/relations';
import { LineSample } from '../graph/Legend';

// 出典の表示名。Wikidata はどの記述か（親組織・所有者など）まで出す
const WD_PROP_JA: Record<string, string> = { P749: '親組織', P355: '子会社', P127: '所有者', P1830: '所有物', P2652: '提携先' };
const host = (u: string) => {
  try {
    const url = new URL(u);
    const h = url.hostname.replace(/^www\./, '');
    if (h === 'wikidata.org') {
      const prop = WD_PROP_JA[url.hash.slice(1)];
      return `Wikidata ${url.pathname.split('/').pop()}${prop ? `「${prop}」` : ''}`;
    }
    if (h === 'search.gleif.org') return 'GLEIF';
    return h;
  } catch {
    return u;
  }
};

export function RelationList({
  relationships,
  self,
  companyById,
  onSelect,
}: {
  relationships: Relationship[];
  self?: string; // 企業パネルでは、その企業から見た向きで書く
  companyById: Map<string, Company>;
  onSelect: (companyId: string) => void;
}) {
  const party = (id: string, ext: Relationship['fromExternal']) => {
    const c = companyById.get(id);
    if (c) {
      if (id === self) return <b>{c.nameJa}</b>;
      return (
        <button type="button" onClick={() => onSelect(id)} className="font-bold text-accent hover:underline">
          {c.nameJa}
        </button>
      );
    }
    return (
      <span>
        <b>{ext?.nameJa ?? id}</b>
        <span className="text-[10px] text-faint">（地図外）</span>
      </span>
    );
  };
  // 現在 → 発表のみ → 過去 の順
  const order = { current: 0, announced: 1, past: 2 } as const;
  const rows = [...relationships].sort((a, b) => order[relationState(a)] - order[relationState(b)]);
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const st = relationState(r);
        return (
          <li key={r.relationshipId} className={`text-xs leading-relaxed ${st === 'past' ? 'opacity-70' : ''}`}>
            <div className="flex items-center gap-1.5 flex-wrap">
              <LineSample type={r.type} />
              <span className="font-semibold text-ink-2">{RELATION_STYLES[r.type].labelJa}</span>
              {st !== 'current' && (
                <span className={`px-1.5 rounded text-[10px] font-semibold ${st === 'announced' ? 'bg-warn-bg text-warn border border-warn-line' : 'bg-chip text-muted'}`}>
                  {STATE_JA[st]}
                </span>
              )}
            </div>
            <div className="mt-0.5">
              {party(r.fromCompanyId, r.fromExternal)} <span className="text-faint">{r.direction === 'both' ? '⇔' : '→'}</span> {party(r.toCompanyId, r.toExternal)}
              <span className="text-muted">（{r.labelJa}）</span>
            </div>
            {r.ownershipPercent != null && (
              <div className="text-ink-2">
                出資比率 <b>{r.ownershipPercent}%</b>
                <span className="text-faint">（{r.ownershipBasis ? BASIS_JA[r.ownershipBasis] : BASIS_JA.unknown}）</span>
              </div>
            )}
            {(r.announcedAt || r.validFrom || r.validTo) && (
              <div className="text-faint">
                {r.announcedAt && `発表 ${r.announcedAt}　`}
                {r.validFrom && `${r.validFrom} から`}
                {r.validTo && ` ${r.validTo} まで`}
              </div>
            )}
            <div className="text-faint">
              出典：
              {r.sourceRefs.map((s, i) => (
                <span key={s}>
                  {i > 0 && '、'}
                  <a href={s} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                    {host(s)}
                  </a>
                </span>
              ))}
              {r.verifiedAt && `（${r.verifiedAt} 確認）`}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
