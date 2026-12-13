import type { Relationship, RelationType } from '../types/data';

// 関係の時期（要件 9.3：発表と完了、現在と過去を区別する）
export type RelationState = 'announced' | 'current' | 'past';
export function relationState(r: Relationship, today = new Date().toISOString().slice(0, 10)): RelationState {
  if (r.validTo && r.validTo <= today) return 'past';
  if (r.announcedAt && !r.validFrom) return 'announced';
  return 'current';
}
export const STATE_JA: Record<RelationState, string> = { announced: '発表のみ（未完了）', current: '現在', past: '過去の関係' };

export const BASIS_JA = { shares: '株式の保有比率', voting: '議決権の比率', unknown: '比率の定義は未確認' } as const;

/** 線のラベル：「出資 25%」「製造受託（発表）」など */
export function relationLabel(r: Relationship): string {
  const pct = r.ownershipPercent != null ? ` ${r.ownershipPercent}%` : '';
  const st = relationState(r);
  return `${r.labelJa}${pct}${st === 'announced' ? '（発表）' : st === 'past' ? '（過去）' : ''}`;
}

// 表示モードで絞る関係の種類
export const MODE_TYPES: Record<string, RelationType[] | null> = {
  業界地図: null,
  資本関係: ['parent', 'capital', 'investment', 'capital_alliance', 'ma'],
  業務提携: ['alliance', 'capital_alliance', 'joint_venture', 'co_development'],
};

// 要件書 9.1：色だけで区別しないよう、線種・矢印・ラベルも変える。
export interface RelationStyle {
  labelJa: string;
  color: string;
  dash?: string;
  width: number;
  arrow: boolean;
  double?: boolean;
}

export const RELATION_STYLES: Record<RelationType, RelationStyle> = {
  parent: { labelJa: '親会社・子会社', color: '#2563eb', width: 2, arrow: true },
  capital: { labelJa: '資本関係', color: '#7c3aed', width: 2, arrow: true },
  investment: { labelJa: '出資（比率表示）', color: '#7c3aed', width: 2, arrow: true },
  capital_alliance: { labelJa: '資本業務提携', color: '#7c3aed', width: 2, arrow: false, double: true },
  alliance: { labelJa: '業務提携', color: '#16a34a', dash: '7 5', width: 2, arrow: false },
  joint_venture: { labelJa: '合弁会社', color: '#ea580c', width: 2, arrow: false },
  co_development: { labelJa: '共同開発', color: '#0284c7', dash: '7 5', width: 2, arrow: false },
  trade: { labelJa: '取引関係', color: '#6b7280', width: 1.8, arrow: true },
  ma: { labelJa: 'M&A', color: '#dc2626', width: 2, arrow: true },
  competitor: { labelJa: '競合関係', color: '#9ca3af', dash: '2 4', width: 1.8, arrow: false },
};

export const RELATION_ORDER: RelationType[] = [
  'parent',
  'capital',
  'investment',
  'capital_alliance',
  'alliance',
  'joint_venture',
  'co_development',
  'trade',
  'ma',
  'competitor',
];

export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${a}`;
}

// 分野の色を「文字の色」として使うときの調整。表示モードの文字色（--c-ink）と混ぜるので、
// ノーマルでは少し濃く、ダークでは少し明るくなり、どちらの背景でも読みやすい。
export function tone(hex: string, amount = 0.72): string {
  return `color-mix(in srgb, ${hex} ${Math.round(amount * 100)}%, var(--c-ink))`;
}

// 分野の色を薄く敷くときの背景（表示モードの面の色と混ぜる）
export function tint(hex: string, amount: number, base = 'var(--c-group)'): string {
  return `color-mix(in srgb, ${hex} ${Math.round(amount * 100)}%, ${base})`;
}
