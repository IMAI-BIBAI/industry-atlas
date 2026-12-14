// 公開用 JSON の型。第1段階はサンプルデータなので、要件書 20章の項目のうち画面に使うものだけを持つ。

export type DataStatus =
  | 'verified'
  | 'not_acquired'
  | 'not_disclosed'
  | 'not_applicable'
  | 'pending'
  | 'stale'
  | 'restricted'
  | 'sample';

export interface Manifest {
  schemaVersion: string;
  dataVersion: string;
  generatedAt: string;
  // 画面に出す「○年○月時点」（YYYY-MM）。データは約3か月ごとにまとめて取得する。
  dataAsOf: string;
  updateIntervalJa: string;
  nextUpdatePlanned?: string | null; // 次回更新の目安（YYYY-MM）
  dataStatus: DataStatus;
  noticeJa: string;
  industries: { industryId: string; updatedAt: string; dataStatus: DataStatus }[];
  generatedBy?: 'schedule' | 'trial' | 'manual' | 'rollback'; // 第8段階：何による書き出しか
}

// 第8段階：更新履歴（public/data/updates/history.json）。build.py が書き出しのたびに足す
export interface UpdateHistory {
  lastCheckedAt?: string;
  items: {
    date: string;
    dataVersion: string;
    triggerJa: string;
    changesJa: string[];
    sourceNotes: { source: string; nameJa: string; noteJa: string }[];
  }[];
}

// 第8段階：毎月の点検（public/data/updates/health.json）
export interface UpdateHealth {
  checkedAt: string;
  dataAsOf?: string;
  publicDataValid: boolean;
  sources: Record<string, boolean>;
}

export interface Country {
  code: string;
  nameJa: string;
  region: 'asia' | 'europe' | 'americas' | 'other';
}

export interface IndustryCategory {
  industryId: string;
  nameJa: string;
  nameEn: string;
  examples: string[];
  status: 'available' | 'planned';
  initialTarget?: boolean;
}

export interface IndustryGroup {
  groupId: string;
  nameJa: string;
  nameEn: string;
  color: string;
  descriptionJa: string;
}

export interface StatValue {
  value: number | null;
  currency?: string | null;
  year: number | null;
  dataStatus: DataStatus;
}

export interface IndustryDetail {
  industryId: string;
  nameJa: string;
  nameEn: string;
  titleJa: string;
  descriptionJa: string;
  relatedIndustryIds: string[];
  marketSize: StatValue;
  growthRate: StatValue;
  groups: IndustryGroup[];
}

export interface Listing {
  ticker: string;
  market: string;
}

export interface Company {
  companyId: string;
  nameJa: string;
  nameEn: string;
  aliases: string[];
  headquartersCountry: string;
  listingStatus: 'listed' | 'unlisted';
  listings: Listing[];
  keywordsJa: string[];
  // Wikidata から取得した項目（scripts/collectors/wikidata）。対応が確認できない企業は null。
  wikidata?: WikidataInfo | null;
  // GLEIF（LEI の登記情報）。LEI が確認できない企業は null。
  gleif?: GleifInfo | null;
  // SEC（米国の開示）の年次財務。米国上場で、取得できた企業のみ。
  sec?: SecInfo | null;
  // EDINET（日本の有価証券報告書）の年次財務。取得できた企業のみ。
  edinet?: EdinetInfo | null;
  // 管理者が手動で修正した項目（例：wikidata.headquartersCity）。取得し直しても残る。
  manualOverrides?: string[];
}

export interface GleifParent {
  status: 'parent' | 'exception' | 'none';
  lei?: string;
  name?: string;
  reason?: string; // 親会社が無い・届け出ない理由（GLEIF のコード）
}

export interface GleifInfo {
  lei: string;
  url: string;
  legalName: string;
  legalCountry: string | null;
  hqCountry: string | null;
  hqCity: string | null;
  entityStatus: string | null;
  registrationStatus: string | null;
  lastUpdate: string | null;
  directParent: GleifParent | null;
  ultimateParent: GleifParent | null;
  retrievedAt: string;
  sourceRef: string;
}

export interface SecPeriodValue {
  periodEnd: string;
  value: number;
  unit: string;
  form: string;
  filed: string;
  accessionNumber: string;
}

export interface SecInfo {
  cik: number;
  url: string;
  entityName: string | null;
  series: Record<'revenue' | 'operatingIncome' | 'netIncome' | 'totalAssets' | 'employees', SecPeriodValue[]>;
  retrievedAt: string;
  sourceRef: string;
}

export interface EdinetPeriodValue {
  periodStart: string | null; // 期間の値（売上高など）の開始日。時点の値（総資産など）は null
  periodEnd: string;
  value: number;
  unit: string; // JPY など。従業員数は pure
  element: string; // XBRL の要素名（会計基準が分かる）
}

export interface EdinetInfo {
  edinetCode: string;
  docID: string; // 書類管理番号
  docTypeJa: string; // 有価証券報告書／訂正有価証券報告書
  url: string;
  filerNameJa: string | null;
  submitted: string; // 提出日
  periodEnd: string; // 書類の対象の期末
  accountingStandard: string | null; // Japan GAAP・IFRS・US GAAP
  basis: 'consolidated' | 'nonConsolidated';
  series: Record<MetricKey, EdinetPeriodValue[]>;
  retrievedAt: string;
  sourceRef: string;
}

export type MetricKey = 'revenue' | 'operatingIncome' | 'netIncome' | 'totalAssets' | 'employees';

// 為替レート（年平均、1米ドルあたりの各通貨）。出典は FRB G.5A。
export interface FxAnnual {
  base: 'USD';
  unitJa: string;
  years: number[];
  rates: Record<string, Record<string, number>>;
  releases: string[];
  retrievedAt: string;
  sourceRef: string;
}

export interface QuantityValue {
  value: number;
  currency?: string | null;
  asOf: string; // Wikidata の「時点」（年だけの値は YYYY-01-01）、または決算書の期末日
  // どこの値か（画面で出典を出すため。finance.ts が付ける）
  src?: 'edinet' | 'sec' | 'wikidata';
}

export interface WikidataInfo {
  qid: string;
  url: string;
  matchMethod: 'ticker' | 'name' | null;
  labelJa: string | null;
  labelEn: string | null;
  descriptionJa: string | null;
  descriptionEn: string | null;
  foundedYear: number | null;
  website: string | null;
  lei: string | null;
  isin: string | null;
  headquartersCity: string | null;
  headquartersCountry: string | null;
  industriesJa: string[];
  productsJa: string[];
  employees: QuantityValue | null;
  financials: {
    revenue: QuantityValue | null;
    operatingIncome: QuantityValue | null;
    netIncome: QuantityValue | null;
    totalAssets: QuantityValue | null;
  };
  // 年ごとの推移（Wikidata に登録がある年だけ。最新値と同じ通貨のもの）
  history?: Partial<Record<MetricKey, QuantityValue[]>>;
  retrievedAt: string;
  sourceRef: string;
}

// 分野ページ（業界 → 分野 → 小分類）
export interface FieldSubgroup {
  subgroupId: string;
  nameJa: string;
  nameEn: string;
  descriptionJa: string;
  companyIds: string[];
}

export interface FieldGuideInfo {
  groupId: string;
  subgroups: FieldSubgroup[];
  explainJa: string; // どんな分野か
  roleJa: string; // 産業の流れの中での役割
  exampleJa: string; // 身近な例
  terms: { term: string; descJa: string }[]; // 用語
}

// 「○○ができるまで」の流れ図。main は左から右への主な流れ（各段に分野ID）、support は製造を支える分野。
export interface IndustryFlow {
  titleJa: string;
  main: string[][];
  mainLabelsJa: string[];
  support: string[];
  supportLabelJa: string;
  supportNoteJa?: string; // 支える分野の補足（例：材料・装置を製造工場へ供給）
  usedByJa?: string[]; // 「使われる先」の例
  endJa: string;
}

export interface IndustryFields {
  industryId: string;
  dataStatus: DataStatus;
  noteJa: string;
  guideNoteJa: string;
  flow: IndustryFlow;
  fields: FieldGuideInfo[];
}

export interface LayoutGroup {
  groupId: string;
  col: number;
  row: number;
  cols: number;
}

export interface LayoutNode {
  nodeId: string;
  groupId: string;
  companyId: string;
  order: number;
  locked: boolean;
}

export interface IndustryLayout {
  industryId: string;
  layoutVersion: string;
  groups: LayoutGroup[];
  nodes: LayoutNode[];
}

export type RelationType =
  | 'parent'
  | 'capital'
  | 'investment'
  | 'alliance'
  | 'capital_alliance'
  | 'joint_venture'
  | 'co_development'
  | 'trade'
  | 'ma'
  | 'competitor';

// ---- 第7段階：国別統計・業界統計 ----
// 年 → 値
export type YearValues = Record<string, number>;

export interface WorldIndicator {
  id: string; // World Bank の指標コード
  labelJa: string;
  shortJa: string;
  unit: 'USD' | '%';
  definitionJa: string;
  originJa?: string | null; // 元データ（World Bank が集計した第三者データ）
  worldShare: boolean; // 世界全体に占める割合を出せる指標
  nameEn: string | null;
  url: string;
  lastUpdated: string | null;
}

export interface WorldCountry {
  iso2: string;
  iso3: string | null;
  numeric: string | null; // ISO 3166-1 の数字コード（世界地図の形と結び付ける）
  nameJa: string;
  nameEn: string | null;
  regionEn: string | null;
  currency: string | null; // 自国通貨（Wikidata）
  inWorldBank: boolean;
}

export interface WorldStats {
  retrievedAt: string;
  sourceRef: string;
  datasetJa: string;
  countryNamesNoteJa: string;
  indicators: WorldIndicator[];
  countries: WorldCountry[];
  values: Record<string, Record<string, YearValues>>; // 指標 → 国（ISO2）→ 年 → 値
  world: Record<string, YearValues>; // 指標 → 世界全体
  fx: Record<string, YearValues>; // 国 → 年 → 1米ドルあたりの自国通貨
}

export type StatKind = 'market_size' | 'production' | 'sales' | 'trade' | 'market_share' | 'other';
export type ShareBasis = 'revenue' | 'production' | 'shipments' | 'unit_sales';

// 管理者が出典で確認して登録した統計（市場規模・生産量・市場シェアなど）
export interface StatEntry {
  statId: string;
  kind: StatKind;
  labelJa: string;
  scope: 'world' | 'country';
  countryCode?: string | null;
  companyId?: string | null; // 市場シェアの対象企業（地図に載っている企業）
  subjectJa?: string | null; // 市場シェアの対象（企業・国など、自由記述）
  shareBasis?: ShareBasis | null;
  period: string; // YYYY または YYYY-MM
  value: number;
  unit: 'currency' | 'percent' | 'count' | 'other';
  currency?: string | null;
  unitLabelJa?: string | null; // 個・台・トンなど
  definitionJa: string;
  methodJa?: string | null; // 集計方法
  sourceId: string;
  sourceUrl: string;
  sourceTitleJa?: string | null;
  publishedAt?: string | null; // 取得元の公表日
  verifiedAt?: string | null;
  noteJa?: string | null;
}

export interface IndustryStats {
  industryId: string;
  isic: string | null;
  isicLabelJa: string | null;
  isicNoteJa: string | null;
  marketSizeStatusJa: string | null;
  referenceLinks: { labelJa: string; url: string; noteJa: string }[];
  stan: {
    retrievedAt: string;
    sourceRef: string;
    datasetJa: string;
    datasetUrl: string;
    isic: string;
    measures: { id: 'P1' | 'B1G' | 'EMP'; labelJa: string; definitionJa: string }[];
    values: Partial<Record<'P1' | 'B1G' | 'EMP', Record<string, YearValues>>>;
    currencyNoteJa: string;
  } | null;
  entries: StatEntry[];
}

export interface SourceSummary {
  sourceId: string;
  provider: string;
  regionJa?: string | null;
  documentUrl: string;
  licenseId: string | null;
  licenseUrl: string | null;
  redistributionStatus: 'allowed' | 'restricted' | 'unknown';
  itemsJa?: string | null;
  checkedAt?: string | null;
  adoption?: 'adopted' | 'candidate' | 'rejected';
  noteJa?: string | null;
}

// 地図に載っていない相手（親会社が投資会社・他業界の企業など）。companyId は "x-" で始まる。
export interface ExternalParty {
  nameJa: string;
  nameEn?: string | null;
  url?: string | null; // Wikidata・GLEIF などの参照先
}

// 出資比率の定義。株式の保有比率と議決権の比率は区別する（要件 9.3）。
export type OwnershipBasis = 'shares' | 'voting' | 'unknown';

export interface Relationship {
  relationshipId: string;
  fromCompanyId: string; // 親会社・出資元・供給元
  toCompanyId: string;
  type: RelationType;
  direction: 'from_to' | 'both';
  ownershipPercent: number | null;
  ownershipBasis: OwnershipBasis | null;
  labelJa: string;
  announcedAt?: string | null; // 発表日（発表だけで、まだ始まっていない関係は validFrom が空）
  validFrom: string | null; // 始まり（買収なら完了日）
  validTo: string | null; // 終わり（過去の関係）
  verificationStatus: DataStatus;
  publicationStatus: DataStatus;
  sourceRefs: string[];
  verifiedAt: string | null;
  fromExternal?: ExternalParty | null;
  toExternal?: ExternalParty | null;
  origin?: 'manual' | 'wikidata' | 'gleif' | 'text'; // どこから見つけたか
  noteJa?: string | null;
}
