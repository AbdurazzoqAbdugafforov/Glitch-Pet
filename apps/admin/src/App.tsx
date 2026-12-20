import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  BarChart3,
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
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { adminApi, getAdminToken, setAdminToken } from './lib/api';

type AdminSection =
  | 'overview'
  | 'users'
  | 'economy'
  | 'ledger'
  | 'missions'
  | 'sponsors'
  | 'gifts'
  | 'orders'
  | 'payments'
  | 'fraud'
  | 'roles'
  | 'audit';

export default function App() {
  const qc = useQueryClient();
  const [authed, setAuthed] = useState(Boolean(getAdminToken()));
  const [adminMeta, setAdminMeta] = useState<any>(() => {
    try {
      return JSON.parse(localStorage.getItem('gp_admin_meta') || 'null');
    } catch {
      return null;
    }
  });
  const [email, setEmail] = useState('admin@glitchpet.game');
  const [password, setPassword] = useState('ChangeMe!GlitchPet2026');
  const [mfaCode, setMfaCode] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [section, setSection] = useState<AdminSection>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  // Forms state
  const [starsCommissionInput, setStarsCommissionInput] = useState('25');
  const [rewardMultInput, setRewardMultInput] = useState('1');
  const [adGiftCoinsInput, setAdGiftCoinsInput] = useState('5');
  const [adSparkInput, setAdSparkInput] = useState('350');
  const [dailyAdLimitInput, setDailyAdLimitInput] = useState('5');
  const [ecoReason, setEcoReason] = useState('Seasonal economy tuning');
  const [adjUserId, setAdjUserId] = useState('');
  const [adjAmount, setAdjAmount] = useState('5000');
  const [adjReason, setAdjReason] = useState('Support compensation');

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    try {
      const res = await adminApi('/v1/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, mfaCode: mfaCode || undefined }),
      });
      setAdminToken(res.accessToken);
      localStorage.setItem('gp_admin_meta', JSON.stringify(res.admin));
      setAdminMeta(res.admin);
      setAuthed(true);
    } catch (err: any) {
      setLoginError(err.message);
    }
  };

  const overviewQuery = useQuery({
    queryKey: ['adm-overview'],
    queryFn: () => adminApi('/v1/admin/overview'),
    enabled: authed,
  });

  const usersQuery = useQuery({
    queryKey: ['adm-users', userSearch],
    queryFn: () => adminApi(`/v1/admin/users?q=${encodeURIComponent(userSearch)}`),
    enabled: authed && (section === 'users' || section === 'ledger'),
  });

  const economyQuery = useQuery({
    queryKey: ['adm-economy'],
    queryFn: () => adminApi('/v1/admin/economy'),
    enabled: authed && section === 'economy',
  });

  useEffect(() => {
    const cur = economyQuery.data?.current;
    if (!cur) return;
    setStarsCommissionInput(String(cur.defaultStarsCommission ?? 25));
    setRewardMultInput(String(cur.expeditionRewardMultiplier ?? 1));
    setAdGiftCoinsInput(String(cur.adRewardGiftCoins ?? 5));
    setAdSparkInput(String(cur.adRewardSpark ?? 350));
    setDailyAdLimitInput(String(cur.dailyAdWatchLimit ?? 5));
  }, [economyQuery.data?.current?.version]);

  const ledgerQuery = useQuery({
    queryKey: ['adm-ledger'],
    queryFn: () => adminApi('/v1/admin/ledger'),
    enabled: authed && section === 'ledger',
  });

  const missionsQuery = useQuery({
    queryKey: ['adm-missions'],
    queryFn: () => adminApi('/v1/admin/missions'),
    enabled: authed && section === 'missions',
  });

  const sponsorsQuery = useQuery({
    queryKey: ['adm-sponsors'],
    queryFn: () => adminApi('/v1/admin/sponsors'),
    enabled: authed && section === 'sponsors',
  });

  const giftsQuery = useQuery({
    queryKey: ['adm-gifts'],
    queryFn: () => adminApi('/v1/admin/gifts'),
    enabled: authed && section === 'gifts',
  });

  const ordersQuery = useQuery({
    queryKey: ['adm-orders'],
    queryFn: () => adminApi('/v1/admin/orders'),
    enabled: authed && section === 'orders',
  });

  const paymentsQuery = useQuery({
    queryKey: ['adm-payments'],
    queryFn: () => adminApi('/v1/admin/payments'),
    enabled: authed && section === 'payments',
  });

  const fraudQuery = useQuery({
    queryKey: ['adm-fraud'],
    queryFn: () => adminApi('/v1/admin/fraud'),
    enabled: authed && section === 'fraud',
  });

  const rolesQuery = useQuery({
    queryKey: ['adm-roles'],
    queryFn: () => adminApi('/v1/admin/roles'),
    enabled: authed && section === 'roles',
  });

  const auditQuery = useQuery({
    queryKey: ['adm-audit'],
    queryFn: () => adminApi('/v1/admin/audit'),
    enabled: authed && section === 'audit',
  });

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090A0F] p-6">
        <form
          onSubmit={handleLogin}
          className="adm-card w-full max-w-md rounded-2xl p-7 space-y-5 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet/20 border border-violet/40 text-spark">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-wide text-white">
                GLITCH PET CONSOLE
              </h1>
              <p className="font-mono text-xs text-slate-400">RBAC · ARGON2ID · AUDIT-LOGGED</p>
            </div>
          </div>

          {loginError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              {loginError}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Admin Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full rounded-xl border border-[#232838] bg-[#0B0D14] px-3.5 py-2.5 text-sm text-white focus:border-spark focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full rounded-xl border border-[#232838] bg-[#0B0D14] px-3.5 py-2.5 text-sm text-white focus:border-spark focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                MFA Code (if enabled)
              </label>
              <input
                type="text"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="6-digit TOTP"
                className="w-full rounded-xl border border-[#232838] bg-[#0B0D14] px-3.5 py-2.5 font-mono text-sm text-white focus:border-spark focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full cursor-pointer rounded-xl bg-spark py-3 font-display text-sm font-bold text-[#05070B] transition hover:brightness-105"
          >
            AUTHENTICATE SESSION
          </button>
        </form>
      </div>
    );
  }

  const navItems: { key: AdminSection; label: string; icon: any }[] = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'users', label: 'Users', icon: Users },
    { key: 'economy', label: 'Economy', icon: Coins },
    { key: 'ledger', label: 'Ledger', icon: ReceiptText },
    { key: 'missions', label: 'Missions', icon: ListChecks },
    { key: 'sponsors', label: 'Sponsors & Ads', icon: Megaphone },
    { key: 'gifts', label: 'Gift Inventory', icon: Gift },
    { key: 'orders', label: 'Gift Orders', icon: Activity },
    { key: 'payments', label: 'Stars Payments', icon: CreditCard },
    { key: 'fraud', label: 'Fraud Monitor', icon: AlertTriangle },
    { key: 'roles', label: 'Admin Roles', icon: Shield },
    { key: 'audit', label: 'Audit Logs', icon: FileSearch },
  ];

  const ov = overviewQuery.data;
  const chartData = ov
    ? [
        { name: 'Est. Ads', usd: ov.finance.estimatedAdRevenueUsd },
        { name: 'Conf. Ads', usd: ov.finance.confirmedAdRevenueUsd },
        { name: 'Sponsors', usd: ov.finance.sponsorRevenueUsd },
        { name: 'Stars Rev', usd: ov.finance.starsRevenueUsd },
        { name: 'Gift Cost', usd: ov.finance.giftProcurementCostUsd },
        { name: 'Net Conf.', usd: ov.finance.netConfirmedRevenueUsd },
      ]
    : [];

  return (
    <div className="flex min-h-screen bg-[#090A0F] text-slate-100">
      {/* Sidebar */}
      <aside className="w-60 shrink-0 border-r border-[#232838] bg-[#10121A] p-4 flex flex-col justify-between">
        <div>
          <div className="mb-6 flex items-center gap-2.5 px-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet/20 text-spark">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <div className="font-display text-sm font-bold text-white">GLITCH PET</div>
              <div className="font-mono text-[10px] text-slate-400">
                {adminMeta?.role || 'SUPER_ADMIN'}
              </div>
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  section === item.key
                    ? 'bg-violet text-white'
                    : 'text-slate-400 hover:bg-[#171A26] hover:text-white'
                }`}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <button
          type="button"
          onClick={() => {
            setAdminToken(null);
            setAuthed(false);
          }}
          className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </aside>

      {/* Main Panel */}
      <main className="flex-1 overflow-y-auto p-6 space-y-6">
        {toast && (
          <div className="fixed right-6 top-6 z-50 rounded-xl border border-spark/40 bg-[#0D1E19] px-4 py-2.5 text-xs font-semibold text-spark shadow-xl">
            {toast}
          </div>
        )}

        {section === 'overview' && ov && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="font-display text-xl font-bold text-white">
                Operations & Financial Overview
              </h1>
              <span className="rounded-lg bg-violet/20 px-3 py-1 font-mono text-xs text-violet-bright">
                PROVIDER: {ov.providerMode.toUpperCase()} · ECO v{ov.economy.configVersion}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Total Users / DAU', value: `${ov.users.total} / ${ov.users.dau}`, accent: 'text-white' },
                { label: 'SPARK Issued', value: ov.economy.totalSparkIssued.toLocaleString(), accent: 'text-spark' },
                { label: 'Gift Orders / Delivered', value: `${ov.gifts.totalOrders} / ${ov.gifts.deliveredOrders}`, accent: 'text-violet-bright' },
                { label: 'Stars Collected (XTR)', value: `${ov.gifts.starsCollected} ★`, accent: 'text-amber-400' },
                { label: 'Confirmed Ad Rev', value: `$${ov.finance.confirmedAdRevenueUsd}`, accent: 'text-spark' },
                { label: 'Sponsor Revenue', value: `$${ov.finance.sponsorRevenueUsd}`, accent: 'text-spark' },
                { label: 'Net Confirmed Rev', value: `$${ov.finance.netConfirmedRevenueUsd}`, accent: 'text-spark' },
                { label: 'Open Fraud Alerts', value: ov.fraud.openAlerts, accent: ov.fraud.openAlerts > 0 ? 'text-rose-400' : 'text-slate-300' },
              ].map((m) => (
                <div key={m.label} className="adm-card rounded-xl p-4">
                  <div className="font-mono text-[11px] uppercase text-slate-400">{m.label}</div>
                  <div className={`mt-1.5 font-display text-2xl font-bold ${m.accent}`}>{m.value}</div>
                </div>
              ))}
            </div>

            <div className="adm-card rounded-xl p-5">
              <h2 className="font-display text-sm font-bold text-white mb-4">
                Confirmed vs Estimated Revenue & Gift Procurement Costs (USD)
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                    <YAxis stroke="#94A3B8" fontSize={12} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#11131B',
                        borderColor: '#232838',
                        color: '#FFF',
                      }}
                    />
                    <Bar dataKey="usd" fill="#00F5A0" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {section === 'users' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h1 className="font-display text-xl font-bold text-white">User Management</h1>
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search username, TG ID..."
                className="w-72 rounded-xl border border-[#232838] bg-[#11131B] px-3.5 py-2 text-xs text-white"
              />
            </div>

            <div className="adm-card overflow-x-auto rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#232838] font-mono text-slate-400">
                  <tr>
                    <th className="p-3">Player</th>
                    <th className="p-3">TG ID</th>
                    <th className="p-3">SPARK</th>
                    <th className="p-3">DNA</th>
                    <th className="p-3">Risk</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232838]">
                  {(usersQuery.data?.users ?? []).map((u: any) => (
                    <tr key={u.id}>
                      <td className="p-3">
                        <div className="font-semibold text-white">{u.displayName}</div>
                        <div className="font-mono text-[10px] text-slate-400">@{u.username}</div>
                      </td>
                      <td className="p-3 font-mono">{u.telegramId}</td>
                      <td className="p-3 font-mono text-spark">{u.spark.toLocaleString()}</td>
                      <td className="p-3 font-mono text-violet-bright">{u.dna}</td>
                      <td className="p-3 font-mono">{u.riskScore}</td>
                      <td className="p-3 font-mono">{u.status}</td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = u.status === 'ACTIVE' ? 'RESTRICTED' : 'ACTIVE';
                            await adminApi(`/v1/admin/users/${u.id}/status`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                status: nextStatus,
                                reason: 'Admin console moderation action',
                              }),
                            });
                            notify(`User ${u.username} set to ${nextStatus}`);
                            usersQuery.refetch();
                          }}
                          className="cursor-pointer rounded bg-[#232838] px-2.5 py-1 text-[11px] hover:bg-violet"
                        >
                          {u.status === 'ACTIVE' ? 'Restrict' : 'Restore'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'economy' && economyQuery.data && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">
              Versioned Economy Configuration (v{economyQuery.data.current.version})
            </h1>
            <div className="adm-card rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-mono text-xs text-slate-400 mb-1">
                  Default Stars Commission (XTR)
                </label>
                <input
                  type="number"
                  value={starsCommissionInput}
                  onChange={(e) => setStarsCommissionInput(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-mono text-xs text-slate-400 mb-1">
                  Expedition Reward Multiplier
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={rewardMultInput}
                  onChange={(e) => setRewardMultInput(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-mono text-xs text-slate-400 mb-1">
                  Audit Reason
                </label>
                <input
                  type="text"
                  value={ecoReason}
                  onChange={(e) => setEcoReason(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-mono text-xs text-slate-400 mb-1">
                  Ad Reward Gift Coins
                </label>
                <input
                  type="number"
                  min="0"
                  value={adGiftCoinsInput}
                  onChange={(e) => setAdGiftCoinsInput(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-mono text-xs text-slate-400 mb-1">
                  Ad Reward SPARK
                </label>
                <input
                  type="number"
                  min="0"
                  value={adSparkInput}
                  onChange={(e) => setAdSparkInput(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-mono text-xs text-slate-400 mb-1">
                  Daily Ad Watch Limit
                </label>
                <input
                  type="number"
                  min="0"
                  value={dailyAdLimitInput}
                  onChange={(e) => setDailyAdLimitInput(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminApi('/v1/admin/economy', {
                        method: 'PATCH',
                        body: JSON.stringify({
                          patch: {
                            defaultStarsCommission: Number(starsCommissionInput),
                            expeditionRewardMultiplier: Number(rewardMultInput),
                            adRewardGiftCoins: Number(adGiftCoinsInput),
                            adRewardSpark: Number(adSparkInput),
                            dailyAdWatchLimit: Number(dailyAdLimitInput),
                          },
                          reason: ecoReason,
                        }),
                      });
                      notify('New economy version published & audited!');
                      economyQuery.refetch();
                      qc.invalidateQueries({ queryKey: ['adm-overview'] });
                    } catch (err: any) {
                      notify(err.message);
                    }
                  }}
                  className="cursor-pointer rounded-xl bg-spark px-5 py-2.5 font-display text-xs font-bold text-[#05070B]"
                >
                  PUBLISH NEW ECONOMY VERSION
                </button>
              </div>
            </div>
          </div>
        )}

        {section === 'ledger' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">
              Immutable Ledger & Audited Balance Adjustments
            </h1>
            <div className="adm-card rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block font-mono text-[11px] text-slate-400 mb-1">User</label>
                <select
                  value={adjUserId}
                  onChange={(e) => setAdjUserId(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 text-xs"
                >
                  <option value="">Select user...</option>
                  {(usersQuery.data?.users ?? []).map((u: any) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] text-slate-400 mb-1">
                  SPARK Delta (+/-)
                </label>
                <input
                  type="number"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-mono text-[11px] text-slate-400 mb-1">
                  Mandatory Reason
                </label>
                <input
                  type="text"
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full rounded-lg border border-[#232838] bg-[#0B0D14] px-3 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={!adjUserId}
                onClick={async () => {
                  try {
                    await adminApi('/v1/admin/ledger/adjust', {
                      method: 'POST',
                      body: JSON.stringify({
                        userId: adjUserId,
                        currency: 'SPARK',
                        amount: Number(adjAmount),
                        reason: adjReason,
                        idempotencyKey: `adj_${Date.now()}`,
                      }),
                    });
                    notify('Audited ledger adjustment committed!');
                    ledgerQuery.refetch();
                  } catch (err: any) {
                    notify(err.message);
                  }
                }}
                className="cursor-pointer rounded-lg bg-violet py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                Commit Ledger Entry
              </button>
            </div>

            <div className="adm-card overflow-x-auto rounded-xl">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#232838] text-slate-400">
                  <tr>
                    <th className="p-3">TX ID</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Currency</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Source → Dest</th>
                    <th className="p-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232838]">
                  {(ledgerQuery.data?.transactions ?? []).slice(0, 40).map((tx: any) => (
                    <tr key={tx.id}>
                      <td className="p-3 text-slate-400">{tx.id}</td>
                      <td className="p-3 text-white">{tx.type}</td>
                      <td className="p-3 text-violet-bright">{tx.currency}</td>
                      <td className="p-3 text-spark">{tx.amount.toLocaleString()}</td>
                      <td className="p-3 text-[11px] text-slate-400">
                        {tx.source} → {tx.destination}
                      </td>
                      <td className="p-3 text-[11px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'missions' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Mission Engine</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(missionsQuery.data?.missions ?? []).map((m: any) => (
                <div key={m.id} className="adm-card rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <div className="font-mono text-[10px] text-violet-bright">
                      {m.type} · {m.verificationMethod}
                    </div>
                    <div className="font-semibold text-white">{m.titleFallback}</div>
                    <div className="font-mono text-xs text-spark">
                      +{m.rewardAmount} {m.rewardCurrency} · Completions: {m.currentCompletions}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = m.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
                      await adminApi(`/v1/admin/missions/${m.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: next }),
                      });
                      notify(`Mission ${m.code} -> ${next}`);
                      missionsQuery.refetch();
                    }}
                    className="cursor-pointer rounded-lg bg-[#232838] px-3 py-1.5 font-mono text-xs"
                  >
                    {m.status}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'sponsors' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Sponsors & Ad Campaigns</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(sponsorsQuery.data?.sponsors ?? []).map((s: any) => (
                <div key={s.id} className="adm-card rounded-xl p-4 space-y-1.5">
                  <div className="font-display text-base font-bold text-white">{s.name}</div>
                  <div className="font-mono text-xs text-slate-400">{s.contactEmail}</div>
                  <div className="font-mono text-xs text-spark">
                    Budget: ${s.budgetUsd.toLocaleString()} · Spent: ${s.spentUsd.toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'gifts' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Telegram Gift Inventory</h1>
            <div className="adm-card overflow-x-auto rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#232838] font-mono text-slate-400">
                  <tr>
                    <th className="p-3">Gift</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3">SPARK Price</th>
                    <th className="p-3">Stars Fee</th>
                    <th className="p-3">Stock</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232838] font-mono">
                  {(giftsQuery.data?.gifts ?? []).map((g: any) => (
                    <tr key={g.id}>
                      <td className="p-3 font-sans font-semibold text-white">{g.name}</td>
                      <td className="p-3 text-violet-bright">{g.category}</td>
                      <td className="p-3">{g.fulfillmentMode}</td>
                      <td className="p-3 text-spark">{g.sparkPrice.toLocaleString()}</td>
                      <td className="p-3 text-amber-400">{g.starsCommission}★</td>
                      <td className="p-3">{g.remainingStock ?? '∞'}</td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={async () => {
                            await adminApi(`/v1/admin/gifts/${g.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isEnabled: !g.isEnabled }),
                            });
                            giftsQuery.refetch();
                          }}
                          className="cursor-pointer rounded bg-[#232838] px-2.5 py-1 text-[11px]"
                        >
                          {g.isEnabled ? 'ENABLED' : 'DISABLED'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'orders' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Gift Redemption Orders</h1>
            <div className="adm-card overflow-x-auto rounded-xl">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#232838] text-slate-400">
                  <tr>
                    <th className="p-3">Order ID</th>
                    <th className="p-3">Gift</th>
                    <th className="p-3">SPARK</th>
                    <th className="p-3">Stars</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232838]">
                  {(ordersQuery.data?.orders ?? []).map((o: any) => (
                    <tr key={o.id}>
                      <td className="p-3 text-slate-400">{o.id}</td>
                      <td className="p-3 text-white">{o.giftName}</td>
                      <td className="p-3 text-spark">{o.sparkAmount.toLocaleString()}</td>
                      <td className="p-3 text-amber-400">{o.starsCommission}★</td>
                      <td className="p-3">{o.status}</td>
                      <td className="p-3">
                        {o.status === 'PROCESSING' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await adminApi(`/v1/admin/orders/${o.id}/fulfill`, {
                                method: 'POST',
                                body: JSON.stringify({ deliveryRef: `MANUAL_${Date.now()}` }),
                              });
                              notify(`Order ${o.id} manually fulfilled!`);
                              ordersQuery.refetch();
                            }}
                            className="cursor-pointer rounded bg-spark px-2.5 py-1 text-[11px] font-bold text-[#05070B]"
                          >
                            Mark Delivered
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'payments' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Telegram Stars Payments (XTR)</h1>
            <div className="adm-card overflow-x-auto rounded-xl">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#232838] text-slate-400">
                  <tr>
                    <th className="p-3">Payment ID</th>
                    <th className="p-3">Redemption</th>
                    <th className="p-3">Stars</th>
                    <th className="p-3">Charge ID</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232838]">
                  {(paymentsQuery.data?.payments ?? []).map((p: any) => (
                    <tr key={p.id}>
                      <td className="p-3">{p.id}</td>
                      <td className="p-3">{p.redemptionId}</td>
                      <td className="p-3 text-amber-400">{p.starsAmount} XTR</td>
                      <td className="p-3 text-slate-400">{p.telegramPaymentChargeId || '—'}</td>
                      <td className="p-3 text-spark">{p.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'fraud' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Fraud & Risk Signals</h1>
            {(fraudQuery.data?.events ?? []).length === 0 ? (
              <div className="adm-card rounded-xl p-8 text-center text-xs text-slate-400">
                No fraud risk signals recorded. Anti-cheat velocity, clock-skew, and referral guards are active.
              </div>
            ) : (
              <div className="space-y-2">
                {fraudQuery.data.events.map((f: any) => (
                  <div key={f.id} className="adm-card flex items-center justify-between rounded-xl p-4 text-xs">
                    <div>
                      <div className="font-mono text-rose-400 font-bold">
                        [{f.severity}] {f.signal} — @{f.username}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {JSON.stringify(f.details)}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminApi(`/v1/admin/fraud/${f.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'DISMISSED' }),
                          });
                          fraudQuery.refetch();
                        }}
                        className="cursor-pointer rounded bg-[#232838] px-3 py-1.5"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminApi(`/v1/admin/fraud/${f.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'CONFIRMED' }),
                          });
                          fraudQuery.refetch();
                        }}
                        className="cursor-pointer rounded bg-rose-500/20 text-rose-300 px-3 py-1.5"
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'roles' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Admin RBAC Matrix</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(rolesQuery.data?.roles ?? []).map((r: any) => (
                <div key={r.role} className="adm-card rounded-xl p-4 space-y-2">
                  <div className="font-display text-sm font-bold text-spark">{r.role}</div>
                  <div className="flex flex-wrap gap-1">
                    {r.permissions.map((p: string) => (
                      <span key={p} className="rounded bg-[#0B0D14] px-2 py-0.5 font-mono text-[10px] text-slate-300 border border-[#232838]">
                        {p}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'audit' && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Immutable Audit Logs</h1>
            <div className="adm-card overflow-x-auto rounded-xl">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#232838] text-slate-400">
                  <tr>
                    <th className="p-3">Time</th>
                    <th className="p-3">Actor</th>
                    <th className="p-3">Action</th>
                    <th className="p-3">Target</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232838]">
                  {(auditQuery.data?.logs ?? []).map((l: any) => (
                    <tr key={l.id}>
                      <td className="p-3 text-slate-400">{new Date(l.createdAt).toLocaleString()}</td>
                      <td className="p-3 text-violet-bright">{l.adminEmail || l.actorType}</td>
                      <td className="p-3 text-white">{l.action}</td>
                      <td className="p-3 text-slate-400">{l.targetType}:{l.targetId}</td>
                      <td className="p-3 text-slate-300">{l.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
