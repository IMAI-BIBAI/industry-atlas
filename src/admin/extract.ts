// 発表文から関係の候補を探す（要件 16.2）。決まった語と企業名の一致だけで判断する（AI は使わない）。
import type { RelationType } from '../types/data';
import type { MasterCompany } from './api';

// 長い語を先に調べる（「資本業務提携」を「業務提携」と数えないため）
const KEYWORDS: { word: string; type: RelationType; both: boolean }[] = [
  { word: '資本業務提携', type: 'capital_alliance', both: true },
  { word: '資本提携', type: 'capital_alliance', both: true },
  { word: '合弁会社', type: 'joint_venture', both: true },
  { word: '合弁', type: 'joint_venture', both: true },
  { word: 'joint venture', type: 'joint_venture', both: true },
  { word: '共同開発', type: 'co_development', both: true },
  { word: 'co-develop', type: 'co_development', both: true },
  { word: '業務提携', type: 'alliance', both: true },
  { word: 'strategic partnership', type: 'alliance', both: true },
  { word: 'partnership', type: 'alliance', both: true },
  { word: '子会社化', type: 'ma', both: false },
  { word: '買収', type: 'ma', both: false },
  { word: '合併', type: 'ma', both: false },
  { word: 'acquisition', type: 'ma', both: false },
  { word: 'acquire', type: 'ma', both: false },
  { word: 'merger', type: 'ma', both: false },
  { word: '出資', type: 'investment', both: false },
  { word: 'investment in', type: 'investment', both: false },
  { word: '供給契約', type: 'trade', both: false },
  { word: 'supply agreement', type: 'trade', both: false },
];

export interface Extracted {
  keywords: { word: string; type: RelationType }[];
  companies: MasterCompany[];
  percents: string[];
  // 候補：本文に出てきた順に「先に出た企業 → 後に出た企業」。向きは本文で確かめて直す
  pairs: { from: MasterCompany; to: MasterCompany; type: RelationType; direction: 'from_to' | 'both'; word: string }[];
}

export function extractRelations(text: string, companies: MasterCompany[]): Extracted {
  const lower = text.toLowerCase();
  let rest = lower;
  const keywords: Extracted['keywords'] = [];
  for (const k of KEYWORDS) {
    if (rest.includes(k.word)) {
      keywords.push({ word: k.word, type: k.type });
      rest = rest.split(k.word).join(' '); // 短い語で二重に数えない
    }
  }
  // 企業名（日本語名・英語名・別名）。短すぎる名前は誤一致が多いので3文字以上（日本語は2文字以上）
  const found: { c: MasterCompany; at: number }[] = [];
  for (const c of companies) {
    const names = [c.nameJa, c.nameEn, ...c.aliases].filter((n) => n && (/[^\x00-\x7f]/.test(n) ? n.length >= 2 : n.length >= 3));
    let at = -1;
    for (const n of names) {
      const i = /[^\x00-\x7f]/.test(n) ? text.indexOf(n) : wordIndex(lower, n.toLowerCase());
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    if (at >= 0) found.push({ c, at });
  }
  found.sort((a, b) => a.at - b.at);
  const percents = [...new Set([...text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*[%％]/g)].map((m) => `${m[1]}%`))].slice(0, 6);

  const pairs: Extracted['pairs'] = [];
  const top = found.slice(0, 4); // 組み合わせが増えすぎないよう、先に出た4社まで
  for (const k of keywords.slice(0, 2)) {
    const both = KEYWORDS.find((x) => x.word === k.word)!.both;
    for (let i = 0; i < top.length; i++)
      for (let j = i + 1; j < top.length; j++)
        pairs.push({ from: top[i].c, to: top[j].c, type: k.type, direction: both ? 'both' : 'from_to', word: k.word });
  }
  return { keywords, companies: found.map((f) => f.c), percents, pairs };
}

function wordIndex(hay: string, needle: string): number {
  const re = new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
  const m = re.exec(hay);
  return m ? m.index + m[1].length : -1;
}
