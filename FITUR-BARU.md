# Fitur baru Ficusia Hub

Semua fitur ditambahkan tanpa menghapus atau mengubah fungsi yang sudah ada.

## 1. Hero beranda berganti-ganti (pengunjung publik)
- Karya terpopuler (maks. 6) tampil bergantian di hero beranda tiap 6 detik: crossfade + zoom pelan, arah zoom berbeda tiap karya.
- Titik indikator di kanan bawah (klik untuk lompat ke karya); keterangan "Featured: ..." ikut berganti.
- Hanya 1 karya = tampil statis seperti sebelumnya. Mengikuti pengaturan "reduce motion" browser.
- File: `src/components/HeroSlider.jsx`, `src/components/hero-slider.css`.

## 2. Deteksi karya AI saat kreator upload
- Begitu file dipilih di **Upload Work**, server memeriksa metadata file: PNG text chunk (Stable Diffusion / ComfyUI / NovelAI / InvokeAI), XMP/IPTC `trainedAlgorithmicMedia`, nama tool AI (Midjourney, DALL·E, Firefly, Leonardo, dll.), dan Content Credentials (C2PA).
- Opsional: layanan deteksi isi gambar lewat `AI_DETECT_URL`.
- Kreator juga bisa mencentang **"This work was made with AI assistance"**.
- Aturan (`AI_POLICY` di `.env`):
  - `label` (default): karya terdeteksi AI wajib dicentang deklarasinya dulu, lalu tampil dengan label **AI-Assisted** di kartu dan halaman detail. Draft selalu boleh.
  - `block`: karya AI tidak bisa dipublikasikan sama sekali (draft tetap boleh).
- Aturan dicek di server (bukan hanya tampilan), jadi tidak bisa dilewati.
- **Batas:** kalau metadata sudah terhapus (screenshot, export ulang, kompres sosmed) dan tidak ada layanan eksternal, karya AI tidak bisa dikenali. Hasil "No AI marker found" bukan jaminan.
- File: `server/ai-scan.js`, `src/components/AiCheckPanel.jsx`, `src/components/AiBadge.jsx`, `src/components/ai-detect.css`.

## 3. Sambungan ke database MySQL / MariaDB
1. `npm install` (menambah paket `mysql2`).
2. Buat `.env` dari `.env.example`, isi `DATABASE_URL=mysql://user:password@localhost:3306/ficusia_hub` (atau `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`). Di XAMPP: user `root`, password kosong.
3. `npm run build` lalu `npm start`.
- Tabel dibuat otomatis: `users`, `works`, `work_comments`, `work_likes`, `jobs`, `experiences`, `badge_requests`, `reports`, `ai_scans`.
- Database masih kosong: data dari `data/db.json` (akun, karya, dll.) dipindah otomatis ke database.
- Database sudah berisi: data dibaca dari database.
- `data/db.json` tetap ikut ditulis sebagai cadangan. Foto/file upload tetap di `data/uploads/`.
- Kalau `.env` tidak mengisi database, aplikasi jalan persis seperti sebelumnya (db.json).

## File yang diubah (hanya tambahan baris)
- `server/index.js`: import + 4 baris sambungan database & AI check, 1 tambahan di `workFields`.
- `src/pages/public.jsx`: hero memakai `HeroSlider`, label AI di halaman detail karya.
- `src/ui.jsx`: label AI di `WorkCard`.
- `src/pages/creator.jsx`: panel pemeriksaan AI di form Upload.
- `package.json` / `package-lock.json`: paket `mysql2`. `.env.example`: variabel baru.
