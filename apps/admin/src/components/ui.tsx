import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';

export const fmt = (n: number | null | undefined) => Number(n ?? 0).toLocaleString('ru-RU');
export const usd = (n: number) => `$${Number(n.toFixed(4))}`;
export const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('ru-RU') : '—');

const BTN = {
  primary: 'bg-spark text-[#05070B] hover:brightness-110',
  plain: 'bg-[#232838] text-slate-100 hover:bg-[#2F3650]',
  danger: 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/30',
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof BTN; small?: boolean }
> = ({ tone = 'plain', small, className = '', ...rest }) => (
  <button
    type="button"
    {...rest}
    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-spark disabled:cursor-not-allowed disabled:opacity-40 ${
      small ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'
    } ${BTN[tone]} ${className}`}
  />
);

const CONTROL =
  'rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-spark focus:outline-none';
export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className = 'w-full', ...p }) => (
  <input {...p} className={`${CONTROL} ${className}`} />
);
export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className = 'w-full', ...p }) => (
  <select {...p} className={`${CONTROL} ${className}`} />
);

export const Field: React.FC<{ label: string; hint?: string; className?: string; children: React.ReactNode }> = ({
  label,
  hint,
  className = '',
  children,
}) => (
  <label className={`block ${className}`}>
    <span className="mb-1 block text-xs font-medium text-slate-300">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[11px] leading-snug text-slate-400">{hint}</span>}
  </label>
);

const BADGE = {
  good: 'bg-spark/15 text-spark',
  warn: 'bg-amber-400/15 text-amber-300',
  bad: 'bg-rose-500/15 text-rose-300',
  idle: 'bg-[#232838] text-slate-300',
};
export type Tone = keyof typeof BADGE;
export const Badge: React.FC<{ tone?: Tone; children: React.ReactNode }> = ({ tone = 'idle', children }) => (
  <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${BADGE[tone]}`}>{children}</span>
);

export const Page: React.FC<{ title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  note,
  action,
  children,
}) => (
  <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="font-display text-xl font-bold text-white">{title}</h1>
        {note && <p className="mt-0.5 max-w-2xl text-xs text-slate-400">{note}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
);

/** Shows loading, failure and emptiness the same way in every section. */
export const Loaded: React.FC<{ query: any; empty?: boolean; emptyText?: string; children: React.ReactNode }> = ({
  query,
  empty,
  emptyText = 'Hozircha hech narsa yo‘q',
  children,
}) => {
  if (query.isError)
    return (
      <div className="adm-card rounded-xl p-6 text-center text-sm text-rose-300">
        {String(query.error?.message)}
        <div className="mt-3">
          <Button small onClick={() => query.refetch()}>Qayta yuklash</Button>
        </div>
      </div>
    );
  if (!query.data) return <div className="p-6 text-center text-sm text-slate-400">Yuklanmoqda…</div>;
  if (empty) return <div className="adm-card rounded-xl p-8 text-center text-sm text-slate-400">{emptyText}</div>;
  return <>{children}</>;
};

export const Table: React.FC<{ head: string[]; children: React.ReactNode }> = ({ head, children }) => (
  <div className="adm-card overflow-x-auto rounded-xl">
    <table className="w-full text-left text-xs">
      <thead className="border-b border-[#232838] text-slate-400">
        <tr>
          {head.map((h, i) => (
            <th key={i} className="whitespace-nowrap p-3 font-medium">{h}</th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[#232838] [&_td]:p-3">{children}</tbody>
    </table>
  </div>
);

export const Modal: React.FC<{ title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }> = ({
  title,
  onClose,
  wide,
  children,
}) => {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the topmost dialog reacts.
      const all = document.querySelectorAll('[role="dialog"]');
      if (all[all.length - 1] === box.current) close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center sm:p-4">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`adm-card max-h-[92vh] w-full overflow-y-auto rounded-t-2xl p-5 focus:outline-none sm:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-md'}`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="font-display text-base font-bold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Yopish" className="cursor-pointer rounded-md p-1 text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

interface ConfirmOptions {
  title: string;
  body: React.ReactNode;
  confirm: string;
  danger?: boolean;
  /** Ask for a reason, which goes to the audit log. */
  reason?: boolean;
}
interface Ui {
  notify: (msg: string, tone?: 'ok' | 'error') => void;
  /** Resolves to the reason (or '') when confirmed, null when cancelled. */
  ask: (o: ConfirmOptions) => Promise<string | null>;
  /** Runs a change: reports the result and refreshes every open list. True when it worked. */
  run: (fn: () => Promise<unknown>, done: string) => Promise<boolean>;
}
const UiContext = createContext<Ui>(null as any);
export const useUi = () => useContext(UiContext);

const ConfirmBox: React.FC<{ o: ConfirmOptions; finish: (r: string | null) => void }> = ({ o, finish }) => {
  const [reason, setReason] = useState('');
  const ready = !o.reason || reason.trim().length >= 4;
  return (
    <Modal title={o.title} onClose={() => finish(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) finish(reason.trim());
        }}
        className="space-y-4"
      >
        <div className="text-sm leading-relaxed text-slate-300">{o.body}</div>
        {o.reason && (
          <Field label="Sabab" hint="Kamida 4 ta harf. Jurnalga yoziladi.">
            <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={() => finish(null)}>Bekor qilish</Button>
          <Button type="submit" tone={o.danger ? 'danger' : 'primary'} disabled={!ready}>{o.confirm}</Button>
        </div>
      </form>
    </Modal>
  );
};

export const UiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const qc = useQueryClient();
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);
  const [pending, setPending] = useState<{ o: ConfirmOptions; resolve: (r: string | null) => void } | null>(null);
  const timer = useRef<number>(undefined);

  const notify = useCallback((msg: string, tone: 'ok' | 'error' = 'ok') => {
    window.clearTimeout(timer.current);
    setToast({ msg, tone });
    timer.current = window.setTimeout(() => setToast(null), tone === 'error' ? 6000 : 3200);
  }, []);
  const ask = useCallback(
    (o: ConfirmOptions) => new Promise<string | null>((resolve) => setPending({ o, resolve })),
    [],
  );
  const run = useCallback(
    async (fn: () => Promise<unknown>, done: string) => {
      try {
        await fn();
      } catch (err: any) {
        notify(err.message, 'error');
        return false;
      }
      notify(done);
      void qc.invalidateQueries();
      return true;
    },
    [notify, qc],
  );

  return (
    <UiContext.Provider value={{ notify, ask, run }}>
      {children}
      {pending && (
        <ConfirmBox
          o={pending.o}
          finish={(r) => {
            pending.resolve(r);
            setPending(null);
          }}
        />
      )}
      {toast && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={`fixed inset-x-4 top-4 z-50 rounded-xl border px-4 py-3 text-sm font-semibold shadow-xl sm:left-auto sm:right-6 sm:max-w-md ${
            toast.tone === 'error' ? 'border-rose-500/50 bg-[#2A1119] text-rose-200' : 'border-spark/40 bg-[#0D1E19] text-spark'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </UiContext.Provider>
  );
};
