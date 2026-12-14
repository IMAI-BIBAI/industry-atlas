// 財務の値の取り出し・通貨換算・表示。換算は「値の時点の年の年平均レート」（FRB G.5A）で行う。
import type { Company, FxAnnual, MetricKey, QuantityValue } from '../types/data';
import { formatAsOf } from './format';

export const METRICS: { key: MetricKey; labelJa: string; money: boolean }[] = [
  { key: 'revenue', labelJa: '売上高', money: true },
  { key: 'operatingIncome', labelJa: '営業利益', money: true },
  { key: 'netIncome', labelJa: '純利益', money: true },
  { key: 'totalAssets', labelJa: '総資産', money: true },
  { key: 'employees', labelJa: '従業員数', money: false },
];
export const metricOf = (k: MetricKey) => METRICS.find((m) => m.key === k)!;

// 表示する通貨。'ORIG' は換算しない（各社の元の通貨のまま）。
export type DisplayCcy = 'USD' | 'JPY' | 'ORIG';
// 円が基準（2026-12 管理者指示）。最初の選択肢を円にする。
export const DISPLAY_CCY: { key: DisplayCcy; labelJa: string }[] = [
  { key: 'JPY', labelJa: '円' },
  { key: 'USD', labelJa: '米ドル' },
  { key: 'ORIG', labelJa: '元の通貨' },
];

export const CURRENCY_JA: Record<string, string> = {
  USD: 'ドル',
  JPY: '円',
  EUR: 'ユーロ',
  TWD: '台湾ドル',
  KRW: 'ウォン',
  CNY: '人民元',
  GBP: 'ポンド',
  HKD: '香港ドル',
  CHF: 'スイスフラン',
  INR: 'ルピー',
  SGD: 'シンガポールドル',
  CAD: 'カナダドル',
  AUD: '豪ドル',
  SEK: 'スウェーデンクローナ',
  DKK: 'デンマーククローネ',
  NOK: 'ノルウェークローネ',
};
export const ccyJa = (c: string | null | undefined) => (c ? (CURRENCY_JA[c] ?? c) : '');

export const yearOf = (asOf: string) => Number(asOf.slice(0, 4));

// 値の出典。決算書（EDINET・SEC）の値があれば、Wikidata の登録値より先に使う
export type ValueSource = NonNullable<QuantityValue['src']>;
export const SOURCE_JA: Record<ValueSource, string> = {
  edinet: '有価証券報告書（EDINET）',
  sec: '年次報告書（SEC）',
  wikidata: 'Wikidata の登録値',
};
const SOURCE_SHORT: Record<ValueSource, string> = { edinet: '有報', sec: 'SEC', wikidata: '' };

/** 決算書の年次の値（古い順）。EDINET → SEC の順。無ければ空。 */
function filingSeries(c: Company, k: MetricKey): QuantityValue[] {
  const e = c.edinet?.series?.[k];
  if (e && e.length) {
    return [...e]
      .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd))
      .map((r) => ({ value: r.value, currency: k === 'employees' ? null : r.unit, asOf: r.periodEnd, src: 'edinet' as const }));
  }
  const s = c.sec?.series?.[k];
  if (s && s.length) {
    return [...s]
      .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd))
      .map((r) => ({ value: r.value, currency: k === 'employees' ? null : r.unit, asOf: r.periodEnd, src: 'sec' as const }));
  }
  return [];
}

const tagWd = (q: QuantityValue | null | undefined): QuantityValue | null => (q ? { ...q, src: 'wikidata' } : null);

/** 最新の値（地図の企業パネルと同じもの）。決算書の値があればそれを、無ければ Wikidata の登録値。 */
export function latestOf(c: Company, k: MetricKey): QuantityValue | null {
  const f = filingSeries(c, k);
  if (f.length) return f[f.length - 1];
  const w = c.wikidata;
  if (!w) return null;
  return tagWd(k === 'employees' ? w.employees : w.financials[k]);
}

/** 年ごとの推移（古い順）。決算書の値があればそれだけを使う（出典を混ぜない）。 */
export function historyOf(c: Company, k: MetricKey): QuantityValue[] {
  const f = filingSeries(c, k);
  if (f.length) return f;
  const h = c.wikidata?.history?.[k];
  if (h && h.length) return h.map((q) => ({ ...q, src: 'wikidata' as const }));
  const l = latestOf(c, k);
  return l ? [l] : [];
}

/** 値の出典の名前 */
export const sourceJa = (q: QuantityValue | null | undefined) => SOURCE_JA[q?.src ?? 'wikidata'];

/** その年の「1米ドル = ○通貨」。無ければ null。 */
export function usdRate(fx: FxAnnual, ccy: string, year: number): number | null {
  if (ccy === 'USD') return 1;
  return fx.rates[ccy]?.[String(year)] ?? null;
}

export interface Converted {
  value: number;
  ccy: string; // 表示した通貨
  // 換算に使ったレート（換算しなかったときは null）
  rate: { year: number; fromPerUsd: number; toPerUsd: number; from: string; to: string } | null;
}

/** 値を表示通貨にする。レートが無い年は null（推測で埋めない）。従業員数などの通貨なしはそのまま。 */
export function convert(q: QuantityValue, target: DisplayCcy, fx: FxAnnual | null): Converted | null {
  const from = q.currency ?? null;
  if (!from) return { value: q.value, ccy: '', rate: null };
  if (target === 'ORIG' || target === from) return { value: q.value, ccy: from, rate: null };
  if (!fx) return null;
  const y = yearOf(q.asOf);
  const a = usdRate(fx, from, y);
  const b = usdRate(fx, target, y);
  if (a == null || b == null) return null;
  return { value: (q.value / a) * b, ccy: target, rate: { year: y, fromPerUsd: a, toPerUsd: b, from, to: target } };
}

/** 「1ドル = 149.57円（2025年平均）」 */
export function rateText(r: NonNullable<Converted['rate']>): string {
  const show = (ccy: string, perUsd: number) => `${fmtRate(perUsd)}${ccyJa(ccy)}`;
  if (r.from === 'USD') return `1ドル = ${show(r.to, r.toPerUsd)}（${r.year}年平均）`;
  if (r.to === 'USD') return `1ドル = ${show(r.from, r.fromPerUsd)}（${r.year}年平均）`;
  return `1ドル = ${show(r.from, r.fromPerUsd)} = ${show(r.to, r.toPerUsd)}（${r.year}年平均）`;
}
const fmtRate = (v: number) => (v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(4) : v.toFixed(6)).replace(/\.?0+$/, '');

// 金額の大きさに合わせた単位（グラフの軸を1つの単位で揃えるため）
export interface Scale {
  div: number;
  suffix: string;
}
export function scaleFor(maxAbs: number): Scale {
  if (maxAbs >= 1e12) return { div: 1e12, suffix: '兆' };
  if (maxAbs >= 1e8) return { div: 1e8, suffix: '億' };
  if (maxAbs >= 1e4) return { div: 1e4, suffix: '万' };
  return { div: 1, suffix: '' };
}

/** 金額の表示：「2,159億ドル」「334.0兆ウォン」。従業員数は「12,345人」。 */
export function fmtValue(v: number, ccy: string, money = true): string {
  if (!money) return `${Math.round(v).toLocaleString('ja-JP')}人`;
  const unit = ccyJa(ccy);
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(a >= 1e14 ? 0 : 1)}兆${unit}`;
  if (a >= 1e8) return `${sign}${Math.round(a / 1e8).toLocaleString('ja-JP')}億${unit}`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString('ja-JP')}万${unit}`;
  return `${sign}${Math.round(a).toLocaleString('ja-JP')}${unit}`;
}

export const fmtQ = (q: QuantityValue, money = true) => fmtValue(q.value, q.currency ?? '', money);
/** 「2026年3月期（有報）」「2024年12月時点」。決算書の値は決算期、Wikidata の値は時点。 */
export function asOfText(q: QuantityValue): string {
  if (q.src === 'edinet' || q.src === 'sec') {
    const [y, m] = q.asOf.split('-');
    return `${y}年${Number(m)}月期（${SOURCE_SHORT[q.src]}）`;
  }
  return `${formatAsOf(q.asOf)}時点`;
}

/** 比率（営業利益率など）。時点と通貨が同じ値どうしでだけ計算する。 */
export function ratio(a: QuantityValue | null, b: QuantityValue | null): number | null {
  if (!a || !b || b.value === 0) return null;
  if (a.asOf !== b.asOf || (a.currency ?? '') !== (b.currency ?? '')) return null;
  return a.value / b.value;
}

/** 前年比。推移の最後の2件が連続した年のときだけ。 */
export function yoy(h: QuantityValue[]): { rate: number; from: QuantityValue; to: QuantityValue } | null {
  if (h.length < 2) return null;
  const to = h[h.length - 1];
  const from = h[h.length - 2];
  if (yearOf(to.asOf) - yearOf(from.asOf) !== 1 || from.value <= 0) return null;
  return { rate: to.value / from.value - 1, from, to };
}

export const pct = (r: number) => `${r >= 0 ? '+' : '−'}${Math.abs(r * 100).toFixed(1)}%`;

/** 軸の目盛り（きりのよい数） */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (max === min) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v / step) * step);
  return out;
}

export function tickLabel(v: number, s: Scale): string {
  const n = v / s.div;
  const t = Math.abs(n) >= 100 || Number.isInteger(n) ? Math.round(n).toLocaleString('ja-JP') : n.toFixed(1);
  return `${t}${s.suffix}`;
}
