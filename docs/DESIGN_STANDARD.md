# GLITCH PET — Human-Crafted Design Playbook & Anti-AI Standard

This document is the permanent visual & UX standard for GLITCH PET. Every screen, icon, card, and illustration MUST follow these rules so the product feels handcrafted by a senior mobile-game & Telegram product design studio — never robotic or AI-generated.

---

## 1. Strict Anti-AI-Slop Rules (NEVER Do These)
1. **No Rainbow Gradient Icon Boxes:** Never put generic thin-stroke icons inside loud rainbow gradient squares (`from-pink-500 to-rose-600`, `from-amber-400 to-orange-500`) with heavy colored glow shadows. That is the #1 visual tell of AI-generated UI.
2. **No Cyber-Grid Backgrounds or Sci-Fi Clichés:** No background grid lines, no monospace font everywhere, no robotic copy ("SYNCHRONIZING NEURAL LEDGER", "MISSION OPS").
3. **No Raw Line Icons for Collectible Game Items:** Eggs, Creatures, Coins, and Telegram Gifts are **hero collectibles** — they must NEVER be represented by a bare Lucide outline icon (`<Egg />`, `<Gift />`). They must use custom 3D renders or multi-layered 3D-shaded vector studio illustrations with specular highlights, organic shading, and contact shadows.
4. **No Excessive Neon Glows:** Reserve ambient light strictly for the central 3D creature stage and rare reveal moments.

---

## 2. Color & Surface Discipline (v3 — bright toy style)
- **Canvas:** warm cream `#FFF8EE` with a soft sky gradient; text in ink `#2B2240` (soft `#6F6485`, faint `#A79DB8`).
- **Cards:** white, large radius (`rounded-[28px]`), chunky soft shadow — see `.card` in `apps/mini-app/src/index.css`.
- **Candy buttons** (`.btn-*`) with a darker "lip" shadow for a pressable, toy-like feel:
  - Green `#3DD68C` — main action / confirm
  - Pink `#FF7AB6` — joy, gifts
  - Yellow `#FFC93C` — SPARK, rewards
  - Purple `#9B7BFF` — DNA, evolution
  - Blue `#4DB5FF` — energy, sleep
  - Orange `#FF9F43` — food, eggs
- **Type:** `Baloo 2` for headings and numbers, `Nunito` for body text.
- The pet is always the centre of the Home screen; its face reflects mood.

---

## 3. Iconography & Collectible Art Hierarchy
- **Tier 1 — Hero Collectibles (Pets, Eggs, Telegram Gifts):** Studio 3D renders (`/assets/*.jpg`) or bespoke multi-layer shaded 3D illustrations (`EggArt`, `GiftArt`) with realistic top-left key light, rim light, inner translucency, and grounded shadow.
- **Tier 2 — Navigation & Action Icons:** Clean, uniform `1.8px`–`2px` stroke icons inside calm dark-matte containers (`#222633`) with muted tinting (`text-slate-200`, active `text-white` or `text-spark`).
- **Tier 3 — Micro-Badges:** Clean pill chips (`rounded-full`) with high-contrast legible typography (`Inter` + `Outfit` with `tabular-nums`).

---

## 4. Authentic Telegram Mini App UX Patterns
- Native-feeling top profile pill + quick Settings gear (`UZ / RU / EN`).
- Tactile 3D press physics + `Telegram.WebApp.HapticFeedback`.
- Native Telegram Bottom Sheets (`rounded-t-3xl` + centered top grab handle) for confirmations, egg hatching, mission verification, and settings.
- Natural, concise human copy in Uzbek, Russian, and English.
