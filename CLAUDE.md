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
- **Wiki**: **HackMD** (workspace tim "Rajelas DnD"; diputuskan akhir 2026-11-21 setelah mencoba HedgeDoc lalu Outline). HackMD punya folder. Kuota API HackMD hanya **400 panggilan/bulan** → tracker **tidak** memakai API; isi note diambil lewat link `…/download` (tidak memakai kuota).
  - **Angka tanpa penanda**: note **Class Lists** = sumber class (tabel Stats), skill (`#### Slot: Nama (X MP [+ Y HP])`, `(Passive)`), boost (`* (+N MP) efek`, `* (Per N MP) efek` = bisa diulang) dan feat (`:::spoiler Feat (buka di Level N)`). Dibaca `tracker/src/classlist.js`, diambil tiap 5 menit oleh `classlist-source.js` (`CLASSLIST_URL`). Versi benar terakhir disimpan di SQLite; note rusak (skill turun > 50%) ditolak. Status + tombol "Segarkan sekarang" di dashboard DM. Tab Class/Skill/Boost/Feat di Sheet **tidak dipakai** selama `CLASSLIST_URL` diisi. Penanda `{{...}}` masih didukung di note lain (opsional).
  - Menu Wiki tracker (`/wiki`): daftar dari tab **Wiki** di Sheet (Judul, Link, Urutan, **Folder** "A/B" = menu bertingkat). Link boleh beberapa alamat untuk note yang sama (permalink `@rajelasdnd/...` + alamat ID) supaya link antar-note dibuka di tracker. Cache 2 menit; kalau HackMD gagal tampil versi tersimpan.
  - Note yang tampil di tracker harus bisa dibaca lewat link. Plot/rahasia = note privat di HackMD, **jangan** dimasukkan ke tab Wiki.
  - Extra Skill **tidak boleh** ditulis di wiki; hanya di Sheet (tab ExtraSkill, 43 entri dari HackMD, Biaya MP belum diisi). Pengaman: bagian berjudul "Extra Skill" di note mana pun **selalu dibuang** oleh tracker (wiki & Class Lists). Class Lists di HackMD saat ini masih memuat Extra Skill dan bisa dibaca publik → pemilik repo perlu menghapusnya.
  - Tampilan: markdown-it tanpa HTML mentah; heading bisa dilipat seperti Obsidian; `:::spoiler`/toggle `+++` = blok lipat; `==sorotan==`; `<style>` & `{%hackmd%}` dibuang.
  - **Outline & HedgeDoc dihentikan** 2026-11-21: container dihapus dari compose (konfigurasinya di riwayat git), domain `wiki.madlest.my.id` dihapus dari nginx dan sertifikat. Volume datanya juga sudah **dihapus permanen** (disetujui pemilik repo). Kode mode Outline/HedgeDoc & login wiki (OAuth) di tracker masih ada tapi tidak aktif; bagian "Akses wiki (Kontributor)" di dashboard tersembunyi kalau login wiki tidak aktif.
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
- **Tambah pemain dari dashboard DM** (2026-11-21): nama karakter, nama pemain, class, level → HP/MP dari class + kode login otomatis (tampil di kartu pemain, DM saja). Ikut tersinkron ke tab Karakter & Akses.
- **Encounter & turn** (2026-11-21; tabel `encounters`, `encounter_participants`, kolom `enemies.encounter_id`; kode di `actions.js` bagian Encounter):
  - Tiap encounter punya nama, **catatan DM (DM-only)**, musuh sendiri (tab Musuh di Sheet: kolom "Encounter" = ID encounter), peserta + inisiatif, ronde & giliran sekarang. Satu encounter "berjalan" dalam satu waktu.
  - Urutan giliran: inisiatif terbesar dulu, kosong di belakang. Tombol Mulai / Berikutnya / Sebelumnya / Selesai.
  - **Pemain melihat urutan giliran encounter yang berjalan termasuk NAMA musuh** (keputusan pemilik repo, pengecualian dari aturan data musuh DM-only). HP/MP/status/catatan musuh dan encounter lain tetap tidak dikirim ke pemain.
  - **Sisa Turn status −1 saat giliran pemilik status selesai** (0 = lepas). Keputusan sementara pemilik repo karena aturan resminya "To be cooked"; ada di satu fungsi `endOfTurnStatuses` bertanda `TODO(rules)`. Tombol "Sebelumnya" tidak mengembalikan status yang sudah berkurang.
  - **Aksi cepat** (DM): pelaku (default = yang sedang giliran) → target peserta, Damage/Heal (angka dari meja) + status opsional. HP dibatasi 0..max (`TODO(rules)` overheal/Temp HP). Log ke pemain yang terkena; aksi ke musuh hanya di log DM. Musuh belum punya skill/biaya MP sendiri (ide berikutnya: skill musuh + note "Bestiary" di HackMD — tanya bentuk datanya dulu).
  - Encounter (catatan, giliran) belum disinkron ke Sheet; hanya kolom Encounter di tab Musuh.
- **Status khusus class** (2026-11-21): kolom "Class" di tab Status (Tenet → Paladin, Crest → Magician, Katalis → Alchemist; terisi otomatis dari deskripsi). Server menolak memasangnya ke class lain atau musuh (`statusClassProblem` di `actions.js`, juga untuk sinkron Sheet). Kartu pemain: penghitung khusus (pips/angka, −, +, Habiskan) + tombol cepat "+1 X / Pakai semua X" di skill yang menyebut mekanik itu. Pemain sendiri yang menekan sesuai hasil di meja (tidak otomatis: aturan didapat/dipakai belum lengkap, mis. Crest "jika kena", Tenet dari aksi Dodge).
- **Skill pemain ringkas**: satu baris (slot singkat C1/T2/Pasif, nama, biaya, Cast); deskripsi/Boost/Feat dibuka saat diklik.
- **Login**: kode per pemain (tab Akses). DM punya kode sendiri. Dicek di server pada setiap request dan koneksi socket; jangan percaya peran/ID dari browser.
- **Login wiki**: lewat kode tracker (tracker = penyedia OAuth2 untuk HedgeDoc, `tracker/src/oauth.js`). **Hanya DM dan Kontributor** (kode khusus wiki, dibuat DM di dashboard) yang boleh mengedit; **pemain tidak boleh mengedit wiki**. Login email/password HedgeDoc dimatikan. Kontributor tidak bisa membuka tracker.
- `apps-script/Setup.gs`: script untuk membuat tab-tab Sheet. Tetap dipakai.

### Server (VM Oracle, dipakai bersama aplikasi lain yang sedang berjalan)

- Ubuntu 24.04 **ARM (aarch64)**, 2 core, 11 GB RAM. Docker + Compose, nginx, certbot sudah terpasang.
- nginx sudah memegang port 80/443 untuk situs lain → tambahkan **site nginx baru + certbot**, jangan pasang Caddy/web server lain.
- Port internal: tracker `127.0.0.1:8792` (8793/8794 dulu HedgeDoc/Outline, sekarang kosong). Selalu bind ke 127.0.0.1 (port Docker yang di-publish ke 0.0.0.0 bisa melewati ufw).
- Image Docker harus mendukung ARM64.
- **Tanya dulu** sebelum mengubah nginx, firewall, service, atau apa pun di VM. Jangan sentuh aplikasi lain.

### Deploy (aktif sejak 2026-11-21)

- Kode di VM: `~/dnd-s0/{tracker,deploy}`. Docker Compose project `dnd-s0` (hanya tracker; dulu juga HedgeDoc/Outline + database-nya = PostgreSQL 18). Rahasia di `~/dnd-s0/deploy/.env` (chmod 600, dibuat di VM, tidak ada di repo). Kunci service account Google di `~/dnd-s0/secrets/google.json` (di luar folder yang di-rsync, pemilik uid 1000 = user `node` di container, chmod 400). Di laptop: `~/.config/dnd-s0/service-account.json`.
- nginx: `/etc/nginx/sites-available/dnd-s0` (HTTPS oleh certbot). Lihat `deploy/nginx/dnd-s0.conf` untuk versi sebelum certbot. Hanya `dnd.madlest.my.id` (blok `wiki` dihapus 2026-11-21; cadangan `~/dnd-s0/nginx-dnd-s0.bak-*`). Sertifikat `dnd.madlest.my.id` sekarang hanya untuk domain itu. Uji perpanjangan: `sudo certbot renew --dry-run --no-random-sleep-on-renew --cert-name dnd.madlest.my.id` (tanpa opsi itu certbot menunggu acak ±8 menit).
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
