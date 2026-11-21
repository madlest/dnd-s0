# CLAUDE.md — DnD S0 Tracker

Panduan untuk Claude saat bekerja di repo ini. Baca sampai habis sebelum mengubah kode.

## Tentang proyek

Web app tracker karakter untuk campaign D&D homebrew **DnD S0**. Sistemnya memakai **MP**, bukan spell slot.

- **Pemain**: tiap pemain punya data karakter sendiri (HP, MP, status, item). Tombol **Cast** otomatis mengurangi MP sesuai biaya skill.
- **DM**: dashboard yang menampilkan semua pemain sekaligus, untuk memantau HP/MP dan status selama sesi.
- **Data terpusat** di server, bukan di browser masing-masing pemain. Keputusan ini sudah final; jangan sarankan localStorage sebagai penyimpanan utama.
- **Hosting**: VM Oracle Cloud milik pemilik repo (ada ruang kosong di sana).

## Tentang pemilik repo

- Lulusan IT (S.Kom.), paham logika, tapi **bukan programmer ahli**. Jelaskan keputusan teknis dengan bahasa sederhana, tanpa jargon yang tidak perlu.
- Komunikasi dalam **Bahasa Indonesia**, singkat dan langsung, tanpa basa-basi.
- Sebelum memilih library, framework, atau skema database baru, **tanya dulu** dan beri 2–3 opsi beserta untung-ruginya.

## Sumber data aturan (HackMD)

Workspace tim HackMD "Rajelas DnD", folder `DnD S0`. Aturan di sini adalah sumber kebenaran; kalau kode bertentangan dengan catatan ini, tanyakan dulu, jangan menebak.

| Note | URL |
|---|---|
| Home | https://hackmd.io/@rajelasdnd/dnd-s0-home |
| Class Lists | https://hackmd.io/@rajelasdnd/ClassLists |
| Status Effects & Istilah | https://hackmd.io/@rajelasdnd/dnd-s0-status-effects |
| Aturan Dasar | https://hackmd.io/@rajelasdnd/dnd-s0-aturan-dasar |
| Item List | https://hackmd.io/@rajelasdnd/dnd-s0-item-list |

Data class awalnya juga ada di Excel mastersheet. Kalau perlu data mentah, minta file-nya ke pemilik repo.

## Aturan game yang relevan untuk tracker

- **Class** dikelompokkan menjadi Melee, Ranged, dan Extra.
- **Skill** per class: Passive (contoh: Stance), Cantrip, dan Spell Tier 1–3. Tiap skill punya biaya MP.
- **Cast**: MP dikurangi sesuai biaya skill. Kalau MP tidak cukup, cast ditolak.
- **Boost**: tambahan MP saat cast untuk efek ekstra. Maksimal **satu** Boost per cast.
- **Feat**: efek tambahan yang terbuka di level tertentu.
- **Extra Skill**: skill tambahan yang terbuka di level tertentu.
- **Grid**: 1 kotak = 5 feet; area ditulis dalam kotak (3x3, 5x5).
- **Status effect**: daftar lengkap di note Status Effects (Debuff, Buff & Kondisi, dst.).
- **Item**: daftar di Item List; beberapa memulihkan HP (Healing Herb, Bandage Roll) atau mengubah aturan cast (Purified Herb, Simbol Suci).

Bagian yang di catatan masih "To be cooked" (pemulihan MP, rest, aksi per turn) **belum ada aturannya**. Jangan mengarang mekaniknya; buat agar mudah ditambahkan nanti dan tandai dengan `TODO(rules)`.

## Batasan penting

- **Extra Skill adalah spoiler jangka panjang.** Jangan pernah tampilkan ke pemain, baik di UI, respons API, maupun data yang dikirim ke browser pemain. Hanya DM yang boleh melihatnya.
- **Data DM-only** (catatan DM, musuh, NPC, balancing) hanya boleh diakses peran DM. Pengecekan dilakukan di server, bukan hanya disembunyikan di tampilan.
- Pemain hanya bisa mengubah data karakternya sendiri. DM bisa melihat dan mengubah semua.
- Jangan commit kredensial, file `.env`, atau data pemain asli.

## Stack

Diputuskan 2026-11-21. Detail VM: lihat bagian "Server" di bawah.

- **Tracker app**: Node.js + Socket.IO (realtime), HTML/CSS/JS biasa di browser. Domain: `dnd.madlest.my.id`.
- **Wiki**: **Outline 1.13.0** (diputuskan 2026-11-21, menggantikan HedgeDoc karena butuh **folder**): collection + dokumen bertingkat, edit bareng realtime, editor visual (membantu Kontributor yang kurang paham markdown). Domain: `wiki.madlest.my.id`. Container `outline` + `outline-db` (PostgreSQL 18) + `outline-redis`. Bahasa bawaan `id_ID`. Workspace "Rajelas DnD" (bisa untuk campaign lain: satu collection per campaign).
  - Login **hanya** lewat kode tracker (OIDC, client `dnd-s0-outline`; tracker = penyedia, `tracker/src/oauth.js`). DM = admin. Kontributor = member (bisa edit). Pemain ditolak tracker. Profil OIDC memakai email buatan `<id>@dnd.madlest.my.id` (Outline mewajibkan email; tidak dipakai kirim surat).
  - **Yang terbaca pemain**: tracker membaca Outline lewat kunci API user **"Pemain"** (peran **Viewer**, hanya baca; `OUTLINE_API_KEY` di `.env` VM). Viewer melihat semua collection yang terbuka untuk workspace → **collection biasa = terbaca pemain; collection Private = rahasia** (plot, catatan DM; Kontributor ditambahkan manual ke collection itu). Peran Guest Outline adalah fitur berbayar, jadi tidak dipakai.
  - Tracker memanggil Outline lewat `http://outline:3000` dengan header `X-Forwarded-Proto: https` (Outline memakai FORCE_HTTPS; tanpa header → 405). Gambar Outline diambil lewat tracker (`/api/wiki-file/:id`).
  - Angka di wiki **tidak ditulis langsung**, pakai penanda seperti `{{Warrior.ShieldSlam.MP}}`. Tracker menampilkan versi yang penandanya sudah diganti angka dari data. Penanda: `{{Class.HPMax}}`, `{{Class.Skill.MP}}`, `{{Class.Skill.Boost2.MP}}`, `{{Item.Nama.PulihHP}}`, `{{Status.Nama.MaksStack}}` (huruf besar/kecil & spasi diabaikan; `\{\{` dari editor Outline juga terbaca). Penanda tidak dikenal tampil merah. Extra Skill tidak pernah diisi.
  - Extra Skill **tidak boleh** ditulis di wiki; hanya di Sheet (tab ExtraSkill). 43 Extra Skill dari HackMD Class Lists sudah dipindah ke tab itu (Biaya MP masih kosong).
  - Tampilan wiki di tracker (`/wiki`, `tracker/src/wiki.js`, `public/wiki.html`, markdown-it tanpa HTML mentah): menu = pohon folder Outline; **tiap heading bisa dilipat/dibuka** seperti Obsidian; toggle `+++` Outline & `:::spoiler` = blok lipat; `:::info/tip/...` = kotak; `==sorotan==` = mark.
  - Isi awal diimpor 2026-11-21 dari HackMD (6 note: Home, Aturan Dasar, Class Lists, Status Effects & Istilah, Item List, Session 0) ke collection "DnD S0". Note HackMD asli masih **publik** termasuk Extra Skill → pemilik repo disarankan menutupnya.
  - HedgeDoc (lama): masih berjalan di `127.0.0.1:8793` tanpa domain, menunggu persetujuan untuk dihapus. Kode mode HedgeDoc (daftar dari tab "Wiki" Sheet) masih ada sebagai cadangan; aktif kalau `OUTLINE_API_KEY` kosong.
- **Versi**: pakai versi stabil terbaru yang cocok. Saat ini Node.js 26 LTS (lokal di `~/.local/opt/node`, bukan Node 18 bawaan sistem). npm 11 memblokir install script; library yang butuh (better-sqlite3) disetujui di `allowScripts` package.json.
- **Data aturan**: Google Sheets (class, skill, boost, feat, item, status, ExtraSkill, akses). Dibaca server lewat service account. Sheet privat: hanya DM dan service account, **tidak pernah "Anyone with link"**.
- **Data sesi**: SQLite di VM (HP, MP, status aktif, inventori, log) sebagai tempat kerja utama.
- **Sinkron ke Sheets tiap 10 detik** (dibangun 2026-11-21; kode: `tracker/src/sync.js`, `sheet-tabs.js`, `sheets-client.js`; aktif kalau env `SHEET_ID` diisi):
  - Karakter, Musuh, Akses, Inventori, StatusAktif: **dua arah**, dibandingkan per sel terhadap snapshot terakhir. Kalau sel yang sama berubah di kedua sisi, **editan DM di sheet menang** dan dicatat di Log.
  - Baris dikenali dari kolom ID (Inventori: pasangan ID Karakter + Item). ID kosong di sheet = dibuatkan tracker lalu ditulis ke sheet. Baris baru di sheet ikut masuk; baris yang dihapus di sheet **tidak** menghapus data di aplikasi (baris ditulis ulang). Data yang dihapus di aplikasi (musuh, item jumlah 0, status lepas, Kontributor) → barisnya dihapus di sheet.
  - Nilai tidak valid di sheet tidak dipakai; nilai aplikasi ditulis ulang, peringatan tampil di dashboard DM.
  - Akses **dua arah** (diputuskan 2026-11-21): kode Kontributor dari dashboard ikut ke sheet. Kode kosong di sheet = dibuatkan. Kolom: ID, Kode, Peran (DM/Pemain/Kontributor), ID Karakter, Nama.
  - StatusAktif: kolom Target (Karakter/Musuh) + ID Target; status musuh ikut disinkron (sheet privat).
  - Tab aturan (Class, Skill, Boost, Feat, Item, Status, ExtraSkill): sheet → aplikasi saja. Item punya kolom "Bisa Dipakai", Status punya "Maks Stack". Aturan terakhir disimpan di SQLite agar tetap jalan saat Google tidak bisa dihubungi.
  - Log: aplikasi → sheet (append, kolom Pelaku, waktu Asia/Makassar).
  - Kolom yang kurang ditambahkan otomatis oleh tracker (judul dikenali dari baris 1, urutan bebas).
  - Pertama kali aktif: data sesi aplikasi **dihapus lalu diisi dari sheet** ("mulai dari Sheet", diputuskan 2026-11-21). Tanpa `SHEET_ID` (laptop/uji) tracker memakai data contoh.
  - Hanya **satu** tracker yang boleh menyinkron satu sheet. Jangan jalankan sinkron di laptop terhadap sheet produksi.
  - Musuh (DM-only, tab merah): dua arah. Data musuh **tidak pernah** dikirim ke pemain (hanya ke room socket `dm`).
  - Nanti opsional: Apps Script `onEdit` di sheet memberi tahu server agar editan DM instan.
- **Login**: kode per pemain (tab Akses). DM punya kode sendiri. Dicek di server pada setiap request dan koneksi socket; jangan percaya peran/ID dari browser.
- **Login wiki**: lewat kode tracker (tracker = penyedia OAuth2 untuk HedgeDoc, `tracker/src/oauth.js`). **Hanya DM dan Kontributor** (kode khusus wiki, dibuat DM di dashboard) yang boleh mengedit; **pemain tidak boleh mengedit wiki**. Login email/password HedgeDoc dimatikan. Kontributor tidak bisa membuka tracker.
- `apps-script/Setup.gs`: script untuk membuat tab-tab Sheet. Tetap dipakai.

### Server (VM Oracle, dipakai bersama aplikasi lain yang sedang berjalan)

- Ubuntu 24.04 **ARM (aarch64)**, 2 core, 11 GB RAM. Docker + Compose, nginx, certbot sudah terpasang.
- nginx sudah memegang port 80/443 untuk situs lain → tambahkan **site nginx baru + certbot**, jangan pasang Caddy/web server lain.
- Port internal: tracker `127.0.0.1:8792`, HedgeDoc (lama) `127.0.0.1:8793`, Outline `127.0.0.1:8794`. Selalu bind ke 127.0.0.1 (port Docker yang di-publish ke 0.0.0.0 bisa melewati ufw).
- Image Docker harus mendukung ARM64.
- **Tanya dulu** sebelum mengubah nginx, firewall, service, atau apa pun di VM. Jangan sentuh aplikasi lain.

### Deploy (aktif sejak 2026-11-21)

- Kode di VM: `~/dnd-s0/{tracker,deploy}`. Docker Compose project `dnd-s0` (tracker, outline + outline-db + outline-redis, wiki = HedgeDoc 1.12.0 lama, wiki-db = PostgreSQL 18). Rahasia di `~/dnd-s0/deploy/.env` (chmod 600, dibuat di VM, tidak ada di repo). Kunci service account Google di `~/dnd-s0/secrets/google.json` (di luar folder yang di-rsync, pemilik uid 1000 = user `node` di container, chmod 400). Di laptop: `~/.config/dnd-s0/service-account.json`.
- nginx: `/etc/nginx/sites-available/dnd-s0` (HTTPS oleh certbot). Lihat `deploy/nginx/dnd-s0.conf` untuk versi sebelum certbot. Sejak 2026-11-21 blok `wiki` → `127.0.0.1:8794` (Outline); cadangan versi HedgeDoc: `~/dnd-s0/nginx-dnd-s0.bak-202611211029`.
- Update tracker (setelah `npm test` lulus di laptop):
  ```bash
  rsync -az --delete -e "ssh -i ~/.ssh/oracle_vm_key -o IdentitiesOnly=yes" --exclude node_modules --exclude data --exclude '*.db*' --exclude .env tracker deploy ubuntu@129.225.0.217:dnd-s0/
  ssh -i ~/.ssh/oracle_vm_key -o IdentitiesOnly=yes ubuntu@129.225.0.217 'cd ~/dnd-s0/deploy && docker compose up -d --build tracker'
  ```
- Lihat kode login di VM: `docker compose exec tracker node src/show-codes.js`.
- Uji di laptop: `npm test` (server sendiri + DB sementara, port 8792; menolak jalan kalau server demo hidup). Jangan menguji terhadap server yang sedang dipakai orang.

## Pertanyaan terbuka

- **MP mungkin diganti spell slot** (belum fix). MP saat ini dianggap sistem "konversi" menuju spell slot. Logika bayar biaya cast harus terkumpul di **satu fungsi** agar mudah diganti; tandai `TODO(rules)`.

- Extra Skill terbuka di level berapa saja? Aturan Dasar menyebut Level 3 dan 6, sedangkan Class Lists memakai spoiler Level 3, 6, 9, dan 12.
- Healing Herb: +15 HP atau +25 HP untuk class tertentu (di Item List tertulis "perlu diseragamkan").

## Cara kerja

- Kerjakan bertahap: fitur kecil, jalankan, cek, baru lanjut.
- Setelah mengubah kode, jelaskan singkat apa yang berubah dan cara mencobanya.
- Kalau aturan game di kode berubah, sebutkan note HackMD mana yang perlu ikut diperbarui.
