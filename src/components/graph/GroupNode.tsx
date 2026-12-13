import { memo } from 'react';
import { Link } from 'react-router-dom';
import type { Node, NodeProps } from '@xyflow/react';
import type { IndustryGroup } from '../../types/data';
import { tint, tone } from '../../utils/relations';

export type GroupNodeData = { group: IndustryGroup; count: number; href?: string; showDescription?: boolean };
export type GroupFlowNode = Node<GroupNodeData, 'industryGroup'>;

// 事業分野の枠。色付きの見出しと、薄い同系色の背景。
// href があれば（業界の全体地図のとき）、見出しから分野ページへ移れる。
function GroupNodeImpl({ data }: NodeProps<GroupFlowNode>) {
  const { group, count, href } = data;
  // showDescription は分野ページのとき（小分類の説明を見出しの下に出す）
  const title = (
    <>
      <span className="w-[5px] h-7 rounded-full" style={{ background: `linear-gradient(${group.color}, ${tint(group.color, 0.35, '#ffffff')})` }} />
      <span className="font-bold text-[22px] whitespace-nowrap" style={{ color: tone(group.color) }}>
        {group.nameJa}
      </span>
      <span className="text-[14px] text-muted truncate min-w-0">{group.nameEn}</span>
    </>
  );
  return (
    <div
      className="w-full h-full rounded-[20px]"
      style={{ background: tint(group.color, 0.07), border: `1.5px solid ${tint(group.color, 0.45, 'var(--c-line)')}`, boxShadow: 'var(--c-shadow)' }}
    >
      <div className="flex items-center gap-2.5 px-4 pt-3 min-w-0 overflow-hidden">
        {href ? (
          <Link to={href} className="nodrag nopan pointer-events-auto flex items-center gap-2.5 rounded-lg -mx-1 px-1 hover:bg-surface/70" title={`${group.nameJa}の分野ページを開く`}>
            {title}
          </Link>
        ) : (
          title
        )}
        {href && (
          <Link
            to={href}
            className="nodrag nopan pointer-events-auto text-[13px] font-semibold px-2.5 py-0.5 rounded-full bg-surface-solid border hover:shadow-sm"
            style={{ color: tone(group.color), borderColor: tint(group.color, 0.5, 'var(--c-line)') }}
          >
            分野ページ ›
          </Link>
        )}
        <span className="ml-auto shrink-0 text-[14px] text-muted">{count}社</span>
      </div>
      {data.showDescription && (
        <p className="px-4 pt-1.5 text-[14px] leading-snug text-ink-2 line-clamp-2">{group.descriptionJa}</p>
      )}
    </div>
  );
}

export const GroupNode = memo(GroupNodeImpl);
