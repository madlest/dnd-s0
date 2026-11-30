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
  const status = { enabled: true, url, lastCheck: null, lastOk: null, error: null, warnings: [], counts: null };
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
      // Teks note apa adanya (untuk "Ekspor Class Lists → note asli tanpa Extra Skill"); hanya versi yang lolos pemeriksaan.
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

  return {
    refresh,
    start(ms = 30 * 60 * 1000) { if (!timer) timer = setInterval(refresh, ms); },
    stop() { clearInterval(timer); timer = null; },
    status: () => ({ ...status }),
    /** Teks note Class Lists terakhir yang benar (masih berisi Extra Skill → buang dulu sebelum ditampilkan). */
    rawText: () => kvGet.get('classlist_raw')?.value ?? null,
  };
}

function countsOf(d) {
  return { classes: d.classes.length, skills: d.skills.length, boosts: d.boosts.length, feats: d.feats.length };
}

module.exports = { createClassListSource, downloadUrl };
