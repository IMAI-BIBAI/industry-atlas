import { useEffect, useState } from 'react';

// public/data 以下の JSON を読む。同じファイルは一度だけ取得する。
const cache = new Map<string, Promise<unknown>>();

export function fetchData<T>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/${path}`).then((r) => {
      if (!r.ok) throw new Error(`${path} を読み込めませんでした（${r.status}）`);
      return r.json();
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p as Promise<T>;
}

export function useJson<T>(path: string): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ path: string; data: T | null; error: string | null }>({
    path,
    data: null,
    error: null,
  });

  useEffect(() => {
    let alive = true;
    fetchData<T>(path)
      .then((data) => alive && setState({ path, data, error: null }))
      .catch((e: Error) => alive && setState({ path, data: null, error: e.message }));
    return () => {
      alive = false;
    };
  }, [path]);

  return state.path === path ? state : { data: null, error: null };
}
