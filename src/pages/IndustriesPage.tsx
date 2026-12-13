import { useState } from 'react';
import { useJson } from '../hooks/useJson';
import type { IndustryCategory } from '../types/data';
import { IndustryTile } from './HomePage';

export function IndustriesPage() {
  const { data, error } = useJson<IndustryCategory[]>('industries/index.json');
  const [q, setQ] = useState('');
  const k = q.trim().toLowerCase();
  const list = (data ?? []).filter(
    (i) => !k || i.nameJa.toLowerCase().includes(k) || i.nameEn.toLowerCase().includes(k) || i.examples.some((e) => e.toLowerCase().includes(k)),
  );
  const available = list.filter((i) => i.status === 'available');
  const initial = list.filter((i) => i.status !== 'available' && i.initialTarget);
  const others = list.filter((i) => i.status !== 'available' && !i.initialTarget);

  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-6xl mx-auto px-6 py-8">
        <p className="text-xs text-muted mb-1">ホーム / 業界一覧</p>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <h1 className="text-2xl font-bold">業界一覧</h1>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="業界名・分野で絞り込み"
            className="w-72 rounded-lg border border-line-strong bg-surface-solid px-4 py-2 text-sm outline-none focus:border-accent"
          />
        </div>
        {error && <p className="text-red-600">{error}</p>}
        <Block title="公開中" items={available} />
        <Block title="初期開発の対象（準備中）" items={initial} />
        <Block title="今後追加する業界（準備中）" items={others} />
      </div>
    </main>
  );
}

function Block({ title, items }: { title: string; items: IndustryCategory[] }) {
  if (!items.length) return null;
  return (
    <section className="mb-8">
      <h2 className="text-sm font-bold text-ink-2 mb-3">
        {title}
        <span className="ml-2 text-faint font-normal">{items.length}業界</span>
      </h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {items.map((i) => (
          <IndustryTile key={i.industryId} item={i} />
        ))}
      </div>
    </section>
  );
}
