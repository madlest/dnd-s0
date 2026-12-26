# TODO — Revisi Tracker

Diperbarui 2026-11-29 (nomor 7: saran setelah TODO 6). Status: `[ ]` belum · `[~]` sebagian · `?` perlu diperjelas pemilik repo dulu.
Ingat: fitur yang butuh library/skema database baru → tanya dulu (2–3 opsi). Rencana database: `docs/rencana-database.md`.

## Urutan kerja

### 1. Rapikan alur sesi (kecil, sebelum sesi main berikutnya)

- [x] **"Laporanmu"** 5 terakhir + riwayat lebih lama ("Tampilkan lebih lama", pemain & DM).
- [x] **Tambahkan lagi peserta yang dikeluarkan** (pemain & musuh milik encounter itu) lewat "+ Tambah ke giliran".
- [x] **Log DM**: saring jenis (HP/MP · Aksi · Status · Item · Lainnya) + "Tampilkan lebih lama"; tombol **kembali ke atas** (↑).
- [x] **Interaksi dengan musuh**: satu tombol **Aksi** (pilih ⚔ Serang · ✚ Bantu · 💬 Interaksi; interaksi = catatan + angka dadu) → DM "Terima" (tanpa damage/heal, status opsional) / Tolak. Laporan serangan juga bisa membawa **angka dadu**.

### 1b. Masuk / keluar encounter dari kartu

- [x] Tombol **Masuk giliran / Keluar giliran** di kartu musuh & karakter + tanda "Tidak ikut giliran"; musuh dari encounter lain: **Pindah & masuk** ke encounter yang sedang berjalan.

### 2. Skill milik karakter (tahap 3 database)

- [x] (3a 3b ✅) Class/skill/boost/feat dari Class Lists disimpan di database (dibaca otomatis tiap 30 menit) + skill buatan DM di tab Data.
- [x] (3c + 3d ✅) **Skill yang menempel ke karakter**: **ditugaskan DM** langsung, atau **permintaan pemain → disetujui DM** (dasar skill tree / unlock skill).
- [x] **Visibilitas skill**: syarat level + kunci/buka per karakter; Extra Skill hanya pemiliknya + "Tampilkan di wiki" (opsi "hanya class sendiri" tidak perlu — keputusan 2026-11-29).
- [x] **Atur ulang skill**: respec DM, urutan skill, sembunyikan pasif/terkunci, level di kartu (atribut → nomor 3).

### 3. Karakter (tahap 4)

- [x] **Stat** per dunia (tab Data → Stat; isi awal STR–CHA nilai 10; kelompok Atribut/Substat; **Impor dari dunia lain**) — **kanan atas** kartu; DM klik stat → − [jumlah] + Set. Angka saja (fungsi modifier disiapkan, `TODO(rules)`).
- [x] **Deskripsi** (pemain & DM) + **Catatan DM** (DM saja). Tab **Party** di halaman pemain: HP, MP, status, deskripsi teman (tanpa skill/inventori/stat/dompet).
- [x] **Dompet** (boleh minus = utang): DM ubah langsung; pemain **Ajukan** Bayar / Kirim ke teman → DM setujui/tolak. Efek Pakai `+5 Gold`.
- [x] **Halaman karakter di wiki** (profil + skill, semua campaign di dunia itu, DM bisa sembunyikan) + 📖 Wiki di tab Party.
- [x] **Revisi opsi edit**: tetap seperti sekarang (keputusan 2026-11-29).

### 4. Google Sheet jadi salinan saja

- [x] Tab Karakter, Musuh, Akses, Inventori, StatusAktif jadi **salinan satu arah** (seperti Item & Status) → tidak ada lagi konflik dua arah. Sumber kebenaran = tracker. Tab Karakter dapat kolom stat (satu kolom per stat dunia), Dompet, Skill Point, Deskripsi, Catatan DM (keputusan 2026-11-29).

### 5. Bestiary

- [x] Daftar musuh milik dunia di tab Data → **Bestiary**: nama, kategori, HP, MP, AC, stat dunia, deskripsi (semua / terkunci / DM), catatan DM, link wiki, tag, **skill terstruktur** (`Nama (5 MP + 2 HP): deskripsi`, Passive). Impor/ekspor CSV + **ekspor markdown** untuk note HackMD (tanpa catatan DM) + tab Bestiary di Sheet (keputusan 2026-11-29).
- [x] **Tambah musuh dari bestiary** (pilih nama di form Tambah): salinan HP/MP/AC/stat/catatan, ingat asalnya → skill (tombol **Pakai** kurangi MP/HP musuh), deskripsi & link wiki ikut bestiary. Stat musuh bisa diubah di kartu.
- [x] **Deskripsi musuh untuk pemain**: di daftar musuh encounter (klik nama); terkunci = "???" sampai DM membuka (per karakter / semua).

### 6. Wiki per dunia (tahap 5)

- [x] Daftar wiki di database per dunia, diedit di tab Data → **Wiki** (form/CSV; tab Wiki Sheet diimpor sekali lalu jadi salinan). Note untuk semua campaign di dunia itu atau **khusus satu campaign** (keputusan 2026-11-29).
- [x] **Visibilitas**: per note (semua / terkunci / DM) + blok di note HackMD `:::dm … :::` dan `:::terkunci Nama … :::`. Rahasia sungguhan = **Lore** di tracker (tab Data → Lore, `{{lore:Nama}}`), karena note HackMD terbaca siapa pun yang tahu link-nya.
- [x] **Buka** per karakter / campaign / **seluruh dunia**, langsung dari halaman wiki (DM) atau form tab Data.

### 7. Saran setelah TODO 6 (2026-11-29)

- [x] **Cadangan database mingguan** di VM (`~/dnd-s0/backups`, 8 terakhir; keputusan: VM saja).
- [x] **Batalkan aksi DM** terakhir (snapshot campaign, 1 tingkat; ditolak kalau ada perubahan lain sesudahnya).
- [x] **Rilis v0.2** (tag + catatan rilis, 2026-11-29).
- [x] **Panduan pemain** di wiki ("Cara pakai tracker", tombol ❔ Bantuan).
- [x] **/health** untuk pemantau luar. [ ] Pemilik repo: daftarkan di UptimeRobot (gratis).
- [x] **Ringkasan sesi** → markdown untuk note Session (versi pemain / DM).

### 8. Keamanan & perawatan (2026-11-29)

- [x] **Sesi login kedaluwarsa** 30 hari (juga di server) + tombol **Ganti kode** di kartu pemain (DM; kode lama & semua perangkatnya langsung keluar).
- [x] **Header keamanan + CSP** (skrip inline dipindah ke file).
- [x] **CI GitHub Actions** (`npm test` setiap push).
- [x] **Versi 0.2.0** di `package.json`, `/health`, dan dashboard DM.
- [x] Deploy (2026-11-29, tanpa migrasi DB).

Saran lain (belum dipilih): arsip log lama, uji pemulihan cadangan, skrip deploy satu perintah, pecah `actions.js`/`common.js`, antre aksi saat offline, notifikasi "Giliranmu!", PWA, pintasan keyboard DM.

### 9. Wiki bergaya Kanka, sumber SQLite (keputusan 2026-11-30: opsi bertahap)

Keputusan: tidak memakai Kanka/Quartz/alat baru; wiki tracker diperbaiki, data dari SQLite. Kontributor = **Admin + DM** (tanpa peran baru). **Akhirnya semua isi wiki di database, HackMD tidak dipakai lagi** (2026-11-30). Desain halaman class (kotak Stats, skill sebagai kartu, status jadi link + keterangan saat disorot) disetujui.

- [x] **Tahap A (bagian 1) — Class & Skill** dari database: kolom markdown baru (keputusan 2026-11-30: simpan markdown), menu Data game, laci menu di HP, keterangan status saat disorot.
- [x] **Tahap A (bagian 2)** — Item, Status, Bestiary (pemain: hanya entri yang deskripsinya terbuka), Karakter dalam gaya yang sama; nama status jadi link ke halaman Status.
- [ ] ~~Tahap A — halaman otomatis~~ (rincian awal): menu kiri per jenis (Class, Skill, Item, Status, Bestiary, Karakter + note HackMD), halaman per entri dengan kotak info + deskripsi, link otomatis antar-entri. **Di HP juga ada menu samping** (laci yang bisa dibuka/tutup). Extra Skill & skill buatan DM tidak ikut; lore/deskripsi terkunci = "???".
- [~] Admin ikut mengedit: **wiki per dunia** sudah (B4, tombol 📖 di /admin). Tab Data (item/status/bestiary) untuk Admin belum.
- [~] Kemudahan kontributor: editor + pratinjau sudah (B1); tombol ✏️ Edit untuk Item/Status/Bestiary masih ke dashboard DM.
- [x] **Tahap B — tulis di tracker** (B1–B4 selesai & di-deploy 2026-11-30) (tabel baru, tanya skema & library editor dulu): editor dengan toolbar (Tebal, Highlight, kotak Boost, Rahasia DM, Terkunci) + pratinjau + `[[` untuk link ke status/skill/item, supaya yang belum biasa markdown nyaman. Pindahkan note HackMD sekali (termasuk Class Lists → class/skill di database), HackMD tidak dipakai lagi.
  - Keputusan 2026-11-30, **skema isi**: `wiki_pages` + isi markdown & nomor versi, tabel baru `wiki_revisions` (tiap Simpan = satu versi, bisa dikembalikan; simpan yang bentrok ditolak). Class/skill tetap di tabel yang sudah ada.
  - Keputusan 2026-11-30, **editor**: **CodeMirror 6** (dibundel dengan esbuild, file hasil disimpan di repo); pratinjau dibuat server.
  - Keputusan 2026-11-30, **bookmark**: panel di **kanan** yang bisa dibuka/tutup, berisi favorit pribadi, sematan DM, terakhir dibaca, dan komentar.
  - Keputusan 2026-11-30, **komentar**: menempel **per bagian** (atau halaman); jenis umum (terlihat **satu dunia**) dan pribadi (hanya penulis). Komentar di bagian DM/terkunci hanya untuk yang boleh membaca bagian itu (cek di server).
  - [x] Tabel komentar & bookmark + urutan kerja disetujui (2026-11-30).
  - [x] **B1** editor (CodeMirror 6) + pratinjau + riwayat + `[[` + pindahkan note HackMD (tidak ada gambar di note HackMD).
  - [x] **B2** Class Lists dipindah & diedit di tracker (Simpan = class/skill langsung dipakai).
  - [x] **B3** panel kanan: disematkan DM, favorit, terakhir dibaca, komentar per bagian (umum/pribadi).
  - [x] **B4** Admin membuka & mengedit wiki per dunia.
  - [x] Deploy (2026-11-30; cadangan `backup-pre-todo9b-20261130-0404.db`).
  - [ ] Pemilik repo: tekan "Pindahkan 6 note HackMD ke tracker" di menu wiki (termasuk Class Lists).
- [x] **Tema terang / gelap** (tombol ☀️/🌙 di header semua halaman, `theme.js`, localStorage `theme`).
- [x] Status: kelompok **Kondisi** terpisah dari Buff (Advantage, Disadvantage, Critical → Kondisi; Stealth, Temporary HP, Lifesteal, Guaranteed Hit → Buff; migrasi otomatis dari "Buff & Kondisi").
- [x] Nama campaign pertama → **Project:S0** (2026-11-30, saat deploy).
- [x] Deploy tahap A (2026-11-30; cadangan `backup-pre-todo9-20261130-0137.db`).

### Nanti (setelah playtest / aturannya ada)

- [ ] **Dice roll** di tracker (Efek Pakai `+1d6 HP`, angka dadu di laporan).
- [ ] **Shop** (pakai harga item + dompet).
- [ ] **Cap** status — `TODO(rules)`, menunggu aturan.
- [ ] Tag karakter **NPC** ? — sementara cukup "Dimainkan DM" (party) / musuh.
- [ ] Siapkan untuk **long campaign**; tunggu feedback playtest.
- [x] **Ekspor Class Lists → markdown** (tab Data → Skill → "Ekspor Class Lists"): **note asli tanpa Extra Skill** (format utuh) + **dari database** (teks polos, tanpa skill buatan DM). Tanpa token API (keputusan 2026-11-29: keduanya).

### Perawatan kode

- [x] Pecah skrip `dm.html` ke `dm-core.js`, `dm-cards.js`, `dm-encounter.js`, `dm-requests.js`, `dm-campaign.js`, `dm.js` (terakhir).
- [x] Skrip demo & screenshot disimpan di repo: `tools/demo.js`, `tools/shot.js`.

## Pertanyaan untuk pemilik repo

- Substat DnD S0: apa saja? (tracker siap: DM tambah di tab Data → Stat, kelompok "Substat")
- Tag NPC: perlu jenis sendiri, atau cukup "Dimainkan DM" + musuh?

## Selesai

- [x] Spoiler wiki: komentar HTML `<!-- … -->` dibuang.
- [x] Status tidak terlihat di Edge: `<datalist>` diganti daftar pilihan buatan sendiri (semua kotak status/item); warna chip cadangan tanpa `color-mix()`.
- [x] Status: tombol **+1t** (maks. 99), sisa turn jelas, kelompok Buff / Debuff / **DoT** / Mekanik Class (isi Kategori di tab Data).
- [x] **Status massal (AoE / event)** di tab Encounter.
- [x] Dashboard DM bertab: Pemain · Musuh · Encounter · Data; **👁 Lihat sebagai pemain**.
- [x] HP/MP: − [jumlah] + dan Set; slider DM berwarna.
- [x] **Multi-campaign** (tahap 1): campaign, Admin, kode A/D/P + 5, data per campaign.
- [x] **Dunia + tab Data** (tahap 2): item & status milik dunia, cari/saring/form, impor/ekspor CSV; tab Item & Status di Sheet jadi salinan; `wiki/item-survival.csv`.
- [x] Item: **Deskripsi**, **Efek Pakai** (`+15 HP; -5 MP; +Regen 2t; -Racun`), harga, tag, kontributor (DM saja).
- [x] **Revamp inventori**: item bisa dilipat, lore kutipan miring ("???" kalau terkunci, tanda Baru), buka lore per karakter / semua, **✨ Evolusi** item.
- [x] Batas login: hanya kode salah yang dihitung (30 / 10 menit per IP).
- [x] Keputusan database: tetap SQLite, data diedit di tracker, Sheet = salinan; satu tracker banyak campaign; data master milik dunia.

## Catatan DM: Item box (2026-12-26, belum dikerjakan; tunjukkan opsi database & aturan dulu)

- Inventori = slot seperti Minecraft, bisa ditumpuk. Slot penuh → tidak bisa membawa barang lagi.
- 4 tipe tumpukan: resource (20 per slot), consumable (5), unstackable (1), unique (batas sendiri per item, "acak").
- Tidak masuk item box (tempat simpan sendiri): gold, quest item, collectible.
- Slot dasar 10 untuk semua class. Nanti ada slot tambahan dari item (backpack / pouch) → simpan slot dasar & tambahan terpisah.
- Belum diputuskan: tipe untuk item yang sudah ada, item yang sekarang sudah melebihi slot.
- Saturation (2026-12-26): didapat dari consumable, dipakai seperti mata uang untuk "membeli" Rest / Long Rest. Belum diputuskan: maksimal, harga Rest & Long Rest, nilai per item.
- Temp HP di halaman pemain. Belum diputuskan: cara simpan, bertumpuk atau tidak, kapan hilang.
