import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ERRORS, adminApi, send } from '../lib/api';
import { BUILTIN_MISSIONS, CURRENCY } from '../lib/labels';
import { Badge, Button, Field, Input, Loaded, Modal, Page, Select, fmt, useUi } from '../components/ui';

const TYPES: Record<string, string> = {
  DAILY: 'Kunlik (har kuni yangilanadi)',
  WEEKLY: 'Haftalik (dushanba yangilanadi)',
  SPECIAL_EVENT: 'Maxsus (bir marta)',
  SPONSORED: 'Hamkor (bir marta)',
};
const METHODS: Record<string, string> = {
  AUTOMATIC_GAME_STATE: 'O‘yindagi harakat (o‘zi tekshiradi)',
  TELEGRAM_CHANNEL_MEMBER: 'Telegram kanalga obuna (o‘zi tekshiradi)',
  MANUAL_REVIEW: 'Havolani ochish (tekshirilmaydi)',
  SIGNED_WEBHOOK_CONVERSION: 'Homiy serveri tasdiqlaydi (webhook)',
};
/** `resets` mirrors MISSION_METRICS on the server: a mission can't repeat faster than its counter. */
const METRICS: Record<string, { label: string; resets: 'day' | 'week' | 'never' }> = {
  dailyTaps: { label: 'Bugun tangani bosish', resets: 'day' },
  dailyCare: { label: 'Bugun petni boqish/o‘ynatish', resets: 'day' },
  dailyExpeditions: { label: 'Bugun ekspeditsiya tugatish', resets: 'day' },
  dailyBattles: { label: 'Bugun jang qilish', resets: 'day' },
  dailyUpgrades: { label: 'Bugun kuchaytirish', resets: 'day' },
  dailyEggsHatched: { label: 'Bugun tuxum ochish', resets: 'day' },
  minStreak: { label: 'Ketma-ket kirgan kunlar', resets: 'day' },
  weeklyWins: { label: 'Shu hafta jangda yutish', resets: 'week' },
  weeklyExpeditions: { label: 'Shu hafta ekspeditsiya', resets: 'week' },
  minReferrals: { label: 'Taklif qilgan faol do‘stlar', resets: 'never' },
  minEvolutionStage: { label: 'Pet evolyutsiya bosqichi', resets: 'never' },
};
const fits = (metric: string, type: string) => {
  const { resets } = METRICS[metric];
  if (type === 'DAILY') return resets === 'day';
  if (type === 'WEEKLY') return resets !== 'never';
  return true;
};
const LANGS = [
  ['uz', 'O‘zbekcha'],
  ['ru', 'Ruscha'],
  ['en', 'Inglizcha'],
] as const;

const metricOf = (m: any) => Object.keys(METRICS).find((k) => m?.verificationConfig?.[k]);
const titleOf = (m: any) => m.titleI18n?.uz || BUILTIN_MISSIONS[m.titleKey] || m.titleI18n?.ru || m.titleI18n?.en || m.titleFallback;

function rule(m: any): string {
  const c = m.verificationConfig ?? {};
  const metric = metricOf(m);
  if (m.verificationMethod === 'AUTOMATIC_GAME_STATE') return metric ? `${METRICS[metric].label}: ${c[metric]}` : 'Sharti yo‘q';
  if (m.verificationMethod === 'TELEGRAM_CHANNEL_MEMBER') return `Obuna: ${c.chatId}`;
  if (m.verificationMethod === 'MANUAL_REVIEW') return `Havola: ${c.url ?? '—'}`;
  return `Homiy: ${m.sponsorName ?? '—'}`;
}

/** Says whether the bot can really check subscriptions in this mission's channel. */
const ChannelStatus: React.FC<{ id: string }> = ({ id }) => {
  const q = useQuery({ queryKey: ['adm-mission-channel', id], queryFn: () => adminApi(`/v1/admin/missions/${id}/channel`), retry: false });
  if (!q.data) return null;
  const { problem } = q.data;
  return (
    <p className={`mt-1 text-xs font-medium ${problem ? 'text-rose-300' : 'text-spark'}`}>
      {problem ? ERRORS[problem] ?? problem : 'Bot bu kanalda obunani tekshira oladi'}
    </p>
  );
};

const MissionForm: React.FC<{ mission: any | null; onClose: () => void }> = ({ mission, onClose }) => {
  const { run } = useUi();
  const cfg = mission?.verificationConfig ?? {};
  const [f, setF] = useState({
    type: (mission?.type ?? 'DAILY') as string,
    title: { uz: '', ru: '', en: '', ...mission?.titleI18n } as Record<string, string>,
    description: { uz: '', ru: '', en: '', ...mission?.descriptionI18n } as Record<string, string>,
    rewardCurrency: (mission?.rewardCurrency ?? 'SPARK') as string,
    rewardAmount: String(mission?.rewardAmount ?? 500),
    bonusDna: String(mission?.bonusDna ?? 0),
    verificationMethod: (mission?.verificationMethod ?? 'AUTOMATIC_GAME_STATE') as string,
    metric: metricOf(mission) ?? 'dailyTaps',
    target: String(cfg[metricOf(mission) ?? ''] ?? 50),
    chatId: String(cfg.chatId ?? ''),
    url: String(cfg.url ?? ''),
    sponsorId: String(cfg.sponsorId ?? ''),
    limit: mission?.globalMaxCompletions ? String(mission.globalMaxCompletions) : '',
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((prev) => ({ ...prev, ...patch }));
  const sponsors = useQuery({ queryKey: ['adm-sponsors'], queryFn: () => adminApi('/v1/admin/sponsors') });
  const metrics = Object.keys(METRICS).filter((k) => fits(k, f.type));
  const metric = fits(f.metric, f.type) ? f.metric : metrics[0];
  const builtIn = mission && !String(mission.code).startsWith('custom_');
  const method = f.verificationMethod;
  // Only a private channel (id like -100…) needs its own invite link.
  const publicChannel = method === 'TELEGRAM_CHANNEL_MEMBER' && !f.chatId.trim().startsWith('-');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const url = f.url.trim() || undefined;
    const body = {
      type: f.type,
      title: f.title,
      description: f.description,
      rewardCurrency: f.rewardCurrency,
      rewardAmount: Number(f.rewardAmount),
      bonusDna: Number(f.bonusDna || 0),
      verificationMethod: method,
      globalMaxCompletions: f.limit ? Number(f.limit) : null,
      ...(method === 'AUTOMATIC_GAME_STATE' && { metric, target: Number(f.target) }),
      ...(method === 'TELEGRAM_CHANNEL_MEMBER' && { chatId: f.chatId.trim() || undefined, url: publicChannel ? undefined : url }),
      ...(method === 'MANUAL_REVIEW' && { url }),
      ...(method === 'SIGNED_WEBHOOK_CONVERSION' && { sponsorId: f.sponsorId || undefined, url }),
    };
    const ok = await run(
      () => (mission ? send('PATCH', `/v1/admin/missions/${mission.id}`, body) : send('POST', '/v1/admin/missions', body)),
      mission ? 'Vazifa saqlandi' : 'Vazifa qo‘shildi, o‘yinda ko‘rinadi',
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal wide title={mission ? `Tahrirlash: ${titleOf(mission)}` : 'Yangi vazifa'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <div className="space-y-3">
          {LANGS.map(([code, label]) => (
            <div key={code} className="grid gap-3 sm:grid-cols-2">
              <Field label={`Nomi (${label})`}>
                <Input
                  value={f.title[code]}
                  maxLength={80}
                  onChange={(e) => set({ title: { ...f.title, [code]: e.target.value } })}
                  placeholder={builtIn ? 'Hozirgi matn qoladi' : undefined}
                />
              </Field>
              <Field label={`Tavsif (${label})`}>
                <Input
                  value={f.description[code]}
                  maxLength={200}
                  onChange={(e) => set({ description: { ...f.description, [code]: e.target.value } })}
                  placeholder={builtIn ? 'Hozirgi matn qoladi' : undefined}
                />
              </Field>
            </div>
          ))}
          <p className="text-[11px] text-slate-400">
            {builtIn
              ? 'Bo‘sh qoldirilgan tilda o‘yindagi tayyor matn ko‘rinadi. Shartni o‘zgartirsangiz, matnni ham yangilang.'
              : 'Bitta til yetarli: qolgan tillarda o‘sha matn ko‘rinadi.'}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Turi">
            <Select value={f.type} onChange={(e) => set({ type: e.target.value })}>
              {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Qanday bajariladi">
            <Select value={method} onChange={(e) => set({ verificationMethod: e.target.value })}>
              {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>

          {method === 'AUTOMATIC_GAME_STATE' && (
            <>
              <Field label="Shart">
                <Select value={metric} onChange={(e) => set({ metric: e.target.value })}>
                  {metrics.map((k) => <option key={k} value={k}>{METRICS[k].label}</option>)}
                </Select>
              </Field>
              <Field label="Nechta">
                <Input type="number" min="1" step="1" required value={f.target} onChange={(e) => set({ target: e.target.value })} />
              </Field>
            </>
          )}
          {method === 'TELEGRAM_CHANNEL_MEMBER' && (
            <Field label="Kanal" hint="Avval botni shu kanalga admin qiling, aks holda vazifa saqlanmaydi. Yopiq kanal uchun -100… ID yozing.">
              <Input required value={f.chatId} onChange={(e) => set({ chatId: e.target.value })} placeholder="@kanal yoki https://t.me/kanal" />
            </Field>
          )}
          {method === 'SIGNED_WEBHOOK_CONVERSION' && (
            <Field label="Homiy" hint={sponsors.data?.sponsors.length ? undefined : 'Avval “Homiylar va reklama” bo‘limida homiy qo‘shing.'}>
              <Select required value={f.sponsorId} onChange={(e) => set({ sponsorId: e.target.value })}>
                <option value="">Tanlang</option>
                {(sponsors.data?.sponsors ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          )}
          {method !== 'AUTOMATIC_GAME_STATE' && !publicChannel && (
            <Field
              label="Havola"
              hint={method === 'MANUAL_REVIEW' ? 'Mukofot tekshiruvsiz beriladi, shuning uchun kichik mukofot qo‘ying.' : undefined}
            >
              <Input
                type="url"
                required={method === 'MANUAL_REVIEW'}
                value={f.url}
                onChange={(e) => set({ url: e.target.value })}
                placeholder="https://…"
              />
            </Field>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Mukofot">
            <Input type="number" min="1" step="1" required value={f.rewardAmount} onChange={(e) => set({ rewardAmount: e.target.value })} />
          </Field>
          <Field label="Valyuta">
            <Select value={f.rewardCurrency} onChange={(e) => set({ rewardCurrency: e.target.value })}>
              {Object.entries(CURRENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Qo‘shimcha DNA">
            <Input type="number" min="0" step="1" value={f.bonusDna} onChange={(e) => set({ bonusDna: e.target.value })} />
          </Field>
          <Field label="Umumiy limit">
            <Input type="number" min="1" step="1" value={f.limit} onChange={(e) => set({ limit: e.target.value })} placeholder="Cheksiz" />
          </Field>
        </div>

        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" tone="primary" disabled={busy}>{mission ? 'Saqlash' : 'Vazifa qo‘shish'}</Button>
        </div>
      </form>
    </Modal>
  );
};

export const MissionsSection: React.FC = () => {
  const { ask, run } = useUi();
  const [form, setForm] = useState<{ mission: any | null } | null>(null);
  const q = useQuery({ queryKey: ['adm-missions'], queryFn: () => adminApi('/v1/admin/missions') });
  const missions: any[] = q.data?.missions ?? [];

  const remove = async (m: any) => {
    const yes = await ask({
      title: `“${titleOf(m)}” o‘chirilsinmi?`,
      body: 'Vazifa o‘yindan butunlay yo‘qoladi, buni qaytarib bo‘lmaydi. Berilgan mukofotlar o‘yinchilarda qoladi. Vaqtincha yashirish uchun “To‘xtatish” yetarli.',
      confirm: 'O‘chirish',
      danger: true,
    });
    if (yes !== null) await run(() => send('DELETE', `/v1/admin/missions/${m.id}`), 'Vazifa o‘chirildi');
  };

  return (
    <Page
      title="Vazifalar"
      note="O‘zgarishlar o‘yinda darrov ishlaydi."
      action={<Button tone="primary" onClick={() => setForm({ mission: null })}><Plus className="h-4 w-4" /> Vazifa qo‘shish</Button>}
    >
      <Loaded query={q} empty={!missions.length} emptyText="Vazifa yo‘q. “Vazifa qo‘shish”ni bosing.">
        {Object.entries(TYPES).map(([type, label]) => {
          const list = missions.filter((m) => m.type === type);
          if (!list.length) return null;
          return (
            <section key={type}>
              <h2 className="mb-2 text-sm font-semibold text-slate-300">{label}</h2>
              <div className="adm-card divide-y divide-[#232838] rounded-xl">
                {list.map((m) => {
                  const active = m.status === 'ACTIVE';
                  return (
                    <div key={m.id} className="flex flex-wrap items-center gap-3 p-4">
                      <div className="min-w-[14rem] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`font-semibold ${active ? 'text-white' : 'text-slate-400'}`}>{titleOf(m)}</span>
                          <Badge tone={active ? 'good' : 'warn'}>{active ? 'Ishlayapti' : 'To‘xtatilgan'}</Badge>
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          {rule(m)} · <span className="text-spark">+{fmt(m.rewardAmount)} {CURRENCY[m.rewardCurrency]}</span>
                          {m.bonusDna > 0 && ` +${m.bonusDna} DNA`} · {fmt(m.realCompletions)} marta bajarilgan
                        </div>
                        {m.verificationMethod === 'TELEGRAM_CHANNEL_MEMBER' && <ChannelStatus id={m.id} />}
                      </div>
                      <div className="flex gap-2">
                        <Button small onClick={() => setForm({ mission: m })}>Tahrirlash</Button>
                        <Button
                          small
                          onClick={() =>
                            run(
                              () => send('PATCH', `/v1/admin/missions/${m.id}/status`, { status: active ? 'PAUSED' : 'ACTIVE' }),
                              active ? 'Vazifa to‘xtatildi' : 'Vazifa yoqildi',
                            )
                          }
                        >
                          {active ? 'To‘xtatish' : 'Yoqish'}
                        </Button>
                        <Button small tone="danger" onClick={() => remove(m)}>O‘chirish</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </Loaded>
      {form && <MissionForm mission={form.mission} onClose={() => setForm(null)} />}
    </Page>
  );
};
