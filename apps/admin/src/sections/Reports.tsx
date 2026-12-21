import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { adminApi, send } from '../lib/api';
import { CURRENCY } from '../lib/labels';
import { Badge, Button, Field, Input, Loaded, Page, Table, fmt, usd, useUi, when } from '../components/ui';

const AdLinks: React.FC<{ bot: string; rows: any[] }> = ({ bot, rows }) => {
  const [name, setName] = useState('instagram');
  const [copied, setCopied] = useState(false);
  const link = `https://t.me/${bot}?start=src_${name}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // the link is on the screen and can be selected by hand
    }
  };
  return (
    <div className="adm-card space-y-4 rounded-xl p-5">
      <h2 className="text-sm font-semibold text-white">Reklama havolalari</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Reklama nomi" hint="Lotin harfi, raqam va _ (2–20 belgi). Har bir reklamaga alohida nom bering." className="w-64">
          <Input value={name} maxLength={20} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} />
        </Field>
        <code className="select-all break-all rounded-lg bg-[#0B0D14] px-3 py-2.5 text-xs text-spark">{link}</code>
        <Button tone="primary" disabled={!bot || name.length < 2} onClick={copy}>{copied ? 'Nusxalandi' : 'Nusxalash'}</Button>
      </div>
      {rows.length > 0 ? (
        <Table head={['Reklama', 'Start bosgan, ochmagan', 'O‘yinga kirgan', 'Ekspeditsiya qilgan', 'Boshqa kuni qaytgan']}>
          {rows.map((r) => (
            <tr key={r.source}>
              <td className="text-white">{r.source}</td>
              <td>{fmt(r.notOpened)}</td>
              <td className="text-spark">{fmt(r.joined)}</td>
              <td>{fmt(r.played)}</td>
              <td>{fmt(r.returned)}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <p className="text-xs text-slate-400">Bu havolalar orqali hali hech kim kirmagan.</p>
      )}
    </div>
  );
};

export const OverviewSection: React.FC = () => {
  const q = useQuery({ queryKey: ['adm-overview'], queryFn: () => adminApi('/v1/admin/overview') });
  const ov = q.data;
  return (
    <Page title="Umumiy holat">
      <Loaded query={q}>
        {ov && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['O‘yinchilar', fmt(ov.users.total), `Bugun ${ov.users.dau} · hafta ${ov.users.wau} · oy ${ov.users.mau}`],
                ['Bloklangan', fmt(ov.users.blocked), ''],
                ['Yuborilishi kerak sovg‘a', fmt(ov.gifts.pendingManualOrders), `Jami ${ov.gifts.totalOrders}, yetkazilgan ${ov.gifts.deliveredOrders}`],
                ['Ochiq shubhali holat', fmt(ov.fraud.openAlerts), ''],
                ['Reklama (tasdiqlangan)', usd(ov.finance.confirmedAdRevenueUsd), `Taxminiy ${usd(ov.finance.estimatedAdRevenueUsd)}`],
                ['Stars', `${fmt(ov.gifts.starsCollected)} ★`, `≈ ${usd(ov.finance.starsRevenueUsd)}`],
                ['Homiylar to‘lagan', usd(ov.finance.sponsorRevenueUsd), ''],
                ['Sof daromad', usd(ov.finance.netConfirmedRevenueUsd), `Sovg‘alar tannarxi ${usd(ov.finance.giftProcurementCostUsd)}`],
              ].map(([label, value, sub]) => (
                <div key={label} className="adm-card rounded-xl p-4">
                  <div className="text-xs text-slate-400">{label}</div>
                  <div className="mt-1 font-display text-2xl font-bold text-white">{value}</div>
                  {sub && <div className="mt-0.5 text-[11px] text-slate-400">{sub}</div>}
                </div>
              ))}
            </div>
            <AdLinks bot={ov.botUsername ?? ''} rows={ov.sources ?? []} />
            <div className="adm-card rounded-xl p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">Daromad va xarajat (USD)</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[
                      { name: 'Reklama', usd: ov.finance.confirmedAdRevenueUsd },
                      { name: 'Homiylar', usd: ov.finance.sponsorRevenueUsd },
                      { name: 'Stars', usd: ov.finance.starsRevenueUsd },
                      { name: 'Tannarx', usd: ov.finance.giftProcurementCostUsd },
                      { name: 'Sof', usd: ov.finance.netConfirmedRevenueUsd },
                    ]}
                  >
                    <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                    <YAxis stroke="#94A3B8" fontSize={12} />
                    <Tooltip
                      cursor={{ fill: '#ffffff0d' }}
                      separator=""
                      formatter={(v: any) => [usd(Number(v)), '']}
                      contentStyle={{ backgroundColor: '#11131B', borderColor: '#232838', color: '#FFF' }}
                    />
                    <Bar dataKey="usd" fill="#00F5A0" radius={[6, 6, 0, 0]} maxBarSize={56} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </>
        )}
      </Loaded>
    </Page>
  );
};

export const LedgerSection: React.FC = () => {
  const q = useQuery({ queryKey: ['adm-ledger'], queryFn: () => adminApi('/v1/admin/ledger') });
  const txs: any[] = q.data?.transactions ?? [];
  return (
    <Page title="Hisob-kitoblar" note="Oxirgi 150 ta harakat. Balansni o‘zgartirish uchun “Foydalanuvchilar”da o‘yinchini oching.">
      <Loaded query={q} empty={!txs.length}>
        <Table head={['Vaqt', 'Tur', 'Miqdor', 'Qayerdan → qayerga']}>
          {txs.map((t) => (
            <tr key={t.id}>
              <td className="whitespace-nowrap">{when(t.createdAt)}</td>
              <td className="text-white">{t.type}</td>
              <td className="whitespace-nowrap text-spark">{fmt(t.amount)} {CURRENCY[t.currency] ?? t.currency}</td>
              <td className="font-mono text-[11px] text-slate-400">{t.source} → {t.destination}</td>
            </tr>
          ))}
        </Table>
      </Loaded>
    </Page>
  );
};

const PAYMENT_STATUS: Record<string, string> = {
  INVOICE_CREATED: 'To‘lanmagan',
  PAID: 'To‘landi',
  REFUNDED: 'Qaytarildi',
  REFUND_PENDING: 'Qaytarilmoqda',
  FAILED: 'Xato',
};

export const PaymentsSection: React.FC = () => {
  const q = useQuery({ queryKey: ['adm-payments'], queryFn: () => adminApi('/v1/admin/payments') });
  const list: any[] = q.data?.payments ?? [];
  return (
    <Page title="Stars to‘lovlari">
      <Loaded query={q} empty={!list.length} emptyText="Hali to‘lov yo‘q">
        <Table head={['Vaqt', 'Stars', 'Holat', 'Buyurtma', 'Telegram to‘lov ID']}>
          {list.map((p) => (
            <tr key={p.id}>
              <td className="whitespace-nowrap">{when(p.createdAt)}</td>
              <td className="text-amber-300">{p.starsAmount} ★</td>
              <td><Badge tone={p.status === 'PAID' ? 'good' : p.status === 'FAILED' ? 'bad' : 'idle'}>{PAYMENT_STATUS[p.status] ?? p.status}</Badge></td>
              <td className="font-mono text-[11px]">{p.redemptionId}</td>
              <td className="font-mono text-[11px] text-slate-400">{p.telegramPaymentChargeId || '—'}</td>
            </tr>
          ))}
        </Table>
      </Loaded>
    </Page>
  );
};

export const FraudSection: React.FC = () => {
  const { run } = useUi();
  const q = useQuery({ queryKey: ['adm-fraud'], queryFn: () => adminApi('/v1/admin/fraud') });
  const list: any[] = q.data?.events ?? [];
  const resolve = (f: any, status: string, done: string) => run(() => send('PATCH', `/v1/admin/fraud/${f.id}`, { status }), done);
  return (
    <Page title="Shubhali holatlar" note="Tasdiqlash faqat belgilab qo‘yadi. O‘yinchini to‘xtatish uchun “Foydalanuvchilar”da bloklang.">
      <Loaded query={q} empty={!list.length} emptyText="Shubhali holat yo‘q">
        <Table head={['Vaqt', 'O‘yinchi', 'Signal', 'Tafsilot', '']}>
          {list.map((f) => (
            <tr key={f.id}>
              <td className="whitespace-nowrap">{when(f.createdAt)}</td>
              <td>@{f.username}</td>
              <td><Badge tone="bad">{f.severity}</Badge> <span className="text-white">{f.signal}</span></td>
              <td className="max-w-xs break-words font-mono text-[11px] text-slate-400">{JSON.stringify(f.details)}</td>
              <td>
                {f.status === 'OPEN' || f.status === 'REVIEWING' ? (
                  <div className="flex justify-end gap-2">
                    <Button small onClick={() => resolve(f, 'DISMISSED', 'Yopildi')}>Yopish</Button>
                    <Button small tone="danger" onClick={() => resolve(f, 'CONFIRMED', 'Tasdiqlandi')}>Tasdiqlash</Button>
                  </div>
                ) : (
                  <Badge>{f.status === 'CONFIRMED' ? 'Tasdiqlangan' : 'Yopilgan'}</Badge>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Loaded>
    </Page>
  );
};

export const RolesSection: React.FC = () => {
  const q = useQuery({ queryKey: ['adm-roles'], queryFn: () => adminApi('/v1/admin/roles') });
  return (
    <Page title="Admin rollari">
      <Loaded query={q}>
        <div className="grid gap-4 md:grid-cols-2">
          {(q.data?.roles ?? []).map((r: any) => (
            <div key={r.role} className="adm-card space-y-2 rounded-xl p-4">
              <div className="font-semibold text-white">{r.role}</div>
              <div className="text-xs text-slate-300">{r.admins.map((a: any) => a.email).join(', ') || 'Admin yo‘q'}</div>
              <div className="flex flex-wrap gap-1">{r.permissions.map((p: string) => <Badge key={p}>{p}</Badge>)}</div>
            </div>
          ))}
        </div>
      </Loaded>
    </Page>
  );
};

export const AuditSection: React.FC = () => {
  const q = useQuery({ queryKey: ['adm-audit'], queryFn: () => adminApi('/v1/admin/audit') });
  const logs: any[] = q.data?.logs ?? [];
  return (
    <Page title="Jurnal" note="Oxirgi 200 ta admin va tizim amali.">
      <Loaded query={q} empty={!logs.length}>
        <Table head={['Vaqt', 'Kim', 'Amal', 'Nima', 'Sabab', 'Tafsilot']}>
          {logs.map((l) => (
            <tr key={l.id}>
              <td className="whitespace-nowrap">{when(l.createdAt)}</td>
              <td>{l.adminEmail || 'Tizim'}</td>
              <td className="text-white">{l.action}</td>
              <td className="font-mono text-[11px] text-slate-400">{l.targetType}:{l.targetId}</td>
              <td>{l.reason || '—'}</td>
              <td>
                {(l.before || l.after) && (
                  <details>
                    <summary className="cursor-pointer text-slate-300">Ko‘rish</summary>
                    <pre className="mt-2 max-w-md whitespace-pre-wrap break-words text-[11px] text-slate-400">
                      {JSON.stringify({ oldin: l.before, keyin: l.after }, null, 1)}
                    </pre>
                  </details>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Loaded>
    </Page>
  );
};
