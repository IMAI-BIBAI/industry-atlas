import type { IndustryLayout } from '../../types/data';

// 企業カードと分野枠の寸法。配置 JSON（layouts/）の列・行・順番から座標を計算する。
export const CARD_W = 212;
export const CARD_H = 104;
const GAP = 10;
const PAD = 14;
const HEADER = 58;
const GROUP_GAP_X = 40;
const GROUP_GAP_Y = 40;
// 1社だけの枠でも見出しが収まる最小幅
const MIN_GROUP_W = 420;

export interface GroupBox {
  groupId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardPos {
  nodeId: string;
  groupId: string;
  companyId: string;
  // 分野枠の中での位置
  x: number;
  y: number;
  // 地図全体での位置（関係線の向きを決めるのに使う）
  absX: number;
  absY: number;
}

export function computeLayout(layout: IndustryLayout, visibleGroupIds: Set<string>, headerHeight: number = HEADER) {
  const HEADER_H = headerHeight;
  const groups = layout.groups.filter((g) => visibleGroupIds.has(g.groupId));
  const nodesByGroup = new Map<string, typeof layout.nodes>();
  for (const n of layout.nodes) {
    if (!nodesByGroup.has(n.groupId)) nodesByGroup.set(n.groupId, []);
    nodesByGroup.get(n.groupId)!.push(n);
  }

  const size = new Map<string, { w: number; h: number }>();
  for (const g of groups) size.set(g.groupId, groupSize(g.cols, nodesByGroup.get(g.groupId)?.length ?? 0, HEADER_H));

  // 列ごとの幅、行ごとの高さを揃える（非表示の分野は詰める）
  const colIds = [...new Set(groups.map((g) => g.col))].sort((a, b) => a - b);
  const rowIds = [...new Set(groups.map((g) => g.row))].sort((a, b) => a - b);
  const colW = new Map(colIds.map((c) => [c, Math.max(...groups.filter((g) => g.col === c).map((g) => size.get(g.groupId)!.w))]));
  const rowH = new Map(rowIds.map((r) => [r, Math.max(...groups.filter((g) => g.row === r).map((g) => size.get(g.groupId)!.h))]));
  const colX = new Map<number, number>();
  let x = 0;
  for (const c of colIds) {
    colX.set(c, x);
    x += colW.get(c)! + GROUP_GAP_X;
  }
  const rowY = new Map<number, number>();
  let y = 0;
  for (const r of rowIds) {
    rowY.set(r, y);
    y += rowH.get(r)! + GROUP_GAP_Y;
  }

  const boxes: GroupBox[] = [];
  const cards: CardPos[] = [];
  for (const g of groups) {
    const gx = colX.get(g.col)!;
    const gy = rowY.get(g.row)!;
    boxes.push({ groupId: g.groupId, x: gx, y: gy, width: colW.get(g.col)!, height: rowH.get(g.row)! });
    const list = [...(nodesByGroup.get(g.groupId) ?? [])].sort((a, b) => a.order - b.order);
    list.forEach((n, i) => {
      const cx = PAD + (i % g.cols) * (CARD_W + GAP);
      const cy = HEADER_H + Math.floor(i / g.cols) * (CARD_H + GAP);
      cards.push({ nodeId: n.nodeId, groupId: g.groupId, companyId: n.companyId, x: cx, y: cy, absX: gx + cx, absY: gy + cy });
    });
  }
  return { boxes, cards };
}

// 自動配置：保存された列・行は使わず、分野枠を順番に詰めて、画面の縦横比に近い形に並べ直す。
// 各分野の中の企業の並び順（order）と列数（cols）は保存された配置のものを使う。
export function computeAutoLayout(layout: IndustryLayout, visibleGroupIds: Set<string>, targetAspect: number, headerHeight: number = HEADER) {
  const groups = layout.groups
    .filter((g) => visibleGroupIds.has(g.groupId))
    .sort((a, b) => a.row - b.row || a.col - b.col);
  if (groups.length === 0) return { boxes: [] as GroupBox[], cards: [] as CardPos[] };
  const counts = new Map<string, number>();
  for (const n of layout.nodes) counts.set(n.groupId, (counts.get(n.groupId) ?? 0) + 1);
  // 1行あたりの分野数を 1〜全部 で試し、全体の縦横比が画面に一番近いものを選ぶ
  let best: { perRow: number; score: number } = { perRow: 1, score: Infinity };
  for (let perRow = 1; perRow <= groups.length; perRow++) {
    let w = 0;
    let h = 0;
    for (let i = 0; i < groups.length; i += perRow) {
      const row = groups.slice(i, i + perRow);
      const sizes = row.map((g) => groupSize(g.cols, counts.get(g.groupId) ?? 0, headerHeight));
      w = Math.max(w, sizes.reduce((s, x) => s + x.w, 0) + (row.length - 1) * GROUP_GAP_X);
      h += Math.max(...sizes.map((x) => x.h)) + GROUP_GAP_Y;
    }
    const score = Math.abs(Math.log(w / h / targetAspect));
    if (score < best.score) best = { perRow, score };
  }
  // 選んだ並びで、列・行を振り直して通常の計算に渡す
  const relaid: IndustryLayout = {
    ...layout,
    groups: groups.map((g, i) => ({ ...g, col: i % best.perRow, row: Math.floor(i / best.perRow) })),
  };
  return computeLayout(relaid, visibleGroupIds, headerHeight);
}

function groupSize(cols: number, count: number, headerHeight: number) {
  const rows = Math.max(1, Math.ceil(count / cols));
  return {
    w: Math.max(MIN_GROUP_W, cols * CARD_W + (cols - 1) * GAP + PAD * 2),
    h: headerHeight + rows * CARD_H + (rows - 1) * GAP + PAD,
  };
}

// 重なりの確認（分野枠どうし・同じ枠の中のカードどうし）。重なっている組を返す。
export function findOverlaps(boxes: GroupBox[], cards: CardPos[]): string[] {
  const hit = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (hit({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height })) out.push(`${a.groupId} × ${b.groupId}`);
    }
  for (let i = 0; i < cards.length; i++)
    for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i];
      const b = cards[j];
      if (hit({ x: a.absX, y: a.absY, w: CARD_W, h: CARD_H }, { x: b.absX, y: b.absY, w: CARD_W, h: CARD_H })) out.push(`${a.nodeId} × ${b.nodeId}`);
    }
  return out;
}
