import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { adminApi, send } from '../lib/api';
import { Badge, Button, Field, Input, Loaded, Modal, Page, Table, Tone, fmt, usd, useUi, when } from '../components/ui';

const PLACEMENTS: Record<string, string> = {
  bonus: 'Bonus video',
  expedition_double: '2x SPARK',
  expedition_speedup: 'Tezlatish',
  energy: 'Energiya',
  booster_full_energy: 'To‘liq energiya',
  booster_turbo: 'Turbo',
};
const AD_STATUS: Record<string, [string, Tone]> = {
  VERIFIED: ['Tasdiqlangan', 'good'],
  PENDING: ['Kutilmoqda', 'warn'],
  REJECTED: ['Rad etilgan', 'bad'],
};

const SponsorForm: React.FC<{ sponsor: any | null; onClose: () => void; onSecret: (v: any) => void }> = ({
  sponsor,
  onClose,
  onSecret,
}) => {
  const { run } = useUi();
  const [f, setF] = useState({
    name: sponsor?.name ?? '',
    websiteUrl: sponsor?.websiteUrl ?? '',
    contactEmail: sponsor?.contactEmail ?? '',
    budgetUsd: String(sponsor?.budgetUsd ?? 0),
    paidUsd: String(sponsor?.paidUsd ?? 0),
  });
  const [busy, setBusy] = useState(false);
  const bind = (k: keyof typeof f) => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }),
  });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { ...f, budgetUsd: Number(f.budgetUsd), paidUsd: Number(f.paidUsd), isActive: sponsor?.isActive ?? true };
    let created: any;
    const ok = await run(
      async () => {
        if (sponsor) await send('PATCH', `/v1/admin/sponsors/${sponsor.id}`, body);
        else created = await send('POST', '/v1/admin/sponsors', body);
      },
      sponsor ? 'Homiy saqlandi' : 'Homiy qo‘shildi',
    );
    setBusy(false);
    if (!ok) return;
    onClose();
    if (created) onSecret(created);
  };
  return (
    <Modal title={sponsor ? 'Homiyni tahrirlash' : 'Yangi homiy'} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Nomi"><Input required minLength={2} maxLength={80} {...bind('name')} /></Field>
        <Field label="Sayti"><Input required type="url" placeholder="https://…" {...bind('websiteUrl')} /></Field>
        <Field label="Email"><Input type="email" {...bind('contactEmail')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kelishilgan summa ($)"><Input type="number" min="0" step="0.01" {...bind('budgetUsd')} /></Field>
          <Field label="Haqiqatda to‘lagani ($)" hint="Faqat qo‘lingizga tekkan pulni yozing: daromadga shu qo‘shiladi.">
            <Input type="number" min="0" step="0.01" {...bind('paidUsd')} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" tone="primary" disabled={busy}>{sponsor ? 'Saqlash' : 'Homiy qo‘shish'}</Button>
        </div>
      </form>
    </Modal>
  );
};

export const SponsorsSection: React.FC = () => {
  const { ask, run } = useUi();
  const [form, setForm] = useState<{ sponsor: any | null } | null>(null);
  const [secret, setSecret] = useState<any>(null);
  const q = useQuery({ queryKey: ['adm-sponsors'], queryFn: () => adminApi('/v1/admin/sponsors') });
  const ads = useQuery({ queryKey: ['adm-ads'], queryFn: () => adminApi('/v1/admin/ads') });
  const sponsors: any[] = q.data?.sponsors ?? [];
  const adEvents: any[] = ads.data?.adEvents ?? [];
  const remove = async (s: any) => {
    const yes = await ask({
      title: `“${s.name}” o‘chirilsinmi?`,
      body: 'Homiy va uning webhook kaliti o‘chiriladi, to‘lagan summasi daromad hisobidan chiqadi. Buni qaytarib bo‘lmaydi.',
      confirm: 'O‘chirish',
      danger: true,
    });
    if (yes !== null) await run(() => send('DELETE', `/v1/admin/sponsors/${s.id}`), 'Homiy o‘chirildi');
  };
  return (
    <Page
      title="Homiylar va reklama"
      action={<Button tone="primary" onClick={() => setForm({ sponsor: null })}><Plus className="h-4 w-4" /> Homiy qo‘shish</Button>}
    >
      <Loaded query={q} empty={!sponsors.length} emptyText="Homiy yo‘q. Haqiqiy hamkor topilganda shu yerga qo‘shasiz.">
        <Table head={['Homiy', 'Kelishilgan', 'To‘lagan', 'Konversiya', 'Holat', '']}>
          {sponsors.map((s) => (
            <tr key={s.id}>
              <td>
                <div className="font-semibold text-white">{s.name}</div>
                <div className="text-[11px] text-slate-400">{s.websiteUrl}</div>
              </td>
              <td>{usd(s.budgetUsd)}</td>
              <td className="text-spark">{usd(s.paidUsd)}</td>
              <td>{fmt(s.conversions)}</td>
              <td><Badge tone={s.isActive ? 'good' : 'warn'}>{s.isActive ? 'Faol' : 'O‘chiq'}</Badge></td>
              <td>
                <div className="flex flex-wrap gap-2">
                  <Button small onClick={() => setForm({ sponsor: s })}>Tahrirlash</Button>
                  <Button
                    small
                    onClick={() =>
                      run(
                        () => send('PATCH', `/v1/admin/sponsors/${s.id}`, { ...s, isActive: !s.isActive }),
                        s.isActive ? 'Homiy to‘xtatildi' : 'Homiy yoqildi',
                      )
                    }
                  >
                    {s.isActive ? 'To‘xtatish' : 'Yoqish'}
                  </Button>
                  <Button small tone="danger" onClick={() => remove(s)}>O‘chirish</Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Loaded>

      <h2 className="pt-4 text-sm font-semibold text-white">Oxirgi reklama ko‘rishlari</h2>
      <Loaded query={ads} empty={!adEvents.length} emptyText="Hali reklama ko‘rilmagan">
        <Table head={['Vaqt', 'Joyi', 'Tarmoq', 'Holat', 'Taxminiy', 'Tasdiqlangan']}>
          {adEvents.slice(0, 50).map((a) => {
            const [label, tone] = AD_STATUS[a.verificationStatus] ?? [a.verificationStatus, 'idle' as Tone];
            return (
              <tr key={a.id}>
                <td className="whitespace-nowrap">{when(a.createdAt)}</td>
                <td className="text-white">{PLACEMENTS[a.placement ?? 'bonus'] ?? a.placement}</td>
                <td>{a.providerId}</td>
                <td><Badge tone={tone}>{label}</Badge></td>
                <td>{usd(a.estimatedRevenueUsd)}</td>
                <td className="text-spark">{usd(a.confirmedRevenueUsd)}</td>
              </tr>
            );
          })}
        </Table>
      </Loaded>

      {form && <SponsorForm sponsor={form.sponsor} onClose={() => setForm(null)} onSecret={setSecret} />}
      {secret && (
        <Modal title="Webhook kaliti (faqat hozir ko‘rinadi)" onClose={() => setSecret(null)}>
          <div className="space-y-3 text-sm text-slate-300">
            <p>Webhook ishlatadigan homiyga shu ikkisini bering. Kalitni boshqa hech kimga ko‘rsatmang.</p>
            <Field label="Manzil">
              <Input readOnly value={`${window.location.origin}/v1/webhooks/sponsors/${secret.sponsor.id}`} onFocus={(e) => e.target.select()} />
            </Field>
            <Field label="Kalit"><Input readOnly value={secret.webhookSecret} onFocus={(e) => e.target.select()} /></Field>
            <div className="text-right"><Button tone="primary" onClick={() => setSecret(null)}>Saqlab oldim</Button></div>
          </div>
        </Modal>
      )}
    </Page>
  );
};
