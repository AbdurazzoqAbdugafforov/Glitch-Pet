# GLITCH PET — Render + Neon'ga joylash (bepul)

Natija: bitta manzil, masalan `https://glitchpet.onrender.com`
- `/` — Mini App, `/admin/` — admin panel, `/v1/...` — API, `/v1/telegram/webhook` — bot.
- Ma'lumotlar Neon Postgres'da. Bot webhooki, "Play" tugmasi va buyruqlar har ishga tushishda **avtomatik** ulanadi.

## 1. Neon (baza)

1. https://neon.tech → ro'yxatdan o'ting → **New Project** (region: *Europe (Frankfurt)*).
2. **Connection string**ni nusxalang (`postgresql://...neon.tech/neondb?sslmode=require`).
   **Pooled emas, Direct** ulanishni tanlang ("Connection pooling" o'chirilgan holatdagi satr).

## 2. GitHub

Kod GitHub'da bo'lishi kerak (private repo tavsiya etiladi). Papkada git allaqachon tayyor:

```powershell
cd "C:\Users\acer\Desktop\GLITCH PET"
git remote add origin git@github.com:USERNAME/glitch-pet.git
git push -u origin main
```

(Avval github.com'da bo'sh **private** repo yarating, README qo'shmang.)

## 3. Render

1. https://render.com → GitHub bilan kiring.
2. **New → Blueprint** → repo'ni tanlang. Render `render.yaml`ni o'qiydi.
3. So'raladigan qiymatlar:
   | Kalit | Qiymat |
   |---|---|
   | `DATABASE_URL` | Neon connection string |
   | `TELEGRAM_BOT_TOKEN` | @BotFather tokeni |
   | `TELEGRAM_BOT_USERNAME` | bot username, `@`siz |
   | `SEED_SUPER_ADMIN_EMAIL` | admin panelga kirish emaili |
   | `SEED_SUPER_ADMIN_PASSWORD` | o'zingizning parolingiz, 12+ belgi |

   JWT va webhook sirlarini Render o'zi yaratadi.
4. **Apply**. Birinchi build ~5–8 daqiqa. Logda shular chiqishi kerak:
   `Postgres persistence on`, `Webhook set: https://.../v1/telegram/webhook`, `Running on ... (SANDBOX_MODE=false)`.

> Servis nomi `glitchpet` band bo'lsa, Render manzilga qo'shimcha qo'shadi (`glitchpet-abcd.onrender.com`).
> Kod manzilni o'zi aniqlaydi (`RENDER_EXTERNAL_URL`), hech narsa yozish shart emas.

## 4. Uxlab qolmasligi uchun ping

Bepul servis 15 daqiqa so'rovsiz qolsa uxlaydi (bot ~1 daqiqa kechikadi, eslatmalar to'xtaydi).

https://uptimerobot.com (yoki https://cron-job.org) → **New monitor**:
- Type: **HTTP(s)**
- URL: `https://SIZNING-MANZIL.onrender.com/health`
- Interval: **5 daqiqa**

`/health` bazaga murojaat qilmaydi, shuning uchun Neon'ning bepul soatlari sarflanmaydi.
Bitta servis 24/7 ≈ 744 soat; Render bepul limiti oyiga 750 soat — **boshqa bepul servis ishlatmang**.

## 5. BotFather'da Mini App (ixtiyoriy)

@BotFather → `/mybots` → bot → **Bot Settings → Configure Mini App → Enable** → URL: `https://SIZNING-MANZIL.onrender.com`.
(`t.me/BotUsername/app` havolasi uchun. `/start` tugmasi buning-siz ham ishlaydi.)

## 6. Sinov

1. Botga `/start` → xabar va "O'yinni ochish" tugmasi.
2. Tugmani bosing → o'yin ochiladi.
3. `https://SIZNING-MANZIL.onrender.com/admin/` → admin email/parol bilan kiring.
4. Render'da **Manual Deploy → Restart** → o'yinni qayta oching: progress saqlangan bo'lishi kerak.

## Yangilash

`git push` → Render avtomatik qayta build qiladi. Deploy paytida yangi nusxa bazani "egallaydi",
eskisi yozishni to'xtatadi: deploy vaqtida bir-ikki soniyalik o'yin harakati yo'qolishi mumkin, to'lovlar emas.

## Zaxira

Neon qisqa muddatli tiklash tarixini saqlaydi (bepul tarifda bir necha soat), shuning uchun vaqti-vaqti bilan qo'lda nusxa oling:

```powershell
pg_dump "NEON_CONNECTION_STRING" > backup.sql
```

## Cheklovlar (bepul tarif)

- Render bepul servisni istalgan vaqtda qayta ishga tushirishi mumkin — ma'lumot Neon'da, yo'qolmaydi.
- 512 MB xotira, 0.1 CPU: bir necha yuz faol o'yinchigacha yetadi. O'ssa — Starter tarif (~7$/oy).
- Neon bepul: 0.5 GB.

## Muammo bo'lsa

| Belgi | Yechim |
|---|---|
| Logda `Unsafe production config` | Ko'rsatilgan env qiymatini Render → Environment'da tuzating |
| `Telegram auto-setup failed: ... Unauthorized` | `TELEGRAM_BOT_TOKEN` noto'g'ri |
| Bot javob bermayapti | Logda `Webhook set` bormi? Pinger ishlayaptimi? |
| `ECONNREFUSED` / `password authentication failed` | `DATABASE_URL`ni Neon'dan qayta nusxalang |
| Admin paroli ishlamayapti | Parol faqat birinchi ishga tushishda yoziladi; env'ni o'zgartirish bazadagisini o'zgartirmaydi |
