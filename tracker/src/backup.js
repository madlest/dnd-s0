// backup.js — cadangan database otomatis (keputusan pemilik repo 2026-11-29: mingguan, disimpan di VM saja).
//
// Tiap 6 jam dicek: kalau cadangan terbaru lebih tua dari BACKUP_DAYS (bawaan 7 hari) atau belum ada, buat cadangan baru
// dengan better-sqlite3 .backup() (aman walau server sedang dipakai). Simpan BACKUP_KEEP terakhir (bawaan 8 = ±2 bulan).
// Folder: BACKUP_DIR (di VM: /backups = ~/dnd-s0/backups/auto di host), bawaan <DATA_DIR>/backups. BACKUP_DAYS=0 = mati.
const fs = require('fs');
const path = require('path');
const { db } = require('./db');

const NAME_RE = /^tracker-auto-(\d{8}-\d{4})\.db$/;

function createBackups({ dir, days = 7, keep = 8, log = console }) {
  const status = { enabled: days > 0, dir, last: null, error: null };

  /** Cadangan otomatis yang ada, terbaru dulu. */
  function list() {
    try {
      return fs.readdirSync(dir).filter((f) => NAME_RE.test(f)).sort().reverse()
        .map((f) => ({ file: f, time: fs.statSync(path.join(dir, f)).mtime }));
    } catch { return []; }
  }

  const stamp = (d) => d.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

  /** Buat cadangan sekarang (dipakai jadwal & uji). */
  async function runNow() {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `tracker-auto-${stamp(new Date())}.db`);
    const tmp = `${file}.tmp`;
    await db.backup(tmp);
    fs.renameSync(tmp, file); // nama akhir hanya untuk cadangan yang utuh
    for (const old of list().slice(keep)) fs.rmSync(path.join(dir, old.file), { force: true });
    status.last = new Date().toISOString();
    status.error = null;
    log.log(`[backup] cadangan dibuat: ${path.basename(file)}`);
    return file;
  }

  /** Buat cadangan kalau yang terbaru sudah terlalu tua. */
  async function check() {
    if (!status.enabled) return null;
    const newest = list()[0];
    if (newest) status.last = newest.time.toISOString();
    if (newest && Date.now() - newest.time.getTime() < days * 24 * 60 * 60 * 1000) return null;
    try {
      return await runNow();
    } catch (err) {
      status.error = err.message || String(err);
      log.error('[backup] gagal:', status.error);
      return null;
    }
  }

  let timer = null;
  return {
    check, runNow, list,
    start(everyMs = 6 * 60 * 60 * 1000) { check(); timer = setInterval(check, everyMs); timer.unref?.(); },
    stop() { clearInterval(timer); },
    status: () => ({ ...status }),
  };
}

module.exports = { createBackups };
