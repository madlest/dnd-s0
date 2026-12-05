// notes-src.js — klien kotak "Catatan" (pribadi + bersama, realtime Yjs; server: src/notes.js + collab.js namespace /notes).
// Dibundel: npm run build:notes → public/vendor/notes.js (hasilnya DI-COMMIT). Hanya Yjs (tanpa CodeMirror) supaya
// halaman pemain tetap ringan di HP. Dipakai lewat global window.NoteSync.
//
// <textarea> biasa diikat ke Y.Text: ketikan → selisih (awalan & akhiran yang sama dipertahankan) → Y.Text;
// perubahan orang lain → isi textarea diganti, posisi kursor digeser sesuai perubahannya.
import * as Y from 'yjs';

/** Terapkan isi baru ke Y.Text dengan perubahan sekecil mungkin. */
function applyDiff(ytext, next) {
  const cur = ytext.toString();
  if (cur === next) return;
  let a = 0;
  while (a < cur.length && a < next.length && cur[a] === next[a]) a++;
  let b = 0;
  while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
  ytext.doc.transact(() => {
    if (cur.length - a - b > 0) ytext.delete(a, cur.length - a - b);
    if (next.length - a - b > 0) ytext.insert(a, next.slice(a, next.length - b));
  }, 'local');
}

/** Geser posisi kursor sesuai delta Yjs (retain/insert/delete). */
function shift(pos, delta) {
  let old = 0; // posisi di teks LAMA
  let out = pos;
  for (const op of delta) {
    if (old >= pos) break; // perubahan sesudah kursor tidak menggeser
    if (op.retain) old += op.retain;
    else if (op.insert) out += op.insert.length;
    else if (op.delete) { out -= Math.min(op.delete, pos - old); old += op.delete; }
  }
  return Math.max(0, out);
}

/**
 * Sambungkan satu textarea ke catatan.
 * opts = { textarea, id: 'mine'|'shared', query: { as, lihat }, readOnly, onStatus(s), onSaved(info) }
 * onStatus: 'connecting' | 'online' | 'offline' | { error }.
 */
function connect(opts) {
  const ta = opts.textarea;
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('md');
  const socket = window.io('/notes', { transports: ['websocket', 'polling'], query: opts.query || {} });
  let joined = false;
  const status = (s) => { if (opts.onStatus) opts.onStatus(s); };
  ta.readOnly = true; // sampai isi dari server tiba

  ta.addEventListener('input', () => { if (!ta.readOnly) applyDiff(ytext, ta.value); });
  ytext.observe((ev) => {
    if (ev.transaction.origin === 'local') return;
    const focused = document.activeElement === ta;
    const [s, e] = [ta.selectionStart, ta.selectionEnd];
    const delta = ev.delta;
    ta.value = ytext.toString();
    if (focused) ta.setSelectionRange(shift(s, delta), shift(e, delta));
    if (opts.onRemote) opts.onRemote();
  });

  socket.on('connect', () => {
    status('connecting');
    socket.emit('collab:join', { id: opts.id }, (res) => {
      if (!res || res.error) { status({ error: (res && res.error) || 'Catatan tidak bisa dibuka.' }); return; }
      Y.applyUpdate(ydoc, new Uint8Array(res.state), 'remote');
      joined = true;
      // Kirim semua yang kita punya (termasuk ketikan selama terputus); server menggabungkan tanpa dobel.
      if (!opts.readOnly) socket.emit('collab:update', Y.encodeStateAsUpdate(ydoc));
      ta.readOnly = !!opts.readOnly;
      status('online');
    });
  });
  socket.on('connect_error', (err) => status({ error: err.message }));
  socket.on('disconnect', () => { joined = false; status('offline'); });
  ydoc.on('update', (u, origin) => { if (origin !== 'remote' && joined && !opts.readOnly) socket.emit('collab:update', u); });
  socket.on('collab:update', (u) => Y.applyUpdate(ydoc, new Uint8Array(u), 'remote'));
  socket.on('collab:saved', (info) => { if (opts.onSaved) opts.onSaved(info); });
  return { ydoc, ytext, socket, destroy() { socket.close(); ydoc.destroy(); } };
}

window.NoteSync = { connect };
