# Daisuki Inventory — Design System

Dokumen ini menjadi rujukan token desain dan konvensi visual pada aplikasi web Daisuki Inventory (`apps/web/`).

---

## 1. Core & Portal Admin (`apps/web/src/styles.css`)

- **Latar & Permukaan**: `--color-paper` (`#f6f7f9`), `--color-surface` (`#ffffff`), `--color-line` (`#dde1e8`)
- **Tinta & Primer**: `--color-ink-950` (`#0a0e24`), `--color-ink-900` (`#141b3d`), `--color-ink-700` (`#26336b`), `--color-ink-500` (`#4a5ba8`), `--color-muted` (`#5b6272`)
- **Status Stok**: `--color-ok` (`#1e8e4e`), `--color-warn` (`#f5b700`), `--color-crit` (`#c62828`), `--color-stale` (`#8a91a3`)
- **Tipografi**: `--font-display` (`Bricolage Grotesque Variable`), `--font-sans` (`Figtree Variable`), angka wajib `tabular-nums`.

---

## 2. Portal Mitra (`--mitra-*`)

Sumber kebenaran token: `apps/web/src/styles/mitra-tokens.css`
Komponen util reusable: `apps/web/src/components/mitra/ui.tsx`

### Arah Visual
Friendly, hangat, modern, dan ceria seperti brand snack: latar cream hangat (`#FFF7F0`) dengan 2 blob ambient halus, kartu super rounded (`24px`–`32px`), angka besar tebal (`Bricolage Grotesque`), tint pastel per kategori produk, aksen merah Daisuki (`#D62828`), dan navigasi melayang (*glassmorphism*).

### Palet Warna (`--mitra-*`)
| Token | Nilai | Kegunaan |
|---|---|---|
| `--mitra-bg-app` | `#FFF7F0` | Latar utama portal Mitra (`.mitra-shell`) |
| `--mitra-surface` | `#FFFFFF` | Permukaan kartu, sheet, dan modal |
| `--mitra-sidebar-bg` | `#FBEFE4` | Latar sidebar percakapan Chat AI |
| `--mitra-ink` | `#1B1B2F` | Teks utama dan angka statistik |
| `--mitra-ink-muted` | `#6B6B80` | Teks sekunder, subjudul, label kecil |
| `--mitra-line` | `#F0E6DC` | Garis pemisah dan border hangat |
| `--mitra-brand` | `#D62828` | Aksi utama, kapsul navigasi aktif, brand merah Daisuki |
| `--mitra-brand-deep` | `#9B1C1C` | Hover primer, gradasi gelap, teks kritis |
| `--mitra-brand-soft` | `#FFE3E3` | Latar hover lembut, status kritis/ditolak |
| `--mitra-accent-yellow` | `#FFC93C` | Chip cepat `+10`/`+20`, badge notifikasi aktif |
| `--mitra-accent-orange` | `#FF8A3D` | Titik status menipis/waspada |

### Tint Kategori Produk
| Token | Nilai | Kategori Produk (`getMitraProductTint`) |
|---|---|---|
| `--mitra-tint-sky` | `#D9ECFF` | Keripik Pisang Rasa Coklat |
| `--mitra-tint-peach` | `#FFE1CC` | Basreng Daun Jeruk |
| `--mitra-tint-butter` | `#FFF1B8` | Makaroni Daun Jeruk |
| `--mitra-tint-lavender` | `#E6DDFB` | Seblak Jadul Instan |
| `--mitra-tint-mint` | `#CFF3E0` | Status aman, stok masuk, banner sukses |

### Status Semantik (WCAG AA)
- **Aman / Selesai**: `--mitra-status-ok-bg` (`#CFF3E0`) + `--mitra-status-ok-fg` (`#115E38`)
- **Menipis / Menunggu**: `--mitra-status-warn-bg` (`#FFF1B8`) + `--mitra-status-warn-fg` (`#7A4600`)
- **Habis / Kritis / Ditolak**: `--mitra-status-crit-bg` (`#FFE3E3`) + `--mitra-status-crit-fg` (`#9B1C1C`)
- **Disetujui / Info**: `--mitra-status-info-bg` (`#D9ECFF`) + `--mitra-status-info-fg` (`#0C4A6E`)
- **Dipacking**: `--mitra-status-pack-bg` (`#E6DDFB`) + `--mitra-status-pack-fg` (`#4C1D95`)
- **Dalam Pengiriman**: `--mitra-status-ship-bg` (`#FFE1CC`) + `--mitra-status-ship-fg` (`#9A3412`)

### Radius & Shadow
- `--mitra-radius-input`: `16px`
- `--mitra-radius-card`: `24px`
- `--mitra-radius-modal`: `28px`
- `--mitra-radius-panel`: `32px`
- `--mitra-radius-pill`: `999px`
- `--mitra-shadow-brand`: `0 10px 30px -12px rgba(214, 40, 40, 0.25)`
- `--mitra-shadow-card`: `0 4px 20px -6px rgba(27, 27, 47, 0.06), 0 1px 3px rgba(27, 27, 47, 0.04)`
- `--mitra-shadow-float`: `0 12px 32px -8px rgba(27, 27, 47, 0.14), 0 2px 8px rgba(27, 27, 47, 0.05)`

### Tipografi & Motion
- **Body**: `--mitra-font-sans` (`Plus Jakarta Sans`)
- **Display & Angka**: `--mitra-font-display` (`Bricolage Grotesque Variable`), `tabular-nums`
- **Utilitas**: `.mitra-page-title` (`28–32px / 700`), `.mitra-stat-value` (`28–40px / 800`), `.mitra-eyebrow` (`11–12px uppercase`)
- **Animasi**: `200–300ms`, `--mitra-ease: cubic-bezier(0.22, 1, 0.36, 1)`, `.mitra-fade-up`, `.mitra-stagger-1..6`, `.mitra-press` (`scale(0.97)`), `.mitra-lift`, `.mitra-shimmer`, seluruhnya mematuhi `prefers-reduced-motion`.

### Komponen Util (`@/components/mitra/ui`)
- `MitraCard`, `MitraStatusChip`, `MitraButton`, `MitraStatBlock`, `MitraSectionHeader`, `getMitraProductTint`.

### Komponen Bersama dengan Tema Opsional (`theme="mitra"`)
Agar tampilan Portal Admin tetap utuh 100%, komponen bersama berikut mendukung prop opsional `theme?: 'default' | 'mitra'`:
- `BatchDetailModal` (`apps/web/src/components/inventory/batch-detail-modal.tsx`): modal bottom-sheet mobile / modal `28px` desktop untuk rincian log stok.
- `RegionPicker` (`apps/web/src/components/inventory/region-picker.tsx`): grup Wilayah dalam panel cream hangat dengan input `48px` radius `16px`.
- `ChatQuotaBar` (`apps/web/src/components/inventory/chat-quota-bar.tsx`): kartu kuota chat dengan progress bar `8px` bergradasi hijau→kuning→merah.

### Cakupan Halaman Portal Mitra (Tahap 0–8)
- **Navigasi & Shell**: Floating glass vertical pill desktop (`>=1024px`) & floating bottom bar mobile (`<1024px`, label adaptif pada `360px` agar tidak terpotong).
- **Stok Saya**: Hero merah gradasi + 2 kartu *liquid glass* dengan count-up, sheet putih `-mt-6` radius `32px`, strip 4 chip pastel stok pusat, carousel kartu produk bertint dengan stepper bulat & sticky save bar.
- **Pesan (Ajukan Restock)**: Grid 2×2 desktop / 1 kolom mobile, status terpilih border brand + badge qty, chip kuning `+10`/`+20`, bar ringkasan sticky mobile.
- **Lacak & Modal Detail**: Filter chip horizontal sesuai warna status, kartu PO radius `24px` dengan strip status `4px` + progress stepper tipis, modal bottom-sheet mobile dengan thumbnail produk & area upload dashed.
- **Log Stok & Modal Rincian**: Segmented control pill Kalender/Daftar, 3 kartu stat pastel (scroll-snap mobile), week picker, daftar log berikon panah bulat, dan `BatchDetailModal theme="mitra"`.
- **Profil Mitra**: Form card `32px` dengan header gradasi peach→cream, avatar `96px` ber-ring putih, input `48px` berlabel fokus brand, dan `RegionPicker theme="mitra"`.
- **Chat AI Mitra**: Sidebar `#FBEFE4`, kartu kuota `8px`, empty state sapaan gradasi + 4 kartu saran pastel, bubble user brand / AI putih, serta input kapsul melayang.
