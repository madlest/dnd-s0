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

  /**
   * Simpan teks Class Lists dari editor tracker = versi baru + aturan langsung dipakai (class/skill di database ikut).
   * base ≠ versi sekarang → ConflictError (wiki-db).
   */
  function saveText(text, { base, author = '', note = '', force = false } = {}) {
    const wikiDb = require('./wiki-db');
    const body = String(text ?? '');
    if (body.length > 500000) throw new ClassListError('Isi terlalu panjang.');
    const cur = version();
    if (Number(base ?? cur) !== cur) {
      throw new wikiDb.ConflictError({ version: cur, title: 'Class Lists', body: kvGet.get('classlist_raw')?.value ?? '', ...lastAuthor() });
    }
    const { data, extra, warnings } = check(body, { force });
    if (owned() && body === kvGet.get('classlist_raw')?.value) return { version: cur, unchanged: true, warnings, counts: countsWith(data, extra) };
    const v = cur + 1;
    db.transaction(() => {
      wikiDb.q.revAdd.run(docKey(), v, 'Class Lists', body, String(author).slice(0, 60), String(note).slice(0, 120));
      kvSet.run('classlist_version', String(v));
      kvSet.run('classlist_raw', body);
      kvSet.run('classlist', JSON.stringify(data));
      kvSet.run('classlist_owner', 'tracker');
    })();
    const changed = JSON.stringify(data) !== JSON.stringify(good);
    good = data;
    rules.setClassListOverride(data);
    const changedExtra = useExtra(extra);
    Object.assign(status, { owner: 'tracker', warnings: warnings.slice(0, 50), counts: countsWith(data, extra), error: null, lastOk: new Date().toISOString() });
    if (changed || changedExtra) onChange();
    return { version: v, unchanged: false, warnings, counts: countsWith(data, extra) };
  }
  /**
   * Kolaborasi realtime: terbitkan isi dari editor TANPA versi baru. Format salah / skill turun drastis = DITAHAN
   * (aturan tetap yang lama) dan dilaporkan ke editor; force = "Saya yakin".
   */
  function saveLive(text, { author = '', force = false } = {}) {
    if (!owned()) return { error: 'Class Lists masih di HackMD.' };
    const body = String(text ?? '');
    if (body === kvGet.get('classlist_raw')?.value) return {};
    let data; let extra; let warnings;
    try { ({ data, extra, warnings } = check(body, { force })); } catch (err) {
      return { error: err.message, drastic: /turun drastis/.test(err.message) };
    }
    db.transaction(() => {
      kvSet.run('classlist_raw', body);
      kvSet.run('classlist', JSON.stringify(data));
      kvSet.run('classlist_live_by', JSON.stringify({ by: String(author).slice(0, 60), at: new Date().toISOString().slice(0, 19).replace('T', ' ') }));
    })();
    const changed = JSON.stringify(data) !== JSON.stringify(good);
    good = data;
    rules.setClassListOverride(data);
    const changedExtra = useExtra(extra);
    Object.assign(status, { owner: 'tracker', warnings: warnings.slice(0, 50), counts: countsWith(data, extra), error: null, lastOk: new Date().toISOString() });
    if (changed || changedExtra) onChange();
    return { warnings: warnings.length ? warnings.slice(0, 20) : null };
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
  // Teks yang tersimpan dibaca ulang dengan pembaca versi sekarang (sama seperti class/skill di atas) + peringatannya untuk DM.
  if (owned()) {
    try {
      const { data, extra, warnings } = check(kvGet.get('classlist_raw')?.value ?? '');
      useExtra(extra);
      Object.assign(status, { warnings: warnings.slice(0, 50), counts: countsWith(data, extra) });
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
    owned, check, saveText, saveLive, moveToTracker, backToHackmd, docKey, version, lastAuthor,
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
