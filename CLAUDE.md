# CLAUDE.md — DnD S0 Tracker

Panduan untuk Claude saat bekerja di repo ini. Baca sampai habis sebelum mengubah kode. Gambaran umum untuk manusia ada di `README.md`.
Keadaan terakhir: **2026-11-29** — TODO 8 (keamanan & perawatan): **sesi kedaluwarsa 30 hari**, **Ganti kode** pemain (DM), **header keamanan + CSP** (tanpa skrip inline), **CI GitHub Actions**, versi **0.2.0** di `/health` & dashboard; **719 uji lulus**, **sudah di-deploy** (tanpa migrasi DB; CI lulus). Sebelumnya paket saran (TODO 7): **Batalkan aksi DM**, **cadangan mingguan**, **/health**, **Ringkasan sesi**, **panduan pemain** selesai, **684 uji lulus**, **sudah di-deploy** (tabel baru `undo_stack`; cadangan sebelum deploy `~/dnd-s0/backups/backup-pre-todo7-20261129-0939.db`) dan dirilis sebagai **v0.2**. Sebelumnya **Ekspor Class Lists** + **dm.html dipecah** sudah di-deploy (commit `2f41bda`). Sebelumnya TODO 6 (**Wiki per dunia**) sudah di-deploy (commit `70df570`; 6 note tab Wiki Sheet terimpor ke `wiki_pages`, cadangan `~/dnd-s0/backups/backup-pre-todo6-20261129-0459.db`). Berikutnya: bagian "Nanti" / "Perawatan kode" di `TODO.md` — tanya pemilik repo dulu mana yang dikerjakan. Cadangan DB di VM: `~/dnd-s0/backups/` (otomatis **mingguan** di `auto/tracker-auto-*.db` setelah TODO 7 di-deploy; backup manual tetap sebelum deploy yang membawa migrasi; `sqlite3` tidak ada di VM → pakai `better-sqlite3 .backup()` di dalam container (DB di **`/data/tracker.db`**) lalu `docker compose cp`). Kode Admin produksi: `~/dnd-s0/admin-code.txt` di VM (jangan tampilkan di chat).

## Tentang proyek

Web app tracker karakter untuk campaign D&D homebrew **DnD S0**. Sistemnya memakai **MP**, bukan spell slot.

- **Pemain**: data karakter sendiri (HP, MP, status, item), tombol **Cast** mengurangi MP sesuai biaya skill, melihat urutan giliran encounter, melaporkan hasil aksi ke DM.
- **DM**: dashboard semua pemain + musuh + encounter/turn, realtime.
- **Data terpusat** di server, bukan di browser pemain. Keputusan final; jangan sarankan localStorage sebagai penyimpanan utama (localStorage hanya untuk kenyamanan tampilan, mis. encounter yang dipilih DM).
- **Hosting**: VM Oracle Cloud milik pemilik repo. Domain: **<https://dnd.madlest.my.id>**.
- Repo GitHub **privat**: `madlest/dnd-s0` (branch `main`). Rilis: **v0.1** (tag `v0.1` di commit `4d63b60`, 2026-11-21), **v0.2** (2026-11-29). Rilis berikutnya: tag `v0.x` + `gh release create` dengan catatan rilis berbahasa Indonesia.

## Tentang pemilik repo

- Lulusan IT (S.Kom.), paham logika, tapi **bukan programmer ahli**. Jelaskan keputusan teknis dengan bahasa sederhana.
- Komunikasi dalam **Bahasa Indonesia**, singkat dan langsung.
- Sebelum memilih library, framework, atau skema database baru, **tanya dulu** dan beri 2–3 opsi beserta untung-ruginya.
- **Tanya dulu sebelum deploy / mengubah apa pun di VM** (nginx, firewall, service, container). Hapus data permanen hanya dengan "ya, hapus" yang jelas.
- Commit & push ke GitHub boleh setelah fitur selesai dan uji lulus (selama ini selalu diminta/diizinkan).
- Uji di browser: pakai **satu** alamat lokal `http://127.0.0.1:8792`, jangan ganti-ganti port/host.
- **Cek tampilan dengan screenshot** setiap mengubah UI (pemilik repo menilai kerapian/kesejajaran secara visual). Claude in Chrome sering tidak tersedia → pakai **Brave headless** lewat `tools/shot.js` dengan demo `tools/demo.js` (cara pakai di komentar atas tiap file), ukuran 1440×900 dan HP 390×844.
- Server demo laptop WAJIB dijalankan dengan Node 26 (`export PATH="$HOME/.local/opt/node/bin:$PATH"`); dengan Node 18 bawaan, demo langsung mati (better-sqlite3).

## Sumber data aturan (HackMD)

Workspace tim HackMD "Rajelas DnD", folder `DnD S0`. Aturan di sini sumber kebenaran; kalau kode bertentangan, tanya dulu.

| Note | URL (permalink / alamat ID) |
|---|---|
| Home | <https://hackmd.io/@rajelasdnd/dnd-s0-home> |
| Class Lists | <https://hackmd.io/@rajelasdnd/ClassLists> · <https://hackmd.io/Gk3XscMkRGypYf2z0Lwu5Q> |
| Status Effects & Istilah | <https://hackmd.io/@rajelasdnd/dnd-s0-status-effects> · <https://hackmd.io/2O7pEcOMQ9K0ioqkarcjmw> |
| Aturan Dasar | <https://hackmd.io/@rajelasdnd/dnd-s0-aturan-dasar> · <https://hackmd.io/ZS2S-XhuQO68xnpxCz177g> |
| Item List | <https://hackmd.io/@rajelasdnd/dnd-s0-item-list> · <https://hackmd.io/cvzw0XYLQ-mjpw4MHMScFA> |
| Session 0 | <https://hackmd.io/TNGKssdkQ-yOrvXmSyte5A> |

Kuota API HackMD hanya **400 panggilan/bulan** → tracker **tidak memakai API HackMD**; isi note diambil lewat `…/download` (tidak memakai kuota; note harus bisa dibaca lewat link).

## Aturan game yang relevan untuk tracker

- **Class**: Melee, Ranged, Extra (13 class). **Skill** per class: Passive, Cantrip 1–2, Spell Tier 1–3, tiap skill punya biaya MP (kadang + HP).
- **Cast**: MP (dan HP) dikurangi sesuai biaya; kalau kurang, ditolak. **Boost**: tambahan MP, maks. **satu** per cast; "Per N MP" = bisa diulang.
- **Feat**: efek tambahan di level tertentu. **Extra Skill**: skill tambahan di level tertentu (spoiler, DM saja).
- **Grid**: 1 kotak = 5 feet. **Status effect**: daftar di note Status Effects. **Item**: daftar di Item List.
- **Mekanik class**: Tenet (Paladin, maks. 3; didapat dari aksi Dodge), Crest (Magician; didapat "jika spell kena"), Katalis (Alchemist; dibuat dengan Brew).
- Bagian "To be cooked" (pemulihan MP, rest, aksi per turn, Sisa Turn) **belum ada aturannya**. Jangan mengarang; buat mudah diganti dan tandai `TODO(rules)`.

## Batasan penting

- **Extra Skill = spoiler.** Jangan pernah dikirim ke pemain (UI, API, data browser). Hanya DM. Juga **tidak boleh ditulis di wiki**; hanya di Sheet tab ExtraSkill. Pengaman: tracker **selalu membuang** bagian berjudul "Extra Skill" dari note mana pun (wiki & Class Lists).
- **Data DM-only** (catatan DM, musuh, NPC, balancing, kode login, laporan pemain lain) hanya untuk DM, dicek di server. Pengecualian yang diputuskan pemilik repo: **nama musuh** tampil di urutan giliran encounter yang berjalan.
- Pemain hanya bisa mengubah data karakternya sendiri. Data musuh hanya diubah DM (laporan pemain harus disetujui DM).
- Jangan commit kredensial, `.env`, kunci Google, atau data pemain asli.

## Arsitektur & peta kode

- **Node.js 26 LTS** (laptop: `~/.local/opt/node`, pakai `export PATH="$HOME/.local/opt/node/bin:$PATH"`; Node 18 bawaan sistem TIDAK bisa). Express 5, Socket.IO 4.8, better-sqlite3 12 (disetujui di `allowScripts`), markdown-it 15, @googleapis/sheets 18. Frontend HTML/CSS/JS biasa.
- `tracker/src/`
  - `server.js` — HTTP + Socket.IO; `playerState()` (tanpa Extra Skill/musuh/catatan) & `dmState()`; `handle()` mengecek ulang login di setiap aksi; hasil aksi `DM_ONLY` / `ALL` / id karakter → broadcast.
  - `actions.js` — **semua aksi & aturan**: cast (`castCost`/`payCost` = satu-satunya tempat biaya, `TODO(rules)` spell slot), adjust, item, musuh, status (`statusClassProblem`), tambah pemain (`charAdd`), encounter & turn (`endOfTurnStatuses` = `TODO(rules)`), aksi cepat (`applyAction`), laporan pemain (`actionReport`, `reportResolve`), status massal (`statusBulk`), campaign (`campaignCreate`/`campaignEdit`/`dmCodeAdd`/`dmCodeRemove`). **Semua lookup lewat `charIn`/`enemyIn`/`partIn`/`getEncounter(user, …)`** (cek campaign) — jangan pakai `stmt.getChar.get` langsung untuk input dari user.
  - `db.js` — skema SQLite + migrasi kecil (`addColumnIfMissing`, rebuild tabel akses), prepared statements, login/sesi, `nextCharId`, data contoh (hanya tanpa Sheet).
  - `defs.js` — **data master milik dunia**: item (`item_defs`: deskripsi, **Efek Pakai** (`+15 HP; -5 MP; +Regen 2t; -Racun` → diterapkan otomatis oleh `useItem`, satu efek gagal = batal utuh; dadu belum), bisa dipakai, habis dipakai, harga, lore + visibilitas semua/dm/terkunci, kontributor (DM-only, tidak dikirim ke pemain), berevolusi jadi + syarat evolusi DM-only, tag) & status (`status_defs`). `playerItems` membuang lore DM-only/terkunci, data evolusi & kontributor. **Jangan tulis "titipan"/"dititipkan" atau "habis/tidak habis dipakai" di tampilan pemain** (keputusan pemilik repo). `importLegacy` = isi awal dunia pertama dari daftar lama (sekali, setelah `loadCachedRules`). Simpan/ganti nama (inventori & status aktif ikut)/hapus/impor CSV (sel kosong = tidak diubah).
  - `rules.js` — data aturan (contoh untuk laptop) + `setRules` (dari Sheet) + `setClassListOverride` (dari Class Lists) + `playerRulesFor` (tanpa Extra Skill) / `dmRules`.
  - `sync.js`, `sheet-tabs.js`, `sheets-client.js` — salinan ke Google Sheets (tracker → Sheet) + tab aturan (Sheet → tracker).
  - `classlist.js` (pembaca note Class Lists), `classlist-source.js` (unduh tiap 30 menit, simpan versi benar di tabel `kv`: `classlist` = hasil baca, `classlist_raw` = teks note), `classlist-export.js` (tab Data → Skill → **Ekspor Class Lists**, socket `classListExport` DM-only: `noteWithoutExtra` = note asli tanpa bagian Extra Skill; `fromDatabase` = markdown dari tabel class/skill/boost/feat, teks polos, tanpa Extra Skill & skill buatan DM; keduanya terbaca ulang identik oleh `parseClassList`), `skills.js` (class/skill/boost/feat/Extra Skill per dunia di DB: `class_defs`, `skill_defs`, `boost_defs`, `feat_defs`; kolom markdown asli `class_defs.alias/intro_md/more_md`, `skill_defs.descr_md`, `boost_defs.effect_md`, `feat_defs.effect_md` (2026-11-30; teks polos lama tetap untuk kartu Cast/Sheet; komentar `<!-- -->` di note dibuang pembaca); skill hilang = `missing`, perubahan → log DM), `skill-edit.js` (tab Data → Skill: skill buatan DM + kolom milik tracker `level_req`/`learnable`/`learn_classes`/`learn_cost`/`tags`; isi skill Class Lists/Extra Skill hanya dibaca; Sambungkan `skillLink`, Salin `skillCopy` → skill umum), `char-skills.js` (skill milik karakter: class otomatis kecuali "bisa dipelajari" + `char_skills` (origin dm/learn) + `char_skill_locks` (locked/open mengalahkan syarat level); `viewFor(ch)` = satu-satunya sumber daftar skill kartu & Cast; aksi `skillGrant`/`skillRevoke`/`skillLock`/`charLevel`; Extra Skill hanya terkirim ke pemiliknya; skill point `characters.skill_points` (DM memberi, `TODO(rules)` otomatis per level), `learnableFor` + `skill_requests` (satu menunggu per karakter; `skillRequest`/`skillRequestCancel`/`skillRequestResolve` memeriksa ulang poin & level; `skillRespec` mengembalikan `cost_paid`); urutan skill per karakter `characters.skill_order` (`skillOrder`); sembunyikan pasif/terkunci = localStorage `skillHide:<char>`).
  - `char-sheet.js` (tahap 4) — **stat** milik dunia (`stat_defs`: nama, singkatan, kelompok Atribut/Substat, nilai awal, min/maks, urutan; isi awal STR–CHA nilai 10 sekali per dunia; `copyStatsFrom` = impor dari dunia lain) + nilai per karakter `char_stats` (hanya DM: `statSet`; angka saja, `modifierOf` disiapkan `TODO(rules)`); `characters.descr` (pemain & DM, `charText`), `characters.dm_notes` (**DM-ONLY**, dibuang `playerChar()` di `playerState`), `characters.wallet` (boleh minus = utang; DM `walletAdjust`; pemain `walletRequest` bayar/kirim → `walletRequestResolve`, maks. 5 menunggu); `partyOf` = tab Party pemain (nama, class, level, deskripsi, HP, MP, status — **tanpa** skill/inventori/stat/dompet). Karena tab Party, `broadcastChange` sekarang mengirim ulang ke seluruh campaign. Efek Pakai `+5 Gold` (satuan = nama/singkatan mata uang campaign dunia itu, atau "uang").
  - `wiki.js` — halaman buatan tracker **karakter** (`karakter-K1`, folder `<folder wiki>/Karakter/<campaign>`; isi dari `char-sheet.wikiCharacters`: profil + skill yang terbuka; Extra Skill hanya yang `wiki_public`; **tanpa** stat/dompet/HP/catatan DM; terlihat semua campaign di dunia wiki; DM sembunyikan per karakter `characters.wiki_hidden` / `charWikiHidden`, tombol di lipatan "Deskripsi & catatan DM"; teks pemain di-escape `mdText`). Semua fungsi menerima `viewer = { worldId, campaignId, charId, dm }` (`wikiViewer` di `server.js`). **Blok `:::dm` / `:::terkunci Nama` yang tidak boleh dilihat DIBUANG di `preprocess`** (tidak masuk HTML, daftar isi, maupun indeks pencarian); pemain melihat `???` (`.wiki-locked`), bagian yang sudah dibuka diberi kotak hijau "Terbuka"; DM melihat semua dengan tanda + tombol "Buka untuk…" (`page()` mengirim `locks`/`noteLock`/`chars` hanya ke DM). Note terkunci: judul terlihat 🔒, isi tidak diambil. Juga halaman **"Extra Skill terbuka"** (`extra-skill-terbuka`): hanya Extra Skill yang DM centang "Tampilkan di wiki" (`skill_defs.wiki_public`); nama skill ditulis tebal, bukan judul. Menu Wiki `/wiki`: daftar dari database dunia (tab Data → Wiki), isi dari HackMD; penanda `{{...}}`; `:::spoiler`/`==mark==`; buang `<style>`, `{%hackmd%}`, komentar `<!-- -->`, bagian Extra Skill. Wiki = HackMD saja.
  - `wiki-data.js` (TODO 9 tahap A) — halaman wiki **dari database** (menu "Data game"): `class` (kartu per grup), `class-<nama>` (kotak Stats + bagian lain Class Lists seperti Senjata/Item awal + karakter class itu; skill sebagai kartu, Boost/Feat dilipat), `skill` (tabel semua skill). **Hanya skill `source = 'classlist'`** (tanpa Extra Skill & skill buatan DM). Teks berformat dari kolom `*_md` lewat `render` wiki.js; nama status → `<span class="stl" data-tip>` (keterangan saat disorot/diketuk, `wiki-page.js`). `tree()` menaruh kelompok `{ data: true }` SESUDAH kelompok catatan. Di HP menu wiki = laci (☰ Menu). Edit (DM) sementara → note Class Lists (`CLASSLIST_URL`).
  - `wiki-db.js` (TODO 6) — **daftar wiki milik dunia** (`wiki_pages`: judul, link HackMD (pertama = sumber), folder, urutan, `campaign_id` kosong = semua campaign dunia, visibilitas semua/terkunci/dm; `note_id` dari link = alamat `/wiki#<id>`), **lore** (`wiki_lore`: teks rahasia hanya di tracker, disisipkan `{{lore:Nama}}` di baris sendiri), **yang dibuka** (`wiki_unlocks`: campaign kosong = seluruh dunia, char kosong = semua karakter campaign; kunci `k:<nama huruf kecil>` untuk blok/lore — nama sama terbuka bersama — dan `n:<note_id>` untuk note terkunci). `pagesFor(viewer)` = satu-satunya penyaring note (campaign lain & note DM tidak pernah masuk). `noteRef`/`noteIdFrom` pindah ke sini. `importLegacy` = tab Wiki Sheet (aturan tersimpan) → dunia pertama, sekali, **sebelum** sinkron pertama. Aksi `wikiUnlock` (socket) + `POST /api/wiki-unlock` (tombol DM di halaman wiki).
  - `bestiary.js` (TODO 5) — musuh **milik dunia** (`enemy_defs` + `enemy_def_stats` + `enemy_skills`), diedit di tab Data → Bestiary (form/CSV; skill ditulis satu per baris `Nama (5 MP + 2 HP): deskripsi` / `(Passive)`, dicocokkan dengan nama supaya id tetap). `enemyAdd` dengan `defId` = **salinan** (HP/MP/AC/stat → `enemy_stats`, catatan DM → `notes`) + `enemies.def_id` (skill, deskripsi, link wiki selalu dari bestiary terbaru; hapus entri = musuh lepas). Aksi `enemyStatSet`, `enemySkillUse` (pakai `payCost`; log "Cast musuh" DM-only), `enemyDescUnlock` (tabel `unlocks` jenis `enemy-descr`). **DM-ONLY** kecuali deskripsi: `playerInfo` → `desc` / `descLocked` di `playerEncounter` (visibilitas semua/terkunci/dm). Ekspor markdown (`bestiaryMarkdown` di `data-tab.js`, tanpa catatan DM/link/deskripsi DM) + tab Sheet Bestiary + kolom Bestiary di tab Musuh.
  - `undo.js` (TODO 7) — **Batalkan aksi DM terakhir**: sebelum aksi DM di `UNDOABLE` (dipasang di `handle(fn, ev)` server.js), foto data campaign (karakter, stat, inventori, skill karakter, status, musuh, encounter/peserta/laporan, pengajuan, unlocks) → tabel `undo_stack` (1 baris per campaign = 1 tingkat). Batalkan (socket `undo`, DM dashboard saja) ditolak kalau sidik data sekarang ≠ sidik tepat setelah aksi (ada perubahan lain, mis. Cast pemain). Log aksi itu dihapus + log DM-only "Dibatalkan". Data master dunia, kode login, tambah/hapus karakter TIDAK termasuk. Aksi tanpa perubahan tidak menggeser. `dmState.undo` = `{ label, time, ok }`.
  - `backup.js` (TODO 7) — cadangan DB **mingguan** (`BACKUP_DAYS` 7, `BACKUP_KEEP` 8, dicek tiap 6 jam, `db.backup()` → `tracker-auto-YYYYMMDD-HHMM.db`). Folder `BACKUP_DIR` (VM: `/backups` = `~/dnd-s0/backups/auto` host, bind mount di compose; bawaan `<DATA_DIR>/backups`).
  - `/health` (server.js, publik) — `{ ok, db, sheet, classlist, backup }` hanya ya/tidak + waktu (tanpa pesan galat); 200 sehat / 503 ada masalah (Sheet > 5 menit, Class Lists > 2 jam, cadangan > 8 hari; 2 menit pertama setelah mulai dianggap sehat). Untuk pemantau luar (UptimeRobot, diatur pemilik repo).
  - `recap.js` (TODO 7) — **Ringkasan sesi** (socket `sessionRecap`, DM, hanya baca): log rentang waktu → markdown (Sorotan per karakter + Kronologi, waktu Asia/Makassar). Bawaan = sesi terakhir (log terbaru mundur sampai jeda ≥ 4 jam). Versi pemain (bawaan) = hanya log berkarakter + serangan party ke musuh TANPA HP musuh; versi DM diberi peringatan. UI `public/dm-recap.js` (tombol di kepala kolom log).
  - `guide.md` (TODO 7) — halaman wiki **"Cara pakai tracker"** (`/wiki#panduan`, `GUIDE_PAGE` di `wiki.js`): selalu ada di setiap dunia (juga dunia tanpa note wiki), paling atas; bagian `:::dm` hanya DM. Tombol **❔ Bantuan** di header pemain. Perbarui teksnya kalau UI pemain berubah.
  - `show-codes.js` — daftar kode login per campaign (+ Admin).
- `tracker/public/`: `index.html` (login kode, skrip `login.js`), `player.html` (`player.js`), `dm.html` (skrip dipecah, urutan muat penting: `dm-core.js` ($, tab, variabel bersama, `twoClick`) → `dm-cards.js` → `dm-encounter.js` → `dm-requests.js` → `dm-campaign.js` → `dm-recap.js` → `dm.js` (`render` + `connect`, **terakhir**); skrip biasa dengan global bersama), `admin.html`, `data-tab.js` (tab Data: cari/saring/form/impor-ekspor CSV, pengurai CSV koma/titik koma), `wiki.html`, `common.js` (kartu karakter/musuh, status box, meter), `app.css` (tema gelap). Static file `Cache-Control: no-cache` (F5 cukup).
- `tracker/test/`: `run.js` (server sendiri + DB sementara + HackMD palsu; urut berdasarkan angka nama file) + `N-*.test.js`. `99-classlist-source` harus **terakhir** (mengganti aturan server); `98-login-limit` sengaja memicu blokir login (batas di uji: 5 salah / 1,5 detik; 18 menunggu 1,6 detik supaya login salah uji sebelumnya tidak ikut terhitung). HackMD palsu: `t.WIKI.notes` (tambah note), `t.WIKI.down` (balas 500); server uji `HACKMD_CACHE_MS=0`. `10-hackmd-wiki` (batas di uji: 5 salah / 1,5 detik). `28-wiki-world` mendaftarkan note lewat DM `defSave kind wiki` dan menghapusnya lagi.
- `deploy/`: `docker-compose.yml` (hanya tracker; `BACKUP_DIR=/backups` + mount `../backups/auto` — folder host harus milik uid 1000), `.env.example`, `nginx/dnd-s0.conf`. `apps-script/Setup.gs`: membuat tab Sheet baru (menu "DnD Tracker → Siapkan tab").

## Data

### SQLite (VM, volume `dnd-s0_tracker-data`)

Tabel: `worlds`, `campaigns` (name, world_id, currency_name/short, archived), `item_defs`, `status_defs`, `stat_defs`, `enemy_defs` (+ `enemy_def_stats`, `enemy_skills`), `wiki_pages`, `wiki_lore` (milik dunia), `wiki_unlocks`, `enemy_stats`, `characters` (+`campaign_id`, `archived`, `dm_played`, `descr`, `dm_notes`, `wallet`, `skill_points`, `skill_order`), `char_stats`, `wallet_requests`, `access` (id, code, role Admin/DM/Pemain, campaign_id, char_id, name), `sessions`, `inventory`, `enemies` (+`campaign_id`, `encounter_id`, `def_id`), `unlocks` (jenis `item-lore` / `enemy-descr`), `status_active` (target char/enemy), `log` (+`campaign_id`), `encounters` (+`campaign_id`), `encounter_participants`, `action_reports`, `sync_meta`, `kv` (`sync_snapshot` dihapus di TODO 4), `undo_stack` (TODO 7).

### Google Sheets (privat: hanya DM + service account, **tidak pernah "Anyone with link"**)

- Sheet "DnD S0 Data", ID ada di `.env` VM (`SHEET_ID`). Service account `dnd-tracker@dnd-s0.iam.gserviceaccount.com` (Editor).
- **Sheet = SALINAN** (TODO 4, 2026-11-29; sumber kebenaran = tracker). Tiap 10 detik (`SHEET_ID` diisi) tab **Karakter, Musuh, Akses, Inventori, StatusAktif, Item, Status, Bestiary, Wiki, Lore** ditulis dari tracker (`COPY_TABS` di `sheet-tabs.js`, `copyPlan` di `sync.js`): hanya baris yang berbeda yang ditulis ulang, judul kolom ikut ditulis ulang, editan di Sheet ditimpa + peringatan di dashboard DM (dibanding salinan terakhir, `sync_meta` `export:<tab>`). Tidak ada lagi "mulai dari Sheet", snapshot, atau konflik. Kolom angka ditulis sebagai angka (RAW). Log: app → Sheet (Asia/Makassar).
- Tab Karakter: kolom dasar + **Arsip**/**Dimainkan DM** ("Ya"/kosong) + **satu kolom per stat dunia** (singkatan, mis. STR) + Dompet, Skill Point, Deskripsi, Catatan DM (Sheet privat, jadi catatan DM boleh). Akses tanpa Admin.
- Tab aturan Sheet → app: ExtraSkill (43 entri dari HackMD; **Biaya MP belum diisi**). Tab **Wiki** (Judul, Link, Urutan, Folder, Campaign, Visibilitas) & **Lore** sekarang salinan (TODO 6). Tab Class/Skill/Boost/Feat **tidak dipakai** selama `CLASSLIST_URL` diisi.
- Hanya **satu** tracker boleh menyinkron satu Sheet — jangan jalankan sinkron di laptop ke Sheet produksi.

### Class Lists (HackMD) = sumber class/skill/boost/feat (tanpa penanda)

Format yang dibaca `classlist.js`: `# Melee|Ranged|Extra` → `## Nama // Alias` → `### Stats` (tabel HP 50/50, MP, AC, INIT, ATK Melee/Ranged, DEF, Gerakan (N Feet), Jangkauan) → `### Skills` → `#### Slot: Nama (X MP [+ Y HP])` / `#### Nama (Passive)` + paragraf deskripsi + `:::spoiler Boost` (`* (+N MP) efek` / `* (Per N MP) efek`) + `:::spoiler Feat (buka di Level N)` ("To be cooked" dilewati). `### Extra Skill` dilewati seluruhnya. Hasil saat ini: 13 class, 79 skill, 78 boost, 39 feat, 0 peringatan (+ 43 Extra Skill dari Sheet). Note rusak (skill turun > 50%) ditolak; versi lama dipakai.

### Wiki = HackMD

Menu `/wiki` di tracker dari tab Data → Wiki per dunia (6 note di folder "DnD S0" diimpor dari tab Wiki Sheet). Note HackMD terbaca siapa pun yang tahu link-nya: rahasia sungguhan tulis di **Lore** (tab Data → Lore, `{{lore:Nama}}`), bukan di HackMD. `:::dm`/`:::terkunci` di HackMD hanya menyembunyikan di tracker. Penanda `{{Class.Skill.MP}}` dll. masih didukung (opsional).

Referensi mengikuti HackMD: id heading dibuat persis seperti HackMD (`Warrior // Petarung` → `Warrior--Petarung`, kembar → `-1`; di HTML diberi awalan `h-`). Link `hackmd.io/<note>#Bagian` ke note di daftar → `/wiki#<id>/<Bagian>`, link `#Bagian` di note yang sama juga. Alamat `/wiki#<id catatan>/<bagian>` membuka lipatan lalu menggulir ke bagian itu. **Daftar isi H1–H3** yang bisa dilipat ada di menu kiri ("Isi catatan"; di HP terlipat) dan di tempat `[TOC]`.

**Pencarian & tag** (seperti Obsidian): `/api/wiki-index` = isi semua note per bagian (dari HTML yang sudah dibersihkan, **tanpa Extra Skill**) + tag dari metadata `tags:` note HackMD (`wiki.parseTags`). Pencarian dilakukan di browser: semua kata harus ada; `tag:rules` / `#rules` = filter tag; deretan tag di menu kiri bisa diklik (menyaring daftar catatan & hasil); `/` atau Ctrl+K = fokus kotak cari. Tag sekarang: `dnd-s0`, `rules`, `draft`, `session`. Session 0 ada di folder `DnD S0/Session` (kolom Folder tab Wiki).

## Fitur (semua di produksi)

- **Sesi login** berlaku `SESSION_DAYS` (bawaan 30) hari sejak login (`sessions.created_at`, dicek `whoIs`; cookie sama umurnya), sesi lama dihapus saat mulai + tiap 6 jam (`pruneSessions`). **Ganti kode** (kartu DM, `charCodeRenew`): kode pemain baru, sesi kode lama dihapus, socket yang sesinya tidak berlaku diputus (`kick: true` di hasil aksi → `dropRevokedSockets`); browser yang diputus server menyambung ulang sekali lalu ke halaman login.
- **Header keamanan** (`server.js`): CSP `script-src 'self'` (gaya inline & Google Fonts boleh, gambar https mana pun), `frame-ancestors 'none'`, nosniff, `X-Frame-Options`, `Referrer-Policy`, tanpa `X-Powered-By`. **Jangan tulis `<script>` inline atau `onclick=""` di HTML** (skrip halaman: `login.js`, `player.js`, `admin.js`, `wiki-page.js`; tombol `data-logout` / `data-close` ditangani `common.js`). Uji `33-security` memeriksanya.
- **Versi**: `package.json` (`0.2.0`) tampil di `/health` (`version`) dan kolom kanan dashboard DM ("Tracker v…"). Naikkan saat rilis baru.
- **CI**: `.github/workflows/test.yml` menjalankan `npm test` (Node 26) setiap push ke `main`.
- **Login** kode per orang per campaign: **huruf peran + 5 huruf/angka** (`A` Admin, `D` DM, `P` Pemain; tanpa I/L/O/0/1; `codeFitsRole`). Dicek di server pada setiap request & socket. Batas login: **hanya kode salah yang dihitung**, maks. 30 per 10 menit per IP (`LOGIN_MAX_FAIL`, `LOGIN_FAIL_WINDOW_MS`); login berhasil TIDAK me-reset hitungan (supaya kode sah tidak bisa dipakai untuk terus menebak kode lain). Migrasi 2026-11-29 mengganti SEMUA kode lama & menghapus sesi; kode Admin pertama dicetak sekali di log server.
- **Inventori (revamp 2026-11-29)**: tiap item `<details>` (bertahan terbuka walau kartu digambar ulang, `INV_OPEN`): baris = nama ×jumlah, kategori, tombol Pakai · efek (DM: − +); isi = deskripsi, lore sebagai kutipan kecil miring “…” tanpa judul (“???” kalau terkunci; tanda **Baru** di baris item sampai item dibuka, localStorage `lore:<char>:<item>`), kontrol DM (🔓 Buka lore / 🔒 Kunci lagi per karakter, ✨ Evolusi 2× klik + syarat). Tabel `unlocks` (campaign, char kosong = semua); aksi `loreUnlock`, `itemEvolve` (lore bentuk baru terbuka otomatis untuk karakter itu). HP/MP: − [jumlah] + (kosong = 1) dan Set (angka pasti).
- **Dunia & tab Data** (tahap 2): campaign milik satu dunia (buat campaign: dunia sama / dunia baru). Item & status milik dunia, diedit di tab **Data** dashboard DM (cari, saring kategori, form, hapus 2× klik, impor/ekspor CSV). Jenis data (7) di baris sendiri di atas kotak cari. Wiki per dunia (TODO 6).
- **Multi-campaign** (tahap 1 `docs/rencana-database.md`): setiap DM bisa "Buat campaign baru" (panel Campaign di tab Pemain → kode DM baru + "Buka campaign itu"); **Admin** (`/admin`) melihat semua campaign, kode DM, +Kode DM / Cabut, Arsipkan (semua kode campaign itu ditolak) / Pulihkan. Room socket `dm:<campaign>`, `char:<id>`, `admin`. **Sementara**: aturan class dari Class Lists sama untuk semua campaign; sinkron Sheet hanya untuk campaign pertama "DnD S0" (`firstCampaignId`). Wiki per dunia (dunia tanpa note = menu Wiki kosong, termasuk halaman karakter). ID karakter (K1…) & musuh tetap unik di seluruh tracker.
- **Tema terang/gelap**: `public/theme.js` (dimuat di `<head>` semua halaman, sebelum tampil) memasang tombol ☀️/🌙 di `.top-actions`; warna terang = `:root[data-theme="light"]` di `app.css`. Warna baru di CSS → pakai variabel (`--panel`, `--text`, …) supaya kedua tema ikut.
- Kelompok status: Buff, **Kondisi** (dipisah 2026-11-30), Debuff, DoT, Mekanik Class, Lainnya (`STATUS_GROUPS`/`statusGroupOf` di `common.js`, dari kolom Kategori).
- Chip status: tombol −/+/−1t/✕ berbentuk tombol kecil di balik garis pemisah (−1t berwarna emas) supaya jelas bagi DM. Skill di kartu sempit tidak overflow (nama panjang turun ke baris kedua).
- **Lembar karakter (tahap 4)**: stat di **kanan atas** kartu (DM klik stat atau chip 💰 → baris − [jumlah] + Set); "Deskripsi & catatan DM" terlipat di kartu; halaman pemain punya tab **Karakter · Party** (`p.tab` di localStorage) + kotak **Dompet** (ajukan Bayar / Kirim ke teman); dashboard DM punya bagian **Pengajuan uang** (Setujui/Tolak + catatan). Dompet/stat/deskripsi/catatan DM ikut disalin ke tab Karakter Sheet.
- **Pemain**: kartu HP/MP, inventori (Pakai item; Healing Herb +15 HP `TODO(rules)`), status, **skill ringkas** (satu baris: slot C1/T2/Pasif, nama, +B, biaya, Cast; klik untuk deskripsi/Boost/Feat), **penghitung mekanik class** (pips, −, +, Habiskan) + tombol cepat "+1 X / Pakai semua X" di skill yang menyebut mekanik itu, kotak giliran encounter ("Giliranmu!", tombol **Serang**), **Lapor aksi** setelah Cast/Serang, daftar "Laporanmu", riwayat.
- **DM**: layout selebar layar dengan **kolom log menempel di kanan** (bisa digulir sendiri; di layar sempit pindah ke bawah), **bilah giliran di header** selama encounter berjalan (nama · ronde · giliran siapa + ◀ / **Giliran berikutnya ▶**), semua kartu pemain (slider, atur item, **kode login tampil**), **+ Tambah pemain** (HP/MP dari class, kode otomatis), **Encounter** (buat/pilih, nama, **catatan DM**, musuh milik encounter, peserta + inisiatif, Mulai/Berikutnya/Sebelumnya/Selesai, hapus encounter = musuhnya ikut), **Aksi cepat** (pelaku → target, Damage/Heal + status), **Laporan pemain** (ubah angka → Terapkan/Tolak), musuh (HP/MP/AC/catatan, MP opsional), status sinkron Sheet + Class Lists + tombol "Segarkan sekarang", log semua.
- **Halaman pemain dua kolom** di layar lebar (≥ 960px): kiri = giliran, laporan, kartu, **skill**; kanan (menempel) = **inventory**, laporanmu, riwayat. Di HP satu kolom, skill di atas inventory. Label inventory "(3 jenis · 13)". Meter HP/MP muat satu baris di HP.
- **Lencana koneksi** di samping judul: Terhubung (hijau) / Menyambung ulang… (kuning) / Terputus (merah, berkedip). Tinggi header diukur ke `--header-h` (kolom kanan DM menempel tepat di bawahnya). Di HP tombol "Giliran berikutnya" di header jadi "▶".
- Log memakai **nama karakter** (DM melihat "Cyra · …", pelaku "oleh Cyra"), bukan "K3"/"Pemain K3".
- **Pelajaran bug**: jangan `stopPropagation()` di listener fase *capture* pada tombol di dalam `<summary>` — di Chrome itu membatalkan handler klik tombol itu sendiri (Cast sempat mati). Cukup `preventDefault()` untuk mencegah `<details>` ikut terbuka. Uji klik UI di browser, bukan hanya `npm test`.
- **Panel Giliran di kolom kanan (DM)**, di atas log: encounter yang berjalan (combat atau "Penjelajahan"), ronde, urutan + penanda giliran, ◀ / Giliran berikutnya ▶ / Jeda-Selesai; kalau tidak ada yang berjalan: tombol "Mulai/Lanjutkan giliran di luar combat". Bagian Encounter di bawah tetap untuk pengaturan (inisiatif, peserta, catatan, musuh).
- Radio/checkbox tidak memakai gaya kotak isian (dulu muncul bingkai oval di pilihan Boost).
- **Hapus log (DM)**: tombol ✕ per entri + "Hapus semua" (klik dua kali) di kolom log (`logRemove`). Hilang juga dari riwayat pemain. Tab Log di Google Sheet **tidak** ikut terhapus (tetap arsip).
- **Giliran di luar combat** (keputusan pemilik repo: tiap orang tetap punya giliran aksi & jalan di luar combat): encounter tetap **"Penjelajahan"** (padanan *exploring*; dulu bernama "Di luar combat", diganti 2026-11-21 dengan migrasi otomatis) (`encounters.is_default = 1`, dibuat otomatis oleh `ensureDefaultEncounter` di `db.js`). Semua pemain (termasuk yang baru, dari dashboard atau Sheet) otomatis ikut; musuh tanpa encounter (atau kolom Encounter kosong di Sheet) masuk ke sini. Tidak bisa dihapus/diganti nama. Combat dimulai → "Penjelajahan" **dijeda** (posisi disimpan); combat selesai → **otomatis lanjut**. Tombol "Jeda" untuk menghentikan manual. **Pindahkan musuh** antar-encounter (`enemyMove`, termasuk ke encounter baru) → otomatis keluar/masuk urutan giliran. Tracker hanya mencatat giliran siapa; jatah aksi/jalan tetap di meja (`TODO(rules)`).
- **Arsip & hapus karakter** (DM): tombol "Arsipkan" (klik dua kali) di kartu → karakter keluar dari semua giliran, laporan menunggu ditolak, kode loginnya tidak bisa dipakai (`usable()` di `db.js`), data tetap. Panel "Arsip karakter" di bawah kartu: **Pulihkan** (masuk Penjelajahan lagi) atau **Hapus permanen** (klik dua kali; hanya dari arsip; kode+sesi, inventori, status, laporan ikut terhapus; log tetap). Aksi `charArchive`/`applyArchive`, `charDelete`.
- **Alur sesi (2026-11-29)**: laporan jenis **`interaksi`** (catatan wajib + angka dadu; DM "Terima" — TANPA damage/heal, hanya status opsional — atau Tolak); semua laporan punya kolom `roll` (angka dadu dari meja, tidak dihitung tracker). `encAddEnemy` = masukkan lagi musuh milik encounter yang dikeluarkan dari giliran. Riwayat: event socket `logPage` (hanya baca; pemain/lihat-sebagai = riwayat karakternya, DM = log campaign) + `createLogView` (saring jenis log DM, "Tampilkan lebih lama"). Tombol ↑ kembali ke atas (`initBackToTop`). Hindari CSS `:has()` (Edge lama).
- **Masuk/keluar giliran dari kartu** (`turnJoin` di `dm.html`): kartu karakter memakai encounter yang berjalan (kalau tidak ada: yang dipilih), kartu musuh memakai encounter pemiliknya + tombol **Pindah & masuk** (`enemyMove`) kalau encounter lain sedang berjalan.
- **👁 Lihat sebagai pemain** (tombol di setiap kartu DM): `/pemain?as=K1&lihat=1` → socket DM menerima `playerState` persis milik pemain itu + `viewAs`; **semua aksi ditolak** di `handle()` (`socket.data.viewOnly`).
- **Karakter dimainkan DM** (anggota party tanpa pemain): kolom `dm_played`; "+ Tambah pemain" → centang "Dimainkan DM" (tanpa kode login) atau tombol "Jadikan karakter DM / Jadikan pemain" di kartu (`charSetDmPlayed`; selama DM, kode pemain lamanya ditolak; kembali ke pemain → berlaku lagi / dibuatkan). Tombol **▶ Mainkan** (kartu & panel Giliran) membuka `/pemain?as=K5`: socket DM dengan `query.as` hanya bergabung ke room `char:K5` dan menerima `playerState` + `asDM: true` (tanpa data DM). Di mode ini "Lapor aksi" jadi **Terapkan** (langsung `encAction`, pelaku = karakter itu); jenis **Interaksi** juga ada (`encAction` kind `interaksi`: catatan wajib + dadu, langsung tercatat, tanpa damage/heal/status).
- **Dashboard DM bertab**: Pemain · Musuh · Encounter (tab terakhir di localStorage `dm.tab`). Tab Musuh punya pilihan encounter sendiri (`enemyEncSelect`, sama dengan `encSelect`). Pemain melihat daftar musuh di encounter + Serang per musuh. Tombol "Spreadsheet" di header DM (`sheetUrl`).
- **Pilihan status/item buatan sendiri** (`attachPicker` / `attachStatusPicker` di `common.js`): **jangan pakai `<datalist>`** (tidak muncul di Edge). Status dikelompokkan dari kolom Kategori: Buff, Debuff, **DoT** (kata "DoT"), Mekanik Class (`statusGroupOf`). Chip status: −1t / **+1t** (maks. 99), warna punya cadangan tanpa `color-mix()`.
- **Status massal (AoE / event)** di tab Encounter (DM): aksi `statusBulk` — pasang / lepas / ±turn / ±stack ke banyak peserta; target yang tidak cocok dilewati & dilaporkan. Aksi boleh mengembalikan `{ broadcast, message }` → pesan toast untuk DM.
- **Wiki**: komentar HTML `<!-- -->` dibuang (dulu `:::spoiler` yang dikomentari tampil mentah). `:::` di dalam blok kode bukan penutup blok (diperbaiki TODO 6).
- **Keputusan aturan sementara** (pemilik repo, ditandai `TODO(rules)`): Sisa Turn status −1 saat **giliran pemilik status selesai** (0 = lepas; "Sebelumnya" tidak mengembalikan); HP dibatasi 0..max (tanpa overheal/Temp HP); status khusus class hanya untuk class-nya (kolom Class; ditolak untuk class lain/musuh, juga lewat Sheet); mekanik class **tidak otomatis** (pemain menekan sesuai hasil meja).

## Server (VM Oracle, dipakai bersama aplikasi lain)

- SSH: `ssh -i ~/.ssh/oracle_vm_key -o IdentitiesOnly=yes ubuntu@129.225.0.217`. Ubuntu 24.04 **ARM64**, 2 core, 11 GB RAM. Docker + Compose, nginx, certbot.
- nginx memegang 80/443 untuk situs lain (cbt, farmasi, pbm, progtest, surat, madlest.my.id) → jangan pasang web server lain; jangan sentuh aplikasi lain.
- Port internal tracker `127.0.0.1:8792` (selalu bind 127.0.0.1). Image Docker harus ARM64.
- Kode: `~/dnd-s0/{tracker,deploy}`; compose project `dnd-s0` (hanya `tracker`). Rahasia `~/dnd-s0/deploy/.env` (chmod 600; berisi `SHEET_ID`, `CLASSLIST_URL`, plus rahasia lama HedgeDoc/Outline yang tidak dipakai lagi oleh kode). Kunci Google `~/dnd-s0/secrets/google.json` (uid 1000 = user `node` container, chmod 400); di laptop `~/.config/dnd-s0/service-account.json`.
- nginx: `/etc/nginx/sites-available/dnd-s0` (hanya `dnd.madlest.my.id`; cadangan `~/dnd-s0/nginx-dnd-s0.bak-*`). Sertifikat `dnd.madlest.my.id` hanya domain itu. Uji perpanjangan: `sudo certbot renew --dry-run --no-random-sleep-on-renew --cert-name dnd.madlest.my.id`.
- HedgeDoc & Outline (wiki lama) sudah dihapus beserta volume datanya; domain `wiki.madlest.my.id` dihapus dari nginx & sertifikat.

### Deploy (setelah `npm test` lulus & pemilik repo setuju)

```bash
rsync -az --delete -e "ssh -i ~/.ssh/oracle_vm_key -o IdentitiesOnly=yes" --exclude node_modules --exclude data --exclude '*.db*' --exclude .env tracker deploy ubuntu@129.225.0.217:dnd-s0/
ssh -i ~/.ssh/oracle_vm_key -o IdentitiesOnly=yes ubuntu@129.225.0.217 'cd ~/dnd-s0/deploy && docker compose up -d --build tracker'
```

- Kode login di VM: `docker compose exec tracker node src/show-codes.js` (per campaign + Admin; jangan tampilkan kode DM/Admin di chat tanpa perlu).
- Verifikasi produksi tanpa membuat data uji: login DM lewat `/api/login`, baca `state` socket (sync, classlist, jumlah data).

## Pengujian

- `cd tracker && npm test` — server sendiri + DB sementara di port 8792 (+ 8794–8796 untuk server palsu). **Menolak jalan kalau server demo hidup**: hentikan dulu dengan `pkill -f "^node src/server.js"` (pola `^` wajib, kalau tidak shell sendiri ikut terbunuh), jalankan uji, nyalakan lagi demo.
- Server demo laptop: `DATA_DIR=<scratchpad>/testdata PORT=8792 node tools/demo.js` (dari akar repo; tanpa sinkron Sheet → data contoh K1 Aldric Warrior, K2 Brakka Barbarian, K3 Cyra Magician; wiki dari HackMD). Matikan: `pkill -f '[t]ools/demo.js'`.
- **Uji tampilan**: pemilik repo mengizinkan memakai Chrome-nya (Claude in Chrome). Buka tab baru ke `http://127.0.0.1:8792` (server demo), login lewat `fetch('/api/login')` dengan kode DM demo (lihat `DATA_DIR=<scratchpad>/testdata node src/show-codes.js`), siapkan data uji (encounter, status) lewat skrip socket.io-client lokal, ambil screenshot, lalu tutup tab. Jangan mengutak-atik tab milik pemilik repo.
- Jangan menguji terhadap server yang sedang dipakai orang. Uji Sheet/HackMD memakai versi palsu di memori.

## Pekerjaan terbuka

Untuk pemilik repo:

- Hapus bagian **Extra Skill** dari note Class Lists di HackMD (note bisa dibaca publik; tracker sudah membuangnya dari tampilan). Caranya: tab Data → Skill → Ekspor Class Lists → "Note asli tanpa Extra Skill" → Salin → tempel menggantikan isi note.
- Isi **Biaya MP** di tab ExtraSkill (angkanya tidak ada di HackMD; butuh mastersheet / keputusan DM). Record DNS `wiki` sudah dihapus.

Ide/teknis berikutnya (tanya dulu sebelum dikerjakan):

- Note **Bestiary** di HackMD: isi dari tombol "Ekspor markdown" (tab Data → Bestiary); tracker TIDAK membacanya (sumber = tracker). Boost untuk skill musuh belum ada.
- Encounter & laporan belum disinkron ke Sheet (hanya kolom Encounter di tab Musuh).
- Bersihkan image Docker lama (outline, hedgedoc, redis; cek dulu apakah postgres dipakai aplikasi lain) & rahasia lama di `.env` VM.
- Apps Script `onEdit` opsional agar editan DM di Sheet instan.

## Pertanyaan terbuka (aturan)

- **MP mungkin diganti spell slot** (belum fix; MP = "konversi"). Biaya cast terkumpul di `castCost`/`payCost` (`TODO(rules)`).
- Extra Skill terbuka di level berapa? Aturan Dasar: Level 3 & 6; Class Lists: 3, 6, 9, 12.
- Healing Herb +15 atau +25 HP untuk class tertentu ("perlu diseragamkan").
- Sisa Turn, pemulihan MP, rest, aksi per turn, overheal/Temp HP: belum ada aturan resmi.
- Batas stack Crest & Katalis belum ditulis (sementara 999).

## Cara kerja

- Kerjakan bertahap: fitur kecil, uji (`npm test`), commit, minta izin deploy, verifikasi di produksi.
- Setelah mengubah kode, jelaskan singkat apa yang berubah dan cara mencobanya.
- Kalau aturan game di kode berubah, sebutkan note HackMD mana yang perlu ikut diperbarui.
