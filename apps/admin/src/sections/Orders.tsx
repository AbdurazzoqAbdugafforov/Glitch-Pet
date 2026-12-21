import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ERRORS, adminApi, send } from '../lib/api';
import { CURRENCY, ORDER_STATUS } from '../lib/labels';
import { Badge, Button, Loaded, Page, Table, Tone, fmt, useUi, when } from '../components/ui';

export const OrdersSection: React.FC = () => {
  const { ask, run } = useUi();
  const q = useQuery({ queryKey: ['adm-orders'], queryFn: () => adminApi('/v1/admin/orders') });
  const orders: any[] = q.data?.orders ?? [];
  const deliver = async (o: any) => {
    const yes = await ask({
      title: 'Sovg‘ani yubordingizmi?',
      body: `“${o.giftName}” @${o.username ?? o.userId} ga Telegram orqali yuborilgan bo‘lsa, tasdiqlang. O‘yinchining band qilingan Gift Coinlari yechiladi va unga xabar boradi.`,
      confirm: 'Ha, yubordim',
    });
    if (yes !== null) await run(() => send('POST', `/v1/admin/orders/${o.id}/fulfill`), 'Buyurtma yakunlandi');
  };
  const reject = async (o: any) => {
    const reason = await ask({
      title: 'Buyurtma rad etilsinmi?',
      body: `Gift Coin va ${o.starsCommission} ★ komissiya o‘yinchiga qaytariladi.`,
      confirm: 'Rad etish va qaytarish',
      danger: true,
      reason: true,
    });
    if (reason !== null) await run(() => send('POST', `/v1/admin/orders/${o.id}/reject`, { reason }), 'Buyurtma rad etildi');
  };
  return (
    <Page title="Sovg‘a buyurtmalari" note="“Yuborishingiz kerak” holatidagilar sizni kutyapti.">
      <Loaded query={q} empty={!orders.length} emptyText="Hali buyurtma yo‘q">
        <Table head={['O‘yinchi', 'Sovg‘a', 'Narxi', 'Komissiya', 'Vaqt', 'Holat', '']}>
          {orders.map((o) => {
            const [label, tone] = ORDER_STATUS[o.status] ?? [o.status, 'idle' as Tone];
            return (
              <tr key={o.id}>
                <td>{o.username ? `@${o.username}` : 'O‘chirilgan'}</td>
                <td className="font-semibold text-white">{o.giftName}</td>
                <td className="whitespace-nowrap">{fmt(o.paymentAmount ?? o.sparkAmount)} {CURRENCY[o.paymentCurrency] ?? 'SPARK'}</td>
                <td className="whitespace-nowrap">{o.starsCommission} ★</td>
                <td className="whitespace-nowrap">{when(o.createdAt)}</td>
                <td>
                  <Badge tone={tone}>{label}</Badge>
                  {o.failureReason && <div className="mt-1 max-w-[16rem] text-[11px] text-slate-400">{ERRORS[o.failureReason] ?? o.failureReason}</div>}
                </td>
                <td>
                  <div className="flex justify-end gap-2">
                    {o.status === 'PROCESSING' && (
                      <>
                        <Button small tone="primary" onClick={() => deliver(o)}>Yubordim</Button>
                        <Button small tone="danger" onClick={() => reject(o)}>Rad etish</Button>
                      </>
                    )}
                    {o.status === 'REFUND_PENDING' && (
                      <Button
                        small
                        onClick={() =>
                          run(
                            () => send('POST', `/v1/admin/orders/${o.id}/reject`, { reason: 'Stars refund retry' }),
                            'Stars qaytarishga yana urinildi, holatini tekshiring',
                          )
                        }
                      >
                        Stars qaytarishni takrorlash
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      </Loaded>
    </Page>
  );
};
