// 管理者用ツールの共通部品
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useJson } from '../hooks/useJson';
import type { IndustryCategory } from '../types/data';

/** 管理ツールで編集する業界（URL の ?industry=。無ければ半導体） */
export function useAdminIndustry(): string {
  const [sp] = useSearchParams();
  return sp.get('industry') || 'semiconductor';
}

/** 編集する業界を選ぶ（公開中の業界だけ） */
export function IndustryPicker() {
  const [sp, setSp] = useSearchParams();
  const cats = useJson<IndustryCategory[]>('industries/index.json');
  const cur = sp.get('industry') || 'semiconductor';
  return (
    <select
      aria-label="編集する業界"
      value={cur}
      onChange={(e) => {
        const next = new URLSearchParams(sp);
        next.set('industry', e.target.value);
        setSp(next);
      }}
      className="rounded-lg border border-line-strong bg-surface-solid px-3 py-1.5 text-sm"
    >
      {(cats.data ?? []).filter((c) => c.status === 'available').map((c) => (
        <option key={c.industryId} value={c.industryId}>
          {c.nameJa}
        </option>
      ))}
    </select>
  );
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-2xl border border-line p-5 ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          {title && <h2 className="font-bold text-[15px]">{title}</h2>}
          {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Btn({
  children,
  onClick,
  kind = 'plain',
  disabled,
  type = 'button',
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'primary' | 'plain' | 'danger' | 'ok';
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
}) {
  const cls = {
    primary: 'btn-grad',
    plain: 'bg-surface-solid border border-line-strong text-ink hover:bg-chip',
    danger: 'bg-surface-solid border border-red-400/60 text-red-500 hover:bg-red-500/10',
    ok: 'bg-surface-solid border border-emerald-500/60 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10',
  }[kind];
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${cls}`}>
      {children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-bold text-muted mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-faint mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-lg border border-line-strong bg-surface-solid px-3 py-2 text-sm outline-none focus:border-accent';

export function Text({ value, onChange, placeholder, mono }: { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean }) {
  return <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputCls} ${mono ? 'font-mono' : ''}`} />;
}

export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warn' | 'ok' | 'accent' | 'danger' }) {
  const cls = {
    muted: 'bg-chip text-muted',
    warn: 'bg-warn-bg text-warn border border-warn-line',
    ok: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
    accent: 'bg-accent/15 text-accent',
    danger: 'bg-red-500/12 text-red-500',
  }[tone];
  return <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-semibold ${cls}`}>{children}</span>;
}

// 保存結果などの短いお知らせ
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'error') => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const show = (text: string, kind: 'ok' | 'error' = 'ok') => {
    setMsg({ text, kind });
    window.setTimeout(() => setMsg(null), kind === 'error' ? 8000 : 3500);
  };
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <div
          role="status"
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl shadow-2xl text-sm font-semibold ${
            msg.kind === 'ok' ? 'bg-ink text-inverse' : 'bg-red-600 text-white'
          }`}
        >
          {msg.text}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
