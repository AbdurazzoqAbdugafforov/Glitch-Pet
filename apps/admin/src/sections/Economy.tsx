import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminApi, send } from '../lib/api';
import { Button, Field, Input, Loaded, Page, Table, useUi, when } from '../components/ui';

const GROUPS: [string, [string, string][]][] = [
  ['Reklama', [
    ['adRewardGiftCoins', 'Bitta reklama uchun Gift Coin'],
    ['adRewardSpark', 'Bitta reklama uchun SPARK'],
    ['dailyAdWatchLimit', 'Kuniga bonus reklama soni'],
  ]],
  ['Sovg‘a va takliflar', [
    ['defaultStarsCommission', 'Sovg‘a komissiyasi (Stars), hamma sovg‘aga'],
    ['maxGiftCoinEggDrop', 'Tuxumdan eng ko‘p Gift Coin'],
    ['dailyGiftCoinExpeditionCap', 'Ekspeditsiyadan kuniga Gift Coin'],
    ['referralRewardSpark', 'Taklif uchun SPARK'],
    ['referralRewardDna', 'Taklif uchun DNA'],
    ['referralQualifyingExpeditions', 'Do‘st faol bo‘lishi uchun ekspeditsiya'],
  ]],
  ['Mukofotlar', [
    ['expeditionRewardMultiplier', 'Ekspeditsiya mukofoti (×)'],
    ['battleWinSpark', 'Jangda yutish: SPARK'],
    ['battleWinDna', 'Jangda yutish: DNA'],
    ['battleLossSpark', 'Jangda yutqazish: SPARK'],
  ]],
  ['Narxlar', [
    ['feedCostSpark', 'Boqish narxi (SPARK)'],
    ['upgradeBaseCostSpark', 'Kuchaytirish boshlang‘ich narxi (SPARK)'],
    ['upgradeCostMultiplier', 'Kuchaytirish narxi o‘sishi (×)'],
    ['evolutionBaseCostDna', 'Evolyutsiya narxi (DNA)'],
  ]],
  ['Pet parvarishi', [
    ['hungerDecayPerHour', 'Soatiga och qolish'],
    ['joyDecayPerHour', 'Soatiga kayfiyat tushishi'],
    ['energyRegenPerHour', 'Soatiga energiya tiklanishi'],
    ['sleepEnergyRegenPerHour', 'Uxlaganda soatiga energiya'],
    ['feedHungerGain', 'Boqish: to‘qlik'],
    ['feedXpGain', 'Boqish: XP'],
    ['playJoyGain', 'O‘ynatish: kayfiyat'],
    ['playEnergyCost', 'O‘ynatish: energiya sarfi'],
    ['playXpGain', 'O‘ynatish: XP'],
    ['playCooldownSec', 'O‘ynatish oralig‘i (soniya)'],
    ['cuddleJoyGain', 'Erkalash: kayfiyat'],
    ['cuddleCooldownSec', 'Erkalash oralig‘i (soniya)'],
    ['minMoodToEvolve', 'Evolyutsiya uchun kayfiyat'],
  ]],
];
const NAMED = new Set(GROUPS.flatMap(([, f]) => f.map(([k]) => k)));

export const EconomySection: React.FC = () => {
  const { run } = useUi();
  const q = useQuery({ queryKey: ['adm-economy'], queryFn: () => adminApi('/v1/admin/economy') });
  const cur = q.data?.current;
  const [form, setForm] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  useEffect(() => setForm({}), [cur?.version]);

  const numeric = cur ? Object.keys(cur).filter((k) => typeof cur[k] === 'number' && k !== 'version') : [];
  // Settings added to the game later still show up, under their code name.
  const rest = numeric.filter((k) => !NAMED.has(k)).map((k) => [k, k] as [string, string]);
  const groups = rest.length ? [...GROUPS, ['Boshqa', rest] as (typeof GROUPS)[number]] : GROUPS;
  const changed = Object.entries(form).filter(([k, v]) => v !== '' && Number(v) !== cur?.[k]);

  return (
    <Page title="Iqtisod" note="Faqat o‘zgartirgan qiymatlaringiz saqlanadi va darrov ishlaydi.">
      <Loaded query={q}>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () =>
                send('PATCH', '/v1/admin/economy', {
                  patch: Object.fromEntries(changed.map(([k, v]) => [k, Number(v)])),
                  reason: reason.trim() || 'Admin paneldan',
                }),
              'Yangi qiymatlar saqlandi',
            );
          }}
        >
          {groups.map(([title, fields]) => (
            <section key={title} className="adm-card rounded-xl p-5">
              <h2 className="mb-3 text-sm font-semibold text-white">{title}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {fields
                  .filter(([k]) => numeric.includes(k))
                  .map(([k, label]) => (
                    <Field key={k} label={label}>
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        value={form[k] ?? String(cur[k])}
                        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                      />
                    </Field>
                  ))}
              </div>
            </section>
          ))}
          <div className="adm-card sticky bottom-3 flex flex-wrap items-end gap-3 rounded-xl p-4 shadow-xl">
            <Field label="Izoh" className="min-w-[12rem] flex-1">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nega o‘zgardi" />
            </Field>
            <Button type="submit" tone="primary" disabled={!changed.length}>
              Saqlash{changed.length > 0 && ` (${changed.length})`}
            </Button>
          </div>
        </form>
        <h2 className="pt-4 text-sm font-semibold text-white">Oxirgi versiyalar</h2>
        <Table head={['Versiya', 'Kim', 'Vaqt']}>
          {(q.data?.history ?? []).slice(0, 10).map((h: any) => (
            <tr key={h.version}>
              <td className="text-white">v{h.version}</td>
              <td>{h.updatedBy}</td>
              <td>{when(h.updatedAt)}</td>
            </tr>
          ))}
        </Table>
      </Loaded>
    </Page>
  );
};
