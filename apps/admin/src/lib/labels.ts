import type { Tone } from '../components/ui';

export const CURRENCY: Record<string, string> = { SPARK: 'SPARK', DNA: 'DNA', GIFT_CREDITS: 'Gift Coin' };

export const ORDER_STATUS: Record<string, [string, Tone]> = {
  CREATED: ['Yaratildi', 'idle'],
  WAITING_FOR_STARS: ['Stars kutilmoqda', 'idle'],
  PAYMENT_CONFIRMED: ['To‘landi', 'warn'],
  COINS_RESERVED: ['To‘landi', 'warn'],
  PROCESSING: ['Yuborishingiz kerak', 'warn'],
  DELIVERED: ['Yetkazildi', 'good'],
  FAILED: ['Xato', 'bad'],
  REFUND_PENDING: ['Stars qaytarilmadi', 'bad'],
  REFUNDED: ['Pul qaytarildi', 'idle'],
  CANCELLED: ['Bekor qilindi', 'idle'],
};

/** Uzbek names of the built-in missions, as the game shows them. */
export const BUILTIN_MISSIONS: Record<string, string> = {
  'missions.daily_login.title': 'Salom berish',
  'missions.daily_taps.title': 'Tanga yig‘uvchi',
  'missions.daily_upgrade.title': 'Kuchaytirish',
  'missions.daily_battle.title': 'Arena jangchisi',
  'missions.daily_care.title': 'G‘amxo‘r do‘st',
  'missions.daily_expedition.title': 'Kichik sayyoh',
  'missions.weekly_expeditions.title': 'Katta sayyoh',
  'missions.weekly_battles.title': 'Arena yulduzi',
  'missions.sponsor_channel.title': 'Kanalga qo‘shiling',
  'missions.hatch_egg.title': 'Tuxum ochish',
  'missions.invite_3.title': '3 do‘st olib keling',
  'missions.invite_5.title': 'Eng zo‘r jamoa',
  'missions.invite_10.title': 'Jamoa yetakchisi',
  'missions.invite_20.title': 'Glitch elchisi',
  'missions.invite_35.title': 'Tarmoq me’mori',
  'missions.invite_50.title': 'Genesis afsonasi',
  'missions.event_genesis.title': 'Ilk evolyutsiya',
};
