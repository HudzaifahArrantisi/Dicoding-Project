# Daisuki Inventory  B2B Inventory & Order Management

Platform manajemen inventaris dan pemesanan restock multi-tenant B2B antara **Admin Daisuki Pusat** dan **Mitra Cabang** (hotel, kafe, restoran, dan minimarket).

---

## Tech Stack

| Kategori | Teknologi & Framework | Keterangan |
|---|---|---|
| **Runtime & Monorepo** | ![Bun](https://img.shields.io/badge/Bun-000000?style=flat-square&logo=bun&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) | Bun Monorepo workspace & runtime berkecepatan tinggi |
| **Frontend Web** | ![React](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white) | TanStack Start, Tailwind v4, TanStack Query |
| **Backend API** | ![ElysiaJS](https://img.shields.io/badge/ElysiaJS-000000?style=flat-square&logo=elysia&logoColor=white) ![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-C5F74F?style=flat-square&logo=drizzle&logoColor=black) | Bun runtime, Jose JWT, End-to-end Type Safety (Eden Treaty) |
| **Database** | ![Neon PostgreSQL](https://img.shields.io/badge/Neon_PostgreSQL-00E599?style=flat-square&logo=postgresql&logoColor=black) | Serverless PostgreSQL via connection pooling |
| **Data Science & AI** | ![Python](https://img.shields.io/badge/Python_3.10+-3776AB?style=flat-square&logo=python&logoColor=white) ![Scikit-Learn](https://img.shields.io/badge/scikit--learn-F7931E?style=flat-square&logo=scikit-learn&logoColor=white) | Multi-Factor Naive Bayes, Text Filtering, & Demand Forecasting |

---

## Arsitektur RAG & Alur Kerja LLM (Sebelum Training hingga User Prompt)

Sistem AI pada **Daisuki Inventory** menggabungkan **Retrieval-Augmented Generation (RAG)**, **klasifikasi Machine Learning lokal (`daisuki.pkl`)**, dan **data operasional real-time PostgreSQL** untuk menghasilkan asisten cerdas yang akurat dan bebas halusinasi.

Berikut adalah diagram alir (*flowchart*) menyeluruh dari persiapan data sebelum training hingga respons diterima pengguna:

```mermaid
flowchart TD
    %% Subgraph 1: Sebelum Training
    subgraph P1 ["Fase 1: Persiapan Data dan Sanitasi (Sebelum Training)"]
        D1["Dokumen Referensi Mentah: Karya Ilmiah Hudzaifah, Jurnal 1-5, PDF, DOCX"]
        D2["Data Profil dan SOP Perusahaan: Profil Daisuki, SOP, Kamus Intent"]
        D3["Data Analisis Historis: JSON Analitik dan CSV Handoff dari PostgreSQL"]
        
        P_NORM["Normalisasi dan Sanitasi Teks: Pembersihan spasi PDF dan penyamaran data sensitif PII"]
        P_CHUNK["Pemotongan Dokumen (Chunking): Pemisah Section dan potongan ~1.500 karakter"]
        
        D1 --> P_NORM
        D2 --> P_NORM
        D3 --> P_NORM
        P_NORM --> P_CHUNK
    end

    %% Subgraph 2: Training & Indexing
    subgraph P2 ["Fase 2: Training, Indexing dan Kebijakan Hak Akses"]
        T_VECT["Ekstraksi Fitur TF-IDF: N-gram kata kunci domain dan istilah ilmiah"]
        T_MODEL["Pelatihan Model Klasifikasi: Multinomial Naive Bayes untuk Intensi dan Prediksi Risiko"]
        T_POLICY["Pemisahan Kebijakan Akses RAG: Dokumen Publik Mitra vs Dokumen Privat Admin"]
        T_EXPORT["Serialisasi Artefak: Pembentukan daisuki.pkl dan Dokumen Markdown Publik"]
        
        P_CHUNK --> T_VECT
        T_VECT --> T_MODEL
        T_MODEL --> T_POLICY
        T_POLICY --> T_EXPORT
    end

    %% Subgraph 3: Runtime & Context Aggregation
    subgraph P3 ["Fase 3: Runtime Background Worker dan Agregasi Konteks"]
        W_WORKER["Python Inference Worker: Menjaga model daisuki.pkl aktif di RAM (IPC stdin/stdout)"]
        API_CORE["ElysiaJS Backend API Engine: Modul asisten cerdas terintegrasi JWT"]
        DB_LIVE[("Neon PostgreSQL Real-time: Ready stock pusat, stok cabang, pesanan diproses")]
        DB_MEM[("Memori Sesi Percakapan: Ringkasan riwayat sesi dan sliding window pesan")]
        
        T_EXPORT -.->|Dimuat saat worker startup| W_WORKER
        W_WORKER <-->|Pertukaran data inferensi via JSON| API_CORE
        DB_LIVE -->|Data mutasi dan stok riil terkini| API_CORE
        DB_MEM -->|Konteks percakapan aktif| API_CORE
    end

    %% Subgraph 4: User Prompt & Augmented Retrieval
    subgraph P4 ["Fase 4: User Prompt, Pre-Guardrails dan RAG Assembly"]
        USER["Pengguna: Mitra Cabang atau Admin Pusat"]
        UI_CHAT["Antarmuka Chat Web: Tab Chat AI dengan Multi-Sesi dan Saran Cepat"]
        
        G_PRE["Pre-Guardrails dan Isolasi Tenant: Pencegahan Prompt Injection dan Validasi Hak Akses Cabang"]
        RAG_RETRIEVE["Hybrid RAG Retrieval: Vektor TF-IDF daisuki.pkl dan Pencarian Cuplikan Markdown"]
        PROMPT_BUILD["Penyusunan Augmented Prompt: Penggabungan Fakta DB, Hasil ML, RAG, dan Memori"]
        
        USER -->|Kirim Pertanyaan atau Perintah| UI_CHAT
        UI_CHAT -->|Permintaan HTTP REST / SSE| API_CORE
        API_CORE --> G_PRE
        G_PRE --> RAG_RETRIEVE
        RAG_RETRIEVE --> PROMPT_BUILD
    end

    %% Subgraph 5: LLM Inference & Post-Verification
    subgraph P5 ["Fase 5: Eksekusi LLM, Grounding Check dan Presentasi"]
        LLM_CALL["LLM Gateway Eksternal: 9Router / Google Gemini / Groq Cloud"]
        G_POST["Post-Guardrails dan Grounding Check: Verifikasi angka stok riil dan anti-halusinasi nomor PO"]
        FALLBACK["Local Deterministic Fallback: Jawaban faktual langsung jika LLM timeout atau offline"]
        UI_OUT["Presentasi Respons: Rendering Markdown, Tabel Data, dan Badge Status"]
        
        PROMPT_BUILD --> LLM_CALL
        LLM_CALL -->|Berhasil mendapatkan respons| G_POST
        LLM_CALL -.->|Gagal atau Timeout| FALLBACK
        G_POST -->|Lolos verifikasi fakta| UI_OUT
        FALLBACK --> UI_OUT
        UI_OUT --> UI_CHAT
        UI_OUT -.->|Penyimpanan ringkasan sesi| DB_MEM
    end
```

### Tahapan Alur Kerja Sistem RAG Daisuki:

1. **Fase 1: Persiapan Data & Sanitasi (Sebelum Training)**
   - Dokumen sumber berupa naskah ilmiah (*Karya Ilmiah Hudzaifah Ar-Rantisi* dan jurnal referensi), profil perusahaan, SOP inventaris, kamus intensi pengguna, serta data historis PostgreSQL dibaca dan dinormalisasi.
   - Dilakukan sanitasi otomatis: teks PDF yang terpecah per kata disatukan kembali, watermark dibersihkan, dan informasi sensitif (PII seperti nomor kontak/email korespondensi) disamarkan.
   - Dokumen dipecah menjadi potongan (*chunks*) terstruktur per bagian (`\n---\n`) berukuran ~1.500 karakter dengan tetap mempertahankan tabel empiris dan terminologi domain.

2. **Fase 2: Training, Indexing & Kebijakan Hak Akses**
   - Skrip training mengekstraksi bobot kata menggunakan TF-IDF (unigram & bigram) untuk kata kunci operasional dan penelitian (`nlp`, `sgd`, `mbg`, `sentiment`, `logistic regression`, `rop`, `safety stock`).
   - Melatih model klasifikasi **Multinomial Naive Bayes** untuk membedakan intensi percakapan dan memprediksi risiko kehabisan stok cabang (*urgent_restock*, *regular_order*, *normal*).
   - Menerapkan kebijakan batas akses (*RAG policy*): dokumen yang disetujui publik diekspor ke `.public.md` untuk Mitra Toko, sedangkan naskah privat dan data internal diindeks khusus untuk Admin Pusat.
   - Seluruh bobot, kamus, dan classifier diserialisasi ke dalam satu artefak model biner `daisuki.pkl`.

3. **Fase 3: Runtime Background Worker & Agregasi Konteks**
   - Backend ElysiaJS menjalankan proses latar belakang Python (`inference_worker.py`) menggunakan `Bun.spawn` yang menjaga model `daisuki.pkl` tetap aktif di RAM agar inferensi berjalan instan (< 50ms) tanpa overhead pembacaan berkas berulang.
   - API secara langsung melakukan agregasi data terkini dari Neon PostgreSQL: stok ready gudang pusat, kuantitas riil cabang, status buffer dinamis, pesanan yang sedang menunggu persetujuan, dan pengiriman aktif.
   - Memori percakapan memuat riwayat 4–6 pesan terakhir ditambah ringkasan padat sesi terdahulu dari PostgreSQL.

4. **Fase 4: User Prompt, Pre-Guardrails & RAG Assembly**
   - Ketika pengguna (Mitra atau Admin) mengirimkan pesan melalui UI chat:
     - **Pre-Guardrails** memvalidasi token JWT pengguna, menegakkan isolasi tenant (Mitra hanya dapat melihat data cabangnya sendiri, Admin memiliki akses jaringan penuh), dan menyaring upaya *prompt injection* atau pertanyaan di luar lingkup.
     - **Hybrid Retrieval** mencocokkan intensi pengguna via `daisuki.pkl`, mengambil skor prediksi risiko, dan mengambil hingga 4 cuplikan dokumen Markdown yang paling relevan.
     - **Penyusunan Prompt Terpadu (*Augmented Prompt*)**: Menggabungkan fakta operasional JSON database, hasil prediksi model Naive Bayes, cuplikan naskah RAG, dan ringkasan riwayat ke dalam format prompt terstruktur.

5. **Fase 5: Eksekusi LLM, Grounding Check & Presentasi**
   - Prompt dikirimkan ke LLM (9Router, Gemini, atau Groq) dengan streaming SSE untuk respon yang interaktif.
   - **Post-Guardrails & Grounding Verification**: Memastikan jawaban LLM tidak mengarang angka kuantitas stok atau nomor pesanan yang tidak ada di fakta database.
   - **Fallback Deterministik**: Jika layanan LLM eksternal mengalami gangguan atau melampaui batas waktu (*timeout*), mesin fallback lokal secara otomatis menyusun jawaban faktual langsung dari database dan dokumen RAG tanpa membiarkan pengguna menunggu pesan error kosong.
   - Respons akhir dirender secara kaya di frontend React dengan format Markdown, tabel data HTML responsif, dan chip saran pertanyaan berikutnya.

---

## Penyetelan Hyperparameter & Peningkatan Kinerja Model

Untuk memastikan seluruh model Machine Learning di **Daisuki Inventory** tidak sekadar menggunakan konfigurasi *default*, dilakukan **penyetelan hyperparameter (*hyperparameter tuning*)** menggunakan `GridSearchCV` + `StratifiedKFold` / `KFold` Cross-Validation serta evaluasi **sebelum vs sesudah tuning** pada dataset operasional aktual Daisuki.

### 1. Model Prediksi Risiko Stockout & Proyeksi Sisa Hari (`data-science/src/stockout_model.py`)
Evaluasi menggunakan *time-based train-test split* anti-*data leakage* (424 pasangan mitra-produk pada periode awal 80% untuk latih, 424 pasangan pada periode akhir 20% untuk uji, dengan 14 fitur prediktor).

- **Ruang Pencarian (`GridSearchCV`, 5-Fold Stratified CV, metrik `f1_macro`):**
  - `RandomForestClassifier`: `n_estimators` ∈ `{100, 200}`, `max_depth` ∈ `{6, 10, 14, None}`, `min_samples_split` ∈ `{2, 5}`, `min_samples_leaf` ∈ `{1, 2, 4}`, `class_weight` ∈ `{"balanced", "balanced_subsample"}`
  - `RandomForestRegressor`: `n_estimators` ∈ `{100, 200}`, `max_depth` ∈ `{6, 10, 14, None}`, `min_samples_leaf` ∈ `{1, 2, 4}` (metrik `neg_mean_absolute_error`)
- **Hyperparameter Terbaik:**
  - Classifier: `class_weight="balanced"`, `max_depth=6`, `min_samples_leaf=2`, `min_samples_split=2`, `n_estimators=100` (CV Macro F1 = `0.9984`)
  - Regressor: `max_depth=14`, `min_samples_leaf=2`, `n_estimators=100` (CV MAE = `0.0470 hari`)

| Model / Tahap | Akurasi | Macro Precision | Macro Recall | Macro F1-Score | Recall Kelas Kritis |
|---|---:|---:|---:|---:|---:|
| Rule-Based Heuristic Baseline | 1,89% | 0,0128 | 0,3750 | 0,0248 | 0,00% |
| Gaussian Naive Bayes (Default & Tuned) | 2,59% | 0,3366 | 0,5000 | 0,3397 | 0,00% |
| Random Forest Classifier (**Sebelum Tuning / Default**) | 29,48% | 0,6674 | 0,6746 | 0,4890 | 27,38% |
| **Random Forest Classifier (Sesudah Tuning — Pemenang)** | **99,06%** *(+69,58%)* | **0,9420** | **0,8742** | **0,9031** *(+0,4141)* | **99,76%** *(+72,38%)* |

| Proyeksi Sisa Hari (Regresi) | MAE (Hari) | WAPE |
|---|---:|---:|
| Random Forest Regressor (**Sebelum Tuning / Default**) | 0,7803 hari | 77,99% |
| **Random Forest Regressor (Sesudah Tuning)** | **0,7124 hari** *(-0,0679 hari)* | **71,20%** *(-6,79%)* |

- **Pengaruh Tuning:** Pembatasan kedalaman pohon (`max_depth=6`, `min_samples_leaf=2`) menekan *overfitting* pada periode historis awal, sementara `class_weight="balanced"` menyeimbangkan bobot kelas risiko kritis sehingga **Recall Kelas Kritis melonjak dari 27,38% menjadi 99,76%** (meminimalkan *false negative* agar cabang yang terancam kehabisan stok dalam *lead time* pabrik 5–7 hari tidak terlewat).

### 2. Model Klasifikasi Risiko & Intensi Chat AI `daisuki.pkl` (`ai/retraining/train.py`)
Evaluasi menggunakan 5-Fold `StratifiedKFold` `GridSearchCV` pada pipeline `CountVectorizer` + `MultinomialNB` dengan ruang pencarian `ngram_range` ∈ `{(1,1), (1,2)}`, `min_df` ∈ `{1, 2}`, dan `alpha` ∈ `{0.05, 0.1, 0.25, 0.5, 1.0, 2.0}`.

| Sub-Model `daisuki.pkl` | Konfigurasi | CV Accuracy | CV Macro F1-Score | Peningkatan (Delta) |
|---|---|---:|---:|---|
| **Risk Classifier** (424 sampel, 3 kelas) | Baseline (`ngram=(1,1)`, `alpha=1.0`) | 79,01% | 0,7352 | — |
| **Risk Classifier (Tuned)** | `ngram=(1,2)`, `min_df=1`, `alpha=0.05` | **95,76%** | **0,9555** | **+16,75% Acc / +0,2203 F1** |
| **Intent Classifier** (225 sampel, 13 kelas) | Baseline (`ngram=(1,1)`, `alpha=1.0`) | 68,44% | 0,5716 | — |
| **Intent Classifier (Tuned)** | `ngram=(1,1)`, `min_df=1`, `alpha=0.25` | **69,33%** | **0,5907** | **+0,89% Acc / +0,0191 F1** |

- **Pengaruh Tuning:**
  - Penambahan bigram `ngram_range=(1, 2)` + penurunan *Laplace smoothing* (`alpha=0.05`) membuat model risiko memahami pasangan kata kunci stok (mis. frasa status kritis vs aman) sehingga F1-Macro naik tajam **+0,2203**.
  - Penyesuaian `alpha=0.25` pada *Intent Classifier* mengurangi bias pemerataan (*over-smoothing*) pada 13 kelas intensi percakapan sehingga pertanyaan Mitra & Admin lebih tepat diarahkan ke fitur/konteks yang relevan.

### 3. Model Segmentasi Profil Mitra (`data-science/src/partner_clustering.py`)
Dilakukan penyetelan jumlah klaster `k` (`2..5`, `n_init=15..20`) dengan perbandingan algoritma **K-Means vs DBSCAN** serta *feature engineering* pola konsumsi harian (`weekend_share`, `midweek_share`, `daily_cv`) pada seluruh 106 mitra.

| Algoritma & Parameter | Silhouette Score (↑ lebih baik) | Davies-Bouldin Index (↓ lebih baik) | Kesimpulan Operasional |
|---|---:|---:|---|
| DBSCAN (`eps=0.5`, `min_samples=2..3`) | — *(100% noise)* | — | Ditolak: membuang cabang aktif sebagai *noise* |
| K-Means (`k=2`) | 0,9207 | 0,6195 | Terlalu kasar (hanya memisah 2 grup) |
| K-Means (`k=3`) | 0,9263 | 0,3881 | Memisahkan pola dasar dengan cukup baik |
| **K-Means (`k=4`, Optimal)** | **0,9433** | **0,3767** | Memetakan tepat **Tipe A (Akhir Pekan)**, **Tipe B (Stabil Harian)**, **Tipe C (Tengah Minggu)**, dan **Inaktif** |
| K-Means (`k=5`) | 0,9520 | 0,2857 | Memecah sub-kelompok kecil di luar 4 profil jadwal kirim |

- **Pengaruh Tuning & Feature Engineering:** Penambahan fitur pola hari (`weekend_share`, `midweek_share`, `daily_cv`) dan pemilihan `k=4` pada K-Means menghasilkan separasi klaster tinggi (**Silhouette 0,9433**, **DBI 0,3767**) tanpa membuang cabang aktif sebagai *noise*, sehingga jadwal pengiriman armada pabrik dapat disusun sesuai profil konsumsi masing-masing cabang.

---

## Panduan Setup Cepat (Mulai dari Nol)

Pastikan sudah menginstal **[Git](https://git-scm.com/)** dan **[Bun](https://bun.sh/)** di komputer Anda.  
*(Wajib menggunakan runtime **Bun**. Jangan gunakan npm, yarn, atau pnpm).*

### 1. Clone Repository & Masuk ke Folder
```bash
git clone https://github.com/HudzaifahArrantisi/Dicoding-Project.git daisuki-inventory
cd daisuki-inventory
```

### 2. Install Dependensi
Jalankan perintah ini di root folder untuk menginstal seluruh dependensi workspace:
```bash
bun install
```

### 3. Konfigurasi File Environment (.env)

Salin template file `.env.example` ke `.env`:

**Windows (PowerShell):**
```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env
```

**Linux / macOS / Git Bash:**
```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

Buka dan sesuaikan file berikut:
- **`apps/api/.env`**:
  ```env
  PORT=3001
  DATABASE_URL=postgresql://<user>:<password>@<host-neon>/neondb?sslmode=require
  WEB_ORIGIN=http://localhost:3000
  JWT_SECRET=daisuki-super-secret-key-min-32-characters-change-in-production

  # --- Konfigurasi Python Worker (daisuki.pkl) ---
  DAISUKI_PYTHON_BIN=python
  # Opsional: override path berkas model jika di luar lokasi default (ai/data/mainbrain/models/daisuki.pkl)
  DAISUKI_MODEL_PATH=

  # --- Konfigurasi Layanan LLM & Chatbot Cerdas RAG ---
  LLM_ENABLED=true
  LLM_BASE_URL=
  LLM_TUNNEL_URL=
  LLM_API_KEY=sk-your-llm-api-key-here
  LLM_MODEL=daisuki
  LLM_TIMEOUT_MS=35000
  LLM_LOCAL_TIMEOUT_MS=15000
  LLM_TUNNEL_TIMEOUT_MS=10000
  ASSISTANT_RELAXED_CHAT=true
  ```
  *(Ambil connection string `DATABASE_URL` dari dashboard [Neon DB](https://neon.tech) pada menu **Connect**).*

  #### Rincian Variabel Konfigurasi LLM & AI (`apps/api/.env`):

  | Variabel | Tipe / Nilai Default | Keterangan & Panduan Setup |
  |---|---|---|
  | `LLM_ENABLED` | `true` / `false` (default: `true`) | Mengaktifkan remote LLM. Jika diset `false`, chatbot tetap berfungsi menggunakan *deterministic local fallback* tanpa memanggil API eksternal. |
  | `LLM_BASE_URL` | URL (default: `http://localhost:20128/v1`) | Endpoint API gateway yang kompatibel dengan protokol OpenAI (`/chat/completions`). |
  | `LLM_TUNNEL_URL` | URL (opsional) | Endpoint URL tunnel publik cadangan (failover otomatis jika endpoint lokal gagal). Kosongkan jika tidak memakai tunnel. |
  | `LLM_API_KEY` | String | API Key otentikasi ke penyedia model LLM (9Router, Google AI Studio, atau Groq). |
  | `LLM_MODEL` | String (default: `daisuki`) | Identifier model yang dituju (misal: `daisuki`, `gemini-1.5-flash`, atau `llama-3.3-70b-versatile`). |
  | `LLM_TIMEOUT_MS` | Angka ms (default: `35000`) | Batas waktu tunggu panggilan LLM dalam milidetik (maksimum 120.000 ms). Jika timeout tercapai, sistem langsung merespons dengan data faktual lokal. |
  | `LLM_LOCAL_TIMEOUT_MS` | Angka ms (default: `15000`) | Batas waktu percobaan endpoint lokal ketika `LLM_TUNNEL_URL` juga tersedia. Setelah batas ini, API mencoba tunnel dengan sisa waktu `LLM_TIMEOUT_MS`. |
  | `LLM_TUNNEL_TIMEOUT_MS` | Angka ms (default: `10000`) | Batas waktu percobaan tunnel agar tunnel yang tidak merespons tidak menahan chat sampai batas waktu total. |
  | `ASSISTANT_RELAXED_CHAT` | `true` / `false` (default: `true`) | Saat bernilai `true`, asisten merespons pertanyaan umum dan obrolan kasual dengan ramah layaknya chatbot biasa. Saat `false`, filter guardrail ketat diaktifkan hanya untuk topik inventaris dan penelitian. |
  | `DAISUKI_PYTHON_BIN` | String (default: `python`) | Path binary Python yang digunakan untuk menjalankan worker inferensi `daisuki.pkl`. Di server produksi dapat diarahkan ke virtual environment (misal `ai/.venv/bin/python`). |
  | `DAISUKI_MODEL_PATH` | Path String (opsional) | Jalur relatif atau absolut ke berkas artefak model `.pkl` jika ingin mengganti model bawaan. |

  #### Contoh Setup Penyedia LLM Populer:

  <details>
  <summary><b>1. Menggunakan 9Router Lokal / Tunnel (Bawaan)</b></summary>

  ```env
  LLM_ENABLED=true
  LLM_BASE_URL=http://localhost:20128/v1
  LLM_TUNNEL_URL=https://your-subdomain.abc-tunnel.us/v1
  LLM_API_KEY=sk-xxxx-your-9router-key
  LLM_MODEL=daisuki
  LLM_TIMEOUT_MS=35000
  LLM_LOCAL_TIMEOUT_MS=15000
  LLM_TUNNEL_TIMEOUT_MS=10000
  ASSISTANT_RELAXED_CHAT=true
  ```
  </details>

  Jika `GET /v1/models` berhasil tetapi `POST /v1/chat/completions` menggantung, periksa koneksi provider dan isi combo `daisuki` di dashboard 9Router. Daftar model hanya menunjukkan bahwa alias terdaftar, bukan bahwa provider dapat menjawab. Bila tunnel mengembalikan HTTP 530, perbarui `LLM_TUNNEL_URL` atau kosongkan variabel itu. Setelah mengubah `.env`, mulai ulang API.

  <details>
  <summary><b>2. Menggunakan Google Gemini (Gratis via Google AI Studio)</b></summary>

  Dapatkan API Key gratis di [Google AI Studio](https://aistudio.google.com/):
  ```env
  LLM_ENABLED=true
  LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
  LLM_TUNNEL_URL=
  LLM_API_KEY=AIzaSyYourGeminiApiKeyHere
  LLM_MODEL=gemini-1.5-flash
  LLM_TIMEOUT_MS=30000
  ASSISTANT_RELAXED_CHAT=true
  ```
  </details>

  <details>
  <summary><b>3. Menggunakan Groq Cloud (Gratis & Sangat Cepat)</b></summary>

  Dapatkan API Key gratis di [Groq Console](https://console.groq.com/):
  ```env
  LLM_ENABLED=true
  LLM_BASE_URL=https://api.groq.com/openai/v1
  LLM_TUNNEL_URL=
  LLM_API_KEY=gsk_YourGroqApiKeyHere
  LLM_MODEL=llama-3.3-70b-versatile
  LLM_TIMEOUT_MS=20000
  ASSISTANT_RELAXED_CHAT=true
  ```
  </details>

- **`apps/web/.env`**:
  ```env
  VITE_API_URL=http://localhost:3001
  ```

---

### 4. Setup Database & Data Demo

1. **Setup Skema Database & Data Demo**:  
   Buka menu **SQL Editor** di console database Anda ([Neon DB](https://neon.tech)), lalu salin dan jalankan seluruh isi file skema database terpadu:  
    **`neon/init.sql`**  
   *(File tunggal ini sudah mencakup seluruh ekstensi, enum, tabel, kolom wilayah, optimasi index, hak akses RLS, dan seed data awal).*

   Pilihan provinsi, kabupaten/kota, kecamatan, dan kelurahan/desa diambil melalui API backend dari [Wilayah.id](https://wilayah.id/). Server API memerlukan akses HTTPS ke layanan tersebut saat daftar wilayah belum tersedia di cache.

2. **Isi Data Awal (Seeding)**:  
   Setelah tabel berhasil dibuat, isi data awal demo (cabang, 4 produk resmi, dan akun demo) dengan perintah:
   ```bash
   bun --cwd apps/api run seed
   ```

---

### 5. Jalankan Aplikasi

Jalankan frontend web dan backend API sekaligus:
```bash
bun run dev
```

Aplikasi siap diakses di browser:
- **Web Frontend**: `http://localhost:3000`
- **Backend API**: `http://localhost:3001`
- **Cek Koneksi Database**: `http://localhost:3001/health/db`

---

---

##  Perintah Pengembangan Harian

| Perintah | Keterangan |
|---|---|
| `bun run dev` | Menjalankan Web (port 3000), API + worker Python `daisuki.pkl` (port 3001), & Dashboard Graph (port 8787) secara bersamaan |
| `bun run dev:web` | Menjalankan hanya Frontend web |
| `bun run dev:api` | Menjalankan hanya Backend API & worker Python `daisuki.pkl` |
| `bun run dev:graph` | Menjalankan hanya Dashboard Graph (port 8787) |
| `bun run typecheck` | Pemeriksaan tipe TypeScript di seluruh workspace |
| `bun --cwd apps/web run lint` | Menjalankan ESLint pada frontend |
| `bun --cwd apps/web run build` | Build production frontend |
| `bun --cwd apps/api run seed` | Menjalankan ulang pengisian data demo database |
| `bun run qa:api` | Memeriksa route API lokal dan menampilkan hasil QA per fitur dalam tabel terminal |

---

## QA API saat Development

Jalankan backend API lokal, lalu buka terminal kedua untuk pemeriksaan QA:

```powershell
bun --cwd=apps/api run dev
# Di terminal lain:
bun run qa:api --json qa-reports/api-latest.json
```

Perintah `qa:api` membaca route Elysia langsung dari kode. Output terminal berupa tabel ringkasan dan tabel detail yang dikelompokkan menurut fitur: **Login & Sesi**, **Admin**, **Mitra**, **Pesanan**, **Stok & Produk**, **Wilayah**, serta **Sistem & Berkas**. Kolom `Route` menghitung endpoint unik; kolom `Lulus`, `Gagal`, dan `Skip` menghitung pemeriksaan, sehingga jumlahnya dapat lebih besar dari jumlah route.

Contoh ringkasan terminal:

```text
+---------------------------------+-------+-------+-------+-------+
| Fitur                           | Route | Lulus | Gagal | Skip  |
+---------------------------------+-------+-------+-------+-------+
| Login & Sesi                    | 4     | 4     | 0     | 2     |
| Admin · Dashboard & AI          | 5     | 8     | 0     | 1     |
| Pesanan · Admin & Mitra         | 10    | 4     | 0     | 8     |
+---------------------------------+-------+-------+-------+-------+
```

Untuk menguji GET sebagai pengguna yang sudah login, isi akun **development** melalui environment variable PowerShell sebelum menjalankan `qa:api`:

```powershell
$env:QA_ADMIN_EMAIL = 'email-admin-development'
$env:QA_ADMIN_PASSWORD = 'kata-sandi-admin'
$env:QA_MITRA_EMAIL = 'email-mitra-development'
$env:QA_MITRA_PASSWORD = 'kata-sandi-mitra'
bun run qa:api --json qa-reports/api-latest.json
```

`PASS` berarti status sesuai harapan: HTTP 401 untuk endpoint privat tanpa login, atau HTTP 2xx setelah login. `FAIL` menunjukkan status tidak sesuai, timeout, atau server tidak terjangkau; perintah keluar dengan kode `1`. `SKIP` berarti pemeriksaan belum dijalankan. Mutasi stok dan pesanan sengaja tidak dikirim agar data development tidak berubah. Laporan JSON tersimpan di `qa-reports/api-latest.json` dan memuat kategori setiap pemeriksaan. Petunjuk fixture untuk route dinamis dan opsi lain tersedia di [panduan QA API](docs/API_QA.md).

---

##  Setup Modul Python (Data Science & AI) — *Opsional*

Khusus anggota tim yang mengerjakan modul analisis atau model cerdas di `data-science/` atau `ai/`:

```bash
cd data-science   # atau: cd ai
python -m venv .venv

# Aktivasi virtual environment:
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# Linux / macOS:
source .venv/bin/activate

pip install -r requirements.txt
```
