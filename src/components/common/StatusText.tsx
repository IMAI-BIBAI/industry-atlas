import type { DataStatus } from '../../types/data';

const LABELS: Record<DataStatus, string> = {
  verified: '確認済み',
  not_acquired: '未取得',
  not_disclosed: '未公表',
  not_applicable: '対象外',
  pending: '確認待ち',
  stale: '更新確認中',
  restricted: '利用条件により非掲載',
  sample: 'サンプル',
};

export function statusLabel(s: DataStatus): string {
  return LABELS[s];
}

// 値が無いときの表示。0 や「-」で埋めず、状態をそのまま出す。
export function Missing({ text = '取得後表示' }: { text?: string }) {
  return <span className="text-faint">{text}</span>;
}
