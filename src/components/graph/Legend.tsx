import { RELATION_ORDER, RELATION_STYLES } from '../../utils/relations';

export function LineSample({ type }: { type: keyof typeof RELATION_STYLES }) {
  const s = RELATION_STYLES[type];
  return (
    <svg width="34" height="10" className="shrink-0">
      {s.double ? (
        <>
          <line x1="1" y1="3" x2="30" y2="3" stroke={s.color} strokeWidth="1.6" />
          <line x1="1" y1="7" x2="30" y2="7" stroke={s.color} strokeWidth="1.6" />
        </>
      ) : (
        <line x1="1" y1="5" x2={s.arrow ? 27 : 33} y2="5" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} />
      )}
      {s.arrow && <path d="M26 1 L33 5 L26 9 Z" fill={s.color} />}
    </svg>
  );
}

// 地図の下に置く凡例の帯。色だけでなく線種・矢印で区別できるようにする。
export function LegendBar() {
  return (
    <div className="shrink-0 glass border-t border-line px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
      <span className="font-bold text-ink-2">凡例</span>
      {RELATION_ORDER.map((t) => (
        <span key={t} className="flex items-center gap-1.5 text-ink-2">
          <LineSample type={t} />
          {RELATION_STYLES[t].labelJa}
        </span>
      ))}
      <span className="text-muted lg:ml-auto">矢印は「親会社・出資元・供給元 → 先」。表示するのは出典を確認した関係だけです。</span>
    </div>
  );
}
