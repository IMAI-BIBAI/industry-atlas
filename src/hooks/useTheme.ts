import { useSyncExternalStore } from 'react';

// 表示モード（ノーマル／ダーク）。
// 最初は端末の設定（ダーク／ライト）に合わせ、一度切り替えたらその選択をブラウザに覚えておく。
// <html> の class="dark" で切り替える（初回の読み込み時は index.html の小さなスクリプトが付ける）。
export type Theme = 'light' | 'dark';
const KEY = 'ia-theme';

const listeners = new Set<() => void>();

function current(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function setTheme(t: Theme) {
  document.documentElement.classList.toggle('dark', t === 'dark');
  try {
    localStorage.setItem(KEY, t);
  } catch {
    // 保存できない環境（プライベートモードなど）では、その場の切り替えだけ行う
  }
  listeners.forEach((l) => l());
}

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    current,
    () => 'light' as Theme,
  );
  return [theme, () => setTheme(theme === 'dark' ? 'light' : 'dark')];
}
