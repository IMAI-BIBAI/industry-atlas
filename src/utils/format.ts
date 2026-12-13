import type { QuantityValue } from '../types/data';

const CURRENCY_JA: Record<string, string> = {
  USD: 'ドル',
  JPY: '円',
  EUR: 'ユーロ',
  TWD: '台湾ドル',
  KRW: 'ウォン',
  CNY: '人民元',
  GBP: 'ポンド',
  HKD: '香港ドル',
};

// 金額を「2,159億ドル」「334.0兆ウォン」のように表示する。換算はしない（現地通貨のまま）。
export function formatMoney(q: QuantityValue): string {
  const unit = q.currency ? (CURRENCY_JA[q.currency] ?? ` ${q.currency}`) : '';
  const v = q.value;
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(1)}兆${unit}`;
  if (a >= 1e8) return `${sign}${Math.round(a / 1e8).toLocaleString('ja-JP')}億${unit}`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString('ja-JP')}万${unit}`;
  return `${sign}${a.toLocaleString('ja-JP')}${unit}`;
}

export function formatCount(q: QuantityValue): string {
  return `${q.value.toLocaleString('ja-JP')}人`;
}

// Wikidata の時点。年だけの値（YYYY-01-01）は「2025年」、日付まであれば「2026年1月」。
export function formatAsOf(asOf: string): string {
  const [y, m, d] = asOf.split('-');
  if (m === '01' && d === '01') return `${y}年`;
  return `${y}年${Number(m)}月`;
}
