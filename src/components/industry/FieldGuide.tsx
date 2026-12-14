import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { FieldGuideInfo, IndustryFlow, IndustryGroup } from '../../types/data';
import { tone, withAlpha } from '../../utils/relations';

// 「この分野はどういうものか」の解説。
// 普段は地図の右端にタブだけを出し、押したときに右から大きめの画面を引き出す。
// タブは地図の枠（position: relative）の中に置く。右パネルと重ならず、全画面表示でも出るようにするため。
// URL に ?guide=1 があると開いた状態で表示する（流れ図から別の分野へ移ったときも開いたままにするため）。
export function FieldGuide({
  industryId,
  industryNameJa,
  industryDescriptionJa,
  groups,
  flow,
  field,
  guide,
  noteJa,
}: {
  industryId: string;
  industryNameJa: string;
  industryDescriptionJa: string;
  groups: IndustryGroup[];
  flow: IndustryFlow;
  field: IndustryGroup | null;
  guide: FieldGuideInfo | null;
  noteJa: string;
}) {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('guide') === '1');
  const accent = field?.color ?? '#2563eb';
  const tabLabel = field ? `${field.nameJa}とは？` : `${industryNameJa}業界の見方`;

  const close = () => {
    setOpen(false);
    if (params.get('guide')) {
      params.delete('guide');
      setParams(params, { replace: true });
    }
  };

  // Esc キーで閉じる
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      {/* 右端のタブ */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        className={`absolute right-0 top-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-2 py-4 px-2 rounded-l-xl text-white shadow-lg hover:pr-3 transition-all ${
          open ? 'opacity-0 pointer-events-none' : ''
        }`}
        // 業界全体のときはテーマのグラデーション、分野ページのときは分野の色
        style={field ? { background: accent } : { background: 'linear-gradient(180deg, #8b5cf6, #06b6d4)' }}
        title="解説を開く"
      >
        <span className="text-[13px]">◀</span>
        <span className="text-[14px] font-bold tracking-wider [writing-mode:vertical-rl]">{tabLabel}</span>
      </button>

      {/* 背景（押すと閉じる） */}
      <div
        onClick={close}
        className={`fixed inset-0 z-40 bg-slate-900/30 transition-opacity ${open ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        aria-hidden
      />

      {/* 引き出す画面 */}
      <aside
        role="dialog"
        aria-label={tabLabel}
        className={`fixed top-0 right-0 bottom-0 z-50 w-[min(780px,94vw)] bg-surface-solid shadow-2xl flex flex-col transition-transform duration-300 ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <header className="shrink-0 flex items-center gap-3 px-6 py-4 border-b border-line">
          <span className="w-2 h-7 rounded-full" style={{ background: accent }} />
          <h2 className="text-xl font-bold text-grad">{tabLabel}</h2>
          <button type="button" onClick={close} className="ml-auto text-faint hover:text-ink text-2xl leading-none" aria-label="閉じる">
            ×
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {field && guide ? (
            <section className="space-y-4">
              <p className="text-[16px] leading-loose text-ink">{guide.explainJa}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px] leading-relaxed">
                <dt className="font-bold text-muted">役割</dt>
                <dd className="text-ink">{guide.roleJa}</dd>
                <dt className="font-bold text-muted">身近な例</dt>
                <dd className="text-ink">{guide.exampleJa}</dd>
              </dl>
              <div>
                <h3 className="text-sm font-bold text-muted mb-2">用語</h3>
                <dl className="rounded-xl border border-line divide-y divide-line-soft">
                  {guide.terms.map((t) => (
                    <div key={t.term} className="grid grid-cols-[10rem_1fr] gap-3 px-4 py-2.5 text-[14.5px]">
                      <dt className="font-bold" style={{ color: tone(accent) }}>
                        {t.term}
                      </dt>
                      <dd className="text-ink-2 leading-relaxed">{t.descJa}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {guide.subgroups.length > 0 && (
                <div>
                  <h3 className="text-sm font-bold text-muted mb-2">この分野の小分類</h3>
                  <ul className="grid sm:grid-cols-2 gap-2">
                    {guide.subgroups.map((s) => (
                      <li key={s.subgroupId} className="rounded-xl px-4 py-2.5 text-[14px]" style={{ background: withAlpha(accent, 0.06) }}>
                        <b style={{ color: tone(accent) }}>{s.nameJa}</b>
                        <span className="text-faint text-xs ml-2">{s.companyIds.length}社</span>
                        <p className="text-ink-2 leading-relaxed mt-0.5">{s.descriptionJa}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ) : (
            <section className="space-y-2">
              <p className="text-[16px] leading-loose text-ink">{industryDescriptionJa}</p>
              <p className="text-[15px] text-ink-2 leading-relaxed">
                下の図は、半導体が作られるまでの流れと各分野の役割です。分野を押すと、その分野の解説と、さらに細かく分けた地図が見られます。
              </p>
            </section>
          )}

          <FlowDiagram industryId={industryId} groups={groups} flow={flow} activeId={field?.groupId ?? null} />

          <p className="text-xs text-faint">{noteJa}</p>
        </div>
      </aside>
    </>
  );
}

function FlowDiagram({
  industryId,
  groups,
  flow,
  activeId,
}: {
  industryId: string;
  groups: IndustryGroup[];
  flow: IndustryFlow;
  activeId: string | null;
}) {
  const byId = new Map(groups.map((g) => [g.groupId, g]));
  // 工程ごとに「中身・矢印」の2列。工程の数は業界ごとに違う（最後の工程は少し広く）
  const cols = flow.main.map((_, i) => (i === flow.main.length - 1 ? '1.5fr auto' : '1fr auto')).join(' ');
  const box = (id: string) => {
    const g = byId.get(id);
    if (!g) return null;
    const active = activeId === id;
    const faded = activeId !== null && !active;
    return (
      <Link
        key={id}
        // 解説を開いたまま、その分野のページへ移る
        to={`/industry/${industryId}/field/${id}?guide=1`}
        className="block rounded-lg px-2 py-2.5 text-center text-[14px] font-semibold leading-tight transition hover:-translate-y-px"
        style={{
          background: active ? g.color : withAlpha(g.color, faded ? 0.06 : 0.12),
          color: active ? '#fff' : tone(g.color),
          border: `1.5px solid ${active ? g.color : withAlpha(g.color, faded ? 0.3 : 0.55)}`,
          boxShadow: active ? `0 0 0 3px ${withAlpha(g.color, 0.25)}` : undefined,
        }}
        title={`${g.nameJa}のページへ`}
      >
        {g.nameJa}
      </Link>
    );
  };

  return (
    <figure className="rounded-2xl bg-surface-2 border border-line p-4">
      <figcaption className="text-[15px] font-bold text-ink-2 mb-3">{flow.titleJa}</figcaption>
      {/* 主な流れ（左→右） */}
      <div className="grid items-stretch gap-2" style={{ gridTemplateColumns: `${cols} 1fr` }}>
        {flow.main.map((stage, i) => (
          <Stage key={i} label={flow.mainLabelsJa[i]}>
            <div className={stage.length > 1 ? 'grid grid-cols-1 gap-1.5' : 'flex flex-col justify-center h-full'}>{stage.map(box)}</div>
          </Stage>
        ))}
        <div className="flex flex-col">
          <span className="text-[12px] text-faint text-center mb-1.5">使われる先</span>
          <div className="flex-1 grid place-items-center rounded-lg border border-dashed border-line-strong bg-surface text-[13px] text-muted text-center px-2 leading-relaxed">
            {(flow.usedByJa ?? []).map((u, i) => (
              <span key={u}>
                {i > 0 && <br />}
                {u}
              </span>
            ))}
          </div>
        </div>
      </div>
      {/* 主な流れを支える分野（下から最後の工程へ） */}
      {flow.support.length > 0 && (
        <>
          <div className="grid gap-2 mt-1.5" style={{ gridTemplateColumns: `${cols} 1fr` }}>
            <div className="text-center text-faint text-base leading-none" style={{ gridColumnStart: flow.main.length * 2 - 1 }}>▲</div>
          </div>
          <div className="mt-1.5 rounded-xl border border-line bg-surface p-2.5">
            <div className="text-[12px] text-faint mb-1.5">
              {flow.supportLabelJa}
              {flow.supportNoteJa && `（${flow.supportNoteJa}）`}
            </div>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(flow.support.length, 3)}, minmax(0,1fr))` }}>{flow.support.map(box)}</div>
          </div>
        </>
      )}
      <p className="mt-3 text-[13px] text-muted leading-relaxed">{flow.endJa}</p>
    </figure>
  );
}

function Stage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <div className="flex flex-col min-w-0">
        <span className="text-[12px] text-faint text-center mb-1.5">{label}</span>
        <div className="flex-1">{children}</div>
      </div>
      <div className="grid place-items-center text-faint text-base pt-5">▶</div>
    </>
  );
}
