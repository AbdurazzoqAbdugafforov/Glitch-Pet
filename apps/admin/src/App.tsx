import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Coins,
  CreditCard,
  FileSearch,
  Gift,
  LayoutDashboard,
  ListChecks,
  Lock,
  LogOut,
  Megaphone,
  ReceiptText,
  Shield,
  Users,
} from 'lucide-react';
import { adminApi, getAdminToken, setAdminToken, setSessionEndHandler } from './lib/api';
import { Button, Field, Input, UiProvider } from './components/ui';
import { UsersSection } from './sections/Users';
import { MissionsSection } from './sections/Missions';
import { GiftsSection } from './sections/Gifts';
import { OrdersSection } from './sections/Orders';
import { SponsorsSection } from './sections/Sponsors';
import { EconomySection } from './sections/Economy';
import { AuditSection, FraudSection, LedgerSection, OverviewSection, PaymentsSection, RolesSection } from './sections/Reports';

const SECTIONS = [
  { key: 'overview', label: 'Umumiy holat', icon: LayoutDashboard, view: OverviewSection },
  { key: 'users', label: 'Foydalanuvchilar', icon: Users, view: UsersSection },
  { key: 'missions', label: 'Vazifalar', icon: ListChecks, view: MissionsSection },
  { key: 'gifts', label: 'Sovg‘alar', icon: Gift, view: GiftsSection },
  { key: 'orders', label: 'Buyurtmalar', icon: Activity, view: OrdersSection },
  { key: 'economy', label: 'Iqtisod', icon: Coins, view: EconomySection },
  { key: 'sponsors', label: 'Homiylar va reklama', icon: Megaphone, view: SponsorsSection },
  { key: 'payments', label: 'Stars to‘lovlari', icon: CreditCard, view: PaymentsSection },
  { key: 'ledger', label: 'Hisob-kitoblar', icon: ReceiptText, view: LedgerSection },
  { key: 'fraud', label: 'Shubhali holatlar', icon: AlertTriangle, view: FraudSection },
  { key: 'roles', label: 'Admin rollari', icon: Shield, view: RolesSection },
  { key: 'audit', label: 'Jurnal', icon: FileSearch, view: AuditSection },
] as const;

const Login: React.FC<{ note: string | null; onDone: (admin: any) => void }> = ({ note, onDone }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState<string | null>(note);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await adminApi('/v1/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, mfaCode: mfaCode || undefined }),
      });
      setAdminToken(res.accessToken);
      onDone(res.admin);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090A0F] p-4">
      <form onSubmit={submit} className="adm-card w-full max-w-sm space-y-4 rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <Lock className="h-5 w-5 text-spark" aria-hidden="true" />
          <h1 className="font-display text-lg font-bold text-white">GLITCH PET admin</h1>
        </div>
        {error && <div role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-300">{error}</div>}
        <Field label="Email">
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Parol">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Field label="MFA kodi (yoqilgan bo‘lsa)">
          <Input inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} />
        </Field>
        <Button type="submit" tone="primary" disabled={busy} className="w-full">Kirish</Button>
      </form>
    </div>
  );
};

function savedAdmin(): any {
  try {
    return JSON.parse(localStorage.getItem('gp_admin_meta') || 'null');
  } catch {
    return null;
  }
}

export default function App() {
  const qc = useQueryClient();
  const [authed, setAuthed] = useState(Boolean(getAdminToken()));
  const [admin, setAdmin] = useState<any>(savedAdmin);
  const [note, setNote] = useState<string | null>(null);
  const [section, setSection] = useState<(typeof SECTIONS)[number]['key']>('overview');

  const signOut = (why: string | null = null) => {
    setAdminToken(null);
    localStorage.removeItem('gp_admin_meta');
    qc.clear();
    setNote(why);
    setAuthed(false);
  };
  useEffect(() => setSessionEndHandler(() => signOut('Sessiya tugadi. Qayta kiring.')), []);

  if (!authed) {
    return (
      <Login
        note={note}
        onDone={(a) => {
          localStorage.setItem('gp_admin_meta', JSON.stringify(a));
          setAdmin(a);
          setAuthed(true);
        }}
      />
    );
  }

  const View = SECTIONS.find((s) => s.key === section)!.view;
  return (
    <UiProvider>
      <div className="min-h-screen bg-[#090A0F] text-slate-200 md:flex">
        <aside className="sticky top-0 z-30 border-b border-[#232838] bg-[#10121A] p-3 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-b-0 md:border-r md:p-4">
          <div className="mb-2 flex items-center justify-between md:mb-5 md:px-2">
            <div>
              <div className="font-display text-sm font-bold text-white">GLITCH PET</div>
              <div className="text-[11px] text-slate-400">{admin?.role}</div>
            </div>
            <button type="button" onClick={() => signOut()} className="flex cursor-pointer items-center gap-1.5 rounded-lg p-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10">
              <LogOut className="h-4 w-4" aria-hidden="true" /> Chiqish
            </button>
          </div>
          <nav aria-label="Bo‘limlar" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-y-auto">
            {SECTIONS.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-current={section === s.key ? 'page' : undefined}
                onClick={() => {
                  setSection(s.key);
                  window.scrollTo(0, 0);
                }}
                className={`flex shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  section === s.key ? 'bg-violet text-white' : 'text-slate-300 hover:bg-[#171A26] hover:text-white'
                }`}
              >
                <s.icon className="h-4 w-4" aria-hidden="true" />
                {s.label}
              </button>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <View />
        </main>
      </div>
    </UiProvider>
  );
}
