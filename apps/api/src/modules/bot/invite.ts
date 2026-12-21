import type { UserRecord } from '../../common/store.service';

export type Lang = 'uz' | 'ru' | 'en';

export function toLang(raw?: string): Lang {
  const l = (raw || 'en').slice(0, 2).toLowerCase();
  return l === 'uz' || l === 'ru' ? l : 'en';
}

/** What a friend reads next to the invite picture, and the button under it. */
export const INVITE_MESSAGE: Record<Lang, { text: string; button: string }> = {
  uz: {
    text: "Men GLITCH PET o'ynayapman, menga qo'shil! 🐾\nPetingni boqib, birinchi ekspeditsiyasini tugat, ikkalamiz ham bonus olamiz.",
    button: "🐾 O'yinga kirish",
  },
  ru: {
    text: 'Я играю в GLITCH PET, присоединяйся! 🐾\nЗаведи питомца, заверши первую экспедицию, и бонус получим мы оба.',
    button: '🐾 Войти в игру',
  },
  en: {
    text: "I'm playing GLITCH PET, join me! 🐾\nRaise a pet and finish its first expedition: we both get a bonus.",
    button: '🐾 Join the game',
  },
};

export function inviteLink(user: Pick<UserRecord, 'referralCode'>): string {
  const bot = (process.env.TELEGRAM_BOT_USERNAME || 'GlitchPetBot').trim().replace(/^@/, '');
  return `https://t.me/${bot}?start=ref_${user.referralCode}`;
}

/** Opens Telegram's chat picker with the invite text. */
export function inviteShareUrl(user: Pick<UserRecord, 'referralCode'>, lang: Lang): string {
  return `https://t.me/share/url?url=${encodeURIComponent(inviteLink(user))}&text=${encodeURIComponent(INVITE_MESSAGE[lang].text)}`;
}
