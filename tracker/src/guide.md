---
tags: panduan
---
Halaman ini dibuat otomatis oleh tracker. Aturan game ada di note Aturan Dasar & Class Lists; di sini hanya **cara memakai tracker**.

[TOC]

## Masuk

- Buka **dnd.madlest.my.id**, ketik **kode login** dari DM (huruf P + 5 huruf/angka). Kode ini milikmu sendiri, jangan dibagikan.
- Tetap masuk di HP/laptop itu sampai kamu menekan **Keluar**.
- Lencana di samping judul: **Terhubung** (hijau) = data langsung tersambung. **Menyambung ulang…** (kuning) = sinyal putus sebentar, tunggu saja. **Terputus** (merah) = muat ulang halaman.

## Kartu karakter

- **HP & MP** di atas kartu. Kalau DM mengubahnya, angkanya langsung berubah di layarmu juga.
- **Stat** (STR, DEX, …) di kanan atas kartu. Hanya DM yang bisa mengubahnya.
- **Status** (Stun, Regen, …) tampil sebagai chip: "2 turn" = sisa turn, "×3" = jumlah stack. Di laptop, arahkan kursor ke chip untuk membaca keterangannya; daftar lengkap ada di note Status Effects.
- **Deskripsi**: tulis siapa karaktermu. Teman se-party bisa membacanya di tab **Party**.

## Skill & Cast

- Tiap baris skill: slot (C1 = Cantrip 1, T2 = Spell Tier 2, Pasif), nama, biaya, dan tombol **Cast**.
- Klik nama skill untuk membaca deskripsi, **Boost**, dan **Feat**.
- **Cast** langsung mengurangi MP (dan HP kalau skill itu memakai HP). Kalau MP tidak cukup, Cast ditolak.
- **Boost**: pilih paling banyak **satu** Boost per Cast. Boost "Per N MP" bisa diulang (isi jumlahnya).
- Skill yang belum terbuka bertanda 🔒 (mis. "🔒 Lv 3" = terbuka di Level 3).
- **Pelajari skill**: kalau punya skill point, pilih skill lalu tekan **Ajukan ke DM**. Poin baru terpakai setelah DM menyetujui.
- **Mekanik class** (Tenet, Crest, Katalis): ada penghitung di kartu. Tekan **+ / −** sesuai hasil di meja; tracker tidak menghitungnya sendiri.

## Giliran & aksi

- Saat encounter berjalan, kotak **Giliran** di atas menunjukkan urutan. Saat tiba giliranmu muncul **Giliranmu!**.
- Tombol **Aksi** (atau **Serang** di daftar musuh): pilih ⚔ **Serang**, ✚ **Bantu** (heal teman), atau 💬 **Interaksi** (bicara, bujuk, periksa, …).
- Isi target, **angka dadu** dari meja, hasil (Kena / Meleset), dan jumlah damage/heal, lalu **Kirim ke DM**.
- Laporan baru berlaku setelah **DM menyetujui**. Statusnya terlihat di **Laporanmu**: menunggu, diterapkan, atau ditolak.
- Klik nama musuh untuk membaca deskripsinya. "???" = DM belum membukanya untukmu.

## Inventori

- Klik item untuk membuka keterangannya. Tanda **Baru** = ada catatan yang belum kamu baca.
- Tombol **Pakai** langsung menerapkan efek item (mis. +15 HP). Kalau satu efek gagal, item tidak terpakai sama sekali.
- Hanya DM yang bisa menambah atau mengurangi jumlah item.

## Dompet

- Saldo uang ada di kotak **Dompet**. Hanya kamu dan DM yang bisa melihatnya.
- **Bayar / beli**: ajukan pengeluaran (tulis untuk apa). **Kirim ke** teman: pilih nama penerima.
- Semua pengajuan menunggu **DM menyetujui** dulu. Selama masih menunggu, pengajuan bisa kamu batalkan.

## Party, riwayat & wiki

- Tab **Party**: HP, MP, status, dan deskripsi teman se-party. Inventori, stat, dan dompet teman tidak terlihat.
- **Riwayat**: semua yang terjadi pada karaktermu. Tekan **Tampilkan lebih lama** untuk melihat yang lama.
- **Wiki**: aturan, class, item, dan halaman tiap karakter. Kotak cari mencari di semua catatan (tekan `/` untuk langsung mengetik). `tag:rules` = hanya catatan bertag *rules*.
- Menu **Data game** di wiki: **Class** (stats awal, semua skill, Boost, Feat) dan **Skill** (daftar semua skill). Nama status yang bergaris titik-titik bisa disorot atau diketuk untuk melihat artinya. Di HP, menu wiki ada di tombol **☰ Menu**.
- Tombol ☀️ / 🌙 di atas mengganti tema terang / gelap.
- Bagian "???" di wiki = rahasia yang belum dibuka DM.

## Kalau ada masalah

- Angka terlihat salah atau tombol tidak bereaksi: **muat ulang halaman** (tarik ke bawah di HP / F5).
- Kode ditolak: cek huruf besarnya (tanpa huruf I, L, O, angka 0 dan 1). Kalau masih ditolak, tanya DM.
- Tiba-tiba kembali ke halaman login: login berlaku 30 hari, atau DM sudah mengganti kodemu. Masukkan kode lagi (minta kode baru ke DM kalau ditolak).
- Salah tekan Cast atau Pakai: bilang ke DM. DM bisa membatalkan atau membetulkannya.

:::dm
## Catatan untuk DM

- **Ganti kode** (kartu karakter, klik dua kali): kalau kode pemain bocor. Kode lama langsung tidak berlaku dan semua perangkat yang memakainya keluar; kode baru tampil di kartu.
- **↶ Batalkan** (kolom log): membatalkan aksi DM terakhir (damage, status, item, giliran, dompet, …). Hanya satu tingkat, dan tidak bisa kalau sesudahnya ada perubahan lain (mis. pemain Cast). Data tab Data, kode login, dan tambah/hapus karakter tidak termasuk.
- **Ringkasan sesi** (kolom log): log sesi terakhir dalam bentuk markdown untuk note Session di HackMD. "Versi untuk pemain" tanpa HP & aksi musuh.
- **👁 Lihat sebagai pemain** di kartu: melihat persis tampilan pemain itu (tombol tidak bisa dipakai).
- **Cadangan database** dibuat otomatis tiap minggu di VM (`~/dnd-s0/backups/auto`, 8 terakhir).
:::
