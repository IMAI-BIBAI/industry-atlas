// 世界地図による統計表示（段階区分図）。色は青1色の5段階（少ない → 多い）。データの無い国は灰色＋斜線。
// 国の形は world-atlas（Natural Earth 1:110m、パブリックドメイン）。初めて開いたときだけ読み込む。
import { useEffect, useMemo, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { Tip, useWidth } from './ChartParts';

export interface MapValue {
  value: number;
  valueText: string;
  sub?: string;
}

type CountryFeature = Feature<Geometry, { name: string }>;
let shapes: Promise<CountryFeature[]> | null = null;
function loadShapes() {
  shapes ??= Promise.all([import('world-atlas/countries-110m.json'), import('topojson-client')]).then(([topo, tc]) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = (topo as any).default ?? topo;
    const fc = tc.feature(t, t.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;
    return fc.features.filter((f) => f.id !== '010'); // 南極は除く（統計の対象外で、面積が大きく目立つため）
  });
  return shapes;
}

const SEQ = ['var(--viz-seq-1)', 'var(--viz-seq-2)', 'var(--viz-seq-3)', 'var(--viz-seq-4)', 'var(--viz-seq-5)'];

/** 5段階の区切り（値の多さの順に国を5等分する分位点）。同じ値が多いときは段階が減る。 */
function breaksOf(values: number[]): number[] {
  const v = [...values].sort((a, b) => a - b);
  if (v.length < 5) return [...new Set(v)].slice(0, -1);
  const b = [1, 2, 3, 4].map((k) => v[Math.floor((v.length * k) / 5)]);
  return [...new Set(b)];
}

export function WorldMap({
  byNumeric,
  nameOf,
  highlight,
  caption,
  legendFmt,
}: {
  byNumeric: Map<string, MapValue>; // ISO 3166-1 数字コード → 値
  nameOf: (numeric: string, fallback: string) => string;
  highlight: Set<string>; // 太い枠で示す国（地図に企業が載っている国）
  caption: string;
  legendFmt: (v: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(900);
  const [features, setFeatures] = useState<CountryFeature[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    loadShapes().then(setFeatures, (e: Error) => setErr(e.message));
  }, []);

  const height = Math.round(width * 0.5);
  const path = useMemo(() => {
    if (!features) return null;
    const proj = geoNaturalEarth1().fitSize([width, height], { type: 'FeatureCollection', features } as FeatureCollection);
    return geoPath(proj);
  }, [features, width, height]);

  const breaks = useMemo(() => breaksOf([...byNumeric.values()].map((v) => v.value)), [byNumeric]);
  const colorOf = (v: number) => {
    const i = breaks.findIndex((b) => v < b);
    const k = i < 0 ? breaks.length : i;
    // 段階が5未満のときも、いちばん濃い色が「最も多い」になるように右寄せする
    return SEQ[SEQ.length - 1 - (breaks.length - k)];
  };

  if (err) return <p className="text-sm text-muted">地図を読み込めませんでした（{err}）。下の表で値を確認できます。</p>;

  const hv = hover ? byNumeric.get(hover.id) : null;
  const hf = hover ? features?.find((f) => f.id === hover.id) : null;
  const legendSteps = breaks.length + 1;
  const minV = Math.min(...[...byNumeric.values()].map((v) => v.value));
  const maxV = Math.max(...[...byNumeric.values()].map((v) => v.value));

  return (
    <div>
      <div ref={ref} className="relative">
        {!features || !path ? (
          <div style={{ height }} className="grid place-items-center text-sm text-muted">地図を読み込み中…</div>
        ) : (
          <svg width={width} height={height} role="img" aria-label={caption} className="block" onPointerLeave={() => setHover(null)}>
            <defs>
              <pattern id="nodata-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="5" height="5" fill="var(--viz-nodata)" />
                <line x1="0" y1="0" x2="0" y2="5" stroke="var(--viz-nodata-line)" strokeWidth="1.5" />
              </pattern>
            </defs>
            {features.map((f) => {
              const id = String(f.id ?? '');
              const v = byNumeric.get(id);
              return (
                <path
                  key={id || f.properties.name}
                  d={path(f) ?? ''}
                  fill={v ? colorOf(v.value) : 'url(#nodata-hatch)'}
                  stroke="var(--c-surface-solid)"
                  strokeWidth={0.6}
                  onPointerMove={(e) => {
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHover({ id, x: e.clientX - r.left, y: e.clientY - r.top });
                  }}
                  className="hover:brightness-110"
                />
              );
            })}
            {/* 地図に企業が載っている国は、上から枠を描く（色だけに頼らない） */}
            {features
              .filter((f) => highlight.has(String(f.id)))
              .map((f) => (
                <path key={`h${f.id}`} d={path(f) ?? ''} fill="none" stroke="var(--c-ink)" strokeWidth={1.4} pointerEvents="none" />
              ))}
            {hover && hf && <path d={path(hf) ?? ''} fill="none" stroke="var(--c-ink)" strokeWidth={2} pointerEvents="none" />}
          </svg>
        )}
        {hover && hf && (
          <Tip x={hover.x} y={hover.y} width={width}>
            <b className="block text-ink text-[13px]">{hv ? hv.valueText : 'データなし'}</b>
            <span className="text-ink-2">{nameOf(hover.id, hf.properties.name)}</span>
            {hv?.sub && <span className="block text-muted mt-0.5">{hv.sub}</span>}
          </Tip>
        )}
      </div>
      {/* 凡例（段階の区切り） */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3 text-[11px] text-muted" aria-label="地図の凡例">
        <div className="flex items-center gap-2">
          <span>{byNumeric.size ? legendFmt(minV) : ''}</span>
          <span className="flex">
            {SEQ.slice(SEQ.length - legendSteps).map((c, i) => (
              <span key={i} className="w-9 h-3 first:rounded-l last:rounded-r" style={{ background: c, marginLeft: i ? 2 : 0 }} />
            ))}
          </span>
          <span>{byNumeric.size ? legendFmt(maxV) : ''}</span>
          <span className="text-faint">（国を値の順に{legendSteps}等分）</span>
        </div>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="12" aria-hidden="true">
            <rect width="22" height="12" rx="2" fill="url(#nodata-hatch)" stroke="var(--viz-nodata-line)" />
          </svg>
          データなし
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-5 h-3 rounded-sm border-[1.5px] border-ink" />
          この業界地図に企業が載っている国
        </span>
      </div>
    </div>
  );
}
