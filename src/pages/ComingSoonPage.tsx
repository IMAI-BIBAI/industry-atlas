import { Link } from 'react-router-dom';

export function ComingSoonPage({ title, stage }: { title: string; stage?: string }) {
  return (
    <main className="flex-1 overflow-auto">
      <div className="max-w-3xl mx-auto px-6 py-16 text-center">
        <h1 className="text-2xl font-bold mb-3">{title}</h1>
        <p className="text-ink-2 mb-8">
          {stage ? `この画面は${stage}で作る予定です。` : 'お探しのページはありません。'}
        </p>
        <Link to="/industry/semiconductor" className="inline-block px-5 py-2.5 rounded-lg btn-grad font-semibold">
          半導体業界地図を見る
        </Link>
      </div>
    </main>
  );
}
