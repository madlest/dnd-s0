// sync.js — sinkron SQLite ⇄ Google Sheets tiap 10 detik.
//
// Cara kerja (per sel), untuk tab data sesi:
//   - "snapshot" = isi sel saat sinkron terakhir berhasil (disimpan di SQLite).
//   - Sel di Sheet ≠ snapshot  → DM mengubah di Sheet → masuk ke tracker.
//   - Sel di tracker ≠ snapshot → berubah di tracker → ditulis ke Sheet.
//   - Dua-duanya berubah → editan DM di Sheet MENANG, dicatat di Log.
//   - Baris baru di Sheet ikut masuk. Baris yang dihapus di Sheet TIDAK menghapus data
//     tracker (barisnya ditulis ulang). Data yang dihapus di tracker → barisnya dihapus di Sheet.
//   - Nilai tidak valid di Sheet → tidak dipakai, nilai tracker ditulis ulang ke Sheet.
// Tab aturan: Sheet → tracker saja. Log: tracker → Sheet (ditambah di bawah).
// Tab salinan (Item, Status): tracker → Sheet saja, seluruh isi tab ditulis ulang kalau berbeda.
//
// Pertama kali aktif ("mulai dari Sheet"): data sesi di tracker DIHAPUS lalu diisi dari Sheet.
const { db, stmt, firstCampaignId } = require('./db');

// Sheet = campaign pertama saja (lihat sheet-tabs.js).
const SC = () => firstCampaignId();
const rules = require('./rules');
const { SESSION_TABS, RULE_HEADERS, LOG_HEADERS, EXPORT_TABS, NEW_COLUMN_DEFAULTS, norm, parseRules } = require('./sheet-tabs');

db.exec(`
  CREATE TABLE IF NOT EXISTS sync_snapshot (
    tab  TEXT NOT NULL,
    key  TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (tab, key)
  );
  CREATE TABLE IF NOT EXISTS sync_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const sq = {
  snapGet: db.prepare('SELECT key, data FROM sync_snapshot WHERE tab = ?'),
  snapClear: db.prepare('DELETE FROM sync_snapshot WHERE tab = ?'),
  snapPut: db.prepare('INSERT INTO sync_snapshot (tab, key, data) VALUES (?, ?, ?)'),
  metaGet: db.prepare('SELECT value FROM sync_meta WHERE key = ?'),
  metaSet: db.prepare(`INSERT INTO sync_meta (key, value) VALUES (?, ?)
                       ON CONFLICT (key) DO UPDATE SET value = excluded.value`),
  logAfter: db.prepare('SELECT * FROM log WHERE id > ? AND campaign_id = ? ORDER BY id LIMIT 500'),
};

const getMeta = (k) => sq.metaGet.get(k)?.value ?? null;
const setMeta = (k, v) => sq.metaSet.run(k, String(v));

function loadSnap(tab) {
  return new Map(sq.snapGet.all(tab).map((r) => [r.key, JSON.parse(r.data)]));
}

function saveSnap(tab, map) {
  sq.snapClear.run(tab);
  for (const [k, v] of map) sq.snapPut.run(tab, k, JSON.stringify(v));
}

/** Hapus semua data sesi campaign Sheet (hanya saat pertama kali sinkron aktif). Campaign lain tidak tersentuh. */
function wipeSessionData() {
  const c = SC();
  db.prepare("DELETE FROM sessions WHERE code IN (SELECT code FROM access WHERE campaign_id = ?)").run(c);
  db.prepare('DELETE FROM access WHERE campaign_id = ?').run(c);
  db.prepare("DELETE FROM status_active WHERE (target_type = 'char' AND target_id IN (SELECT id FROM characters WHERE campaign_id = ?)) OR (target_type = 'enemy' AND target_id IN (SELECT CAST(id AS TEXT) FROM enemies WHERE campaign_id = ?))").run(c, c);
  db.prepare('DELETE FROM inventory WHERE char_id IN (SELECT id FROM characters WHERE campaign_id = ?)').run(c);
  db.prepare("DELETE FROM encounter_participants WHERE encounter_id IN (SELECT id FROM encounters WHERE campaign_id = ?)").run(c);
  db.prepare('DELETE FROM enemies WHERE campaign_id = ?').run(c);
  db.prepare('DELETE FROM characters WHERE campaign_id = ?').run(c);
  db.prepare('DELETE FROM log WHERE campaign_id = ?').run(c);
  db.exec('DELETE FROM sync_snapshot');
  setMeta('logLastId', 0);
}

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

const same = (headers, a, b) => headers.every((h) => (a[h] ?? '') === (b[h] ?? ''));

/** Nilai untuk ditulis ke Sheet: kolom angka sebagai angka, sisanya teks. */
function outValue(spec, h, v) {
  if (spec.numeric.has(h) && /^-?\d+$/.test(v)) return Number(v);
  return v ?? '';
}

/**
 * Bandingkan satu tab data sesi. Mengubah database (dalam transaksi pemanggil)
 * dan mengembalikan rencana tulis ke Sheet + snapshot baru.
 */
function diffTab(spec, tabData, snap, warn, logConflict) {
  const tab = spec.tab;
  if (!tabData) { warn(tab, 0, 'tab tidak ditemukan, dilewati'); return null; }
  const col = headerIndex(tabData.values);
  const missing = spec.headers.filter((h) => !(h in col));
  if (missing.length) { warn(tab, 0, `kolom kurang (${missing.join(', ')}), dilewati`); return null; }

  // Baris di Sheet
  const G = new Map();
  const blanks = [];
  for (let i = 1; i < tabData.values.length; i++) {
    const r = tabData.values[i] || [];
    const o = {};
    let any = false;
    for (const h of spec.headers) { o[h] = norm(r[col[h]]); if (o[h] !== '') any = true; }
    if (!any) continue;
    const row = i + 1;
    const key = spec.keyOf(o);
    if (key === null) warn(tab, row, 'kolom kunci kosong, baris dilewati');
    else if (key === '') {
      if (spec.autoKey) blanks.push({ row, o });
      else warn(tab, row, 'kolom kunci kosong, baris dilewati');
    } else if (G.has(key)) warn(tab, row, `ID ${key} dobel, baris dilewati`);
    else G.set(key, { row, o });
  }

  const A = spec.all();
  const writes = [];
  const deletes = [];
  const newSnap = new Map();
  let appChanged = false;
  let nextRow = tabData.values.length + 1;

  const writeDiff = (row, from, to) => {
    for (const h of spec.headers) {
      if ((from[h] ?? '') !== (to[h] ?? '')) writes.push({ tab, row, col: col[h] + 1, values: [outValue(spec, h, to[h])] });
    }
  };
  const appendRow = (o) => {
    const width = Math.max(...spec.headers.map((h) => col[h])) + 1;
    const arr = Array(width).fill('');
    for (const h of spec.headers) arr[col[h]] = outValue(spec, h, o[h]);
    writes.push({ tab, row: nextRow++, col: 1, values: arr });
  };
  const save = (exists, key, o, changed, row) => {
    const res = spec.save({ exists, key, vals: o, changed, warn: (m) => warn(tab, row, m) });
    if (res.rejected) warn(tab, row, `${res.rejected}; baris tidak dipakai`);
    else appChanged = true;
    return res;
  };

  for (const key of new Set([...G.keys(), ...snap.keys(), ...A.keys()])) {
    const g = G.get(key);
    const s = snap.get(key);
    const a = A.get(key);

    if (g) {
      // Dihapus di tracker, tidak diubah di Sheet → hapus juga barisnya di Sheet.
      if (!a && s && spec.appCanDelete && same(spec.headers, g.o, s)) {
        deletes.push({ sheetId: tabData.sheetId, row: g.row });
        continue;
      }
      const changed = new Set(spec.headers.filter((h) => (s ? g.o[h] !== (s[h] ?? '') : !a || g.o[h] !== a[h])));
      let finalKey = key;
      if (changed.size || !a) {
        if (s && a) {
          for (const h of changed) {
            if (a[h] !== (s[h] ?? '') && a[h] !== g.o[h]) logConflict(spec, key, h, a[h], g.o[h]);
          }
        }
        const res = save(!!a, key, g.o, changed, g.row);
        if (res.rejected && !a) continue; // baris baru tidak valid: biarkan di Sheet, coba lagi nanti
        if (res.deleted) { deletes.push({ sheetId: tabData.sheetId, row: g.row }); continue; }
        if (res.key) finalKey = res.key;
      }
      const F = spec.one(finalKey);
      if (!F) continue;
      writeDiff(g.row, g.o, F);
      newSnap.set(finalKey, F);
    } else if (a) {
      // Ada di tracker, tidak ada di Sheet: baru di tracker, atau barisnya dihapus DM di Sheet.
      if (s) warn(tab, 0, `baris ID ${key} dihapus di Sheet; data tracker tetap, baris ditulis ulang`);
      appendRow(a);
      newSnap.set(key, a);
    }
  }

  // Baris baru di Sheet tanpa ID → tracker membuat ID lalu menulisnya ke Sheet.
  // TODO: kalau tulis ke Sheet gagal tepat setelah ini, baris bisa masuk dua kali (jarang).
  for (const b of blanks) {
    const res = save(false, '', b.o, new Set(spec.headers), b.row);
    if (res.rejected) continue;
    if (res.deleted) { deletes.push({ sheetId: tabData.sheetId, row: b.row }); continue; }
    const F = spec.one(res.key);
    if (!F) continue;
    writeDiff(b.row, b.o, F);
    newSnap.set(res.key, F);
  }

  return { tab, writes, deletes, snap: newSnap, appChanged };
}

/** Pastikan judul kolom lengkap. Tab kosong: baris judul ditulis ulang. Tab berisi: kolom kurang ditambah di kanan. */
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
    let c = head.length;
    for (const h of missing) {
      c += 1;
      writes.push({ tab, row: 1, col: c, values: [h] });
      const fill = NEW_COLUMN_DEFAULTS[tab]?.[h];
      if (!fill) continue;
      const col = headerIndex(t.values);
      for (let i = 1; i < t.values.length; i++) {
        const o = {};
        for (const [name, idx] of Object.entries(col)) o[name] = norm((t.values[i] || [])[idx]);
        writes.push({ tab, row: i + 1, col: c, values: [fill(o)] });
      }
    }
  }
  return writes;
}

/**
 * @param {object} opts
 * @param {object} opts.client  penghubung Sheets (sheets-client.js, atau palsu untuk uji)
 * @param {() => void} opts.onChange dipanggil kalau data/aturan tracker berubah karena Sheet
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
  for (const t of [...Object.keys(RULE_HEADERS), ...SESSION_TABS.map((s) => s.tab), ...Object.keys(EXPORT_TABS)]) ranges[t] = 'A1:Z';
  ranges.Log = 'A1:Z1';
  const expectedHeaders = { ...RULE_HEADERS, ...Object.fromEntries(SESSION_TABS.map((s) => [s.tab, s.headers])), Log: LOG_HEADERS };
  const allTabs = [...Object.keys(expectedHeaders), ...Object.keys(EXPORT_TABS)];

  /**
   * Tab salinan: tulis ulang seluruh isi (judul + baris) kalau berbeda dengan data tracker.
   * Kalau isinya juga berbeda dengan salinan terakhir, berarti ada yang mengedit di Sheet → diberi peringatan.
   */
  function exportPlan(data, warn) {
    const writes = [];
    for (const [tab, spec] of Object.entries(EXPORT_TABS)) {
      const t = data[tab];
      if (!t) continue;
      const want = [spec.headers, ...spec.rows()].map((r) => r.map((v) => norm(v)));
      const have = t.values.map((r) => (r || []).map(norm));
      const width = Math.max(spec.headers.length, ...have.map((r) => r.length));
      const rowKey = (r) => JSON.stringify([...r, ...Array(Math.max(0, width - r.length)).fill('')].slice(0, width));
      const trimmed = have.filter((r, i) => i === 0 || r.some((v) => v !== ''));
      if (trimmed.length === want.length && trimmed.every((r, i) => rowKey(r) === rowKey(want[i]))) continue;
      const last = getMeta(`export:${tab}`);
      if (last && last !== JSON.stringify(trimmed.map(rowKey))) {
        warn(tab, 0, 'isi tab ini salinan dari tracker; editan di Sheet ditimpa. Ubah data di tab "Data" dashboard DM');
      }
      const n = Math.max(want.length, have.length);
      for (let i = 0; i < n; i++) {
        const row = want[i] || [];
        writes.push({ tab, row: i + 1, col: 1, values: [...row, ...Array(Math.max(0, width - row.length)).fill('')] });
      }
      writes.meta = writes.meta || [];
      writes.meta.push([tab, JSON.stringify(want.map(rowKey))]);
    }
    return writes;
  }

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
    const logConflict = (spec, key, h, appVal, sheetVal) => {
      const charId = spec.tab === 'Karakter' ? key : null;
      stmt.insertLog.run(SC(), charId, 'Sinkron', `Konflik ${spec.tab} ${key} (${h})`, `tracker "${appVal}" → Sheet "${sheetVal}" (Sheet menang)`);
    };
    let changed = false;
    try {
      let data = await client.read(ranges);
      // Tab yang belum ada (mis. tab baru "Wiki") dibuat otomatis.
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
      }

      // 2. Data sesi (dua arah). Semua perubahan database dalam satu transaksi.
      const plans = db.transaction(() => {
        if (!getMeta('initialized')) wipeSessionData();
        return SESSION_TABS.map((spec) => diffTab(spec, data[spec.tab], loadSnap(spec.tab), warn, logConflict)).filter(Boolean);
      })();
      if (!getMeta('initialized') || plans.some((p) => p.appChanged)) changed = true;
      if (changed) onChange();

      // 3. Tulis ke Sheet, lalu simpan snapshot (hanya kalau tulis berhasil).
      await client.write(plans.flatMap((p) => p.writes));
      await client.deleteRows(plans.flatMap((p) => p.deletes));
      db.transaction(() => {
        for (const p of plans) saveSnap(p.tab, p.snap);
        setMeta('initialized', 'sheet');
      })();

      // 4. Tab salinan Item & Status (tracker → Sheet)
      const exp = exportPlan(data, warn);
      if (exp.length) {
        await client.write(exp);
        for (const [tab, val] of exp.meta || []) setMeta(`export:${tab}`, val);
      }

      // 5. Log (tracker → Sheet)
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
