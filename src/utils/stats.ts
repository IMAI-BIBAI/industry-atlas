// 国別統計・業界統計の取り出しと表示（第7段階）。
// 統計の換算は World Bank の公定為替レート（その年の年平均、1米ドルあたりの自国通貨）で行う。
import type { YearValues } from '../types/data';
import { fmtValue } from './finance';

/** いちばん新しい年の値 */
export function latest(yv: YearValues | undefined | null): { year: number; value: number } | null {
  if (!yv) return null;
  const ys = Object.keys(yv).map(Number).sort((a, b) => b - a);
  return ys.length ? { year: ys[0], value: yv[String(ys[0])] } : null;
}

/** 指定した年の値 */
export const at = (yv: YearValues | undefined | null, year: number): number | null => (yv && yv[String(year)] != null ? yv[String(year)] : null);

/**
 * 年平均成長率（CAGR）。to 年と、その n 年前の両方に値があるときだけ（無ければ null。補わない）。
 * 値が 0 以下のときも計算しない。
 */
export function cagr(yv: YearValues | undefined | null, to: number, n = 5): { rate: number; from: number; to: number } | null {
  const a = at(yv, to - n);
  const b = at(yv, to);
  if (a == null || b == null || a <= 0 || b <= 0) return null;
  return { rate: (b / a) ** (1 / n) - 1, from: to - n, to };
}

export type StatCcy = 'JPY' | 'USD';

/** 自国通貨 → 米ドル・円。その年のレートが片方でも無ければ null（推測で埋めない）。 */
export function fromLocal(v: number, iso2: string, year: number, fx: Record<string, YearValues>, to: StatCcy): { value: number; rate: number; jpy: number | null } | null {
  const r = at(fx[iso2], year);
  if (r == null || r <= 0) return null;
  const usd = v / r;
  if (to === 'USD') return { value: usd, rate: r, jpy: null };
  const j = at(fx.JP, year);
  return j == null ? null : { value: usd * j, rate: r, jpy: j };
}

/** 米ドル → 円（または米ドルのまま） */
export function fromUsd(v: number, year: number, fx: Record<string, YearValues>, to: StatCcy): number | null {
  if (to === 'USD') return v;
  const j = at(fx.JP, year);
  return j == null ? null : v * j;
}

/** 統計の値の表示 */
export function fmtStat(v: number, unit: 'USD' | 'JPY' | '%' | 'persons' | 'companies' | string): string {
  if (unit === '%') return `${v.toFixed(v >= 10 ? 1 : 2)}%`;
  if (unit === 'persons') return `${Math.round(v).toLocaleString('ja-JP')}人`;
  if (unit === 'companies') return `${Math.round(v).toLocaleString('ja-JP')}社`;
  if (unit === 'USD' || unit === 'JPY') return fmtValue(v, unit);
  return `${v.toLocaleString('ja-JP')}${unit}`;
}

export const pctText = (r: number) => `${r >= 0 ? '+' : '−'}${Math.abs(r * 100).toFixed(1)}%`;

/**
 * 国どうしを同じ年で比べるための「比較年」：多くの国で値がそろう、いちばん新しい年。
 * 各国の最新年のうち、国の8割以上がそろう最も新しい年を選ぶ。
 */
export function commonYear(byCountry: Record<string, YearValues>): number | null {
  const counts = new Map<number, number>();
  const all = Object.values(byCountry);
  for (const yv of all) for (const y of Object.keys(yv)) counts.set(Number(y), (counts.get(Number(y)) ?? 0) + 1);
  const ys = [...counts.keys()].sort((a, b) => b - a);
  return ys.find((y) => (counts.get(y) ?? 0) >= all.length * 0.8) ?? ys[0] ?? null;
}

export const STAT_KIND_JA: Record<string, string> = {
  market_size: '市場規模',
  production: '生産量・生産額',
  sales: '販売量・販売額',
  trade: '輸出入',
  market_share: '市場シェア',
  other: 'その他',
};

export const SHARE_BASIS_JA: Record<string, string> = {
  revenue: '売上高シェア',
  production: '生産量シェア',
  shipments: '出荷台数シェア',
  unit_sales: '販売台数シェア',
};
