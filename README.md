# DnD S0 Tracker

Tracker karakter realtime untuk campaign D&D homebrew **DnD S0**, yang memakai sistem **Spell Charge** (Charge per tier; bukan MP lagi).

Produksi: <https://dnd.madlest.my.id> · Rilis terbaru: lihat tab *Releases* di GitHub.

## Isi aplikasi

**Untuk pemain** (login dengan kode dari DM):

- HP, Temp HP, Spell Charge, Saturation (untuk "membeli" Rest), stat, status, inventori bersistem slot (tombol **Pakai** langsung menerapkan efek item), dan **Dompet** (bayar / kirim ke teman, disetujui DM).
- Skill milik karakter: tombol **Cast** mengurangi Charge/HP sesuai biaya (dengan Uptier), syarat level, skill point, dan **Pelajari skill**.
- Penghitung mekanik class: Tenet (Paladin), Crest (Magician), Katalis (Alchemist).
- Urutan giliran encounter ("Giliranmu!"), tombol **Aksi** (Serang / Bantu / Interaksi + angka dadu) yang dilaporkan ke DM.
- Tab **Party**, riwayat karakter, tema terang/gelap, dan **Panduan penggunaan tracker** di wiki.

**Wiki** (semua pengguna, per dunia):

- Catatan aturan & lore, plus **Kompendium** (Class, Skill, Item, Status, Bestiary, Karakter) langsung dari data tracker.
- Tautan antar halaman `[[…]]` ala Obsidian: pratinjau saat disorot dan daftar **Ditautkan dari**.
- Panel kanan: **Bookmark** (disematkan DM, favorit, terakhir dibaca) dan **Komentar** per bagian (umum / pribadi).
- Bagian rahasia: `:::dm` (hanya DM), `:::terkunci Nama` (pemain melihat "???" sampai DM membuka), lore rahasia `{{lore:Nama}}`.

**Untuk DM**:

- Semua kartu pemain dalam satu layar: HP/Spell Charge, item, status, stat, dompet, skill, kode login, tambah/arsip karakter.
- **Encounter** dan **Penjelajahan** (giliran di luar combat), musuh dari **Bestiary**, aksi cepat, status massal (AoE).
- **Efek status per turn** (mis. Regen +5 HP): muncul di panel Giliran untuk **Terapkan / Lewati**.
- Persetujuan laporan aksi & pengajuan uang/skill, **Batalkan** aksi DM terakhir, **Ringkasan sesi**, log.
- Tab **Data**: item, status, skill, stat, bestiary, daftar wiki, lore (form + impor/ekspor CSV), milik dunia.
- **Editor wiki** di tracker (DM & Admin):
  - **Kolaborasi realtime**: beberapa DM/Admin mengedit halaman yang sama bersamaan (kursor bernama); isi tersimpan & terbit otomatis.
  - 3 mode: **Mentah** (markdown + pratinjau, gulir bersama), **Live** (tulis langsung di tampilan berformat), **Lihat**.
  - **Simpan versi**: mencatat seluruh wiki sebagai satu versi bernama; bisa dikembalikan per halaman atau seluruhnya.
  - **Gaya (CSS)** per halaman dan untuk seluruh wiki dunia (di luar isi markdown).
  - **Class Lists** (class, Base Skills, Unlockable Skill, Boost, Feat, aturan umum) dilebur ke Kompendium → Class; diedit di sini dan langsung berlaku (format salah / skill turun drastis ditahan).
- **Multi-campaign & dunia**, halaman **Admin**.

Data rahasia tidak pernah dikirim ke pemain; pengecekannya di server, bukan hanya disembunyikan di tampilan: data musuh (kecuali nama di urutan giliran dan deskripsi yang dibuka DM), catatan DM, kode login, bagian wiki DM/terkunci.

## Sumber data

| Data | Tempat | Arah |
| --- | --- | --- |
| Semua data sesi & master (karakter, musuh, encounter, item, status, bestiary, skill, wiki, lore, gaya, versi wiki) | SQLite di server | sumber kebenaran |
| Class Lists (class, skill, boost, feat) | Editor wiki tracker (dulu note HackMD; dipindah sekali) | tracker |
| Note wiki | Editor wiki tracker (note HackMD dipindah sekali dengan tombol *Pindahkan ke tracker*) | tracker |
| Unlockable Skill (dulu Extra Skill) | Class Lists di tracker (bagian `### Unlockable Skill`) | tracker; bisa disalin dari note lewat tab Data → Skill → Impor Unlockable Skill |
| Karakter, musuh, akses, inventori, status aktif, item, status, bestiary, daftar wiki, lore | SQLite → Google Sheets | **salinan** satu arah tiap 10 detik (editan di Sheet ditimpa) |
| Log | SQLite → tab Log di Sheet | ditambahkan ke bawah |

Aturan resmi dari workspace HackMD tim "Rajelas DnD". Bagian aturan yang belum selesai ("To be cooked") ditandai `TODO(rules)` di kode.

## Struktur repo

```text
tracker/          aplikasi Node.js (server + halaman web + uji)
  src/            server.js, actions.js (semua aksi & aturan), db.js, wiki*.js, collab.js (kolaborasi), ...
  public/         halaman web (login, pemain, DM, admin, wiki, editor wiki), app.css, vendor/ (hasil bundel)
  editor/         sumber editor CodeMirror 6 + Yjs (editor-src.js) dan pembuat ikon (build-icons.js)
  test/           uji otomatis (npm test)
deploy/           docker-compose.yml, contoh .env, contoh konfigurasi nginx
apps-script/      Setup.gs untuk membuat tab-tab Google Sheet
CLAUDE.md         catatan lengkap keputusan & cara kerja (untuk Claude Code)
```

## Menjalankan di laptop

Butuh **Node.js 26** atau lebih baru.

```bash
cd tracker
npm install
npm start              # http://127.0.0.1:8792
npm run codes          # tampilkan kode login
```

Tanpa `SHEET_ID` dan `CLASSLIST_URL`, tracker memakai data contoh dengan tiga karakter: Aldric (Warrior), Brakka (Barbarian), dan Cyra (Magician).

Hasil bundel di `public/vendor/` **di-commit** (server & Docker tidak perlu alat build). Setelah mengubah sumbernya:

```bash
npm run build:editor   # editor/editor-src.js → public/vendor/editor.js (esbuild)
npm run build:icons    # daftar ikon di editor/build-icons.js → public/vendor/icons.js + src/icons.json
```

### Pengaturan (environment)

| Variabel | Isi |
| --- | --- |
| `PORT`, `HOST` | default `8792`, `127.0.0.1` |
| `DATA_DIR` | folder database SQLite (default `tracker/data`) |
| `SHEET_ID` | ID Google Sheet; kosong = sinkron mati |
| `GOOGLE_APPLICATION_CREDENTIALS` | file kunci service account Google |
| `CLASSLIST_URL` | link note Class Lists di HackMD (sumber awal sebelum dipindah ke tracker) |
| `COOKIE_SECURE=1`, `TRUST_PROXY` | untuk produksi di belakang nginx (HTTPS) |
| `SESSION_DAYS` | umur sesi login (default 30) |
| `BACKUP_DIR`, `BACKUP_DAYS`, `BACKUP_KEEP` | cadangan database otomatis (default mingguan, 8 terakhir) |
| `COLLAB_SAVE_MS` | jeda simpan otomatis editor wiki setelah berhenti mengetik (default 800 ms) |

## Uji

```bash
cd tracker
npm test
```

Uji menyalakan server sendiri dengan database sementara, dan memakai Google Sheets serta HackMD **palsu**, jadi data asli tidak tersentuh. Uji menolak jalan kalau port 8792 sedang dipakai (mis. server demo). CI GitHub Actions menjalankannya di setiap push ke `main`.

## Deploy

Produksi berjalan di VM (ARM64) memakai Docker Compose (project `dnd-s0`), di belakang nginx dan certbot. Rahasia disimpan di `.env` dan kunci Google di VM, **tidak di repo**. Cadangkan database sebelum deploy yang membawa perubahan skema. Langkah lengkap ada di `CLAUDE.md`, bagian "Server". Pemantau luar bisa memakai `/health`.

## Keamanan

- Jangan commit `.env`, kunci service account, database, atau data pemain asli. Semua sudah tercantum di `.gitignore`.
- Google Sheet hanya dibagikan ke DM dan service account, **tidak pernah** dibuka untuk "Anyone with the link".
- Unlockable Skill (dulu "Extra Skill") bukan rahasia: tampil di wiki untuk semua pemain. Isinya ditulis di Class Lists tracker, di editor yang sama dengan skill lain.
- CSP ketat (`script-src 'self'`): tanpa skrip inline. Gaya CSS wiki diperiksa dan dibatasi ke isi halaman (tanpa `url()` / `@import`).

## Pustaka pihak ketiga

Express, Socket.IO, better-sqlite3, markdown-it, CodeMirror 6, Yjs + y-codemirror.next, esbuild (build), dan ikon [Tabler Icons](https://tabler.io/icons). Semuanya berlisensi MIT (lisensi Tabler disertakan di `public/vendor/icons.js`).
