# TODO — Revisi Tracker (dari catatan 2026-11-28)

Status: `[ ]` belum · `[~]` sebagian sudah ada · `?` perlu diperjelas pemilik repo sebelum dikerjakan.
Ingat: fitur yang butuh library/skema database baru → tanya dulu (2–3 opsi).

## A. Perbaikan bug

- [x] **Spoiler di wiki tracker tidak jalan** — penyebab: komentar HTML `<!-- :::spoiler … -->` di Class Lists tampil sebagai teks mentah. Sekarang komentar dibuang (`preprocess` di `src/wiki.js`).
- [x] **Status tidak kelihatan di browser lain** (Edge) — pilihan status pakai `<datalist>` (tidak muncul di sebagian browser) → diganti daftar buatan sendiri; warna chip punya cadangan untuk browser tanpa `color-mix()`.

## B. Turn, status & interaksi

- [x] Tombol **+1t** di chip status (maks. 99 turn).
- [~] **Kategori status**: Buff, Debuff, DoT, Mekanik Class dikelompokkan di pilihan & warna chip (dari kolom Kategori tab Status). Tinggal isi "DoT" di Sheet untuk status yang memberi damage tiap turn.
- [ ] **Cap** status (to be cooked → `TODO(rules)`; sudah ada Maks Stack, cap lain menunggu aturan).
- [ ] **Interaksi dengan musuh** (bukan hanya Serang): pemain memilih musuh → aksi "Interaksi" berisi catatan/komentar + **angka hasil roll dadu**, dikirim ke DM.
- [x] **Sisa turn di chip status** lebih jelas ("3 turn", warna emas) & bisa diubah (−1t / +1t).
- [x] **Status massal (AoE / event)** di panel Encounter DM: pilih banyak target (Semua/Pemain/Musuh) → pasang, lepas, ±turn, ±stack sekaligus. Target yang tidak cocok dilewati + dilaporkan.
- [x] Semua kotak pilihan (status di Aksi cepat, laporan pemain, tambah item) memakai daftar buatan sendiri — tidak ada lagi `<datalist>`.
- [ ] **Tambahkan lagi peserta yang sudah dikeluarkan dari encounter**.
- [ ] **Dice roll** (nanti saja).

## C. Karakter & skill

- [ ] **Skill tambahan yang menempel ke karakter**, bisa ditambah DM maupun pemain.
- [ ] **Skill tree / unlock skill**, 2 opsi: (1) **ditugaskan DM**, (2) **permintaan pemain → disetujui DM**.
- [ ] **Atur ulang skill** ? ("beberapa hal" — rincian menyusul dari pemilik repo)
- [ ] **Deskripsi/lore + atribut** di data karakter; **UI atribut & substat di kanan atas** kartu.
- [ ] **Input angka kustom HP & MP**: tombol −1/−5/+1 dst. diganti tombol **−** dan **+** dengan kotak angka kecil di antaranya (isi jumlah, tekan − atau +). Nanti juga untuk atribut.
- [ ] **HP, MP & atribut menempel ke karakter**, bukan diambil dari class lagi (class hanya nilai awal).
- [ ] **Revisi opsi edit** di halaman pemain & DM (apa saja yang boleh diubah siapa).

## D. Inventori & item

- [ ] **Item collapsible** + kutipan deskripsi/lore + tombol **Pakai/Konsumsi** (data lore sudah ada; tampilan inventori belum).
- [ ] **Item berevolusi**: kolom "Berevolusi jadi" + "Syarat evolusi" sudah ada; tombol DM "Evolusi" di inventori (ganti item, lore baru, tercatat di log) belum.
- [ ] Lore item bisa **terkunci** ("???") sampai DM membukanya (per karakter / seluruh campaign) setelah trigger/event; kolom **"Dititipkan oleh"** untuk item titipan developer/viewer.
- [x] **Database item** dengan UI yang mudah dicari (tab Data). Daftar survival siap impor: `wiki/item-survival.csv`.
- [ ] **Shop** (nanti).

## E. UI/UX umum

- [~] Optimasi UI/UX (sudah mulai: tab Encounter/Pemain di DM, navigasi halaman pemain, riwayat dilipat).
- [x] **Tab DM**: Pemain · Musuh · Encounter (Musuh punya tab sendiri + pilihan encounter; tab terakhir diingat).
- [ ] Tag karakter **NPC** (selain Pemain / Musuh) ?
- [ ] **Collapse all**, **kembali ke atas**, **pagination** (log/daftar panjang).
- [ ] **"Laporanmu" di halaman pemain dibatasi 5 terakhir** + opsi **lihat riwayat semua kejadian**.
- [ ] **Tambah musuh dari referensi** Wiki/Database (setup lebih cepat; terkait ide Bestiary).

## F. Multi-campaign (besar — butuh keputusan desain dulu)

- [~] **Bisa dipakai campaign lain**: data sesi terpisah per campaign (tahap 1 selesai: campaign, Admin, kode A/D/P + 5). Aturan, wiki & Sheet per campaign menyusul (tahap 2–5, `docs/rencana-database.md`).
- [ ] **Wiki per dunia**: campaign milik satu "dunia"; campaign lanjutan / one-shot di dunia yang sama berbagi wiki & lore (tahap 5).
- [ ] **Ekonomi terpisah** (mata uang per campaign) + **inventori ikut campaign**.
- [ ] **Lore yang bisa dibuka (unlockable)** per pemain/campaign.
- [ ] **Visibilitas per bagian** (lore, skill, wiki): semua / DM saja / terkunci — dicek di server, data tersembunyi tidak dikirim ke pemain.
- [ ] Opsi campaign: **pemain hanya melihat class-nya sendiri** (class/skill lain tidak dikirim).
- [x] **Halaman Data** (tahap 2, pilihan C): item & status, cari/saring/edit + impor/ekspor CSV. Bestiary menyusul.
- [ ] **Database pusat yang proper di VM Oracle** (master item/skill/musuh/karakter, menggantikan peran Google Sheet). Pilihan DB & skema → tanya dulu (2–3 opsi).
- [ ] **Metode sinkron yang lebih baik** antara Sheet, wiki & tracker.
- [ ] Siapkan untuk **long campaign**; tunggu feedback playtest.

## Sudah ada di kode (belum tercatat di CLAUDE.md, commit 2026-11-28)

- `d8794ce`: DM dashboard dibagi tab Encounter/Pemain; pemain melihat daftar **musuh di encounter** + tombol Serang per musuh; navigasi halaman pemain; riwayat jadi `<details>`; `wiki/item-survival.md` baru.
- `2d10812`, `f827b61`: tombol **Spreadsheet** di header DM (`sheetUrl` di `dmState`).
- Belum di-commit: `wiki/item-survival.md` — efek +HP untuk makanan + 4 item baru (Kopi Kaleng, Tongkat Pendar, Baterai Radio Cadangan, Tablet Konsentrat Herba).
