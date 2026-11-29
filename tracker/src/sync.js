// sync.js — sinkron SQLite → Google Sheets tiap 10 detik.
//
// Sumber kebenaran = tracker (TODO 4, 2026-11-29). Sheet hanya SALINAN:
//   - Tab salinan (Karakter, Musuh, Akses, Inventori, StatusAktif, Item, Status, Bestiary, Wiki, Lore): tracker → Sheet;
//     baris yang berbeda ditulis ulang. Editan langsung di Sheet ditimpa + peringatan di dashboard DM.
//   - Tab aturan (ExtraSkill, …): Sheet → tracker saja.
//   - Log: tracker → Sheet (ditambah di bawah; Hapus log di tracker tidak menghapus arsip di Sheet).
const { db, firstCampaignId } = require('./db');

// Sheet = campaign pertama saja (lihat sheet-tabs.js).
const SC = () => firstCampaignId();
const rules = require('./rules');
const { COPY_TABS, RULE_HEADERS, LOG_HEADERS, norm, parseRules } = require('./sheet-tabs');

// sync_snapshot = sisa sinkron dua arah lama (tidak dipakai lagi).
db.exec(`
  DROP TABLE IF EXISTS sync_snapshot;
  CREATE TABLE IF NOT EXISTS sync_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const sq = {
  metaGet: db.prepare('SELECT value FROM sync_meta WHERE key = ?'),
  metaSet: db.prepare(`INSERT INTO sync_meta (key, value) VALUES (?, ?)
                       ON CONFLICT (key) DO UPDATE SET value = excluded.value`),
  logAfter: db.prepare('SELECT * FROM log WHERE id > ? AND campaign_id = ? ORDER BY id LIMIT 500'),
};

const getMeta = (k) => sq.metaGet.get(k)?.value ?? null;
const setMeta = (k, v) => sq.metaSet.run(k, String(v));

/** Pakai aturan terakhir dari Sheet yang tersimpan (supaya tetap jalan walau Google sedang tidak bisa dihubungi). */
function loadCachedRules() {
  const raw = getMeta('rules');
  if (raw) rules.setRules(JSON.parse(raw));
  return !!raw;
}

/** Indeks kolom dari baris judul. */
function headerIndex(values) {
  const col = {};
  (values[0] || []).map(norm).forEach((h, i) => { if (h && !(h in col)) col[h] = i; });
  return col;
}

/** Tab aturan & Log: tab kosong → baris judul ditulis; tab berisi → kolom kurang ditambah di kanan. */
function headerFixes(data, expected) {
  const writes = [];
  for (const [tab, headers] of Object.entries(expected)) {
    const t = data[tab];
    if (!t) continue;
    const head = (t.values[0] || []).map(norm);
    const missing = headers.filter((h) => !head.includes(h));
    if (!missing.length) continue;
    const hasData = t.values.slice(1).some((r) => (r || []).some((v) => norm(v) !== ''));
    if (!hasData) {
      writes.push({ tab, row: 1, col: 1, values: [...headers, ...Array(Math.max(0, head.length - headers.length)).fill('')] });
      continue;
    }
    missing.forEach((h, i) => writes.push({ tab, row: 1, col: head.length + 1 + i, values: [h] }));
  }
  return writes;
}

/**
 * Rencana tulis tab salinan: hanya baris yang berbeda dengan data tracker yang ditulis ulang (baris sisa dikosongkan).
 * Kalau isi Sheet juga berbeda dengan salinan terakhir, berarti ada yang mengedit di Sheet → peringatan.
 * @returns {{ writes: object[], meta: [string, string][] }}
 */
function copyPlan(data, warn) {
  const writes = [];
  const meta = [];
  for (const [tab, spec] of Object.entries(COPY_TABS)) {
    const t = data[tab];
    if (!t) continue;
    const headers = spec.headers();
    const want = [headers, ...spec.rows()].map((r) => r.map(norm));
    const have = t.values.map((r) => (r || []).map(norm));
    const width = Math.max(headers.length, ...have.map((r) => r.length));
    const rowKey = (r = []) => JSON.stringify([...r, ...Array(Math.max(0, width - r.length)).fill('')].slice(0, width));
    const sig = JSON.stringify(want.map((r) => rowKey(r)));
    const trimmed = have.filter((r, i) => i === 0 || r.some((v) => v !== ''));
    if (trimmed.length === want.length && trimmed.every((r, i) => rowKey(r) === rowKey(want[i]))) {
      if (getMeta(`export:${tab}`) !== sig) meta.push([tab, sig]);
      continue;
    }
    const last = getMeta(`export:${tab}`);
    if (last && last !== JSON.stringify(trimmed.map((r) => rowKey(r)))) {
      warn(tab, 0, 'isi tab ini salinan dari tracker; editan di Sheet ditimpa. Ubah data di dashboard DM');
    }
    // Kolom angka ditulis sebagai angka (RAW: teks "15" akan tetap teks di Sheet).
    const out = (h, v) => (spec.numeric(h) && /^-?\d+$/.test(v) ? Number(v) : v);
    for (let i = 0; i < Math.max(want.length, have.length); i++) {
      if (rowKey(have[i]) === rowKey(want[i])) continue;
      const row = want[i] || [];
      const vals = i === 0 ? row : row.map((v, c) => out(headers[c], v));
      writes.push({ tab, row: i + 1, col: 1, values: [...vals, ...Array(Math.max(0, width - row.length)).fill('')] });
    }
    meta.push([tab, sig]);
  }
  return { writes, meta };
}

/**
 * @param {object} opts
 * @param {object} opts.client  penghubung Sheets (sheets-client.js, atau palsu untuk uji)
 * @param {() => void} opts.onChange dipanggil kalau aturan tracker berubah karena Sheet
 * @param {(status) => void} [opts.onCycle] dipanggil setiap selesai satu putaran (berhasil/gagal)
 * @param {string} [opts.timeZone] zona waktu kolom Waktu di tab Log
 */
function createSync({ client, onChange = () => {}, onCycle = () => {}, timeZone = 'Asia/Makassar' }) {
  const status = { enabled: true, lastOk: null, error: null, warnings: [] };
  const seenWarnings = new Set();
  let running = false;
  let timer = null;

  const timeFmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const localTime = (utc) => timeFmt.format(new Date(`${utc.replace(' ', 'T')}Z`));

  const ranges = {};
  for (const t of [...Object.keys(RULE_HEADERS), ...Object.keys(COPY_TABS)]) ranges[t] = 'A1:ZZ';
  ranges.Log = 'A1:Z1';
  const expectedHeaders = { ...RULE_HEADERS, Log: LOG_HEADERS };
  const allTabs = [...Object.keys(expectedHeaders), ...Object.keys(COPY_TABS)];

  async function pushLog(logTab, warn) {
    if (!logTab) { warn('Log', 0, 'tab tidak ditemukan'); return; }
    const col = headerIndex(logTab.values);
    if (LOG_HEADERS.some((h) => !(h in col))) { warn('Log', 0, 'kolom kurang'); return; }
    const rows = sq.logAfter.all(Number(getMeta('logLastId') || 0), SC());
    if (!rows.length) return;
    const width = Math.max(...Object.values(col)) + 1;
    await client.append('Log', rows.map((r) => {
      const arr = Array(width).fill('');
      arr[col.Waktu] = localTime(r.time);
      arr[col['ID Karakter']] = r.char_id || '';
      arr[col.Pelaku] = r.actor;
      arr[col.Aksi] = r.action;
      arr[col.Perubahan] = r.change;
      return arr;
    }));
    setMeta('logLastId', rows[rows.length - 1].id);
  }

  async function runOnce() {
    if (running) return false;
    running = true;
    const warnings = [];
    const warn = (tab, row, msg) => {
      const m = `${tab}${row ? ` baris ${row}` : ''}: ${msg}`;
      warnings.push(m);
      if (!seenWarnings.has(m)) { seenWarnings.add(m); console.warn(`[sheet] ${m}`); }
    };
    let changed = false;
    try {
      let data = await client.read(ranges);
      // Tab yang belum ada dibuat otomatis.
      const missingTabs = allTabs.filter((t) => !data[t]);
      if (missingTabs.length) {
        await client.addTabs(missingTabs);
        data = await client.read(ranges);
      }
      const fixes = headerFixes(data, expectedHeaders);
      if (fixes.length) {
        await client.write(fixes);
        data = await client.read(ranges);
      }

      // 1. Aturan (Sheet → tracker)
      const raw = parseRules(data, warn);
      if (JSON.stringify(raw) !== JSON.stringify(rules.getRaw())) {
        rules.setRules(raw);
        setMeta('rules', JSON.stringify(raw));
        changed = true;
        onChange();
      }

      // 2. Tab salinan (tracker → Sheet)
      const plan = copyPlan(data, warn);
      await client.write(plan.writes);
      for (const [tab, sig] of plan.meta) setMeta(`export:${tab}`, sig);

      // 3. Log (tracker → Sheet)
      await pushLog(data.Log, warn);

      status.lastOk = new Date().toISOString();
      status.error = null;
      status.warnings = warnings.slice(0, 30);
    } catch (err) {
      status.error = err.message || String(err);
      console.error('[sheet] sinkron gagal:', status.error);
    } finally {
      running = false;
    }
    onCycle({ ...status });
    return changed;
  }

  return {
    runOnce,
    start(ms = 10000) {
      if (!timer) timer = setInterval(runOnce, ms);
    },
    stop() { clearInterval(timer); timer = null; },
    status: () => ({ ...status }),
  };
}

module.exports = { createSync, loadCachedRules };
