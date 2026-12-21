import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { adminApi, send } from '../lib/api';
import { Badge, Button, Field, Input, Loaded, Modal, Page, Select, Table, fmt, useUi } from '../components/ui';

const CATEGORIES = ['COMMON', 'RARE', 'EPIC', 'LEGENDARY', 'LIMITED_EDITION'];
const IMAGES = ['cyber-bear', 'neon-heart', 'glitch-trophy', 'obsidian-diamond', 'genesis-crown'];
const MODES: Record<string, string> = {
  MANUAL_FULFILLMENT: 'Qo‘lda yuboraman',
  TELEGRAM_API: 'Bot o‘zi yuboradi',
  UNAVAILABLE: 'Berilmaydi',
};
const REQS: [string, string][] = [
  ['minQualifiedReferrals', 'Faol do‘stlar'],
  ['minPetLevel', 'Pet darajasi'],
  ['minEvolutionStage', 'Evolyutsiya bosqichi'],
  ['minBattlesWon', 'Yutgan janglar'],
  ['minLoginStreak', 'Ketma-ket kunlar'],
];

const GiftForm: React.FC<{ gift: any | null; onClose: () => void }> = ({ gift, onClose }) => {
  const { run } = useUi();
  const [f, setF] = useState<Record<string, string>>({
    name: gift?.name ?? '',
    description: gift?.description ?? '',
    category: gift?.category ?? 'RARE',
    imageKey: gift?.imageKey ?? IMAGES[0],
    giftCoinPrice: String(gift?.giftCoinPrice ?? 100),
    starsCommission: String(gift?.starsCommission ?? 25),
    procurementCostStars: String(gift?.procurementCostStars ?? 25),
    fulfillmentMode: gift?.fulfillmentMode ?? 'MANUAL_FULFILLMENT',
    telegramGiftId: gift?.telegramGiftId ?? '',
    remainingStock: gift ? String(gift.remainingStock ?? '') : '10',
  });
  const [req, setReq] = useState<Record<string, string>>(
    Object.fromEntries(REQS.map(([k]) => [k, String(gift?.requirements?.[k] ?? 0)])),
  );
  const [busy, setBusy] = useState(false);
  const bind = (k: string) => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value }),
  });
  const num = { type: 'number', step: '1' } as const;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      name: f.name,
      description: f.description,
      category: f.category,
      imageKey: f.imageKey,
      giftCoinPrice: Number(f.giftCoinPrice),
      starsCommission: Number(f.starsCommission),
      procurementCostStars: Number(f.procurementCostStars),
      fulfillmentMode: f.fulfillmentMode,
      telegramGiftId: f.telegramGiftId.trim() || null,
      remainingStock: f.remainingStock === '' ? null : Number(f.remainingStock),
      requirements: { ...gift?.requirements, ...Object.fromEntries(REQS.map(([k]) => [k, Number(req[k] || 0)])) },
      ...(!gift && { isEnabled: true }),
    };
    const ok = await run(
      () => (gift ? send('PATCH', `/v1/admin/gifts/${gift.id}`, body) : send('POST', '/v1/admin/gifts', body)),
      gift ? 'Sovg‘a saqlandi' : 'Sovg‘a qo‘shildi',
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal wide title={gift ? 'Sovg‘ani tahrirlash' : 'Yangi sovg‘a'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nomi"><Input required minLength={2} maxLength={80} {...bind('name')} /></Field>
          <Field label="Tavsif"><Input maxLength={400} {...bind('description')} /></Field>
          <Field label="Toifa">
            <Select {...bind('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
          </Field>
          <Field label="Rasm">
            <Select {...bind('imageKey')}>
              {Array.from(new Set([...IMAGES, f.imageKey])).map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Yetkazish">
            <Select {...bind('fulfillmentMode')}>
              {Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Telegram gift ID" hint="Bot o‘zi yuborishi uchun kerak. Bo‘sh bo‘lsa, qo‘lda yuborasiz.">
            <Input {...bind('telegramGiftId')} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Narxi (Gift Coin)"><Input {...num} min="1" required {...bind('giftCoinPrice')} /></Field>
          <Field label="Komissiya (Stars)"><Input {...num} min="1" required {...bind('starsCommission')} /></Field>
          <Field label="Tannarxi (Stars)"><Input {...num} min="0" required {...bind('procurementCostStars')} /></Field>
          <Field label="Qoldiq (dona)"><Input {...num} min="0" placeholder="Cheksiz" {...bind('remainingStock')} /></Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-white">Olish uchun shartlar (0 = shart yo‘q)</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {REQS.map(([k, label]) => (
              <Field key={k} label={label}>
                <Input {...num} min="0" value={req[k]} onChange={(e) => setReq({ ...req, [k]: e.target.value })} />
              </Field>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" tone="primary" disabled={busy}>{gift ? 'Saqlash' : 'Sovg‘a qo‘shish'}</Button>
        </div>
      </form>
    </Modal>
  );
};

export const GiftsSection: React.FC = () => {
  const { ask, run } = useUi();
  const [form, setForm] = useState<{ gift: any | null } | null>(null);
  const q = useQuery({ queryKey: ['adm-gifts'], queryFn: () => adminApi('/v1/admin/gifts') });
  const gifts: any[] = q.data?.gifts ?? [];
  const remove = async (g: any) => {
    const yes = await ask({
      title: `“${g.name}” o‘chirilsinmi?`,
      body: 'Sovg‘a do‘kondan butunlay yo‘qoladi, buni qaytarib bo‘lmaydi. Eski buyurtmalar tarixi qoladi.',
      confirm: 'O‘chirish',
      danger: true,
    });
    if (yes !== null) await run(() => send('DELETE', `/v1/admin/gifts/${g.id}`), 'Sovg‘a o‘chirildi');
  };
  return (
    <Page title="Sovg‘alar" action={<Button tone="primary" onClick={() => setForm({ gift: null })}><Plus className="h-4 w-4" /> Sovg‘a qo‘shish</Button>}>
      <Loaded query={q} empty={!gifts.length}>
        <Table head={['Sovg‘a', 'Narxi', 'Komissiya', 'Qoldiq', 'Yetkazish', 'Holat', '']}>
          {gifts.map((g) => (
            <tr key={g.id}>
              <td>
                <div className="font-semibold text-white">{g.name}</div>
                <div className="text-[11px] text-slate-400">{g.category}</div>
              </td>
              <td className="whitespace-nowrap text-amber-300">{fmt(g.giftCoinPrice)} Gift Coin</td>
              <td className="whitespace-nowrap">{g.starsCommission} ★</td>
              <td className="whitespace-nowrap">{g.remainingStock ?? '∞'}{g.reservedStock > 0 && ` (band: ${g.reservedStock})`}</td>
              <td>{g.fulfillmentMode === 'TELEGRAM_API' && !g.telegramGiftId ? MODES.MANUAL_FULFILLMENT : MODES[g.fulfillmentMode]}</td>
              <td><Badge tone={g.isEnabled ? 'good' : 'warn'}>{g.isEnabled ? 'Sotuvda' : 'Yashirilgan'}</Badge></td>
              <td>
                <div className="flex flex-wrap gap-2">
                  <Button small onClick={() => setForm({ gift: g })}>Tahrirlash</Button>
                  <Button
                    small
                    onClick={() =>
                      run(
                        () => send('PATCH', `/v1/admin/gifts/${g.id}`, { isEnabled: !g.isEnabled }),
                        g.isEnabled ? 'Sovg‘a yashirildi' : 'Sovg‘a sotuvga qo‘yildi',
                      )
                    }
                  >
                    {g.isEnabled ? 'Yashirish' : 'Sotuvga qo‘yish'}
                  </Button>
                  <Button small tone="danger" onClick={() => remove(g)}>O‘chirish</Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Loaded>
      {form && <GiftForm gift={form.gift} onClose={() => setForm(null)} />}
    </Page>
  );
};
