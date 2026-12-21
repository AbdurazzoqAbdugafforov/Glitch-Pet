import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminApi, send } from '../lib/api';
import { Badge, Button, Field, Input, Loaded, Modal, Page, Select, Table, Tone, fmt, useUi, when } from '../components/ui';
import { CURRENCY, ORDER_STATUS } from '../lib/labels';

const STATUS: Record<string, [string, Tone]> = {
  ACTIVE: ['Faol', 'good'],
  RESTRICTED: ['Sovg‘a cheklangan', 'warn'],
  SUSPENDED: ['Bloklangan', 'bad'],
};
const PAGE = 100;

const UserStatusBadge: React.FC<{ user: any }> = ({ user }) => {
  const [label, tone] = STATUS[user.status] ?? [user.status, 'idle' as Tone];
  return (
    <span className="inline-flex flex-wrap gap-1">
      {user.isDemo && <Badge>Bot raqib</Badge>}
      {(!user.isDemo || user.status !== 'ACTIVE') && <Badge tone={tone}>{label}</Badge>}
    </span>
  );
};

function useUserActions() {
  const { ask, run } = useUi();
  const setStatus = async (u: any, status: string, title: string, body: string, confirm: string) => {
    const reason = await ask({ title, body, confirm, reason: true, danger: status === 'SUSPENDED' });
    if (reason === null) return false;
    return run(() => send('PATCH', `/v1/admin/users/${u.id}/status`, { status, reason }), `${u.displayName}: ${STATUS[status][0]}`);
  };
  return {
    block: (u: any) =>
      setStatus(
        u,
        'SUSPENDED',
        `${u.displayName} bloklansinmi?`,
        'O‘yinga kira olmaydi, reytingda ko‘rinmaydi va botdan eslatma olmaydi. Ma’lumotlari saqlanadi, istalgan payt blokdan chiqarasiz.',
        'Bloklash',
      ),
    unblock: (u: any) =>
      setStatus(u, 'ACTIVE', `${u.displayName} qayta ochilsinmi?`, 'Hisob avvalgi balansi bilan to‘liq ochiladi.', 'Qayta ochish'),
    restrict: (u: any) =>
      setStatus(
        u,
        'RESTRICTED',
        `${u.displayName} uchun sovg‘alar cheklansinmi?`,
        'O‘ynayveradi, lekin sovg‘a ololmaydi. Shubhali hisobni tekshirayotganda qulay.',
        'Cheklash',
      ),
    remove: async (u: any) => {
      const reason = await ask({
        title: `${u.displayName} o‘chirilsinmi?`,
        body: (
          <>
            Balansi, petlari va butun jarayoni o‘chiriladi, buni <b className="text-white">qaytarib bo‘lmaydi</b>. To‘lovlar tarixi va jurnal qoladi.
            <br />
            <br />
            Bu odam botni yana ochsa, yangi o‘yinchi bo‘lib noldan boshlaydi. Umuman kiritmaslik uchun “Bloklash”ni ishlating.
          </>
        ),
        confirm: 'Butunlay o‘chirish',
        danger: true,
        reason: true,
      });
      if (reason === null) return false;
      return run(() => send('DELETE', `/v1/admin/users/${u.id}`, { reason }), `${u.displayName} o‘chirildi`);
    },
  };
}

const BalanceForm: React.FC<{ user: any }> = ({ user }) => {
  const { run } = useUi();
  const [currency, setCurrency] = useState('GIFT_CREDITS');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const ready = Number.isInteger(n) && n !== 0 && reason.trim().length >= 6;
  return (
    <form
      className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[8rem_9rem_1fr_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await run(
          () =>
            send('POST', '/v1/admin/ledger/adjust', {
              userId: user.id,
              currency,
              amount: n,
              reason: reason.trim(),
              idempotencyKey: `adj_${crypto.randomUUID()}`,
            }),
          `Balans o‘zgardi: ${n > 0 ? '+' : ''}${fmt(n)} ${CURRENCY[currency]}`,
        );
        setBusy(false);
        if (ok) setAmount('');
      }}
    >
      <Field label="Valyuta">
        <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {Object.entries(CURRENCY).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
      </Field>
      <Field label="Miqdor (− ayiradi)">
        <Input type="number" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100 / -100" />
      </Field>
      <Field label="Sabab (kamida 6 harf)" className="col-span-2 sm:col-span-1">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button type="submit" tone="primary" disabled={!ready || busy} className="col-span-2 sm:col-span-1">O‘zgartirish</Button>
    </form>
  );
};

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3 className="mb-2 text-sm font-semibold text-white">{title}</h3>
    {children}
  </section>
);

const UserCard: React.FC<{ user: any; onClose: () => void }> = ({ user, onClose }) => {
  const q = useQuery({ queryKey: ['adm-user', user.id], queryFn: () => adminApi(`/v1/admin/users/${user.id}`), retry: false });
  const act = useUserActions();
  const d = q.data;
  const u = d ? { ...d.user, isDemo: user.isDemo } : user;
  return (
    <Modal wide title={`${user.displayName} (@${user.username})`} onClose={onClose}>
      <Loaded query={q}>
        {d && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <UserStatusBadge user={u} />
              <span className="mr-auto text-xs text-slate-400">Telegram ID: {u.telegramId}</span>
              {u.status === 'ACTIVE' && <Button small onClick={() => act.restrict(u)}>Sovg‘ani cheklash</Button>}
              {u.status !== 'ACTIVE' && <Button small tone="primary" onClick={() => act.unblock(u)}>Qayta ochish</Button>}
              {u.status !== 'SUSPENDED' && <Button small tone="danger" onClick={() => act.block(u)}>Bloklash</Button>}
              <Button
                small
                tone="danger"
                onClick={async () => {
                  if (await act.remove(u)) onClose();
                }}
              >
                O‘chirish
              </Button>
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
              {(
                [
                  ['Ro‘yxatdan o‘tgan', when(u.createdAt)],
                  ['Oxirgi kirish', when(u.lastLoginAt)],
                  ['Ketma-ket kunlar', u.loginStreak],
                  ['Ekspeditsiyalar', u.totalExpeditions],
                  ['Jang: g‘alaba / mag‘lubiyat', `${u.battlesWon} / ${u.battlesLost}`],
                  ['Qaysi reklamadan', u.source ?? '—'],
                  ['Taklif qilgan: faol / jami', `${d.referrals.filter((r: any) => r.isQualified).length} / ${d.referrals.length}`],
                ] as [string, React.ReactNode][]
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-slate-400">{k}</dt>
                  <dd className="mt-0.5 font-semibold text-white">{v}</dd>
                </div>
              ))}
            </dl>

            <Block title="Balans">
              <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {(Object.values(d.wallets) as any[]).map((w) => (
                  <span key={w.currency} className="text-slate-300">
                    {CURRENCY[w.currency] ?? w.currency}: <b className="text-spark">{fmt(w.available)}</b>
                    {w.reserved > 0 && <span className="text-amber-300"> (band: {fmt(w.reserved)})</span>}
                  </span>
                ))}
              </div>
              <BalanceForm user={u} />
            </Block>

            <Block title={`Petlar (${d.pets.length})`}>
              <div className="flex flex-wrap gap-2">
                {d.pets.map((p: any) => (
                  <Badge key={p.id}>{p.nickname} · {p.level}-daraja · kuch {p.power}</Badge>
                ))}
              </div>
            </Block>

            {d.orders.length > 0 && (
              <Block title={`Sovg‘a buyurtmalari (${d.orders.length})`}>
                <Table head={['Sovg‘a', 'Narx', 'Holat', 'Vaqt']}>
                  {d.orders.map((o: any) => (
                    <tr key={o.id}>
                      <td className="text-white">{o.giftName}</td>
                      <td>{fmt(o.paymentAmount ?? o.sparkAmount)} {CURRENCY[o.paymentCurrency] ?? 'SPARK'}</td>
                      <td>{ORDER_STATUS[o.status]?.[0] ?? o.status}</td>
                      <td>{when(o.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </Block>
            )}

            <Block title="Oxirgi harakatlar">
              <Table head={['Tur', 'Miqdor', 'Vaqt']}>
                {d.transactions.slice(0, 20).map((t: any) => (
                  <tr key={t.id}>
                    <td className="text-white">{t.type}</td>
                    <td>{fmt(t.amount ?? t.deltaAvailable)} {CURRENCY[t.currency] ?? t.currency}</td>
                    <td>{when(t.createdAt)}</td>
                  </tr>
                ))}
              </Table>
            </Block>
          </div>
        )}
      </Loaded>
    </Modal>
  );
};

export const UsersSection: React.FC = () => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<any>(null);
  const act = useUserActions();
  const q = useQuery({
    queryKey: ['adm-users', search],
    queryFn: () => adminApi(`/v1/admin/users?q=${encodeURIComponent(search)}`),
    placeholderData: (prev: any) => prev,
  });
  const all: any[] = q.data?.users ?? [];
  const list = all.filter((u) => filter === 'ALL' || u.status === filter);
  return (
    <Page title="Foydalanuvchilar" note="Balans, petlar va tarixni ko‘rish uchun ismini bosing.">
      <div className="flex flex-wrap gap-3">
        <Input
          type="search"
          aria-label="Qidirish"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setShown(PAGE);
          }}
          placeholder="Ism, @username yoki Telegram ID"
          className="w-full sm:w-72"
        />
        <Select aria-label="Holat" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-auto">
          <option value="ALL">Hammasi ({all.length})</option>
          {Object.entries(STATUS).map(([k, [label]]) => (
            <option key={k} value={k}>{label} ({all.filter((u) => u.status === k).length})</option>
          ))}
        </Select>
      </div>
      <Loaded query={q} empty={!list.length} emptyText="Hech kim topilmadi">
        <Table head={['O‘yinchi', 'Telegram ID', 'SPARK', 'Gift Coin', 'Oxirgi kirish', 'Holat', '']}>
          {list.slice(0, shown).map((u) => (
            <tr key={u.id}>
              <td>
                <button type="button" onClick={() => setOpen(u)} className="group cursor-pointer text-left">
                  <span className="block font-semibold text-white underline-offset-2 group-hover:underline">{u.displayName}</span>
                  <span className="text-[11px] text-slate-400">@{u.username}</span>
                </button>
              </td>
              <td className="font-mono">{u.telegramId}</td>
              <td className="whitespace-nowrap text-spark">{fmt(u.spark)}</td>
              <td className="whitespace-nowrap text-amber-300">{fmt(u.giftCredits)}</td>
              <td className="whitespace-nowrap">{when(u.lastLoginAt)}</td>
              <td><UserStatusBadge user={u} /></td>
              <td>
                <div className="flex justify-end gap-2">
                  {u.status === 'ACTIVE' ? (
                    <Button small tone="danger" onClick={() => act.block(u)}>Bloklash</Button>
                  ) : (
                    <Button small tone="primary" onClick={() => act.unblock(u)}>Qayta ochish</Button>
                  )}
                  <Button small tone="danger" onClick={() => act.remove(u)}>O‘chirish</Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
        {list.length > shown && <Button onClick={() => setShown(shown + PAGE)}>Yana ko‘rsatish ({list.length - shown})</Button>}
      </Loaded>
      {open && <UserCard user={open} onClose={() => setOpen(null)} />}
    </Page>
  );
};
