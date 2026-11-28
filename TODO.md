# TODO — Revisi Tracker

Diperbarui 2026-11-29. Status: `[ ]` belum · `[~]` sebagian · `?` perlu diperjelas pemilik repo dulu.
Ingat: fitur yang butuh library/skema database baru → tanya dulu (2–3 opsi). Rencana database: `docs/rencana-database.md`.

## Urutan kerja

### 1. Rapikan alur sesi (kecil, sebelum sesi main berikutnya)

- [x] **"Laporanmu"** 5 terakhir + riwayat lebih lama ("Tampilkan lebih lama", pemain & DM).
- [x] **Tambahkan lagi peserta yang dikeluarkan** (pemain & musuh milik encounter itu) lewat "+ Tambah ke giliran".
- [x] **Log DM**: saring jenis (HP/MP · Aksi · Status · Item · Lainnya) + "Tampilkan lebih lama"; tombol **kembali ke atas** (↑).
- [x] **Interaksi dengan musuh**: satu tombol **Aksi** (pilih ⚔ Serang · ✚ Bantu · 💬 Interaksi; interaksi = catatan + angka dadu) → DM "Terima" (tanpa damage/heal, status opsional) / Tolak. Laporan serangan juga bisa membawa **angka dadu**.

### 1b. Masuk / keluar encounter dari kartu (diminta 2026-11-29, kerjakan sebelum nomor 2)

- [ ] Tombol **"Masuk giliran" / "Keluar giliran"** langsung di **kartu musuh** (tab Musuh) dan **kartu karakter** (tab Pemain), untuk encounter yang sedang dipilih/berjalan. Kasus: musuh sudah ada (mis. bersembunyi, belum ketahuan) tapi belum ikut giliran; karakter keluar sebentar.
  - Sudah ada: ✕ di "Peserta & inisiatif" (keluar, data tetap) dan "+ Tambah ke giliran" (pemain & musuh milik encounter itu) — `encRemovePart`, `encAddChar`, `encAddEnemy`.
  - Tambahan: tanda di kartu "tidak ikut giliran"; musuh di encounter lain bisa langsung dipindah + masuk (`enemyMove` sudah ada).

### 2. Skill milik karakter (tahap 3 database)

- [ ] Class/skill/boost/feat dari Class Lists disimpan di database (tetap dibaca otomatis tiap 5 menit) + skill buatan DM di tab Data.
- [ ] **Skill yang menempel ke karakter**: **ditugaskan DM** langsung, atau **permintaan pemain → disetujui DM** (dasar skill tree / unlock skill).
- [ ] **Visibilitas skill** (semua / DM / terkunci) + opsi campaign **pemain hanya melihat class-nya sendiri**.
- [ ] **Atur ulang skill** ? — rincian "beberapa hal" dari pemilik repo.

### 3. Karakter (tahap 4)

- [ ] **Atribut** STR, DEX, CON, INT, WIS, CHA (daftar per dunia) + **substat** ? (daftarnya belum ada) — **kanan atas** kartu, kontrol − [jumlah] + Set.
- [ ] **Deskripsi / lore karakter**.
- [ ] **Dompet** dalam mata uang campaign (Efek Pakai bisa `+5 Gold`).
- [ ] **Revisi opsi edit** di halaman pemain & DM (siapa boleh mengubah apa).

### 4. Google Sheet jadi salinan saja

- [ ] Tab Karakter, Akses, Inventori, StatusAktif juga jadi **salinan satu arah** (seperti Item & Status sekarang) → tidak ada lagi konflik dua arah. Sumber kebenaran = tracker.

### 5. Bestiary

- [ ] Daftar musuh milik dunia (HP, MP, AC, atribut, catatan, link wiki) di tab Data.
- [ ] **Tambah musuh dari bestiary** (setup encounter lebih cepat).

### 6. Wiki per dunia (tahap 5)

- [ ] Daftar wiki di database per dunia (campaign lanjutan / one-shot di dunia yang sama berbagi wiki & lore).
- [ ] **Visibilitas bagian wiki** (semua / DM / terkunci) + **lore wiki yang bisa dibuka** per karakter / campaign.

### Nanti (setelah playtest / aturannya ada)

- [ ] **Dice roll** di tracker (Efek Pakai `+1d6 HP`, angka dadu di laporan).
- [ ] **Shop** (pakai harga item + dompet).
- [ ] **Cap** status — `TODO(rules)`, menunggu aturan.
- [ ] Tag karakter **NPC** ? — sementara cukup "Dimainkan DM" (party) / musuh.
- [ ] Siapkan untuk **long campaign**; tunggu feedback playtest.

### Perawatan kode

- [ ] Pecah skrip `dm.html` (±850 baris) ke file terpisah seperti `data-tab.js`.
- [ ] Simpan skrip screenshot (Brave headless) di repo, mis. `npm run shots`, untuk cek tampilan.

## Pertanyaan untuk pemilik repo

- "Atur ulang skill": apa saja yang perlu diubah?
- Substat DnD S0: apa saja?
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
