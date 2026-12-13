/**
 * 管理者用ツールのファイル読み書き（第4段階）。
 *
 * - `npm run admin`（開発サーバー）のときだけ動く。`npm run build` の公開物には含まれない（apply: 'serve'）。
 * - 読み書きできるのは下の一覧のファイルだけ。保存のたびに前の版を data/master/backups に残し、
 *   変更の記録を data/master/history.jsonl に追記する。
 * - 他のサイトから呼ばれないよう、専用のヘッダーと送信元（localhost）を確かめる。
 */
import type { Plugin } from 'vite';
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

// npm のスクリプトはプロジェクトのフォルダで実行される
const ROOT = resolve(process.cwd());
const ID = /^[a-z0-9-]+$/;

interface FileRule {
  path: string;
  writable: boolean;
  empty?: unknown; // ファイルが無いときに返す中身
}

function rule(name: string): FileRule | null {
  const fixed: Record<string, FileRule> = {
    master: { path: 'data/master/companies.json', writable: true },
    overrides: { path: 'data/master/overrides.json', writable: true, empty: { items: {} } },
    decisions: { path: 'data/master/decisions.json', writable: true, empty: { items: {} } },
    lastBuild: { path: 'data/master/last-build.json', writable: false, empty: null },
    manifest: { path: 'public/data/manifest.json', writable: false },
    countries: { path: 'public/data/countries/index.json', writable: false },
    industries: { path: 'public/data/industries/index.json', writable: false },
    // 情報源管理台帳（第7段階から管理ツールで追加・編集できる）
    sources: { path: 'config/sources.json', writable: true },
    industryStats: { path: 'config/industry-stats.json', writable: false },
    // 第8段階：取得元ごとの状態（失敗・制限・停止）。停止の解除は writable で行う
    sourceStatus: { path: 'data/status/sources.json', writable: true, empty: { sources: {} } },
    publicUpdates: { path: 'public/data/updates/history.json', writable: false, empty: { items: [] } },
  };
  if (fixed[name]) return fixed[name];
  const [kind, id] = name.split('/');
  if (!id || !ID.test(id)) return null;
  switch (kind) {
    case 'review':
      return { path: `data/review/${id}.json`, writable: false, empty: { items: [] } };
    case 'industry':
      return { path: `public/data/industries/${id}.json`, writable: true };
    case 'layout':
      return { path: `public/data/layouts/${id}.json`, writable: true };
    case 'relationships':
      // 第6段階から、関係性の元帳は data/master に置く（未確認のものも含む）。
      // 公開用（public/data/relationships）は build.py が「確認済み・出典あり」だけを書き出す。
      return { path: `data/master/relationships/${id}.json`, writable: true, empty: [] };
    case 'published-relationships':
      return { path: `public/data/relationships/${id}.json`, writable: false, empty: [] };
    case 'statistics':
      // 管理者が登録する統計（市場規模・生産量・市場シェアなど）の元帳。公開は build.py が条件を満たすものだけ
      return { path: `data/master/statistics/${id}.json`, writable: true, empty: [] };
    case 'published-stats':
      return { path: `public/data/stats/industries/${id}.json`, writable: false, empty: null };
    case 'fields':
      return { path: `public/data/fields/${id}.json`, writable: true };
    case 'companies':
      return { path: `public/data/companies/${id}.json`, writable: false, empty: [] };
    default:
      return null;
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, ng) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c) => {
      s += c;
      if (s.length > 20_000_000) ng(new Error('too large'));
    });
    req.on('end', () => ok(s));
    req.on('error', ng);
  });
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function save(r: FileRule, name: string, data: unknown, noteJa: string) {
  const abs = join(ROOT, r.path);
  mkdirSync(dirname(abs), { recursive: true });
  if (existsSync(abs)) {
    const bdir = join(ROOT, 'data/master/backups');
    mkdirSync(bdir, { recursive: true });
    copyFileSync(abs, join(bdir, `${name.replace('/', '__')}--${stamp()}.json`));
  }
  const tmp = abs + '.tmp';
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  renameSync(tmp, abs);
  appendFileSync(
    join(ROOT, 'data/master/history.jsonl'),
    JSON.stringify({ at: new Date().toISOString(), file: r.path, noteJa }) + '\n',
    'utf8',
  );
}

// 収集・書き出しの実行（Python）
const TASKS: Record<string, string[]> = {
  collect: ['scripts/pipeline/run_all.py'],
  build: ['scripts/pipeline/build.py'],
  publish: ['scripts/pipeline/build.py', '--publish'],
};
let running = false;

function runTask(task: string): Promise<{ code: number; output: string }> {
  return new Promise((ok) => {
    const py = process.env.IA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const p = spawn(py, TASKS[task], { cwd: ROOT, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let out = '';
    p.stdout.on('data', (d) => (out += d.toString()));
    p.stderr.on('data', (d) => (out += d.toString()));
    const timer = setTimeout(() => p.kill(), 20 * 60 * 1000);
    p.on('close', (code) => {
      clearTimeout(timer);
      ok({ code: code ?? -1, output: out.slice(-60_000) });
    });
    p.on('error', (e) => ok({ code: -1, output: `実行できません: ${e.message}` }));
  });
}

export function adminApi(): Plugin {
  return {
    name: 'industry-atlas-admin-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__admin/api', async (req, res) => {
        try {
          // 他のサイトからの呼び出しを断る
          const origin = req.headers.origin;
          if (req.headers['x-ia-admin'] !== '1' || (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
            return send(res, 403, { error: '許可されていない呼び出しです' });
          }
          const url = new URL(req.url ?? '/', 'http://localhost');
          if (url.pathname === '/file') {
            const name = url.searchParams.get('name') ?? '';
            const r = rule(name);
            if (!r) return send(res, 404, { error: `扱えないファイルです: ${name}` });
            const abs = join(ROOT, r.path);
            if (req.method === 'GET') {
              if (!existsSync(abs)) return r.empty !== undefined ? send(res, 200, r.empty) : send(res, 404, { error: 'ファイルがありません' });
              return send(res, 200, JSON.parse(readFileSync(abs, 'utf8')));
            }
            if (req.method === 'PUT') {
              if (!r.writable) return send(res, 403, { error: 'このファイルは読み取り専用です' });
              const body = JSON.parse(await readBody(req)) as { data: unknown; noteJa?: string };
              if (body.data === undefined || body.data === null) return send(res, 400, { error: '中身がありません' });
              save(r, name, body.data, body.noteJa ?? '');
              return send(res, 200, { ok: true });
            }
          }
          if (url.pathname === '/run' && req.method === 'POST') {
            const task = url.searchParams.get('task') ?? '';
            if (!TASKS[task]) return send(res, 404, { error: '不明な処理です' });
            if (running) return send(res, 409, { error: 'ほかの処理を実行中です' });
            running = true;
            try {
              return send(res, 200, await runTask(task));
            } finally {
              running = false;
            }
          }
          if (url.pathname === '/history' && req.method === 'GET') {
            const p = join(ROOT, 'data/master/history.jsonl');
            const lines = existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').filter(Boolean) : [];
            return send(res, 200, lines.slice(-200).reverse().map((l) => JSON.parse(l)));
          }
          if (url.pathname === '/report' && req.method === 'GET') {
            const dir = join(ROOT, 'data/reports');
            const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort() : [];
            const last = files.at(-1);
            return send(res, 200, { name: last ?? null, text: last ? readFileSync(join(dir, last), 'utf8') : '' });
          }
          return send(res, 404, { error: 'not found' });
        } catch (e) {
          return send(res, 500, { error: e instanceof Error ? e.message : String(e) });
        }
      });
    },
  };
}
