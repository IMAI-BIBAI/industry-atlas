import { NavLink, Link } from 'react-router-dom';
import { useTheme } from '../../hooks/useTheme';

const NAV = [
  { to: '/', label: 'ホーム', end: true },
  { to: '/industries', label: '業界一覧' },
  { to: '/world', label: '世界比較' },
  { to: '/compare', label: '企業比較' },
  { to: '/ranking', label: 'ランキング' },
];

export function Header() {
  const [theme, toggleTheme] = useTheme();
  return (
    <header className="h-14 shrink-0 glass border-b border-line relative z-30">
      <div className="h-full px-4 lg:px-6 flex items-center gap-6">
        <Link to="/" className="flex items-center gap-2 shrink-0">
          <span className="grid place-items-center w-7 h-7 rounded-lg btn-grad !shadow-none text-[12px] font-extrabold">IA</span>
          <span className="font-bold tracking-wide text-[17px] text-ink">Industry Atlas</span>
          <span className="hidden sm:inline text-xs text-faint">世界の業界地図</span>
        </Link>
        {/* min-w-0：狭い画面ではページ全体を広げず、この中だけ横にスクロールさせる */}
        <nav className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto text-sm">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `px-3 py-1.5 rounded-lg whitespace-nowrap ${isActive ? 'bg-chip text-ink font-semibold' : 'text-muted hover:text-ink hover:bg-chip'}`
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2 text-sm shrink-0">
          {/* 管理者用ツールへの入口（開発サーバーのときだけ表示。公開サイトには出ない） */}
          {import.meta.env.DEV && (
            <NavLink to="/admin" className="px-3 py-1.5 rounded-lg text-warn border border-warn-line bg-warn-bg hover:brightness-105 font-semibold">
              管理
            </NavLink>
          )}
          <NavLink to="/favorites" className="hidden md:block px-3 py-1.5 rounded-lg text-muted hover:text-ink hover:bg-chip">
            ☆ お気に入り
          </NavLink>
          {/* ダーク／ノーマルの切り替え */}
          <button
            type="button"
            onClick={toggleTheme}
            className="flex rounded-full p-[3px] border border-line bg-surface text-[12px]"
            title="表示モードを切り替える"
            aria-label={theme === 'dark' ? 'ノーマル表示に切り替える' : 'ダーク表示に切り替える'}
          >
            <span className={`px-2.5 py-1 rounded-full ${theme === 'dark' ? 'bg-ink text-inverse font-bold' : 'text-muted'}`}>☾<span className="hidden sm:inline"> ダーク</span></span>
            <span className={`px-2.5 py-1 rounded-full ${theme === 'light' ? 'bg-ink text-inverse font-bold' : 'text-muted'}`}>☀<span className="hidden sm:inline"> ノーマル</span></span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function SampleBanner({ text }: { text?: string }) {
  return (
    <div className="shrink-0 bg-warn-bg border-b border-warn-line text-warn text-xs px-4 lg:px-6 py-1.5">
      <b className="mr-2">サンプルデータ</b>
      {text ??
        '企業名・上場情報・分野は手入力の見本（出典確認前）です。設立年・所在地・公式サイト・売上高などは Wikidata の登録値（時点つき）で、決算書から取得した値ではありません。関係線は、出典を確認したものだけを表示しています。'}
    </div>
  );
}
