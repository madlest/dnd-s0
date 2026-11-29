# Rencana Database (multi-campaign)

Keputusan pemilik repo (2026-11-29):

- Mesin: **tetap SQLite** (better-sqlite3), skema dirombak. Dirancang supaya bisa pindah ke PostgreSQL nanti.
- **Data diedit di tracker** (halaman admin). Google Sheet hanya **ekspor satu arah** (salinan/backup).
- **Satu tracker, banyak campaign.** Kode login terikat ke satu campaign.

- **Setiap DM boleh membuat campaign baru** (otomatis jadi DM di sana, dengan kode DM baru). **Admin** (pemilik situs) melihat & mengelola semua campaign (daftar, arsip, buat kode DM).
- **Kode login terpisah per campaign**, format baru: **huruf awal peran + 5 karakter huruf/angka** — `A` Admin, `D` DM, `P` Pemain (mis. `D7KQ2M`, `P3XH9A`). Tanpa huruf mirip (O/0, I/1/L). **Semua kode lama diganti** saat tahap 1 dideploy (kode lama langsung tidak berlaku).
- **Satu mata uang per campaign** dulu (nama + singkatan diatur per campaign).
- **Atribut awal DnD S0**: STR, DEX, CON, INT, WIS, CHA (substat menyusul; campaign lain bisa beda).
- **Peran Kontributor, mode wiki Outline/HedgeDoc, dan `oauth.js` dihapus.**

Status dokumen: **disetujui arah besarnya**; tahap 1 menunggu izin mulai.

## Visibilitas & yang bisa dibuka (catatan pemilik repo 2026-11-29)

Berlaku umum untuk data master (item, skill, lore/wiki, bestiary):

- **Visibilitas per bagian**: `semua` (pemain melihat) · `dm` (hanya DM) · `terkunci` (pemain melihat **"???"** sampai dibuka). Contoh: lore item, skill tertentu, bagian wiki.
- **Membuka (unlock)**: DM menekan "Buka" saat trigger/event selesai — untuk **satu karakter** atau **seluruh campaign**. Tabel `unlocks` (campaign, karakter kosong = semua, jenis, id data, waktu). Tercatat di log.
- **Pemain hanya melihat class-nya sendiri** (opsi per campaign): data class/skill/boost/feat class lain tidak dikirim ke pemain (juga di wiki bagian Class Lists bila memungkinkan).
- Pengamannya di server (seperti Extra Skill): data `dm`/`terkunci` **tidak dikirim** ke browser pemain, bukan sekadar disembunyikan tampilan.

Item (revamp inventori):

- Kolom **lore/keterangan tambahan** (kutipan kecil), bisa `terkunci` → tampil "???" sampai dibuka.
- Kolom **"Dititipkan oleh"**: item titipan dari developer / viewer (tampil kecil di detail item).
- Lore **bisa dilipat** (tertutup secara bawaan, tidak mengganggu yang sudah membaca). Lore yang **baru dibuka** diberi tanda "Baru" sampai dibuka sekali (diingat per browser).

## Dunia (diputuskan 2026-11-29)

**Data master milik dunia**: item, status, bestiary, class/skill/boost/feat, atribut, wiki dipakai bersama semua campaign di dunia yang sama. Isi sesi (karakter, HP/MP, inventori, musuh yang sedang dipakai, encounter, log, unlock) tetap per campaign. Tabel `worlds` (nama) dibuat di tahap 2; "DnD S0" jadi dunia pertama; campaign baru memilih dunia (atau membuat dunia baru).

## Gambaran besar

```text
campaigns ─┬─ access (kode login: Admin / DM / Pemain)  ── sessions
           ├─ characters ─┬─ inventory ──(opsional)── item_defs
           │              ├─ char_skills ───────────── skill_defs ── boost_defs / feat_defs
           │              ├─ char_attributes ───────── attribute_defs
           │              └─ status_active ─────────── status_defs
           ├─ enemies ──(opsional)── enemy_defs (bestiary)
           ├─ encounters ── encounter_participants, action_reports
           ├─ wiki_pages
           └─ log
```

Setiap data campaign memakai kolom `campaign_id`. Server **selalu** menyaring berdasarkan campaign dari kode login. Campaign A tidak bisa melihat atau mengubah data campaign B.

## Tabel

### Campaign & akses

| Tabel | Kolom penting | Catatan |
| --- | --- | --- |
| `campaigns` | id, slug, name, currency_name ("Gold"), currency_short ("G"), classlist_url, sheet_id, archived | Pengaturan per campaign. `classlist_url`/`sheet_id` kosong = tidak dipakai. |
| `access` | + `campaign_id` (kosong untuk Admin), role **Admin** / DM / Pemain, kode `A`/`D`/`P` + 5 | Admin tidak terikat campaign. DM membuat campaign baru → kode DM baru untuk campaign itu. |

Socket.IO: room `dm:<campaign>` dan `char:<id>`. Broadcast hanya ke campaign yang berubah.

### Data master (per campaign, bisa disalin ke campaign lain)

| Tabel | Kolom penting | Menggantikan |
| --- | --- | --- |
| `item_defs` | name, category, effect, lore (kutipan), heal_hp, usable, consumable, price, tags | Tab Item di Sheet |
| `status_defs` | name, group (buff / debuff / dot / class / other), desc, max_stack, classes, cap (`TODO(rules)`) | Tab Status |
| `skill_defs` | class (kosong = umum), slot, name, mp, hp, desc, unlock_level, **extra** (Extra Skill, DM saja), source (classlist / manual) | Class Lists + tab ExtraSkill |
| `boost_defs`, `feat_defs` | skill_id, mp, per, effect / level, effect | Class Lists |
| `class_defs` | name, alias, group, hp_max, mp_max, ac, init, atk, def, move, reach, source | Class Lists |
| `enemy_defs` | name, hp_max, mp_max, ac, attrs, notes, wiki_ref | (baru) — "tambah musuh dari referensi" |
| `attribute_defs` | key, name, kind (atribut / substat), order | (baru) — daftar atribut beda per campaign |
| `wiki_pages` | title, url, folder, order, visibility (semua / DM) | Tab Wiki |

Class Lists di HackMD **tetap otomatis dibaca tiap 5 menit**, lalu disimpan ke `class_defs` / `skill_defs` dengan `source = classlist`. Skill buatan DM (`source = manual`) tidak tertimpa.

### Karakter

| Tabel / kolom | Isi |
| --- | --- |
| `characters` + `campaign_id`, `description`, `lore`, `money` | HP/MP/atribut **milik karakter**; class hanya nilai awal. `money` = dompet dalam mata uang campaign. |
| `char_attributes` | char_id, key, value (atribut & substat) |
| `char_skills` | char_id, skill_id, origin (class / dm / permintaan), state (aktif / diminta / ditolak) — Skill yang menempel ke karakter; **DM menambahkan langsung**, **pemain meminta → DM menyetujui**. |
| `inventory` + `item_def_id` (opsional) | Item dari daftar atau item bebas (nama saja). |

Tabel lain (`enemies`, `encounters`, `encounter_participants`, `action_reports`, `status_active`, `log`) hanya mendapat `campaign_id`.

## Google Sheet setelah ini

1. **Impor sekali**: isi tab Item, Status, ExtraSkill, Wiki, Karakter, Akses, Inventori, StatusAktif → masuk ke DB campaign "DnD S0".
2. Sinkron dua arah **dimatikan** (✅ TODO 4, 2026-11-29). Diganti **salinan satu arah** (app → Sheet) tiap 10 detik, masih hanya untuk campaign pertama.
3. Editan di Sheet **tidak lagi** masuk ke tracker. Ini perubahan kebiasaan untuk DM.

## Tahap 3 — Class & skill (keputusan pemilik repo 2026-11-29)

1. **Skill karakter** = semua skill class-nya (otomatis) **+ tambahan** (diberikan DM / dipelajari dengan skill point / Extra Skill).
2. **Milik dunia**: `class_defs`, `skill_defs`, `boost_defs`, `feat_defs` per dunia (seperti item & status). Dunia "DnD S0" membaca Class Lists HackMD. Dunia tanpa link Class Lists sementara memakai class dari dunia pertama (seperti sekarang); skill buatan DM tetap per dunia.
3. **Sumber = HackMD, satu arah** (HackMD → DB), dibaca **tiap 30 menit** + tombol "Segarkan sekarang". Isi skill Class Lists (nama, slot, biaya, deskripsi, boost, feat) **hanya dibaca** di tracker. Kolom milik tracker (syarat level, bisa dipelajari, harga poin, tampil di wiki) tidak pernah tertimpa. Skill dikenali dari Class + Nama; perubahan isi dicatat di log DM. Skill yang **hilang** dari HackMD tidak dihapus: ditandai ⚠ di tab Data → DM pilih **Sambungkan ke skill baru** (pemilikan ikut pindah) atau **Hapus**. Tombol **Salin jadi skill buatan DM** (bisa diedit bebas).
4. **Extra Skill** (dari tab ExtraSkill Sheet) = skill `extra`, tidak pernah dikirim ke pemain kecuali **pemiliknya**. Hanya **DM** yang bisa memberikannya, dan hanya kalau level karakter ≥ syarat level. Tombol DM **"Tampilkan di wiki"** per Extra Skill → baru semua pemain bisa membacanya (halaman wiki buatan tracker). Tidak pernah ditulis ke HackMD.
5. **Skill point**: kolom per karakter, **diberikan DM** (− [jumlah] + Set, tercatat di log). TODO(rules): poin otomatis per level.
6. **Harga poin per skill** (kolom tracker, bawaan 1).
7. **Pelajari skill** (mode pemain): daftar skill yang ditandai DM **"Bisa dipelajari"** (+ syarat level, opsional hanya class tertentu). Yang belum memenuhi level tampil abu-abu. Pemain memilih skill (total harga ≤ poin) → **permintaan** ke DM → DM **Setujui** (poin dikurangi, skill menempel, masuk log campaign) / **Tolak**. Extra Skill tidak pernah muncul di sini.
8. Tidak ada opsi "pemain hanya melihat class-nya sendiri" (tracker sudah begitu; wiki tetap menampilkan semua class).
9. **Kunci skill**: kolom **Syarat level** per skill (kosong = langsung terbuka). Skill di atas level karakter tampil terkunci (nama + syarat terlihat, tidak bisa Cast). DM bisa 🔒 Kunci / 🔓 Buka satu skill untuk satu karakter (mengalahkan syarat level).
10. **Atur ulang**: **respec** oleh DM (cabut skill yang dipelajari → poin kembali, masuk log), **urutan skill** di kartu (disimpan per karakter), pilihan **sembunyikan skill pasif/terkunci** (tampilan saja), **level** karakter bisa diubah DM di kartu (TODO(rules): HP/MP max tidak otomatis berubah). Atribut → tahap 4.

Tabel baru: `class_defs`, `skill_defs` (+ `source` classlist/manual/extra, `missing`, `level_req`, `learnable`, `learn_classes`, `learn_cost`, `wiki_public`), `boost_defs`, `feat_defs`, `char_skills` (char_id, skill_id, origin dm/learn, cost_paid), `char_skill_locks` (char_id, skill_id, state locked/open), `skill_requests` (campaign, char, skill_ids, cost, state, note). Kolom baru `characters.skill_points`, `characters.skill_order`.

Urutan kerja tahap 3 (tiap langkah: uji → commit; deploy setelah semua selesai):

- **3a** Simpan Class Lists & ExtraSkill ke DB per dunia (tampilan belum berubah) + interval 30 menit + log perubahan.
- **3b** Tab Data → bagian **Skill**: cari/saring, kolom milik tracker, skill buatan DM (form + CSV), ⚠ hilang → Sambungkan/Hapus, Salin.
- **3c** Skill karakter: syarat level & kunci per karakter, DM memberi skill/Extra Skill, level di kartu, Cast hanya skill yang dimiliki & terbuka.
- **3d** Skill point + **Pelajari skill** + permintaan → setujui/tolak + respec.
- **3e** Urutan skill, sembunyikan pasif/terkunci, Extra Skill "Tampilkan di wiki".

## Tahapan (tiap tahap: uji → commit → izin deploy)

1. ✅ (2026-11-29, sudah deploy) **Fondasi campaign** — tabel `campaigns`, `campaign_id` di semua tabel, kode terikat campaign, room per campaign, peran Admin, **format kode baru (semua kode diganti)**, buang Kontributor/Outline/HedgeDoc. Data lama → campaign **"DnD S0"**. Sinkron Sheet sementara tetap jalan, hanya untuk DnD S0. Tampilan: halaman login sama; DM dapat menu "Campaign" (buat campaign baru); Admin dapat daftar semua campaign.
2. ✅ (2026-11-29, item & status; bestiary menyusul) **Data master + halaman "Data" (DM/Admin)** — pilihan **C** (disetujui 2026-11-29): tabel yang bisa dicari, disaring & diedit dengan isian terperiksa + **impor/ekspor CSV**. Mulai dari item (lore, terkunci, dititipkan oleh) & status, lalu bestiary. Impor dari Sheet; Sheet jadi ekspor satu arah.
3. ✅ (2026-11-29, 3a–3e; belum deploy) **Class & skill di DB** — Class Lists → DB; skill buatan DM; **skill menempel ke karakter** (penugasan DM + permintaan pemain).
4. ✅ (2026-11-29, sudah deploy) **Karakter** — tabel `stat_defs` (per dunia, isi awal STR–CHA, impor dari dunia lain) + `char_stats`; kolom `characters.descr`, `dm_notes` (DM-only), `wallet` (boleh minus); `wallet_requests` (pemain Bayar/Kirim → DM). Tab Party pemain. Kode: `src/char-sheet.js`.
5. **Wiki per dunia** — tabel `worlds` (dunia/setting). Campaign **milik satu dunia** (`campaigns.world_id`); campaign lanjutan, one-shot, atau long run di dunia yang sama **berbagi wiki & lore dunia itu**. Note wiki bisa milik dunia (terlihat semua campaign di dunia itu) atau khusus satu campaign. Menu wiki dikelompokkan per dunia. Lore yang bisa dibuka (unlockable) menyusul.

Sesudah itu baru fitur di atasnya: item DB yang bisa dicari, shop, musuh dari bestiary, dan lain-lain (lihat `TODO.md`).

## Keamanan data saat migrasi

- Sebelum migrasi pertama di VM: **salin file database** (`sqlite3 .backup`) ke folder cadangan di volume.
- Migrasi berjalan otomatis saat server menyala (seperti `addColumnIfMissing` sekarang), dalam satu transaksi. Kalau gagal, server berhenti dan data lama tidak berubah.
- Usul tambahan: **backup harian** otomatis (simpan 14 hari).

## Pertanyaan terbuka

- Interface pengelolaan data (halaman "Data" untuk DM/Admin): bentuknya — lihat tahap 2.

- Substat DnD S0 apa saja? (tahap 4)
