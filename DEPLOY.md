# GLITCH PET — serverga joylash

Natija: `https://APP_DOMAIN` — Mini App, API va bot webhooki; `https://ADMIN_DOMAIN` — admin panel.
SSL sertifikatlarni Caddy o'zi oladi va yangilaydi.

## 0. Kerak bo'ladi

- VPS: Ubuntu 22.04/24.04, kamida 2 GB RAM (Docker build uchun), 20 GB disk.
- Domen va ikkita subdomen, masalan `app.sizningdomen.uz` va `admin.sizningdomen.uz`.
- @BotFather'dan bot tokeni.

## 1. DNS

Domen panelida ikkala subdomen uchun **A record** qo'shing, qiymati — serverning IP manzili.
Tekshirish: `ping app.sizningdomen.uz` server IP'sini ko'rsatishi kerak.

## 2. Serverni tayyorlash

```bash
ssh root@SERVER_IP
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

> Docker o'z portlarini ufw'dan chetlab ochadi. Postgres (5432), Redis (6379) va API (4000)
> faqat `127.0.0.1`ga ochilgan, ya'ni tashqaridan ko'rinmaydi.

## 3. Kodni yuklash

Kompyuteringizdan (PowerShell), `node_modules` va `.env`siz:

```powershell
cd "C:\Users\acer\Desktop\GLITCH PET"
tar --exclude=node_modules --exclude=dist --exclude=.env -czf glitchpet.tgz .
scp glitchpet.tgz root@SERVER_IP:/opt/
```

Serverda:

```bash
mkdir -p /opt/glitchpet && cd /opt/glitchpet
tar -xzf /opt/glitchpet.tgz
```

(Yoki GitHub'ga yuklab, serverda `git clone` qiling — keyingi yangilanishlar osonroq bo'ladi.)

## 4. `.env` to'ldirish

```bash
cd /opt/glitchpet
cp .env.production.example .env
nano .env
```

Har bir `<...>` ni haqiqiy qiymat bilan almashtiring. Tasodifiy sirlar uchun:

```bash
openssl rand -hex 32   # TELEGRAM_WEBHOOK_SECRET
openssl rand -hex 48   # JWT_SECRET (bir marta), JWT_REFRESH_SECRET (yana bir marta — boshqa qiymat)
openssl rand -hex 24   # POSTGRES_PASSWORD
```

Muhim:
- `POSTGRES_PASSWORD` birinchi ishga tushirishdan keyin **o'zgartirmang** (baza shu parol bilan yaratiladi).
- Admin parol (`SEED_SUPER_ADMIN_PASSWORD`) faqat birinchi ishga tushirishda yoziladi. Keyin `.env`da
  o'zgartirish bazadagi parolni o'zgartirmaydi.
- Biror qiymat xavfli bo'lsa, API ishga tushmaydi va `docker compose logs api` nima noto'g'riligini aytadi.

```bash
chmod 600 .env
```

## 5. Ishga tushirish

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f api caddy     # Ctrl+C bilan chiqish
```

Kutiladigan loglar: `Postgres persistence on`, `Running on http://localhost:4000 (SANDBOX_MODE=false)`,
Caddy'da `certificate obtained successfully`.

Tekshirish: brauzerda `https://APP_DOMAIN/health` → `{"status":"ok", "sandboxMode": false, ...}`.

## 6. Botni serverga ulash

```bash
docker compose exec api node apps/api/scripts/telegram-setup.mjs
```

Bu webhookni `https://APP_DOMAIN/v1/telegram/webhook` ga o'rnatadi, "Play" menyu tugmasini Mini App'ga
ulaydi va buyruqlar ro'yxatini (en/uz/ru) qo'yadi. Holatni ko'rish:

```bash
docker compose exec api node apps/api/scripts/telegram-setup.mjs --info
```

## 7. BotFather'da Mini App

@BotFather → `/mybots` → botingiz → **Bot Settings → Configure Mini App → Enable Mini App** →
URL: `https://APP_DOMAIN`. (`/start` tugmasi baribir ishlaydi; bu `t.me/BotUsername/app` havolasi uchun.)

## 8. Sinov

1. Telegram'da botga `/start` yozing → xabar va "O'yinni ochish" tugmasi chiqishi kerak.
2. Tugmani bosing → o'yin ochiladi, pet ko'rinadi.
3. `/pet` → pet holati.
4. `https://ADMIN_DOMAIN` → `.env`dagi admin email/parol bilan kiring.
5. `docker compose restart api` → o'yinni qayta oching: progress saqlangan bo'lishi kerak.

## Kundalik ishlar

```bash
# Yangilash (yangi kodni yuklagandan keyin)
docker compose up -d --build

# Loglar
docker compose logs --tail=200 api

# Zaxira nusxa (har kuni cron bilan qilish tavsiya etiladi)
docker compose exec -T postgres pg_dump -U glitchpet glitchpet | gzip > /opt/backup-$(date +%F).sql.gz

# Zaxiradan tiklash
docker compose stop api
gunzip -c /opt/backup-YYYY-MM-DD.sql.gz | docker compose exec -T postgres psql -U glitchpet glitchpet
docker compose start api
```

Kunlik zaxira uchun `crontab -e`:

```
0 4 * * * cd /opt/glitchpet && docker compose exec -T postgres pg_dump -U glitchpet glitchpet | gzip > /opt/backup-$(date +\%F).sql.gz && find /opt -name 'backup-*.sql.gz' -mtime +14 -delete
```

## Muammo bo'lsa

| Belgi | Sabab va yechim |
|---|---|
| `Unsafe production config, API not started` | `.env`da ko'rsatilgan qiymatlarni tuzating, `docker compose up -d` |
| Caddy sertifikat ololmayapti | DNS hali serverga ko'rsatmayapti yoki 80/443 port yopiq |
| Bot javob bermayapti | `telegram-setup.mjs --info` → `Last error`ga qarang |
| `Last error: Wrong response ... 401` | `TELEGRAM_WEBHOOK_SECRET` o'zgargan — skriptni qayta ishga tushiring |
| Mini App "auth" xatosi | `TELEGRAM_BOT_TOKEN` boshqa botniki yoki Mini App boshqa botdan ochilgan |

**Eslatma:** API faqat bitta nusxada ishlaydi (`api` servisini scale qilmang).
