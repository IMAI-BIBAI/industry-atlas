import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { useJson } from '../hooks/useJson';
import type {
  Company,
  Country,
  FxAnnual,
  GleifInfo,
  GleifParent,
  IndustryCategory,
  IndustryDetail,
  IndustryFields,
  IndustryGroup,
  IndustryLayout,
  QuantityValue,
  Relationship,
  RelationType,
} from '../types/data';
import { CompanyNode, type CompanyFlowNode } from '../components/graph/CompanyNode';
import { GroupNode, type GroupFlowNode } from '../components/graph/GroupNode';
import { LegendBar, LineSample } from '../components/graph/Legend';
import { CARD_W, CARD_H, computeAutoLayout, computeLayout, findOverlaps } from '../components/graph/layout';
import { Flag } from '../components/common/Flag';
import { SampleBanner } from '../components/common/Header';
import { MODE_TYPES, RELATION_STYLES, relationLabel, relationState, tone, withAlpha } from '../utils/relations';
import { RelationList } from '../components/industry/RelationList';
import { SupplyChainView } from '../components/industry/SupplyChainView';
import { useTheme } from '../hooks/useTheme';
import { formatAsOf, formatCount, formatMoney } from '../utils/format';
import { FieldGuide } from '../components/industry/FieldGuide';
import { DataAsOf } from '../components/common/DataAsOf';
import { RevenueTrend } from '../components/finance/RevenueTrend';
import { asOfText, convert, fmtValue, latestOf, rateText, sourceJa } from '../utils/finance';

const nodeTypes = { company: CompanyNode, industryGroup: GroupNode };

interface MapData {
  industry: IndustryDetail;
  layout: IndustryLayout;
  companies: Company[];
  relationships: Relationship[];
  countries: Country[];
  categories: IndustryCategory[];
}

// 地図の見え方（業界全体か、分野ページか）
interface MapViewInfo {
  industryId: string;
  industryNameJa: string;
  field: IndustryGroup | null; // 分野ページのときの分野
  fieldNav: IndustryGroup[] | null; // 分野ページへのタブ。分野データが無い業界は null
  industryDescriptionJa: string;
  fieldsData: IndustryFields | null; // 分野の説明・流れ図
}

// 分野ページ用に、その分野の小分類を「グループ」とした地図データを作る
function buildFieldData(base: MapData, fields: IndustryFields, fieldId: string): MapData | null {
  const field = fields.fields.find((f) => f.groupId === fieldId);
  const parent = base.industry.groups.find((g) => g.groupId === fieldId);
  if (!field || !parent) return null;
  const n = field.subgroups.length;
  // 小分類は2列で折り返す（横長になりすぎず、カードが大きく見えるように）
  const perRow = n === 1 ? 1 : 2;
  // 公開用データに無い企業（管理ツールで追加して、まだ書き出していない企業など）は出さない
  const known = new Set(base.companies.map((c) => c.companyId));
  const subgroups = field.subgroups.map((s) => ({ ...s, companyIds: s.companyIds.filter((id) => known.has(id)) }));
  const ids = new Set(subgroups.flatMap((s) => s.companyIds));
  return {
    ...base,
    industry: {
      ...base.industry,
      titleJa: `${parent.nameJa}`,
      descriptionJa: parent.descriptionJa,
      groups: subgroups.map((s, i) => ({
        groupId: s.subgroupId,
        nameJa: s.nameJa,
        nameEn: s.nameEn,
        color: shade(parent.color, [0, -0.22, 0.2, -0.38][i % 4]),
        descriptionJa: s.descriptionJa,
      })),
    },
    layout: {
      industryId: base.industry.industryId,
      layoutVersion: `field-${fieldId}`,
      groups: subgroups.map((s, i) => ({
        groupId: s.subgroupId,
        col: i % perRow,
        row: Math.floor(i / perRow),
        cols: Math.min(2, Math.max(1, s.companyIds.length)),
      })),
      nodes: subgroups.flatMap((s) =>
        s.companyIds.map((cid, j) => ({ nodeId: `${s.subgroupId}--${cid}`, groupId: s.subgroupId, companyId: cid, order: j, locked: false })),
      ),
    },
    companies: base.companies.filter((c) => ids.has(c.companyId)),
    relationships: base.relationships.filter((r) => ids.has(r.fromCompanyId) && ids.has(r.toCompanyId)),
  };
}

export function IndustryMapPage() {
  const { industryId = '', fieldId } = useParams();
  const industry = useJson<IndustryDetail>(`industries/${industryId}.json`);
  const layout = useJson<IndustryLayout>(`layouts/${industryId}.json`);
  const companies = useJson<Company[]>(`companies/${industryId}.json`);
  const relationships = useJson<Relationship[]>(`relationships/${industryId}.json`);
  const countries = useJson<Country[]>('countries/index.json');
  const categories = useJson<IndustryCategory[]>('industries/index.json');
  const fields = useJson<IndustryFields>(`fields/${industryId}.json`);

  const error = industry.error || layout.error || companies.error || relationships.error || countries.error;
  if (error) {
    return (
      <main className="flex-1 grid place-items-center text-center px-6">
        <div>
          <p className="font-bold mb-2">この業界の地図はまだありません。</p>
          <p className="text-sm text-muted mb-6">第1段階では半導体業界のみ公開しています。</p>
          <Link to="/industries" className="text-accent hover:underline">
            業界一覧へ戻る
          </Link>
        </div>
      </main>
    );
  }
  // 分野データは無くてもよい（その場合は分野ページを出さない）
  const fieldsReady = fields.data || fields.error;
  if (!industry.data || !layout.data || !companies.data || !relationships.data || !countries.data || !fieldsReady) {
    return <main className="flex-1 grid place-items-center text-muted">地図を読み込み中…</main>;
  }
  // 公開用データに無い企業の配置は出さない（管理ツールで追加して、まだ書き出していない企業など）
  const knownIds = new Set(companies.data.map((c) => c.companyId));
  const base: MapData = {
    industry: industry.data,
    layout: { ...layout.data, nodes: layout.data.nodes.filter((n) => knownIds.has(n.companyId)) },
    companies: companies.data,
    relationships: relationships.data,
    countries: countries.data,
    categories: categories.data ?? [],
  };
  let data = base;
  let field: IndustryGroup | null = null;
  if (fieldId) {
    const built = fields.data ? buildFieldData(base, fields.data, fieldId) : null;
    if (!built) {
      return (
        <main className="flex-1 grid place-items-center text-center px-6">
          <div>
            <p className="font-bold mb-4">この分野のページはありません。</p>
            <Link to={`/industry/${industryId}`} className="text-accent hover:underline">
              {industry.data.nameJa}業界の全体地図へ
            </Link>
          </div>
        </main>
      );
    }
    data = built;
    field = industry.data.groups.find((g) => g.groupId === fieldId) ?? null;
  }
  const info: MapViewInfo = {
    industryId,
    industryNameJa: industry.data.nameJa,
    field,
    fieldNav: fields.data ? industry.data.groups.filter((g) => fields.data!.fields.some((f) => f.groupId === g.groupId)) : null,
    industryDescriptionJa: industry.data.descriptionJa,
    fieldsData: fields.data ?? null,
  };
  const key = `${industryId}/${fieldId ?? ''}`;
  return (
    <ReactFlowProvider key={key}>
      <MapView key={key} data={data} info={info} />
    </ReactFlowProvider>
  );
}

// 色を明るく（+）・暗く（−）する。小分類ごとに同系色で塗り分けるため。
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)),
  );
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

// 業界の全体地図と各分野ページを行き来するタブ
function FieldTabs({ info }: { info: MapViewInfo }) {
  if (!info.fieldNav) return null;
  const base = `/industry/${info.industryId}`;
  const tab = (active: boolean) =>
    `shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] whitespace-nowrap border ${
      active ? 'bg-ink text-inverse border-ink font-semibold' : 'bg-surface text-ink-2 border-line hover:border-line-strong'
    }`;
  return (
    <nav className="flex gap-2 overflow-x-auto pt-3 -mb-0.5" aria-label="分野">
      <Link to={base} className={tab(!info.field)}>
        全体（{info.fieldNav.length}分野）
      </Link>
      {info.fieldNav.map((g) => (
        <Link key={g.groupId} to={`${base}/field/${g.groupId}`} className={tab(info.field?.groupId === g.groupId)}>
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} />
          {g.nameJa}
        </Link>
      ))}
    </nav>
  );
}

const REGION_PRESETS: { id: string; label: string; codes: (all: string[], countries: Country[]) => string[] }[] = [
  { id: 'world', label: '世界全体', codes: (all) => all },
  { id: 'jp', label: '日本のみ', codes: () => ['JP'] },
  { id: 'us', label: '米国のみ', codes: () => ['US'] },
  { id: 'cn', label: '中国のみ', codes: () => ['CN'] },
  { id: 'eu', label: '欧州のみ', codes: (all, cs) => all.filter((c) => cs.find((x) => x.code === c)?.region === 'europe') },
  { id: 'asia', label: 'アジアのみ', codes: (all, cs) => all.filter((c) => cs.find((x) => x.code === c)?.region === 'asia') },
  { id: 'jpus', label: '日本と米国', codes: () => ['JP', 'US'] },
];

// 全体表示のときの余白。上は重ねたボタン類、右は解説タブ、下は操作の案内の分をあける。
const FIT_PADDING = { top: '54px', right: '52px', bottom: '44px', left: '16px' } as const;

const MODES = ['業界地図', '資本関係', '業務提携', 'サプライチェーン', '国別', '財務', '市場シェア', 'シンプル'];
const READY_MODES = new Set(['業界地図', '資本関係', '業務提携', 'サプライチェーン']);

function MapView({ data, info }: { data: MapData; info: MapViewInfo }) {
  const { industry, layout, companies, relationships, countries, categories } = data;
  const companyById = useMemo(() => new Map(companies.map((c) => [c.companyId, c])), [companies]);
  const groupById = useMemo(() => new Map(industry.groups.map((g) => [g.groupId, g])), [industry]);
  const countryName = (code: string) => countries.find((c) => c.code === code)?.nameJa ?? code;
  const presentCountries = useMemo(
    () => [...new Set(companies.map((c) => c.headquartersCountry))].sort((a, b) => companies.filter((c) => c.headquartersCountry === b).length - companies.filter((c) => c.headquartersCountry === a).length),
    [companies],
  );
  const presentRelTypes = useMemo(() => [...new Set(relationships.map((r) => r.type))], [relationships]);

  const isWide = typeof window !== 'undefined' && window.innerWidth >= 1024;
  const [leftOpen, setLeftOpen] = useState(isWide);
  const [rightOpen, setRightOpen] = useState(isWide);
  const [hiddenGroups, setHiddenGroups] = useState<Set<string>>(new Set());
  const [selCountries, setSelCountries] = useState<Set<string>>(new Set(presentCountries));
  const [region, setRegion] = useState('world');
  const [listed, setListed] = useState({ listed: true, unlisted: true });
  const [showRelations, setShowRelations] = useState(true);
  const [relTypes, setRelTypes] = useState<Set<RelationType>>(new Set(presentRelTypes));
  const [params, setParams] = useSearchParams();
  // 過去の関係（終わった関係）は、選んだときだけ薄く表示する
  const [showPast, setShowPast] = useState(false);
  // 表示モード（?mode=資本関係 などで開ける）
  const [mode, setMode] = useState(() => {
    const m = params.get('mode') ?? '';
    return READY_MODES.has(m) ? m : '業界地図';
  });
  // ?c=企業ID で、その企業の詳細を開いた状態にする（企業への直接リンク用）
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const id = params.get('c');
    return id && companies.some((c) => c.companyId === id) ? id : null;
  });
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [focusToken, setFocusToken] = useState(params.get('q') ? 1 : 0);
  const [suggestOpen, setSuggestOpen] = useState(false);
  // 配置：saved＝保存された配置（管理者が決めた列・行）／auto＝画面の縦横比に合わせて自動で並べ直す
  // URL の ?arrange=auto で自動配置の状態から開ける
  const [arrange, setArrange] = useState<'saved' | 'auto'>(params.get('arrange') === 'auto' ? 'auto' : 'saved');
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.6);
  const { fitView } = useReactFlow();
  const [theme] = useTheme();
  const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

  // 地図の表示領域の縦横比（自動配置で使う）
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) setAspect(width / height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const matched = useMemo(() => {
    const k = query.trim().toLowerCase();
    if (!k) return new Set<string>();
    return new Set(
      companies
        .filter(
          (c) =>
            c.nameJa.toLowerCase().includes(k) ||
            c.nameEn.toLowerCase().includes(k) ||
            c.aliases.some((a) => a.toLowerCase().includes(k)) ||
            c.listings.some((l) => l.ticker.toLowerCase() === k || l.ticker.toLowerCase().includes(k)),
        )
        .map((c) => c.companyId),
    );
  }, [query, companies]);

  const visibleGroups = useMemo(() => new Set(industry.groups.map((g) => g.groupId).filter((g) => !hiddenGroups.has(g))), [industry, hiddenGroups]);
  // 分野ページでは小分類の枠に説明文を出すため、見出しを高くする
  const headerH = info.field ? 92 : undefined;
  // 縦横比は細かく変わるので、自動配置のときだけ 0.1 刻みで使う（再配置が頻繁に起きないように）
  const autoAspect = arrange === 'auto' ? Math.round(aspect * 10) / 10 : 0;
  const { boxes, cards } = useMemo(
    () => (autoAspect ? computeAutoLayout(layout, visibleGroups, autoAspect, headerH) : computeLayout(layout, visibleGroups, headerH)),
    [layout, visibleGroups, headerH, autoAspect],
  );

  // 要件「カードの大きな重複が発生しない」の確認。開発中だけ、重なりがあればコンソールに出す。
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const o = findOverlaps(boxes, cards);
    if (o.length) console.warn('[配置] 重なりがあります', o);
  }, [boxes, cards]);

  // 分野の表示・非表示や配置の切り替えで地図の形が変わったら、全体が見えるように合わせ直す
  const firstLayout = useRef(true);
  useEffect(() => {
    if (firstLayout.current) {
      firstLayout.current = false;
      return;
    }
    const t = window.setTimeout(() => fitView({ padding: FIT_PADDING, duration: 400 }), 60);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxes]);

  // 検索中は、一致しない企業を少し薄くして、一致した企業を目立たせる
  const searching = query.trim() !== '' && matched.size > 0;
  const isFiltered = (c: Company) =>
    !selCountries.has(c.headquartersCountry) || (c.listingStatus === 'listed' ? !listed.listed : !listed.unlisted);
  const isDimmed = (c: Company) => isFiltered(c) || (searching && !matched.has(c.companyId));

  const nodes = useMemo<Node[]>(() => {
    const groupNodes: GroupFlowNode[] = boxes.map((b) => ({
      id: `g-${b.groupId}`,
      type: 'industryGroup',
      position: { x: b.x, y: b.y },
      style: { width: b.width, height: b.height },
      width: b.width,
      height: b.height,
      data: {
        group: groupById.get(b.groupId)!,
        count: cards.filter((c) => c.groupId === b.groupId).length,
        showDescription: !!info.field,
        // 全体地図では、分野の見出しから分野ページへ移れるようにする
        href: !info.field && info.fieldNav?.some((g) => g.groupId === b.groupId) ? `/industry/${info.industryId}/field/${b.groupId}` : undefined,
      },
      draggable: false,
      selectable: false,
      focusable: false,
    }));
    const cardNodes: CompanyFlowNode[] = cards.map((p) => {
      const company = companyById.get(p.companyId)!;
      return {
        id: p.nodeId,
        type: 'company',
        parentId: `g-${p.groupId}`,
        position: { x: p.x, y: p.y },
        style: { width: CARD_W, height: CARD_H },
        width: CARD_W,
        height: CARD_H,
        draggable: false,
        data: {
          company,
          color: groupById.get(p.groupId)!.color,
          countryName: countryName(company.headquartersCountry),
          dimmed: isDimmed(company),
          highlighted: matched.has(p.companyId),
          active: selectedId === p.companyId,
        },
      };
    });
    return [...groupNodes, ...cardNodes];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxes, cards, companyById, groupById, matched, searching, selectedId, selCountries, listed]);

  const edges = useMemo<Edge[]>(() => {
    if (!showRelations) return [];
    const firstCard = new Map<string, (typeof cards)[number]>();
    for (const c of cards) if (!firstCard.has(c.companyId)) firstCard.set(c.companyId, c);
    return relationships
      .filter((r) => relTypes.has(r.type) && (!MODE_TYPES[mode] || MODE_TYPES[mode]!.includes(r.type)) && (showPast || relationState(r) !== 'past'))
      .flatMap((r) => {
        const a = firstCard.get(r.fromCompanyId);
        const b = firstCard.get(r.toCompanyId);
        if (!a || !b) return [];
        const s = RELATION_STYLES[r.type];
        const dx = b.absX - a.absX;
        const dy = b.absY - a.absY;
        const horizontal = Math.abs(dx) > Math.abs(dy) * 0.8;
        const [sh, th] = horizontal ? (dx > 0 ? ['right', 'left'] : ['left', 'right']) : dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];
        // 企業を選んでいるときは、その企業の関係線だけを目立たせる
        const touchesSelected = selectedId !== null && (r.fromCompanyId === selectedId || r.toCompanyId === selectedId);
        const faded =
          isDimmed(companyById.get(r.fromCompanyId)!) || isDimmed(companyById.get(r.toCompanyId)!) || (selectedId !== null && !touchesSelected);
        const edge: Edge = {
          id: r.relationshipId,
          source: a.nodeId,
          target: b.nodeId,
          sourceHandle: `s-${sh}`,
          targetHandle: `t-${th}`,
          type: 'default',
          zIndex: touchesSelected ? 2 : 1,
          animated: touchesSelected,
          label: relationLabel(r),
          labelStyle: { fontSize: 14, fill: tone(s.color), fontWeight: 700 },
          labelBgStyle: { fill: 'var(--c-surface-solid)', fillOpacity: 0.95, stroke: s.color, strokeWidth: 1 },
          labelBgPadding: [7, 4],
          labelBgBorderRadius: 5,
          style: { stroke: s.color, strokeWidth: s.width * (touchesSelected ? 2.2 : 1.5), strokeDasharray: relationState(r) === 'past' ? '3 5' : s.dash, opacity: faded ? 0.15 : relationState(r) === 'past' ? 0.5 : 1 },          markerEnd: s.arrow ? { type: MarkerType.ArrowClosed, color: s.color, width: 14, height: 14 } : undefined,
        };
        return [edge];
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRelations, relTypes, relationships, cards, selCountries, listed, searching, matched, selectedId, mode, showPast]);

  // 検索した企業へ移動する
  useEffect(() => {
    if (!focusToken) return;
    const ids = cards.filter((c) => matched.has(c.companyId)).map((c) => ({ id: c.nodeId }));
    if (!ids.length) return;
    // 最初の全体表示（fitView）が終わってから移動する
    const t = window.setTimeout(() => fitView({ nodes: ids, duration: 600, padding: 0.6, maxZoom: 1.2 }), 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusToken]);

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  // 検索候補から選んだ企業へ移動し、詳細を開く
  const jumpTo = (companyId: string) => {
    setSelectedId(companyId);
    setRightOpen(true);
    setSuggestOpen(false);
    const ids = cards.filter((c) => c.companyId === companyId).map((c) => ({ id: c.nodeId }));
    if (ids.length) fitView({ nodes: ids, duration: 600, padding: 0.8, maxZoom: 1.2 });
  };
  const suggestions = [...matched].slice(0, 8).map((id) => companyById.get(id)!);
  const groupsOf = (companyId: string) =>
    [...new Set(layout.nodes.filter((n) => n.companyId === companyId).map((n) => groupById.get(n.groupId)?.nameJa))].filter(Boolean).join('・');

  const applyRegion = (id: string) => {
    setRegion(id);
    const p = REGION_PRESETS.find((r) => r.id === id)!;
    setSelCountries(new Set(p.codes(presentCountries, countries)));
  };

  const goFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapRef.current?.requestFullscreen?.();
  };

  const visibleCompanyIds = new Set(cards.filter((c) => !isDimmed(companyById.get(c.companyId)!)).map((c) => c.companyId));
  const selected = selectedId ? companyById.get(selectedId) ?? null : null;

  return (
    <main className="flex-1 min-h-0 flex flex-col">
      <SampleBanner />

      {/* 上部：業界名・操作 */}
      <div className="shrink-0 glass border-b border-line px-4 lg:px-6 py-3 relative z-20">
        <p className="text-xs text-muted mb-1">
          <Link to="/" className="hover:underline">ホーム</Link> / <Link to="/industries" className="hover:underline">業界一覧</Link> /{' '}
          {info.field ? (
            <>
              <Link to={`/industry/${info.industryId}`} className="hover:underline">{info.industryNameJa}</Link> / {info.field.nameJa}
            </>
          ) : (
            info.industryNameJa
          )}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {info.field ? (
            <h1 className="text-xl lg:text-2xl font-bold mr-2 flex items-baseline gap-2">
              <span className="text-base text-muted font-semibold">{info.industryNameJa}業界 ›</span>
              <span style={{ color: tone(info.field.color) }}>{info.field.nameJa}</span>
              <span className="text-sm text-faint font-normal">{info.field.nameEn}</span>
            </h1>
          ) : (
            <h1 className="text-xl lg:text-2xl font-extrabold mr-2 text-grad">{industry.titleJa}</h1>
          )}
          <DataAsOf industryId={info.industryId} size="lg" />
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setParams(query.trim() ? { q: query.trim() } : {}, { replace: true });
                // 1社だけ一致したときは、その企業の詳細まで開く
                if (matched.size === 1) jumpTo([...matched][0]);
                else {
                  setSuggestOpen(false);
                  setFocusToken((t) => t + 1);
                }
              }}
              className="relative"
            >
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSuggestOpen(true);
                }}
                onFocus={() => setSuggestOpen(true)}
                onBlur={() => window.setTimeout(() => setSuggestOpen(false), 150)}
                onKeyDown={(e) => e.key === 'Escape' && setSuggestOpen(false)}
                placeholder="企業名・コードで探す"
                className="w-48 lg:w-56 rounded-lg border border-line-strong pl-3 pr-14 py-2 text-sm outline-none focus:border-accent"
                aria-label="企業を探す"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-faint">
                {query.trim() ? `${matched.size}件` : 'Enter'}
              </span>
              {suggestOpen && query.trim() !== '' && (
                <ul className="absolute z-50 left-0 top-full mt-1 w-72 max-h-80 overflow-y-auto rounded-lg border border-line bg-surface-solid shadow-xl text-sm">
                  {suggestions.length === 0 ? (
                    <li className="px-3 py-2.5 text-faint">この地図に一致する企業はありません</li>
                  ) : (
                    suggestions.map((c) => (
                      <li key={c.companyId}>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => jumpTo(c.companyId)}
                          className="w-full text-left px-3 py-2 hover:bg-accent/10 flex items-center gap-2"
                        >
                          <Flag code={c.headquartersCountry} className="shrink-0" />
                          <span className="min-w-0">
                            <b className="block truncate">{c.nameJa}</b>
                            <span className="block text-[11px] text-muted truncate">
                              {c.listings[0]?.ticker ?? '非上場'}・{groupsOf(c.companyId)}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))
                  )}
                  {matched.size > suggestions.length && (
                    <li className="px-3 py-1.5 text-[11px] text-faint border-t border-line-soft">ほか {matched.size - suggestions.length}件。Enter で全件を表示</li>
                  )}
                </ul>
              )}
            </form>
            <select
              value={region}
              onChange={(e) => applyRegion(e.target.value)}
              className="rounded-lg border border-line-strong bg-surface-solid px-3 py-2 text-sm"
              aria-label="国・地域"
            >
              {REGION_PRESETS.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
              {region === 'custom' && <option value="custom">任意の国</option>}
            </select>
            <select
              className="rounded-lg border border-line-strong bg-surface-solid px-3 py-2 text-sm"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                const n = new URLSearchParams(params);
                if (e.target.value === '業界地図') n.delete('mode');
                else n.set('mode', e.target.value);
                setParams(n, { replace: true });
              }}
              aria-label="表示モード"
            >
              {MODES.map((m) => (
                <option key={m} value={m} disabled={!READY_MODES.has(m)}>
                  {m}
                  {READY_MODES.has(m) ? '' : '（今後対応）'}
                </option>
              ))}
            </select>
            <button type="button" onClick={goFullscreen} className="rounded-lg btn-grad px-4 py-2 text-sm font-semibold">
              全画面表示
            </button>
          </div>
        </div>
        <FieldTabs info={info} />
      </div>

      <div ref={wrapRef} className="flex-1 min-h-0 flex relative bg-transparent">
        {/* 左パネル：絞り込み */}
        {leftOpen && (
          <aside className="absolute lg:static z-20 inset-y-0 left-0 w-[232px] shrink-0 glass border-r border-line overflow-y-auto shadow-xl lg:shadow-none">
            <PanelHead title="絞り込み" onClose={() => setLeftOpen(false)} />
            <div className="px-4 pb-6 space-y-5 text-sm">
              <FilterBlock title={info.field ? '小分類' : '事業分野'}>
                {industry.groups.map((g) => (
                  <Check key={g.groupId} checked={!hiddenGroups.has(g.groupId)} onChange={() => setHiddenGroups(toggle(hiddenGroups, g.groupId))}>
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} />
                    {g.nameJa}
                  </Check>
                ))}
              </FilterBlock>
              <FilterBlock title="国・地域（本社所在国）">
                {presentCountries.map((code) => (
                  <Check
                    key={code}
                    checked={selCountries.has(code)}
                    onChange={() => {
                      setSelCountries(toggle(selCountries, code));
                      setRegion('custom');
                    }}
                  >
                    <Flag code={code} />
                    {countryName(code)}
                    <span className="ml-auto text-xs text-faint">{companies.filter((c) => c.headquartersCountry === code).length}</span>
                  </Check>
                ))}
              </FilterBlock>
              <FilterBlock title="上場・非上場">
                <Check checked={listed.listed} onChange={() => setListed({ ...listed, listed: !listed.listed })}>上場企業</Check>
                <Check checked={listed.unlisted} onChange={() => setListed({ ...listed, unlisted: !listed.unlisted })}>非上場企業</Check>
              </FilterBlock>
              <FilterBlock title="関係性">
                <Check checked={showRelations} onChange={() => setShowRelations(!showRelations)}>
                  <b>関係線を表示</b>
                </Check>
                {presentRelTypes.map((t) => (
                  <Check key={t} checked={relTypes.has(t)} disabled={!showRelations} onChange={() => setRelTypes(toggle(relTypes, t))}>
                    <LineSample type={t} />
                    {RELATION_STYLES[t].labelJa}
                  </Check>
                ))}
                {presentRelTypes.length === 0 && <p className="text-xs text-faint">出典を確認した関係はまだありません。</p>}
                <Check checked={showPast} disabled={!showRelations} onChange={() => setShowPast(!showPast)}>
                  過去の関係も表示
                </Check>
              </FilterBlock>
              <FilterBlock title="企業規模">
                <p className="text-xs text-faint">財務データの取得後に使えます。</p>
              </FilterBlock>
            </div>
          </aside>
        )}

        {/* 中央：業界地図 */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div ref={canvasRef} className="flex-1 min-h-0 relative">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: FIT_PADDING }}
            minZoom={0.2}
            maxZoom={2.5}
            nodesDraggable={false}
            nodesConnectable={false}
            edgesFocusable={false}
            onNodeClick={(_, n) => {
              if (n.type !== 'company') return;
              const id = (n as CompanyFlowNode).data.company.companyId;
              setSelectedId((cur) => (cur === id ? null : id));
              setRightOpen(true);
            }}
            onPaneClick={() => setSelectedId(null)}
            proOptions={{ hideAttribution: false }}
            forceColorMode={theme}
          >
            <Background gap={24} size={1.2} color="var(--c-grid-dot)" />
            <Controls showInteractive={false} position="top-right" />
            <MiniMap
              pannable
              zoomable
              position="bottom-right"
              className="!w-[180px] !h-[120px] !hidden md:!block"
              nodeColor={(n) => (n.type === 'company' ? (n.data as { color: string }).color : 'transparent')}
              nodeStrokeColor={(n) => (n.type === 'industryGroup' ? 'var(--c-line-strong)' : 'transparent')}
              maskColor={theme === 'dark' ? 'rgba(13,11,36,0.6)' : 'rgba(247,246,255,0.65)'}
            />
          </ReactFlow>

          {/* 地図の上に重ねるボタン類 */}
          <div className="absolute top-3 left-3 flex gap-2 z-10">
            {!leftOpen && <OverlayButton onClick={() => setLeftOpen(true)}>☰ 絞り込み</OverlayButton>}
            <span className="px-3 py-1.5 rounded-lg bg-surface/95 border border-line shadow-sm text-xs text-ink-2">
              表示中 <b className="text-ink">{visibleCompanyIds.size}</b> / {companies.length}社
            </span>
            <div className="flex rounded-lg border border-line bg-surface shadow-sm text-xs overflow-hidden" role="group" aria-label="配置">
              {(
                [
                  ['saved', '標準の配置'],
                  ['auto', '自動配置'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setArrange(v)}
                  aria-pressed={arrange === v}
                  title={v === 'auto' ? '画面の形に合わせて分野の枠を並べ直します' : '決められた並び（産業の流れ順）で表示します'}
                  className={`px-2.5 py-1.5 font-semibold ${arrange === v ? 'bg-ink text-inverse' : 'text-ink-2 hover:bg-chip'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {info.fieldsData && info.fieldNav && (
            <FieldGuide
              industryId={info.industryId}
              industryNameJa={info.industryNameJa}
              industryDescriptionJa={info.industryDescriptionJa}
              groups={info.fieldNav}
              flow={info.fieldsData.flow}
              field={info.field}
              guide={info.field ? (info.fieldsData.fields.find((f) => f.groupId === info.field!.groupId) ?? null) : null}
              noteJa={info.fieldsData.guideNoteJa}
            />
          )}
          {!rightOpen && (
            <div className="absolute top-3 right-[200px] z-10 hidden md:block">
              <OverlayButton onClick={() => setRightOpen(true)}>{info.field ? '分野の概要' : '業界概要'} ▸</OverlayButton>
            </div>
          )}
          <div className="absolute bottom-3 left-3 z-10 hidden md:block text-[11px] text-muted bg-surface/85 rounded-full px-3 py-1 border border-line">
            {isTouch ? '2本指で拡大・縮小／1本指で移動。' : 'ホイールで拡大・縮小／ドラッグで移動。'}拡大すると表示項目が増えます。
          </div>
          {mode === 'サプライチェーン' && info.fieldsData && (
            <SupplyChainView
              industry={industry}
              flow={info.fieldsData.flow}
              fields={info.fieldsData.fields}
              layout={layout}
              companies={companies}
              relationships={relationships}
              categories={categories}
              countryName={countryName}
              onSelect={(id) => {
                setSelectedId(id);
                setRightOpen(true);
              }}
            />
          )}
          </div>
          <LegendBar />
        </div>

        {/* 右パネル：業界概要・選択企業 */}
        {rightOpen && (
          <aside className="absolute lg:static z-20 inset-y-0 right-0 w-[300px] shrink-0 glass border-l border-line overflow-y-auto shadow-xl lg:shadow-none">
            <PanelHead title={selected ? '企業の詳細' : info.field ? '分野の概要' : '業界概要'} onClose={() => setRightOpen(false)} />
            {selected ? (
              <CompanyPanel
                company={selected}
                countryName={countryName(selected.headquartersCountry)}
                groups={layout.nodes.filter((n) => n.companyId === selected.companyId).map((n) => groupById.get(n.groupId)!)}
                relationships={relationships.filter((r) => r.fromCompanyId === selected.companyId || r.toCompanyId === selected.companyId)}
                onSelect={(id) => setSelectedId(id)}
                companyById={companyById}
                onBack={() => setSelectedId(null)}
              />
            ) : (
              <IndustryPanel
                industry={industry}
                companies={companies}
                countryName={countryName}
                presentCountries={presentCountries}
                categories={categories}
                info={info}
                relationships={relationships}
                companyById={companyById}
                onSelect={(id) => setSelectedId(id)}
              />
            )}
          </aside>
        )}
      </div>
    </main>
  );
}

function PanelHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="sticky top-0 glass z-10 flex items-center justify-between px-4 py-3 border-b border-line-soft">
      <span className="font-bold">{title}</span>
      <button type="button" onClick={onClose} className="text-faint hover:text-ink text-lg leading-none" aria-label="パネルを閉じる">
        ×
      </button>
    </div>
  );
}

function FilterBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="text-xs font-bold text-muted mb-2">{title}</h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

function Check({ checked, onChange, disabled, children }: { checked: boolean; onChange: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <label className={`flex items-center gap-2 ${disabled ? 'opacity-40' : 'cursor-pointer'}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} className="accent-accent w-4 h-4" />
      {children}
    </label>
  );
}

function OverlayButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="px-3 py-1.5 rounded-lg bg-surface border border-line shadow-sm text-xs font-semibold hover:bg-chip">
      {children}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 border-b border-line-soft text-sm">
      <span className="text-muted shrink-0">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

function Pending({ text = '未取得' }: { text?: string }) {
  return <span className="text-faint">{text}</span>;
}

function IndustryPanel({
  industry,
  companies,
  countryName,
  presentCountries,
  categories,
  info,
  relationships,
  companyById,
  onSelect,
}: {
  industry: IndustryDetail;
  companies: Company[];
  countryName: (c: string) => string;
  presentCountries: string[];
  categories: IndustryCategory[];
  info: MapViewInfo;
  relationships: Relationship[];
  companyById: Map<string, Company>;
  onSelect: (companyId: string) => void;
}) {
  return (
    <div className="px-4 py-4 space-y-6 text-sm">
      <p className="text-ink-2 leading-relaxed">{industry.descriptionJa}</p>
      {info.field && (
        <p className="text-[11px] text-warn bg-warn-bg border border-warn-line rounded-lg px-3 py-2 leading-relaxed">
          小分類と企業の振り分けは表示確認用の見本です。1社が複数の小分類に入ることがあります。
        </p>
      )}
      <section>
        <Field label="世界市場規模"><Pending text="未取得（再配布できる統計なし）" /></Field>
        <Field label="市場成長率"><Pending text="未取得" /></Field>
        <Field label="掲載企業数">{companies.length}社</Field>
        <div className="flex flex-wrap gap-2 mt-2">
          <Link to={`/industry/${info.industryId}/stats`} className="px-3 py-1 rounded-lg text-xs font-semibold btn-grad">
            業界統計を見る
          </Link>
          <Link to={`/world?industry=${info.industryId}`} className="px-3 py-1 rounded-lg text-xs font-semibold border border-line-strong text-ink-2 hover:bg-chip">
            世界比較
          </Link>
        </div>
        <p className="text-[11px] text-faint mt-1.5">業界統計：国別の産業規模（OECD）・市場規模の公式発表へのリンク・市場シェアの扱い</p>
      </section>
      <section>
        <h3 className="text-xs font-bold text-muted mb-2">掲載企業の本社所在国</h3>
        <div className="space-y-1.5">
          {presentCountries.map((code) => {
            const n = companies.filter((c) => c.headquartersCountry === code).length;
            return (
              <div key={code} className="flex items-center gap-2">
                <Flag code={code} />
                <span className="w-16">{countryName(code)}</span>
                <span className="flex-1 h-2 rounded bg-chip overflow-hidden">
                  <span className="block h-full bg-accent/70" style={{ width: `${(n / companies.length) * 100}%` }} />
                </span>
                <span className="w-8 text-right text-xs text-muted">{n}社</span>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-faint mt-2">掲載企業の数です。その国の企業の総数や産業規模ではありません。</p>
      </section>
      <section>
        <h3 className="text-xs font-bold text-muted mb-2">{info.field ? '小分類' : '事業分野（クリックで分野ページへ）'}</h3>
        <ul className="space-y-2">
          {industry.groups.map((g) => (
            <li key={g.groupId} className="flex gap-2">
              <span className="mt-1.5 w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: g.color }} />
              <span>
                {!info.field && info.fieldNav?.some((f) => f.groupId === g.groupId) ? (
                  <Link to={`/industry/${info.industryId}/field/${g.groupId}`} className="font-bold text-accent hover:underline">
                    {g.nameJa} ›
                  </Link>
                ) : (
                  <b>{g.nameJa}</b>
                )}
                <span className="block text-xs text-muted leading-relaxed">{g.descriptionJa}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="text-xs font-bold text-muted mb-2">
          関係性の一覧<span className="font-normal">（出典を確認したもの {relationships.length}件）</span>
        </h3>
        {relationships.length === 0 ? (
          <p className="text-xs text-faint leading-relaxed">
            確認済みの関係はまだありません。同じ業界にいるだけでは取引・競合の関係は作りません。出典（公式の発表・開示）を確認した関係から順に載せます。
          </p>
        ) : (
          <RelationList relationships={relationships} companyById={companyById} onSelect={onSelect} />
        )}
      </section>
      <section>
        <h3 className="text-xs font-bold text-muted mb-2">関連業界</h3>
        <div className="flex flex-wrap gap-1.5">
          {industry.relatedIndustryIds.map((id) => {
            const c = categories.find((x) => x.industryId === id);
            return (
              <span key={id} title="準備中" className="px-2.5 py-1 rounded-full bg-chip text-ink-2 text-xs">
                {c?.nameJa ?? id}（準備中）
              </span>
            );
          })}
        </div>
      </section>
      <section>
        <h3 className="text-xs font-bold text-muted mb-2">情報源</h3>
        <ul className="text-xs text-muted leading-relaxed space-y-1">
          <li>
            ・企業の基本情報・財務の登録値：
            <a href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Wikidata</a>
            （CC0）。{companies.filter((c) => c.wikidata).length}/{companies.length}社に付与
          </li>
          <li>
            ・登記上の法人名・LEI・親会社：
            <a href="https://www.gleif.org/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">GLEIF</a>
            （CC0）。{companies.filter((c) => c.gleif).length}/{companies.length}社に付与
          </li>
          <li>・企業名・上場情報・分野：手入力の見本（出典確認前）</li>
          <li>・決算書の財務（EDINET・SEC）：取得元の登録後に対応</li>
          <li>・国別の産業規模・経済指標：OECD STAN・World Bank（CC BY 4.0）。業界統計・世界比較の画面で表示</li>
          <li>・市場規模・成長率・市場シェア：未取得（再配布できる統計が無いため）</li>
          <li className="pt-1"><DataAsOf variant="text" industryId={info.industryId} /></li>
        </ul>
      </section>
    </div>
  );
}

function CompanyPanel({
  company: c,
  countryName,
  groups,
  relationships,
  companyById,
  onBack,
  onSelect,
}: {
  company: Company;
  countryName: string;
  groups: { groupId: string; nameJa: string; color: string }[];
  relationships: Relationship[];
  companyById: Map<string, Company>;
  onBack: () => void;
  onSelect: (companyId: string) => void;
}) {
  const w = c.wikidata ?? null;
  const fin = {
    revenue: latestOf(c, 'revenue'),
    operatingIncome: latestOf(c, 'operatingIncome'),
    netIncome: latestOf(c, 'netIncome'),
    totalAssets: latestOf(c, 'totalAssets'),
    employees: latestOf(c, 'employees'),
  };
  const finSources = [...new Set(Object.values(fin).flatMap((q) => (q ? [sourceJa(q)] : [])))];
  return (
    <div className="px-4 py-4 space-y-5 text-sm">
      <button type="button" onClick={onBack} className="text-xs text-accent hover:underline">
        ← 業界概要に戻る
      </button>
      <div>
        <div className="flex items-center gap-2">
          <Flag code={c.headquartersCountry} className="!w-6 !h-4" />
          <h2 className="text-lg font-bold">{c.nameJa}</h2>
        </div>
        <p className="text-muted">{c.nameEn}</p>
        {c.aliases.length > 0 && <p className="text-xs text-faint mt-0.5">別名：{c.aliases.join('、')}</p>}
        <div className="flex flex-wrap gap-1.5 mt-2">
          {groups.map((g) => (
            <span key={g.groupId} className="px-2 py-0.5 rounded text-xs font-semibold" style={{ background: withAlpha(g.color, 0.14), color: tone(g.color) }}>
              {g.nameJa}
            </span>
          ))}
        </div>
      </div>

      <section>
        <h3 className="text-xs font-bold text-muted mb-1">基本情報</h3>
        <Field label="本社所在国">{countryName}</Field>
        <Field label="上場・非上場">{c.listingStatus === 'listed' ? '上場' : '非上場'}</Field>
        {c.listings.map((l, i) => (
          <Field key={i} label={i === 0 ? '証券コード等' : ''}>
            <span className="font-mono font-semibold">{l.ticker}</span>
            <span className="text-xs text-muted">（{l.market}）</span>
          </Field>
        ))}
        <Field label="本社所在地">{w?.headquartersCity ?? <Pending />}</Field>
        <Field label="設立年">{w?.foundedYear ? `${w.foundedYear}年` : <Pending />}</Field>
        <Field label="公式サイト">
          {w?.website ? (
            <a href={w.website} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline break-all">
              {w.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
            </a>
          ) : (
            <Pending />
          )}
        </Field>
        <Field label="LEI">{c.gleif?.lei ?? w?.lei ? <span className="font-mono text-xs">{c.gleif?.lei ?? w?.lei}</span> : <Pending />}</Field>
        <Field label="ISIN">{w?.isin ? <span className="font-mono text-xs">{w.isin}</span> : <Pending />}</Field>
        {w?.labelJa && w.labelJa !== c.nameJa && (
          <p className="text-[11px] text-faint pt-1">Wikidata 上の日本語名：{w.labelJa}</p>
        )}
      </section>

      <section>
        <h3 className="text-xs font-bold text-muted mb-1">事業</h3>
        <Field label="概要">{w?.descriptionJa ?? <Pending />}</Field>
        <Field label="業種">
          {w?.industriesJa.length ? w.industriesJa.join('、') : <Pending />}
        </Field>
        <Field label="主な製品">
          {w?.productsJa.length ? w.productsJa.join('、') : <Pending />}
        </Field>
        <div className="flex flex-wrap gap-1.5 py-1.5">
          {c.keywordsJa.map((k) => (
            <span key={k} className="px-2 py-0.5 rounded bg-chip text-xs">{k}</span>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-xs font-bold text-muted mb-1">財務・規模（{finSources.length ? finSources.join('・') : '未取得'}）</h3>
        <MoneyField label="売上高" q={fin.revenue} />
        <MoneyField label="営業利益" q={fin.operatingIncome} />
        <MoneyField label="純利益" q={fin.netIncome} />
        <MoneyField label="総資産" q={fin.totalAssets} />
        <Field label="従業員数">
          {fin.employees ? (
            <>
              {formatCount(fin.employees)}
              <span className="text-xs text-faint">（{asOfText(fin.employees)}）</span>
            </>
          ) : (
            <Pending />
          )}
        </Field>
        <Field label="市場シェア"><Pending /></Field>
        <p className="text-[11px] text-faint leading-relaxed pt-1.5">
          {c.edinet
            ? `有価証券報告書（${c.edinet.submitted} 提出、${c.edinet.basis === 'consolidated' ? '連結' : '単体'}・${c.edinet.accountingStandard ?? '会計基準不明'}）の値です。「○年○月期」は決算期です。`
            : 'Wikidata に登録された値で、決算書から直接取得した値ではありません。年はWikidataの「時点」です。'}
          金額は、その年の平均レート（FRB）で円に換算しています（円の値はそのまま）。
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link to={`/compare?ids=${c.companyId}`} className="px-3 py-1 rounded-lg text-xs font-semibold btn-grad">
            企業比較に追加
          </Link>
          <Link to="/ranking" className="px-3 py-1 rounded-lg text-xs font-semibold border border-line-strong text-ink-2 hover:bg-chip">
            ランキングを見る
          </Link>
        </div>
      </section>

      <RevenueTrend c={c} />

      <GleifSection g={c.gleif ?? null} />

      <section>
        <h3 className="text-xs font-bold text-muted mb-1">関係性（出典を確認したもの）</h3>
        {relationships.length === 0 ? (
          <p className="text-xs text-faint py-1.5">確認済みの関係はまだありません。</p>
        ) : (
          <RelationList relationships={relationships} self={c.companyId} companyById={companyById} onSelect={onSelect} />
        )}
      </section>

      <section className="text-xs text-ink-2 bg-surface-2 border border-line rounded-lg p-3 leading-relaxed space-y-1.5">
        <b className="text-ink">出典</b>
        {c.edinet && (
          <p>
            売上高・営業利益・純利益・総資産・従業員数：
            <a href={c.edinet.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              EDINET {c.edinet.docTypeJa}（書類管理番号 {c.edinet.docID}）
            </a>
            （金融庁、公共データ利用規約 PDL1.0、{c.edinet.retrievedAt} 取得）
          </p>
        )}
        {w ? (
          <p>
            本社所在地・設立年・公式サイト・LEI・ISIN・概要・業種・製品・財務・従業員数：
            <a href={w.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              Wikidata {w.qid}
            </a>
            （CC0、{w.retrievedAt} 取得）
          </p>
        ) : (
          <p>Wikidata との対応が確認できていないため、Wikidata の項目は表示していません。</p>
        )}
        {c.gleif && (
          <p>
            登記上の法人名・LEI・親会社：
            <a href={c.gleif.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              GLEIF
            </a>
            （CC0、{c.gleif.retrievedAt} 取得）
          </p>
        )}
        {c.manualOverrides && c.manualOverrides.length > 0 && (
          <p className="text-accent">
            管理者が修正した項目：{c.manualOverrides.map((p) => OVERRIDE_LABEL_JA[p] ?? p).join('、')}
          </p>
        )}
        <p className="text-warn">企業名・上場情報・分野・キーワード：手入力の見本（出典確認前）</p>
      </section>
    </div>
  );
}

// 金額は円に換算して表示する（円が基準）。元の通貨の値と換算レートを下に添える。
function MoneyField({ label, q }: { label: string; q: QuantityValue | null | undefined }) {
  const { data: fx } = useJson<FxAnnual>('fx/annual.json');
  if (!q) return <Field label={label}><Pending /></Field>;
  const cv = convert(q, 'JPY', fx);
  return (
    <Field label={label}>
      <span className="text-right">
        {cv ? fmtValue(cv.value, 'JPY') : formatMoney(q)}
        <span className="text-xs text-faint">（{q.src === 'wikidata' ? formatAsOf(q.asOf) : asOfText(q)}）</span>
        {cv?.rate && (
          <span className="block text-[11px] text-faint leading-snug">
            元の値 {formatMoney(q)}・{rateText(cv.rate)}
          </span>
        )}
        {!cv && fx && <span className="block text-[11px] text-warn leading-snug">換算レートなし（元の通貨で表示）</span>}
      </span>
    </Field>
  );
}

// GLEIF の「親会社を届け出ない理由」の日本語
const PARENT_REASON_JA: Record<string, string> = {
  NO_KNOWN_PERSON: '支配する親会社なし',
  NON_CONSOLIDATING: '連結の親会社なし',
  NATURAL_PERSONS: '個人が支配（法人の親会社なし）',
  NON_PUBLIC: '非公開として届出',
  NO_LEI: '親会社は LEI 未取得',
  BINDING_LEGAL_COMMITMENTS: '法的な理由で非公開',
  LEGAL_OBSTACLES: '法的な理由で非公開',
  DISCLOSURE_DETRIMENTAL: '開示による不利益のため非公開',
  DETRIMENT_NOT_EXCLUDED: '開示による不利益のため非公開',
  CONSENT_NOT_OBTAINED: '同意が得られず非公開',
};

function parentText(p: GleifParent | null): React.ReactNode {
  if (!p || p.status === 'none') return <Pending text="届出なし" />;
  if (p.status === 'parent') return p.name;
  return <span className="text-ink-2">{PARENT_REASON_JA[p.reason ?? ''] ?? p.reason ?? '届出なし'}</span>;
}

// 登記情報（GLEIF）。LEI の届出に基づく法人の情報。
function GleifSection({ g }: { g: GleifInfo | null }) {
  return (
    <section>
      <h3 className="text-xs font-bold text-muted mb-1">登記情報（GLEIF）</h3>
      {g ? (
        <>
          <Field label="登記上の法人名">
            <span className="break-all">{g.legalName}</span>
          </Field>
          <Field label="登記の国">
            {g.legalCountry ?? <Pending />}
            {g.legalCountry && g.hqCountry && g.legalCountry !== g.hqCountry && <span className="text-xs text-faint">（本社 {g.hqCountry}）</span>}
          </Field>
          <Field label="直接の親会社">{parentText(g.directParent)}</Field>
          <Field label="最終の親会社">{parentText(g.ultimateParent)}</Field>
          <Field label="LEI の状態">
            {g.registrationStatus === 'ISSUED' ? '有効' : g.registrationStatus === 'LAPSED' ? '更新切れ' : (g.registrationStatus ?? <Pending />)}
            {g.lastUpdate && <span className="text-xs text-faint">（{g.lastUpdate} 更新）</span>}
          </Field>
          <p className="text-[11px] text-faint leading-relaxed pt-1.5">親会社は会計上の連結親会社として届け出られたものです。</p>
        </>
      ) : (
        <p className="text-xs text-faint py-1.5">LEI（法人識別子）が確認できていないため、未取得です。</p>
      )}
    </section>
  );
}
// 手動修正された項目の表示名
const OVERRIDE_LABEL_JA: Record<string, string> = {
  'wikidata.headquartersCity': '本社所在地',
  'wikidata.foundedYear': '設立年',
  'wikidata.website': '公式サイト',
  'wikidata.descriptionJa': '概要',
  'gleif.legalName': '登記上の法人名',
};
