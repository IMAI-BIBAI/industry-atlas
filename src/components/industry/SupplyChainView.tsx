// サプライチェーン表示（要件 第10章）。
// - 工程別の企業グループ・工程間の矢印・主要企業・主要国・工程の説明・関連業界
// - 「産業工程としてのつながり」（一般的な構造）と「確認済みの企業間取引」（出典あり）をはっきり分ける
// - 製造装置などの支援工程は、主工程とは別の分岐として表示する
import type { Company, FieldGuideInfo, IndustryCategory, IndustryDetail, IndustryFlow, IndustryLayout, Relationship } from '../../types/data';
import { Link } from 'react-router-dom';
import { Flag } from '../common/Flag';
import { RelationList } from './RelationList';
import { relationState } from '../../utils/relations';
import { tint, tone } from '../../utils/relations';

const MAX_CHIPS = 8;

export function SupplyChainView({
  industry,
  flow,
  fields,
  layout,
  companies,
  relationships,
  categories,
  countryName,
  onSelect,
}: {
  industry: IndustryDetail;
  flow: IndustryFlow;
  fields: FieldGuideInfo[];
  layout: IndustryLayout;
  companies: Company[];
  relationships: Relationship[];
  categories: IndustryCategory[];
  countryName: (code: string) => string;
  onSelect: (companyId: string) => void;
}) {
  const byId = new Map(companies.map((c) => [c.companyId, c]));
  const group = (id: string) => industry.groups.find((g) => g.groupId === id);
  const members = (groupId: string) =>
    [...new Set(layout.nodes.filter((n) => n.groupId === groupId).sort((a, b) => a.order - b.order).map((n) => n.companyId))]
      .map((id) => byId.get(id))
      .filter((c): c is Company => !!c);
  // 工程（分野）ごとの所属。取引がどの工程の間か示すのに使う
  const fieldsOf = (companyId: string) => [...new Set(layout.nodes.filter((n) => n.companyId === companyId).map((n) => group(n.groupId)?.nameJa))].filter(Boolean).join('・');

  const trades = relationships.filter((r) => r.type === 'trade' && relationState(r) !== 'past');
  const crossIndustry = relationships.filter((r) => r.fromCompanyId.startsWith('x-') || r.toCompanyId.startsWith('x-'));

  const card = (groupId: string) => {
    const g = group(groupId);
    if (!g) return null;
    const f = fields.find((x) => x.groupId === groupId);
    const ms = members(groupId);
    const cc = new Map<string, number>();
    ms.forEach((c) => cc.set(c.headquartersCountry, (cc.get(c.headquartersCountry) ?? 0) + 1));
    const topCountries = [...cc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return (
      <section key={groupId} className="rounded-xl border p-3 min-w-0" style={{ borderColor: tint(g.color, 0.35, 'var(--c-line)'), background: tint(g.color, 0.06, 'var(--c-surface-solid)') }}>
        <h4 className="font-bold text-[13px] flex items-center gap-1.5" style={{ color: tone(g.color) }}>
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} />
          {g.nameJa}
        </h4>
        {f?.roleJa && <p className="text-[11px] text-ink-2 leading-relaxed mt-1">{f.roleJa}</p>}
        <div className="flex flex-wrap gap-1 mt-2">
          {ms.slice(0, MAX_CHIPS).map((c) => (
            <button
              key={c.companyId}
              type="button"
              onClick={() => onSelect(c.companyId)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-solid border border-line text-[11px] hover:border-accent"
            >
              <Flag code={c.headquartersCountry} className="!w-3.5 !h-2.5" />
              {c.nameJa}
            </button>
          ))}
          {ms.length > MAX_CHIPS && <span className="text-[11px] text-faint px-1">ほか{ms.length - MAX_CHIPS}社</span>}
        </div>
        <dl className="mt-2 text-[11px] text-muted space-y-0.5">
          <div className="flex gap-1.5">
            <dt className="shrink-0">主要国</dt>
            <dd className="flex flex-wrap gap-x-2">
              {topCountries.map(([code, n]) => (
                <span key={code} className="inline-flex items-center gap-1">
                  <Flag code={code} className="!w-3.5 !h-2.5" />
                  {countryName(code)} {n}社
                </span>
              ))}
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="shrink-0">市場規模</dt>
            <dd className="text-faint">
              未取得（
              <Link to={`/industry/${industry.industryId}/stats`} className="text-accent hover:underline">
                業界統計
              </Link>
              ）
            </dd>
          </div>
        </dl>
      </section>
    );
  };

  return (
    <div className="absolute inset-0 z-[15] overflow-auto bg-surface-solid">
      <div className="max-w-[1180px] mx-auto px-5 py-5 space-y-5">
        <div>
          <h2 className="text-lg font-bold">{flow.titleJa}（サプライチェーン）</h2>
          <ul className="mt-2 text-xs text-ink-2 space-y-1">
            <li className="flex items-center gap-2">
              <ProcessArrow small />
              <span>
                <b>工程の流れ</b>：業界の一般的なつくりです。<b>個別の企業どうしの取引を示すものではありません。</b>
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block w-7 h-[2px] bg-[#6b7280] relative after:content-[''] after:absolute after:-right-0.5 after:-top-[3px] after:border-l-[6px] after:border-l-[#6b7280] after:border-y-[4px] after:border-y-transparent" />
              <span>
                <b>確認済みの取引</b>：出典（公式の発表・開示）を確認した企業間の取引だけです（{trades.length}件）。
              </span>
            </li>
          </ul>
        </div>

        {/* 主工程（左 → 右） */}
        <div className="grid gap-2 items-stretch" style={{ gridTemplateColumns: flow.main.map(() => 'minmax(0,1fr)').join(' auto ') + ' auto minmax(0,0.8fr)' }}>
          {flow.main.map((stage, i) => [
            <div key={`s${i}`} className="flex flex-col gap-2 min-w-0">
              <p className="text-[11px] font-bold text-muted">
                工程{i + 1}　{flow.mainLabelsJa[i]}
              </p>
              {stage.map(card)}
            </div>,
            <div key={`a${i}`} className="self-center">
              <ProcessArrow />
            </div>,
          ])}
          <div className="flex flex-col gap-2 min-w-0">
            <p className="text-[11px] font-bold text-muted">最終利用</p>
            <section className="rounded-xl border border-line p-3 bg-surface text-[12px] leading-relaxed">
              <p className="text-ink-2">{flow.endJa}</p>
              <p className="text-[11px] font-bold text-muted mt-2">関連業界</p>
              <div className="flex flex-wrap gap-1 mt-1">
                {industry.relatedIndustryIds.map((id) => (
                  <span key={id} className="px-2 py-0.5 rounded-full bg-chip text-[11px] text-ink-2" title="準備中">
                    {categories.find((c) => c.industryId === id)?.nameJa ?? id}
                  </span>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* 支援工程（主工程とは別の分岐） */}
        {flow.support.length > 0 && (
        <div className="rounded-2xl border border-dashed border-line-strong p-3">
          <p className="text-[11px] font-bold text-muted mb-2 flex items-center gap-2">
            <span className="text-base leading-none">↑</span>
            {flow.supportLabelJa}（工程{flow.main.length}「{flow.mainLabelsJa[flow.main.length - 1]}」を支える、主工程とは別の分岐{flow.supportNoteJa ? `。${flow.supportNoteJa}` : ''}）
          </p>
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${flow.support.length}, minmax(0,1fr))` }}>
            {flow.support.map(card)}
          </div>
        </div>
        )}

        <section className="rounded-2xl border border-line p-4 bg-surface">
          <h3 className="font-bold text-sm mb-2">確認済みの企業間取引</h3>
          {trades.length === 0 ? (
            <p className="text-xs text-muted leading-relaxed">
              まだありません。取引先の情報は公式の発表・開示で確認できたものだけを載せます。同じ業界・隣り合う工程にいるだけでは取引として扱いません。
              取引が無くても、上の工程別の構造は表示しています。
            </p>
          ) : (
            <div className="space-y-3">
              {trades.map((r) => (
                <div key={r.relationshipId}>
                  <p className="text-[11px] text-muted mb-0.5">
                    工程：{fieldsOf(r.fromCompanyId) || '地図外'} → {fieldsOf(r.toCompanyId) || '地図外'}
                  </p>
                  <RelationList relationships={[r]} companyById={byId} onSelect={onSelect} />
                </div>
              ))}
            </div>
          )}
        </section>

        {crossIndustry.length > 0 && (
          <section className="rounded-2xl border border-line p-4 bg-surface">
            <h3 className="font-bold text-sm mb-1">業界をまたぐ関係</h3>
            <p className="text-[11px] text-muted mb-2">この業界地図に無い会社（他業界の親会社・出資者など）との、確認済みの関係です。</p>
            <RelationList relationships={crossIndustry} companyById={byId} onSelect={onSelect} />
          </section>
        )}
      </div>
    </div>
  );
}

/** 工程の流れの矢印（破線の山形。企業間取引の実線の矢印と見分けられる形） */
function ProcessArrow({ small }: { small?: boolean }) {
  const w = small ? 28 : 34;
  return (
    <svg width={w} height="16" aria-hidden="true" className="shrink-0">
      <line x1="1" y1="8" x2={w - 8} y2="8" stroke="var(--c-faint)" strokeWidth="2" strokeDasharray="4 3" />
      <path d={`M${w - 10} 2 L${w - 2} 8 L${w - 10} 14`} fill="none" stroke="var(--c-faint)" strokeWidth="2" />
    </svg>
  );
}
