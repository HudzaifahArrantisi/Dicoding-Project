# Daisuki Inventory — Design System

Dokumen ini menjadi rujukan token desain dan konvensi visual pada aplikasi web Daisuki Inventory (`apps/web/`).

---

## 1. Portal Admin (`.admin-shell` & `--mitra-*`)

Sumber kebenaran token: `apps/web/src/styles/mitra-tokens.css` & `apps/web/src/styles/admin-tokens.css`
Komponen util reusable: `apps/web/src/components/mitra/ui.tsx` & `apps/web/src/components/admin/` (`navigation.tsx`, `ui.tsx`)

### Arah Visual (SaaS Profesional 60-30-10)
Selaras dengan Portal Mitra (rasa Linear, Stripe Dashboard, Vercel) tanpa navy, tanpa gradasi, dan tanpa glow:
- **60% Latar & Permukaan**: `--mitra-bg-app: #FFF8F3` solid (scoped di `.admin-shell` & `.admin-modal`), `--mitra-surface: #FFFFFF` (kartu, modal, input), `--mitra-line: #F1E7DE`.
- **30% Permukaan Sekunder**: `--mitra-surface-2: #FBF3EC` (sidebar desktop, header tabel, chip kategori, panel rincian).
- **10% Aksen Brand**: `--mitra-brand: #D62828` (tombol aksi primer pill, indikator bar aktif `3px` di sidebar, nilai kritis/kerugian, bubble user Chat AI), `--mitra-brand-soft: #FDECEC` & `--mitra-brand-deep: #9B1C1C` (tombol aksi berbahaya seperti *Tarik stok mitra* & *Nonaktifkan*, bukan merah solid).
- **Hierarki Tombol**: Primary = `MitraButton variant="primary"` (merah pill, maks. 1 per area); Secondary = `MitraButton variant="secondary"` (putih + border line); Danger = `AdminDangerButton` (`brand-soft` + `brand-deep` + border halus).
- **Status Semantik**: Hanya melalui chip kecil (`MitraStatusChip`), titik, dan teks kecil — tidak ada banner/blok besar berwarna status dan tidak ada baris tabel zebra biru.
- **Tipografi & Angka**: Display & nominal Rp/statistik menggunakan `Bricolage Grotesque Variable` + `tabular-nums` (dengan `AdminCountUp` pada metrik dashboard yang menghormati `prefers-reduced-motion`).

### Shell & Navigasi Portal Admin
- **Desktop (`>=1024px`)**: Sidebar kiri `248px` (`76px` saat collapsed), latar `surface-2` solid, border kanan `line` tanpa shadow. Item aktif putih + border `line` + indikator bar brand `3px` di kiri. Konten utama `max-w-[1180px]` dengan transisi `.mitra-fade-up`.
- **Mobile (`<1024px`)**: Top app bar `56px` putih (tombol Drawer kiri, judul halaman tengah, Notifikasi kanan), Drawer slide-over kiri ber-overlay blur (akses seluruh 9 menu), serta Floating Bottom Nav melayang (pill putih, 4 menu utama + tombol `Menu`).
- **Loading & Empty/Error State**: Cream-shimmer (`.admin-shimmer`) dan kartu putih bersih berikon bulat `surface-2` yang di-scope di `.admin-shell` tanpa mengubah Portal Mitra.

### Cakupan Halaman Portal Admin (Langkah 1–10)
1. **Stok cabang**: 2 kartu penjualan display `36–40px` + count-up + strip pill 30 hari, 3 kartu kondisi operasional terpisah, 4 kartu stok gudang pusat seragam dengan stepper bulat `40px`, dan daftar cabang `20px` dengan toolbar sticky + 1 chip status + teks muted `Belum update`.
2. **Penarikan**: Header + tombol danger, 4 kartu stat terpisah, tabel *Ringkasan per Periode* bersih (kartu label-nilai di mobile), segmented control `Semua/Menunggu/Dijemput`, select pill, dan kartu riwayat + modal detail `28px`.
3. **Persetujuan & Modal**: Filter status chip pill aktif monokrom `ink` (scroll horizontal mobile), kartu pesanan `20px` (total pcs `ink`, chip `Tanpa foto`, teks muted `Bukti ada`), serta modal bottom-sheet mobile / `28px` desktop dengan header & footer sticky, panel bukti penerimaan border dashed, dan panel `surface-2` rincian produk.
4. **Log pengiriman**: Header + chip jumlah kiriman + tombol `Segarkan` secondary, grid kartu 2/1 kolom dengan 2 tombol aksi secondary `44px`.
5. **Log & Data**: Header + tombol primer `Perbarui analisis`, 6 kartu menu seragam dengan ikon bulat `brand-soft` dan `line-clamp-2` tinggi seragam.
6. **AI Insights**: Meta chip muted + tombol primer `Training model`, 4 kartu insight dengan bar komposisi 1 warna (`ink-muted`) + segmen terbesar `brand`, serta tabel *Analisis seluruh mitra* tanpa scroll vertikal bersarang/zebra biru (berubah menjadi kartu metrik 2×3 di `<768px`).
7. **Chat AI & Notifikasi**: Chat AI Admin selaras dengan Mitra (sapaan maskot, kartu saran putih seragam, bubble user merah solid, input kapsul putih); Modal Notifikasi `28px` dengan ikon bulat `brand-soft`, proteksi `break-words` untuk UUID panjang, dan tombol aksi secondary `44px` full-width di mobile.
8. **Manajemen Mitra**: Header + tombol primer `Tambah mitra`, toolbar search + select pill, bar `Pilih Semua` tipis `surface-2`, kartu mitra `20px` ber-checkbox kustom brand, dan bar aksi massal sticky bawah.

---

## 2. Portal Mitra (`--mitra-*`)

Sumber kebenaran token: `apps/web/src/styles/mitra-tokens.css`
Komponen util reusable: `apps/web/src/components/mitra/ui.tsx`

### Arah Visual (Refinement Clean Pastel 60-30-10)
Tenang, bersih, dan fokus seperti aplikasi modern (Linear, Apple Wallet, Notion): 60% latar solid `#FFF8F3` & putih `#FFFFFF`, 30% krem-peach netral (`--mitra-surface-2: #FBF3EC`), 10% merah brand solid (`--mitra-brand: #D62828`, tanpa gradasi/glow kecuali hero Stok Saya). Warna status (`ok`/`warn`/`crit`) hanya digunakan untuk chip kecil, titik, dan teks status — tidak untuk blok/banner besar.

### Palet Warna (`--mitra-*`)
| Token | Nilai | Kegunaan |
|---|---|---|
| `--mitra-bg-app` | `#FFFFFF` | Latar putih bersih di seluruh tab Portal Mitra (`.mitra-shell`) |
| `--mitra-surface` | `#FFFFFF` | Permukaan kartu, modal, dan input |
| `--mitra-surface-2` | `#FBF3EC` | Permukaan sekunder pastel hangat (panel rincian, kartu produk, stat sekunder) |
| `--mitra-sidebar-bg` | `#FAFAFA` | Latar sidebar percakapan Chat AI yang bersih |
| `--mitra-ink` | `#1B1B2F` | Teks utama, angka statistik, filter chip aktif & Chat AI monokrom |
| `--mitra-ink-muted` | `#6B6B80` | Teks sekunder, subjudul, label kecil |
| `--mitra-line` | `#F1E7DE` | Garis pemisah dan border hangat 1px |
| `--mitra-brand` | `#D62828` | Aksi utama solid, kapsul navigasi aktif (tanpa gradasi/glow) |
| `--mitra-brand-deep` | `#9B1C1C` | Hover primer & teks status kritis |
| `--mitra-brand-soft` | `#FDECEC` | Latar ikon saran Chat AI, hover halus, chip kritis |

### Status Semantik (WCAG AA — Hanya Chip Kecil, Titik & Teks)
- **Aman / Selesai**: `--mitra-status-ok-bg` (`#E6F6EE`) + `--mitra-status-ok-fg` (`#1F7A4D`)
- **Menipis / Peringatan**: `--mitra-status-warn-bg` (`#FFF4DB`) + `--mitra-status-warn-fg` (`#8A5A00`)
- **Habis / Kritis / Ditolak**: `--mitra-status-crit-bg` (`#FDECEC`) + `--mitra-status-crit-fg` (`#9B1C1C`)
- **Netral (`getMitraProductTint`)**: seluruh produk mengembalikan `'surface-2'` (`#FBF3EC`).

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
