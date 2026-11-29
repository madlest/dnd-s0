# DnD S0 Tracker

Tracker karakter realtime untuk campaign D&D homebrew **DnD S0**, yang memakai sistem **MP** (bukan spell slot).

Produksi: <https://dnd.madlest.my.id>

## Isi aplikasi

**Untuk pemain** (login dengan kode dari DM):

- HP, MP, status, dan inventori karakter sendiri.
- Daftar skill ringkas. Tombol **Cast** langsung mengurangi MP (dan HP kalau ada biaya HP), dengan pilihan Boost.
- Penghitung mekanik class: Tenet (Paladin), Crest (Magician), dan Katalis (Alchemist).
- Urutan giliran encounter yang sedang berjalan, termasuk tanda **"Giliranmu!"**.
- Formulir **Lapor aksi** setelah Cast atau Serang (target, kena/meleset, damage/heal, status). Laporan baru berlaku setelah disetujui DM.
- Menu **Wiki** yang menampilkan note dari HackMD, per dunia. DM mengatur daftar note di tab Data → Wiki, bisa menyembunyikan bagian (`:::dm`), mengunci bagian (`:::terkunci Nama`, pemain melihat "???" sampai dibuka), dan menulis lore rahasia di tracker (`{{lore:Nama}}`, tab Data → Lore).

**Untuk DM**:

- Semua kartu pemain dalam satu layar: mengubah HP/MP, item, dan status, melihat kode login, dan menambah pemain baru.
- **Encounter** dengan catatan DM, daftar musuh, inisiatif, dan turn (Mulai / Berikutnya / Sebelumnya / Selesai).
- **Penjelajahan**: giliran di luar combat yang selalu ada. Giliran ini dijeda saat combat berjalan dan lanjut lagi setelah combat selesai.
- **Aksi cepat**: memilih pelaku dan target, lalu memasukkan damage/heal dan status opsional.
- Persetujuan **laporan aksi** dari pemain.
- Log semua aksi, yang bisa dihapus per entri atau sekaligus.
- Status sinkron Google Sheets dan Class Lists, dengan tombol "Segarkan sekarang".

Data rahasia tidak pernah dikirim ke pemain. Pengecekannya dilakukan di server, bukan hanya disembunyikan di tampilan. Data rahasia yang dimaksud:

- Extra Skill
- data musuh, kecuali nama musuh di urutan giliran
- catatan DM
- kode login

## Sumber data

| Data | Tempat | Arah |
|---|---|---|
| Class, skill, boost, feat | Note **Class Lists** di HackMD (ditulis biasa, mis. `#### Spell Tier 1: Shield Slam (20 MP)`) | HackMD → tracker, tiap 30 menit |
| Extra Skill | Google Sheets (privat) | Sheet → tracker |
| Isi note wiki | HackMD (lewat link download) | HackMD → tracker |
| Karakter (+ stat, dompet, deskripsi, catatan DM), musuh, akses, inventori, status aktif, item, status, bestiary, daftar wiki, lore wiki | SQLite → Google Sheets | **salinan** satu arah, tiap 10 detik (editan di Sheet ditimpa) |
| Log | SQLite → tab Log di Sheet | ditambahkan ke bawah |
| Encounter, giliran, laporan aksi | SQLite | — |

Aturan resmi ada di workspace HackMD tim "Rajelas DnD". Bagian aturan yang belum selesai ("To be cooked") ditandai `TODO(rules)` di kode.

## Struktur repo

```text
tracker/        aplikasi Node.js (server + halaman web + uji)
  src/          server.js, actions.js (semua aksi & aturan), db.js, sync.js, classlist.js, wiki.js, ...
  public/       index.html (login), player.html, dm.html, wiki.html, common.js, app.css
  test/         uji otomatis (npm test)
deploy/         docker-compose.yml, contoh .env, contoh konfigurasi nginx
apps-script/    Setup.gs untuk membuat tab-tab Google Sheet
CLAUDE.md       catatan lengkap keputusan & cara kerja (untuk Claude Code)
```

## Menjalankan di laptop

Butuh **Node.js 26** atau lebih baru.

```bash
cd tracker
npm install
npm start          # http://127.0.0.1:8792
npm run codes      # tampilkan kode login
```

Tanpa `SHEET_ID` dan `CLASSLIST_URL`, tracker memakai data contoh dengan tiga karakter: Aldric (Warrior), Brakka (Barbarian), dan Cyra (Magician).

### Pengaturan (environment)

| Variabel | Isi |
|---|---|
| `PORT`, `HOST` | default `8792`, `127.0.0.1` |
| `DATA_DIR` | folder database SQLite (default `tracker/data`) |
| `SHEET_ID` | ID Google Sheet; kosong = sinkron mati |
| `GOOGLE_APPLICATION_CREDENTIALS` | file kunci service account Google |
| `CLASSLIST_URL` | link note Class Lists di HackMD |
| `COOKIE_SECURE=1`, `TRUST_PROXY` | untuk produksi di belakang nginx (HTTPS) |

## Uji

```bash
cd tracker
npm test
```

Uji menyalakan server sendiri dengan database sementara, dan memakai Google Sheets, HackMD, serta wiki **palsu**, jadi data asli tidak tersentuh. Uji akan menolak jalan kalau port 8792 sedang dipakai, misalnya oleh server demo.

## Deploy

Produksi berjalan di VM (ARM64) memakai Docker Compose (project `dnd-s0`), di belakang nginx dan certbot. Rahasia disimpan di `.env` dan kunci Google di VM, **tidak di repo**. Langkah deploy dan detail server ada di `CLAUDE.md`, bagian "Server".

## Keamanan

- Jangan commit `.env`, kunci service account, database, atau data pemain asli. Semua sudah tercantum di `.gitignore`.
- Google Sheet hanya dibagikan ke DM dan service account, **tidak pernah** dibuka untuk "Anyone with the link".
- Extra Skill tidak boleh ditulis di wiki atau HackMD. Kalau tetap ada yang menulisnya, tracker selalu membuang bagian berjudul "Extra Skill" sebelum menampilkannya.
