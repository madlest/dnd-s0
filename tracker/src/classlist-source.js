// classlist-source.js — ambil note Class Lists (lewat link download, BUKAN API → tidak memakai kuota),
// baca jadi aturan (classlist.js), lalu simpan ke database dunia pertama (skills.js) menggantikan class/skill/boost/feat dari Sheet.
// Satu arah: HackMD → database. Kolom milik tracker (syarat level, harga poin, dll.) tidak tertimpa.
//
// Pengaman:
//   - Versi terakhir yang benar disimpan di SQLite; dipakai saat start & saat note tidak bisa diambil.
//   - Kalau jumlah skill tiba-tiba turun drastis (note rusak/terhapus sebagian), versi lama tetap dipakai.
const { db } = require('./db');
const rules = require('./rules');
const { parseClassList } = require('./classlist');
const { hasSpoilerHead } = require('./spoiler-head');
const unlockable = require('./unlockable');
const cd = require('./class-docs');

db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const kvGet = db.prepare('SELECT value FROM kv WHERE key = ?');
const kvSet = db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');

/** Link note (HackMD/HedgeDoc) → alamat unduh markdown. */
function downloadUrl(link) {
  const u = new URL(link);
  u.search = '';
  u.hash = '';
  if (!/\/download\/?$/.test(u.pathname)) u.pathname = `${u.pathname.replace(/\/+$/, '')}/download`;
  return u.toString();
}

/**
 * @param {object} o
 * @param {string} o.url link note Class Lists (mis. https://hackmd.io/@tim/ClassLists)
 * @param {() => void} [o.onChange] dipanggil kalau aturan berubah
 * @param {number} [o.minRatio] batas turun jumlah skill (0.5 = boleh turun sampai setengah)
 */
function createClassListSource({ url, onChange = () => {}, minRatio = 0.5 }) {
  const status = { enabled: true, url, lastCheck: null, lastOk: null, error: null, warnings: [], counts: null, owner: 'hackmd' };
  // TODO 9 tahap B2: setelah "Pindahkan ke tracker", isi Class Lists disimpan & diedit di tracker (kv classlist_owner =
  // 'tracker'); HackMD tidak dibaca lagi. Riwayat di wiki_revisions (doc "classlist:<dunia pertama>").
  // Sejak 2026-12-26 isinya = satu dokumen per class (kv classlist_docs, class-docs.js); classlist_raw = rakitannya.
  const owned = () => kvGet.get('classlist_owner')?.value === 'tracker';
  if (owned()) status.owner = 'tracker';
  let timer = null;
  let running = false;

  const cached = kvGet.get('classlist');
  let good = cached ? JSON.parse(cached.value) : null;
  // Teks note terakhir yang benar dibaca ulang dengan pembaca versi sekarang (mis. setelah update yang menambah
  // kolom markdown), supaya tidak perlu menunggu HackMD. Hasil yang aneh (kosong) diabaikan.
  const raw = kvGet.get('classlist_raw')?.value;
  if (good && raw) {
    try {
      const p = parseClassList(raw);
      const again = { classes: p.classes, skills: p.skills, boosts: p.boosts, feats: p.feats };
      if (again.classes.length && again.skills.length >= good.skills.length * minRatio && JSON.stringify(again) !== JSON.stringify(good)) {
        good = again;
        kvSet.run('classlist', JSON.stringify(good));
      }
    } catch (err) { console.warn('[classlist] baca ulang gagal:', err.message); }
  }
  if (good) {
    rules.setClassListOverride(good);
    status.counts = countsOf(good);
  }

  async function refresh() {
    if (owned()) { // disimpan di tracker: tidak ada yang diambil
      status.lastCheck = status.lastOk = new Date().toISOString();
      status.error = null;
      return false;
    }
    if (running) return false;
    running = true;
    status.lastCheck = new Date().toISOString();
    let changed = false;
    try {
      const r = await fetch(downloadUrl(url), { redirect: 'follow', signal: AbortSignal.timeout(15000) });
      if (r.status === 401 || r.status === 403) throw new Error('Note Class Lists tidak bisa dibaca lewat link (izinnya privat).');
      if (!r.ok) throw new Error(`Class Lists: HackMD membalas ${r.status}.`);
      const text = await r.text();
      if (/^\s*<!doctype html/i.test(text)) throw new Error('Class Lists: yang terunduh halaman web, bukan markdown (link salah atau izin privat?).');
      const parsed = parseClassList(text);
      status.warnings = parsed.warnings.slice(0, 50);
      const data = { classes: parsed.classes, skills: parsed.skills, boosts: parsed.boosts, feats: parsed.feats };
      if (!data.classes.length || !data.skills.length) throw new Error('Class Lists: tidak ada class/skill yang terbaca. Versi lama tetap dipakai.');
      if (good && data.skills.length < good.skills.length * minRatio) {
        throw new Error(`Class Lists: jumlah skill turun drastis (${good.skills.length} → ${data.skills.length}). Versi lama tetap dipakai; cek note-nya.`);
      }
      // Teks note apa adanya (untuk "Ekspor Class Lists → teks asli"); hanya versi yang lolos pemeriksaan.
      if (kvGet.get('classlist_raw')?.value !== text) kvSet.run('classlist_raw', text);
      if (JSON.stringify(data) !== JSON.stringify(good)) {
        good = data;
        kvSet.run('classlist', JSON.stringify(data));
        rules.setClassListOverride(data);
        changed = true;
      }
      status.counts = countsOf(good);
      status.lastOk = new Date().toISOString();
      status.error = null;
    } catch (err) {
      status.error = err.name === 'TimeoutError' ? 'Class Lists: HackMD tidak menjawab.' : err.message;
      console.warn('[classlist]', status.error);
    } finally {
      running = false;
    }
    if (changed) onChange();
    return changed;
  }

  /** Hasil baca teks Class Lists + pemeriksaan yang sama dengan saat mengambil dari HackMD. */
  function check(text, { force = false } = {}) {
    const parsed = parseClassList(text);
    const data = { classes: parsed.classes, skills: parsed.skills, boosts: parsed.boosts, feats: parsed.feats };
    if (!data.classes.length || !data.skills.length) throw new ClassListError('Tidak ada class/skill yang terbaca. Cek format judul (# Melee → ## Nama → ### Skills → #### Slot: Nama (X MP)).');
    if (!force && good && data.skills.length < good.skills.length * minRatio) {
      throw new ClassListError(`Jumlah skill turun drastis (${good.skills.length} → ${data.skills.length}). Kalau memang disengaja, centang "Saya yakin" lalu simpan lagi.`, 'drop');
    }
    // Bagian ### Unlockable Skill di teks yang sama → skill sumber 'extra' + versi upgrade-nya (null = teks tidak memuatnya: daftar tetap).
    const un = unlockable.fromText(text, data.classes.map((c) => c.name));
    const had = unlockable.owned() ? unlockable.stored().length : 0;
    if (!force && un.list && un.list.length < had * minRatio) {
      throw new ClassListError(`Jumlah Unlockable Skill turun drastis (${had} → ${un.list.length}). Kalau memang disengaja, centang "Saya yakin" lalu simpan lagi.`, 'drop');
    }
    const warnings = [...parsed.warnings, ...un.warnings];
    if (!un.list && !un.warnings.length && had) warnings.push(`Teks ini tidak memuat bagian "Unlockable Skill"; ${had} yang sudah tersimpan tidak diubah. Untuk memuatnya di sini: tab Data → Skill → Impor Unlockable Skill.`);
    return { data, extra: un.list, warnings };
  }
  const countsWith = (data, extra) => ({ ...countsOf(data), unlockables: extra ? extra.length : unlockable.stored().length });
  /** Pakai Unlockable Skill hasil baca. @returns {boolean} ada yang berubah */
  function useExtra(extra) {
    if (!extra) return false;
    const before = JSON.stringify(unlockable.stored());
    unlockable.store(extra, 'Class Lists');
    return JSON.stringify(unlockable.stored()) !== before;
  }
  const docKey = () => `classlist:${require('./skills').firstWorldId()}`;
  const version = () => Number(kvGet.get('classlist_version')?.value || 0);

  // ===== Dokumen per class (class-docs.js): Class Lists dirakit dari "Aturan umum" + satu dokumen per class =====
  const docs = () => JSON.parse(kvGet.get('classlist_docs')?.value || '[]');
  const docOne = (id) => {
    const key = String(id ?? '').trim().toLowerCase();
    const list = docs();
    const d = list.find((x) => x.id === key) || list.find((x) => x.id !== cd.RULES_ID && cd.nameOf(x.title).toLowerCase() === key);
    if (!d) throw new ClassListError('Class itu tidak ada di Class Lists.');
    return d;
  };
  const docRoom = (id) => `class:${require('./skills').firstWorldId()}:${id}`; // kunci dokumen kolaborasi
  /** Nomor baris peringatan pembaca (teks rakitan) → nomor baris di halaman class-nya. only = id: hanya peringatan dokumen itu. */
  function placeWarnings(warnings, list, at, only = null) {
    const out = [];
    for (const w of warnings) {
      const m = /^baris (\d+): ([\s\S]*)$/.exec(w);
      const n = m ? Number(m[1]) : 0;
      const d = m ? list.find((x) => { const p = at.get(x.id); return p && n >= p.first - 1 && n < p.first + p.lines; })
        : list.find((x) => x.id !== cd.RULES_ID && new RegExp(`^${cd.nameOf(x.title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[:/]`, 'i').test(w));
      if (only && (!d || d.id !== only)) continue;
      out.push(m && d ? `baris ${Math.max(1, n - at.get(d.id).first + 1)}: ${m[2]}` : w);
    }
    return out;
  }
  // ===== Tampil untuk (permintaan pemilik repo 2026-12-26): class "DM saja" = kv classlist_hidden { <id>: nama }; dibaca skills.hiddenClasses =====
  const readHidden = () => JSON.parse(kvGet.get('classlist_hidden')?.value || '{}');
  const isHidden = (id) => id in readHidden();
  /** Nama mengikuti dokumennya; class tersembunyi yang dihapus lalu dibuat / dipulihkan lagi (id baru) tetap tersembunyi. */
  function keepHidden(list) {
    const old = readHidden();
    if (!Object.keys(old).length) return;
    const ids = new Set(list.map((d) => d.id)); const next = { ...old };
    const gone = new Map(Object.entries(old).filter(([id]) => !ids.has(id)).map(([id, n]) => [n.toLowerCase(), id]));
    for (const d of list) {
      const name = cd.nameOf(d.title); const from = gone.get(name.toLowerCase());
      if (d.id in old) next[d.id] = name;
      else if (from) { delete next[from]; next[d.id] = name; }
    }
    kvSet.run('classlist_hidden', JSON.stringify(next));
  }
  function setHidden(id, on) {
    if (!owned()) throw new ClassListError('Class Lists masih di HackMD.');
    const d = docOne(id);
    if (d.id === cd.RULES_ID) throw new ClassListError('Aturan umum selalu tampil. Pakai draf untuk mengubahnya diam-diam.');
    const name = cd.nameOf(d.title);
    const used = on ? charsOf(name) : [];
    if (used.length) throw new ClassListError(`${name} dipakai ${used.join(', ')}, jadi tidak bisa disembunyikan. Pakai "Buat draf" untuk mengubah isinya tanpa terlihat pemain.`);
    const all = readHidden();
    if (on) all[d.id] = name; else delete all[d.id];
    kvSet.run('classlist_hidden', JSON.stringify(all));
  }

  /** Simpan dokumen + teks rakitannya, lalu pakai aturannya. revision = catat juga sebagai versi baru Class Lists. */
  function commit(list, { text, at, data, extra, warnings }, { author = '', note = '', revision = false } = {}) {
    const v = version() + (revision ? 1 : 0);
    const prev = new Map(docs().map((d) => [d.id, d.body]));
    const by = String(author).slice(0, 60);
    const placed = placeWarnings(warnings, list, at);
    db.transaction(() => {
      if (revision) {
        require('./wiki-db').q.revAdd.run(docKey(), v, 'Class Lists', text, by, String(note).slice(0, 120));
        kvSet.run('classlist_version', String(v));
      }
      kvSet.run('classlist_docs', JSON.stringify(list));
      keepHidden(list);
      kvSet.run('classlist_raw', text);
      kvSet.run('classlist', JSON.stringify(data));
      kvSet.run('classlist_owner', 'tracker');
      kvSet.run('classlist_live_by', JSON.stringify({ by, at: new Date().toISOString().slice(0, 19).replace('T', ' ') }));
    })();
    const changed = JSON.stringify(data) !== JSON.stringify(good);
    good = data;
    rules.setClassListOverride(data);
    const changedExtra = useExtra(extra);
    Object.assign(status, { owner: 'tracker', warnings: placed.slice(0, 50), counts: countsWith(data, extra), error: null, lastOk: new Date().toISOString() });
    // Editor yang sedang membuka dokumen yang BERUBAH ikut berubah (dokumen lain tidak disentuh: mungkin ada ketikan yang belum terbit).
    const collab = require('./collab');
    for (const d of list) if (prev.get(d.id) !== d.body) collab.external(docRoom(d.id), d.body);
    if (changed || changedExtra) onChange();
    return { version: v, warnings: placed, counts: countsWith(data, extra) };
  }

  /**
   * Simpan teks Class Lists UTUH (pindah dari HackMD, impor Unlockable Skill, kembalikan versi seluruh wiki): dipecah jadi dokumen
   * per class = versi baru + aturan langsung dipakai. base ≠ versi sekarang → ConflictError (wiki-db).
   */
  function saveText(text, { base, author = '', note = '', force = false } = {}) {
    const wikiDb = require('./wiki-db');
    if (String(text ?? '').length > 500000) throw new ClassListError('Isi terlalu panjang.');
    const cur = version();
    if (Number(base ?? cur) !== cur) {
      throw new wikiDb.ConflictError({ version: cur, title: 'Class Lists', body: kvGet.get('classlist_raw')?.value ?? '', ...lastAuthor() });
    }
    const list = cd.split(text, docs());
    const made = cd.compose(list);
    const res = check(made.text, { force });
    if (owned() && made.text === kvGet.get('classlist_raw')?.value) return { version: cur, unchanged: true, warnings: placeWarnings(res.warnings, list, made.at), counts: countsWith(res.data, res.extra) };
    return { unchanged: false, ...commit(list, { ...made, ...res }, { author, note, revision: true }) };
  }

  /**
   * Periksa satu dokumen dengan perubahan { title?, group?, body? } di antara dokumen lain. Galat (ClassListError) = tidak boleh dipakai:
   * judul # / ## di dalamnya, nama kosong/kembar, tabel Stats tanpa HP (class akan hilang), atau skill turun drastis (code 'drop', bisa dipaksa).
   */
  function checkDoc(id, patch, { force = false } = {}) {
    const cur = docOne(id);
    const next = { ...cur, ...patch };
    if (next.body.length > 100000) throw new ClassListError('Isi terlalu panjang.');
    const bad = cd.problem(next);
    if (bad) throw new ClassListError(bad);
    const isClass = cur.id !== cd.RULES_ID;
    const name = cd.nameOf(next.title);
    const list = docs().map((d) => (d.id === cur.id ? next : d));
    if (isClass && !name) throw new ClassListError('Nama class wajib diisi.');
    if (isClass && list.some((d) => d.id !== cur.id && d.id !== cd.RULES_ID && cd.nameOf(d.title).toLowerCase() === name.toLowerCase())) throw new ClassListError(`Class "${name}" sudah ada.`);
    const made = cd.compose(list);
    if (isClass && !parseClassList(made.text).classes.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new ClassListError('Tabel Stats belum lengkap (minimal baris HP), jadi class ini belum bisa dibaca.');
    const res = check(made.text, { force });
    const of = (rows, n) => rows.filter((x) => (x.cls ?? String(x.skill || '').split('/')[0]) === n).length; // boost/feat: skill "Class/Nama"
    if (isClass) {
      const cls = res.data.classes.find((c) => c.name.toLowerCase() === name.toLowerCase());
      const old = cd.nameOf(cur.title);
      const drop = [['skill', good ? of(good.skills, old) : 0, of(res.data.skills, cls.name)], ['Unlockable Skill', of(unlockable.stored(), old), res.extra ? of(res.extra, cls.name) : Infinity]]
        .find(([, had, now]) => had > 1 && now < had * minRatio);
      if (drop && !force) throw new ClassListError(`Jumlah ${drop[0]} ${old} turun drastis (${drop[1]} → ${drop[2]}). Kalau memang disengaja, centang "Saya yakin".`, 'drop');
      res.docCounts = { classes: 1, skills: of(res.data.skills, cls.name), boosts: of(res.data.boosts, cls.name), feats: of(res.data.feats, cls.name), unlockables: of(res.extra || unlockable.stored(), cls.name) };
    }
    return { cur, next, list, made, res, warnings: placeWarnings(res.warnings, list, made.at, cur.id) };
  }
  /** Simpan satu dokumen sebagai versi baru (API / ganti judul / grup / kembalikan versi). */
  function saveDoc(id, patch, { base, author = '', note = '', force = false } = {}) {
    const cur = version();
    if (Number(base ?? cur) !== cur) { const d = docOne(id); throw new (require('./wiki-db').ConflictError)({ version: cur, title: d.title, body: d.body, ...lastAuthor() }); }
    const c = checkDoc(id, patch, { force });
    const used = cd.nameOf(c.next.title) !== cd.nameOf(c.cur.title) ? charsOf(cd.nameOf(c.cur.title)) : [];
    if (used.length) throw new ClassListError(`Nama class belum bisa diganti: dipakai ${used.join(', ')}. Yang sesudah "//" bebas diganti.`);
    if (JSON.stringify(c.next) === JSON.stringify(c.cur)) return { version: cur, unchanged: true, warnings: c.warnings };
    if (cd.nameOf(c.next.title) !== cd.nameOf(c.cur.title)) db.prepare("UPDATE OR IGNORE wiki_images SET name = ? WHERE kind = 'class' AND name = ?").run(cd.nameOf(c.next.title), cd.nameOf(c.cur.title)); // logo ikut
    const r = commit(c.list, { ...c.made, ...c.res }, { author, note: note || cd.nameOf(c.next.title), revision: true });
    if (cd.nameOf(c.next.title) !== cd.nameOf(c.cur.title)) { // kategori ikut ke nama baru
      db.prepare("UPDATE class_defs SET roles = (SELECT o.roles FROM class_defs o WHERE o.world_id = class_defs.world_id AND o.name = @from) WHERE name = @to AND EXISTS (SELECT 1 FROM class_defs o WHERE o.world_id = class_defs.world_id AND o.name = @from)")
        .run({ from: cd.nameOf(c.cur.title), to: cd.nameOf(c.next.title) });
    }
    return { version: r.version, unchanged: false, warnings: c.warnings, counts: c.res.docCounts || null };
  }
  /**
   * Kolaborasi realtime: terbitkan isi satu dokumen TANPA versi baru. Yang tidak lolos pemeriksaan = DITAHAN (aturan tetap yang lama)
   * dan dilaporkan ke editor; force = "Saya yakin".
   */
  function saveLive(id, body, { author = '', force = false } = {}) {
    if (!owned()) return { error: 'Class Lists masih di HackMD.' };
    try {
      if (docOne(id).body === body) return {};
      const c = checkDoc(id, { body }, { force });
      commit(c.list, { ...c.made, ...c.res }, { author });
      return { warnings: c.warnings.length ? c.warnings.slice(0, 20) : null };
    } catch (err) {
      if (!(err instanceof ClassListError)) throw err;
      return { error: err.message, drastic: err.code === 'drop' };
    }
  }
  // ===== Draf halaman class (permintaan pemilik repo 2026-12-26): salinan isi yang hanya dilihat DM; yang terbit berubah saat "Terbitkan" =====
  // kv classlist_drafts = { c3: { body, base, by, at } }; base = isi terbit saat draf dibuat (untuk tahu kalau yang terbit berubah sesudahnya).
  const readDrafts = () => JSON.parse(kvGet.get('classlist_drafts')?.value || '{}');
  const putDraft = (id, d) => { const all = readDrafts(); if (d) all[id] = d; else delete all[id]; kvSet.run('classlist_drafts', JSON.stringify(all)); };
  const draftOf = (id) => {
    const live = docOne(id);
    const d = readDrafts()[live.id];
    return d ? { body: d.body, by: d.by, at: d.at, stale: d.base !== live.body } : null;
  };
  /** Halaman class yang sedang punya draf: Set nama class ("Aturan umum" = ''). DM-ONLY. */
  const draftNames = () => { const all = readDrafts(); return new Set(docs().filter((d) => all[d.id]).map((d) => (d.id === cd.RULES_ID ? '' : cd.nameOf(d.title)))); };
  const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  function startDraft(id, { author = '', body = null } = {}) {
    if (!owned()) throw new ClassListError('Class Lists masih di HackMD.');
    const live = docOne(id);
    if (readDrafts()[live.id]) throw new ClassListError('Halaman ini sudah punya draf.');
    putDraft(live.id, { body: body ?? live.body, base: live.body, by: String(author).slice(0, 60), at: now() });
  }
  /** Simpan isi draf (kolaborasi). Tidak diperiksa: boleh setengah jadi; pemeriksaan saat diterbitkan. */
  function saveDraft(id, body, { author = '' } = {}) {
    const d = readDrafts()[id];
    if (!d) return { error: 'Draf ini sudah tidak ada.' };
    if (body.length > 100000) return { error: 'Isi terlalu panjang.' };
    if (d.body !== body) putDraft(id, { ...d, body, by: String(author || d.by).slice(0, 60), at: now() });
    return {};
  }
  const dropDraft = (id) => putDraft(docOne(id).id, null);
  /** Terbitkan = versi baru. Ditolak dengan code 'stale' (yang terbit berubah sejak draf dibuat) atau 'drop' (skill turun drastis) sampai disetujui. */
  function publishDraft(id, { author = '', okStale = false, force = false } = {}) {
    const live = docOne(id);
    const d = draftOf(live.id);
    if (!d) throw new ClassListError('Draf ini sudah tidak ada.');
    if (d.stale && !okStale) throw new ClassListError('Isi yang terbit sudah berubah sejak draf ini dibuat. Kalau diterbitkan, perubahan itu tertimpa isi draf.', 'stale');
    const r = saveDoc(live.id, { body: d.body }, { author, note: `${live.id === cd.RULES_ID ? 'Aturan umum' : cd.nameOf(live.title)}: draf diterbitkan`, force });
    putDraft(live.id, null);
    return r;
  }

  /** Nama karakter (semua campaign, juga arsip) yang memakai class ini. */
  const charsOf = (name) => db.prepare('SELECT id, char_name FROM characters WHERE class = ? ORDER BY id').all(name).map((c) => c.char_name || c.id);
  /** Class baru di akhir grupnya. Nama yang pernah ada (dihapus) → isinya diambil dari versi terakhir yang memuatnya. */
  function addClass({ title, group, hidden = false }, author) {
    if (!owned()) throw new ClassListError('Class Lists masih di HackMD.');
    const t = cd.cleanTitle(title);
    const name = cd.nameOf(t);
    const g = cd.groupOf(group);
    if (!name) throw new ClassListError('Nama class wajib diisi.');
    if (!g) throw new ClassListError('Pilih grup: Melee, Ranged, atau Extra.');
    const list = docs();
    if (cd.groupOf(name) || list.some((d) => cd.nameOf(d.title).toLowerCase() === name.toLowerCase())) throw new ClassListError(`Class "${name}" sudah ada.`);
    let old = null;
    for (const r of db.prepare('SELECT body FROM wiki_revisions WHERE doc = ? ORDER BY version DESC LIMIT 200').iterate(docKey())) {
      old = old || cd.split(r.body).find((d) => d.id !== cd.RULES_ID && cd.nameOf(d.title).toLowerCase() === name.toLowerCase());
    }
    const id = `c${1 + Math.max(Number(kvGet.get('classlist_docs_last')?.value || 0), 0, ...list.map((d) => Number(/^c(\d+)$/.exec(d.id)?.[1] || 0)))}`;
    list.push({ id, group: g, title: t, body: old ? old.body : cd.TEMPLATE });
    const made = cd.compose(list);
    const ready = check(made.text);
    if (hidden) kvSet.run('classlist_hidden', JSON.stringify({ ...readHidden(), [id]: name }));
    commit(list, { ...made, ...ready }, { author, note: `Class baru: ${name}`, revision: true });
    return { id, name, restored: !!old };
  }
  /** Hapus class (ditolak kalau masih dipakai karakter). Isinya tetap ada di riwayat: buat class bernama sama = isinya kembali. */
  function removeClass(id, author) {
    const d = docOne(id);
    if (d.id === cd.RULES_ID) throw new ClassListError('Aturan umum tidak bisa dihapus.');
    const name = cd.nameOf(d.title);
    const used = charsOf(name);
    if (used.length) throw new ClassListError(`${name} masih dipakai ${used.join(', ')}; ganti class-nya dulu.`);
    const before = docs();
    const list = before.filter((x) => x.id !== d.id);
    const made = cd.compose(list);
    const res = check(made.text, { force: true });
    db.transaction(() => {
      const v = version() + 1;
      require('./wiki-db').q.revAdd.run(docKey(), v, 'Class Lists', cd.compose(before).text, String(author || '').slice(0, 60), `Sebelum ${name} dihapus`);
      kvSet.run('classlist_version', String(v));
      kvSet.run('classlist_docs_last', String(Math.max(...before.map((x) => Number(/^c(\d+)$/.exec(x.id)?.[1] || 0))))); // id tidak dipakai ulang
    })();
    commit(list, { ...made, ...res }, { author, note: `${name} dihapus`, revision: true });
    putDraft(d.id, null);
    return { name };
  }
  function lastAuthor() {
    const r = require('./wiki-db').q.revLast.get(docKey());
    return r ? { updatedBy: r.author, updatedAt: r.created_at } : {};
  }

  /** Pindahkan sekali dari HackMD: versi terbaru (atau yang tersimpan kalau HackMD tidak menjawab), termasuk Unlockable Skill. */
  async function moveToTracker(author) {
    if (owned()) throw new ClassListError('Class Lists sudah disimpan di tracker.');
    let text = null;
    try {
      const r = await fetch(downloadUrl(url), { redirect: 'follow', signal: AbortSignal.timeout(15000) });
      const t = r.ok ? await r.text() : '';
      if (t && !/^\s*<!doctype html/i.test(t)) text = t;
    } catch { /* pakai versi tersimpan */ }
    text = text ?? kvGet.get('classlist_raw')?.value;
    if (!text) throw new ClassListError('Note Class Lists belum pernah terbaca dari HackMD.');
    // Bagian Unlockable Skill ikut kalau formatnya terbaca; format lama (tidak terbaca) dibuang, daftar di database tetap.
    if (!unlockable.parse(text).list.length) text = require('./classlist-export').noteWithoutExtra(text);
    return saveText(baseSkills(text), { base: version(), author, note: 'Dipindah dari HackMD', force: true });
  }

  /** Sekali (2026-12-26): "### Skills" di Class Lists tracker → "### Base Skills" (permintaan pemilik repo), jadi versi baru. */
  function renameSkillsHeading() {
    if (!owned() || kvGet.get('classlist_base_skills')) return;
    const old = kvGet.get('classlist_raw')?.value ?? '';
    const text = baseSkills(old);
    const same = JSON.stringify(parseClassList(text)) === JSON.stringify(parseClassList(old)); // hanya judul yang boleh berubah
    db.transaction(() => {
      if (text !== old && same) {
        const wikiDb = require('./wiki-db');
        const v = version() + 1;
        wikiDb.q.revAdd.run(docKey(), v, 'Class Lists', text, 'Tracker', 'Judul "Skills" jadi "Base Skills"');
        kvSet.run('classlist_version', String(v));
        kvSet.run('classlist_raw', text);
      }
      kvSet.run('classlist_base_skills', '1');
    })();
  }
  try { renameSkillsHeading(); } catch (err) { console.warn('[classlist] judul Base Skills:', err.message); }
  /**
   * Sekali (2026-12-26): Class Lists tracker dipecah jadi satu dokumen per class. Teks utuh sebelum dipecah dicatat sebagai versi.
   * Juga kalau teksnya diubah tanpa dokumen (mis. server sempat kembali ke versi lama): teks yang berlaku, dokumen mengikuti.
   */
  function splitDocs() {
    if (!owned()) return;
    const old = kvGet.get('classlist_raw')?.value ?? '';
    const had = docs();
    if (had.length && cd.compose(had).text === old) return;
    const list = cd.split(old, had);
    const { text } = cd.compose(list);
    const read = (t) => { const p = parseClassList(t); return JSON.stringify([p.classes, p.skills, p.boosts, p.feats]); };
    if (read(text) !== read(old)) console.warn('[classlist] hasil baca berubah sesudah dipecah per class; teks lamanya ada di riwayat.');
    db.transaction(() => {
      const wikiDb = require('./wiki-db');
      const v = version() + 1;
      wikiDb.q.revAdd.run(docKey(), v, 'Class Lists', old, 'Tracker', 'Sebelum dipecah jadi satu halaman per class');
      kvSet.run('classlist_version', String(v));
      kvSet.run('classlist_docs', JSON.stringify(list));
      kvSet.run('classlist_raw', text);
    })();
    console.log(`[classlist] Class Lists dipecah jadi ${list.length - 1} halaman class + aturan umum.`);
  }
  try { splitDocs(); } catch (err) { console.warn('[classlist] pecah per class:', err.message); }
  /** Sekali (2026-12-26): susunan tiap dokumen class dirapikan (Senjata & Item awal di bawah Stats, versi upgrade di bagian sendiri), jadi versi baru. */
  function tidyLayout() {
    if (!owned() || kvGet.get('classlist_layout')) return;
    const had = docs();
    if (!had.length) return;
    const list = had.map((d) => (d.id === cd.RULES_ID ? d : { ...d, body: cd.upgradesApart(cd.kitFirst(d.body)) }));
    const { text } = cd.compose(list);
    const old = kvGet.get('classlist_raw')?.value ?? '';
    // Hanya letak yang boleh berubah: stats, skill, Uptier, Feat, dan Unlockable Skill harus terbaca sama persis.
    const read = (t) => { const p = parseClassList(t); return JSON.stringify([p.classes.map(({ moreMd, line, ...c }) => c), p.skills, p.boosts, p.feats, unlockable.parse(t).list]); };
    const same = read(text) === read(old);
    if (!same) console.warn('[classlist] susunan class tidak dirapikan: hasil baca berubah.');
    db.transaction(() => {
      if (same && text !== old) {
        const v = version() + 1;
        require('./wiki-db').q.revAdd.run(docKey(), v, 'Class Lists', text, 'Tracker', 'Senjata & Item awal di bawah Stats; Upgraded Skill jadi bagian sendiri');
        kvSet.run('classlist_version', String(v));
        kvSet.run('classlist_docs', JSON.stringify(list));
        kvSet.run('classlist_raw', text);
        console.log('[classlist] Susunan halaman class dirapikan (Senjata & Item awal, Upgraded Skill).');
      }
      kvSet.run('classlist_layout', '1');
    })();
  }
  try { tidyLayout(); } catch (err) { console.warn('[classlist] rapikan susunan class:', err.message); }
  // Teks yang tersimpan dibaca ulang dengan pembaca versi sekarang (sama seperti class/skill di atas) + peringatannya untuk DM.
  if (owned()) {
    try {
      const { data, extra, warnings } = check(kvGet.get('classlist_raw')?.value ?? '');
      useExtra(extra);
      Object.assign(status, { warnings: placeWarnings(warnings, docs(), cd.compose(docs()).at).slice(0, 50), counts: countsWith(data, extra) });
    } catch (err) { console.warn('[classlist] baca ulang:', err.message); }
  }

  /** Kembali membaca HackMD (riwayat di tracker tetap disimpan). */
  async function backToHackmd() {
    if (!owned()) throw new ClassListError('Class Lists memang dibaca dari HackMD.');
    db.prepare('DELETE FROM kv WHERE key = ?').run('classlist_owner');
    status.owner = 'hackmd';
    return refresh();
  }

  return {
    owned, check, saveText, docs, docOne, docRoom, checkDoc, saveDoc, saveLive, draftOf, draftNames, startDraft, saveDraft, dropDraft, publishDraft, isHidden, setHidden, addClass, removeClass, moveToTracker, backToHackmd, docKey, version, lastAuthor,
    doc: () => ({ text: kvGet.get('classlist_raw')?.value ?? '', version: version(), owned: owned(), url, ...lastAuthor() }),
    refresh,
    start(ms = 30 * 60 * 1000) { if (!timer) timer = setInterval(refresh, ms); },
    stop() { clearInterval(timer); timer = null; },
    /** unlockInText: bagian Unlockable Skill sudah ditulis di teks Class Lists tracker (diedit di editor yang sama). */
    status: () => ({ ...status, unlockInText: owned() && hasSpoilerHead(kvGet.get('classlist_raw')?.value ?? '') }),
    /** Teks note Class Lists terakhir yang benar. */
    rawText: () => kvGet.get('classlist_raw')?.value ?? null,
  };
}

/** Judul "### Skills" / "### Default Skills" di dalam class → "### Base Skills". */
const baseSkills = (text) => unlockable.outline(text)
  .map((r) => (r.h === 3 && r.cls && /^(default )?skills?$/i.test(r.title.trim()) ? '### Base Skills' : r.line)).join('\n');

class ClassListError extends Error {
  constructor(msg, code) { super(msg); this.name = 'ClassListError'; this.code = code || null; }
}

function countsOf(d) {
  return { classes: d.classes.length, skills: d.skills.length, boosts: d.boosts.length, feats: d.feats.length };
}

module.exports = { createClassListSource, downloadUrl, baseSkills, ClassListError };
