// 管理者用ツールのファイル読み書き（開発サーバーの /__admin/api。admin-server.ts）
import { useCallback, useEffect, useState } from 'react';
import type { Listing } from '../types/data';

const H = { 'x-ia-admin': '1' };

export async function loadFile<T>(name: string): Promise<T> {
  const r = await fetch(`/__admin/api/file?name=${encodeURIComponent(name)}`, { headers: H, cache: 'no-store' });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

export async function saveFile(name: string, data: unknown, noteJa: string): Promise<void> {
  const r = await fetch(`/__admin/api/file?name=${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data, noteJa }),
  });
  if (!r.ok) throw new Error((await r.json()).error ?? r.statusText);
}

export async function runTask(task: 'collect' | 'build' | 'publish'): Promise<{ code: number; output: string }> {
  const r = await fetch(`/__admin/api/run?task=${task}`, { method: 'POST', headers: H });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
}

export async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(`/__admin/api/${path}`, { headers: H, cache: 'no-store' });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

// ファイル1つを読み込み、再読み込みできるようにする
export function useFile<T>(name: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    loadFile<T>(name)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, [name]);
  useEffect(reload, [reload]);
  return { data, setData, error, reload };
}

// ---- 管理データの型 ----
export interface MasterCompany {
  companyId: string;
  nameJa: string;
  nameEn: string;
  aliases: string[];
  headquartersCountry: string;
  listingStatus: 'listed' | 'unlisted';
  listings: Listing[];
  keywordsJa: string[];
  industryIds: string[];
  ids: {
    wikidata: string | null;
    wikidataMatch: string | null;
    wikidataNote: string | null;
    lei: string | null;
    secCik: string | null;
    edinetCode: string | null;
  };
  dataOrigin: string;
  publish: boolean;
}
export interface MasterFile {
  schemaVersion: string;
  updatedAt: string;
  noteJa: string;
  companies: MasterCompany[];
}
export interface Decision {
  decision: 'approved' | 'rejected';
  at: string;
  noteJa?: string;
}
export interface DecisionsFile {
  items: Record<string, Decision>;
}
export interface Override {
  value: unknown;
  reasonJa: string;
  at: string;
}
export interface OverridesFile {
  items: Record<string, Record<string, Override>>;
}
export interface ReviewFile<T> {
  generatedAt?: string;
  noteJa?: string;
  items: T[];
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
