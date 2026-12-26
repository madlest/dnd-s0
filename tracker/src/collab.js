// collab.js — kolaborasi realtime editor wiki (Yjs, keputusan pemilik repo 2026-11-30): beberapa DM/Admin mengedit
// halaman yang sama bersamaan; isi tersimpan & TERBIT otomatis (± COLLAB_SAVE_MS setelah berhenti mengetik, tanpa versi baru —
// versi = tombol "Simpan versi" seluruh wiki, wiki-edit-api.js). Transport = Socket.IO namespace "/collab".
//
// Dokumen = 'page:<id wiki_pages>' atau 'classlist:<dunia>' (sama dengan kunci riwayat). Teks = ydoc.getText('md').
// Status Yjs disimpan di tabel wiki_ydocs supaya editor yang tersambung ulang tetap bisa digabung (tanpa teks dobel).
// Isi yang diubah DI LUAR editor (kembalikan versi, pindah dari HackMD, API lama) → external(): diterapkan ke dokumen Yjs
// sebagai perubahan biasa, jadi editor yang terbuka ikut berubah.
const Y = require('yjs');
const awarenessProtocol = require('y-protocols/awareness');
const { db } = require('./db');

db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_ydocs (
    doc        TEXT PRIMARY KEY,
    state      BLOB NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
const q = {
  get: db.prepare('SELECT state FROM wiki_ydocs WHERE doc = ?'),
  put: db.prepare(`INSERT INTO wiki_ydocs (doc, state) VALUES (?, ?)
    ON CONFLICT (doc) DO UPDATE SET state = excluded.state, updated_at = datetime('now')`),
};

const SAVE_MS = Number(process.env.COLLAB_SAVE_MS ?? 800);
const UNLOAD_MS = Number(process.env.COLLAB_UNLOAD_MS ?? 60000);

/** key → { key, ydoc, text, awareness, sockets:Set, timer, unloadTimer, author, adapter } */
const docs = new Map();

/** Ganti isi Y.Text menjadi `next` dengan perubahan sekecil mungkin (awalan & akhiran yang sama dipertahankan). */
function replaceText(ytext, next, origin) {
  const cur = ytext.toString();
  if (cur === next) return false;
  let a = 0;
  while (a < cur.length && a < next.length && cur[a] === next[a]) a++;
  let b = 0;
  while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
  ytext.doc.transact(() => {
    if (cur.length - a - b > 0) ytext.delete(a, cur.length - a - b);
    if (next.length - a - b > 0) ytext.insert(a, next.slice(a, next.length - b));
  }, origin);
  return true;
}

/**
 * Buka dokumen (dari wiki_ydocs, atau isi teks terbit). adapter = { text(): isi terbit sekarang, publish(text, author): {error?} }.
 * Isi terbit yang berbeda dari status Yjs (diubah di luar editor saat dokumen tidak terbuka) → digabung sebagai perubahan.
 */
function load(key, adapter) {
  let d = docs.get(key);
  if (d) { d.adapter = adapter; return d; }
  const ydoc = new Y.Doc();
  const text = ydoc.getText('md');
  const row = q.get.get(key);
  if (row) Y.applyUpdate(ydoc, new Uint8Array(row.state), 'load');
  replaceText(text, adapter.text(), 'load'); // samakan dengan isi terbit
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awareness.setLocalState(null); // server tidak punya kursor
  d = { key, ydoc, text, awareness, sockets: new Set(), timer: null, unloadTimer: null, author: '', adapter, clients: new Map() };
  docs.set(key, d);
  q.put.run(key, Buffer.from(Y.encodeStateAsUpdate(ydoc)));
  ydoc.on('update', (update, origin) => {
    // Kirim ke semua editor lain (origin = socket pengirim → tidak dikirim balik ke dia).
    for (const s of d.sockets) if (s !== origin) s.emit('collab:update', update);
    if (origin !== 'load') schedule(d);
  });
  awareness.on('update', ({ added, updated, removed }, origin) => {
    const changed = added.concat(updated, removed);
    if (origin && origin.id) { // catat id klien Yjs milik socket itu (dibersihkan saat putus)
      const set = d.clients.get(origin) || new Set();
      for (const id of added.concat(updated)) set.add(id);
      for (const id of removed) set.delete(id);
      d.clients.set(origin, set);
    }
    const msg = awarenessProtocol.encodeAwarenessUpdate(awareness, changed);
    for (const s of d.sockets) if (s !== origin) s.emit('collab:awareness', msg);
  });
  return d;
}

function schedule(d) {
  clearTimeout(d.timer);
  d.timer = setTimeout(() => save(d), SAVE_MS);
}
/** Simpan status Yjs + terbitkan teksnya. */
function save(d, opts = {}) {
  clearTimeout(d.timer);
  d.timer = null;
  q.put.run(d.key, Buffer.from(Y.encodeStateAsUpdate(d.ydoc)));
  const text = d.text.toString();
  let res = {};
  try { res = d.adapter.publish(text, d.author, opts) || {}; } catch (err) { res = { error: err.message }; }
  const at = new Date().toISOString();
  for (const s of d.sockets) s.emit('collab:saved', { at, by: d.author, error: res.error || null, warnings: res.warnings || null, drastic: !!res.drastic });
  return res;
}

/** Simpan segera semua dokumen yang masih menunggu (sebelum "Simpan versi"). */
function flushAll() { for (const d of docs.values()) if (d.timer) save(d); }
/** Simpan segera satu dokumen (opts.force: Class Lists "Saya yakin"). */
function flush(key, opts) { const d = docs.get(key); return d ? save(d, opts) : null; }

/** Isi diubah di luar editor (kembalikan versi, pindah, API): kalau dokumen sedang terbuka → ikut berubah di semua editor. */
function external(key, text) {
  const d = docs.get(key);
  if (!d) return; // tidak terbuka: digabung saat dibuka (load)
  if (replaceText(d.text, String(text ?? ''), 'external')) {
    clearTimeout(d.timer); d.timer = null; // isinya sudah terbit lewat jalur luar
    q.put.run(d.key, Buffer.from(Y.encodeStateAsUpdate(d.ydoc)));
  }
}

/** Dokumen dihapus / diganti (draf ↔ terbit, reload = editor memuat ulang): berhenti menyimpan & beri tahu semua editor yang membukanya. */
function close(key, message, { reload = false } = {}) {
  const d = docs.get(key);
  if (!d) return;
  clearTimeout(d.timer); clearTimeout(d.unloadTimer);
  docs.delete(key);
  for (const s of d.sockets) { s.data.collabKey = null; s.emit('collab:closed', { message, reload }); s.disconnect(true); }
  d.awareness.destroy();
  d.ydoc.destroy();
}

function leave(socket) {
  const key = socket.data.collabKey;
  const d = key && docs.get(key);
  if (!d) return;
  d.sockets.delete(socket);
  const ids = d.clients.get(socket);
  d.clients.delete(socket);
  if (ids && ids.size) awarenessProtocol.removeAwarenessStates(d.awareness, [...ids], null);
  if (!d.sockets.size) {
    clearTimeout(d.unloadTimer);
    d.unloadTimer = setTimeout(() => {
      if (d.sockets.size) return;
      if (d.timer) save(d);
      d.awareness.destroy();
      d.ydoc.destroy();
      docs.delete(key);
    }, UNLOAD_MS);
  }
}

/**
 * Pasang namespace Socket.IO (bawaan "/collab" = editor wiki; "/notes" = Catatan, notes.js).
 * @param {import('socket.io').Server} io
 * @param {(socket) => ({ user, viewer, author, readOnly? } | null)} editorOf penyunting dari cookie handshake, atau null.
 *   Dicek ulang di setiap perubahan (kode dicabut/diganti → socket diputus). readOnly = hanya membaca (perubahannya dibuang).
 * @param {(viewer, id, ed) => { key, adapter }} resolve dokumen untuk id (galat = tidak boleh)
 */
function mount(io, editorOf, resolve, { name = '/collab', denied = 'Hanya DM / Admin yang bisa mengedit wiki.' } = {}) {
  const nsp = io.of(name);
  nsp.use((socket, next) => {
    const ed = editorOf(socket);
    if (!ed) return next(new Error(denied));
    socket.data.ed = ed;
    next();
  });
  nsp.on('connection', (socket) => {
    socket.on('collab:join', (p, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        leave(socket);
        const { key, adapter } = resolve(socket.data.ed.viewer, String((p || {}).id || ''), socket.data.ed);
        const d = load(key, adapter);
        clearTimeout(d.unloadTimer);
        d.sockets.add(socket);
        socket.data.collabKey = key;
        reply({
          ok: true, state: Y.encodeStateAsUpdate(d.ydoc),
          awareness: awarenessProtocol.encodeAwarenessUpdate(d.awareness, [...d.awareness.getStates().keys()]),
        });
      } catch (err) {
        reply({ error: err.message || 'Dokumen tidak bisa dibuka.' });
      }
    });
    socket.on('collab:update', (update) => {
      const d = docs.get(socket.data.collabKey);
      if (!d || !update) return;
      if (socket.data.ed.readOnly) return; // hanya membaca: perubahan dibuang
      if (!editorOf(socket)) { socket.disconnect(true); return; } // sesi tidak berlaku lagi
      try {
        d.author = socket.data.ed.author;
        Y.applyUpdate(d.ydoc, new Uint8Array(update), socket);
      } catch (err) { console.warn('[collab] update ditolak:', err.message); }
    });
    socket.on('collab:awareness', (update) => {
      const d = docs.get(socket.data.collabKey);
      if (!d || !update) return;
      try { awarenessProtocol.applyAwarenessUpdate(d.awareness, new Uint8Array(update), socket); } catch { /* abaikan */ }
    });
    socket.on('disconnect', () => leave(socket));
  });
}

/** Untuk uji/diagnosa: dokumen yang sedang terbuka. */
const openDocs = () => [...docs.keys()];

module.exports = { mount, external, close, flush, flushAll, replaceText, openDocs };
