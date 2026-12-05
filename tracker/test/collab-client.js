// Klien kolaborasi untuk uji (bukan file uji: tidak diawali angka). Meniru editor: Yjs + Socket.IO namespace /collab
// (atau /notes untuk kotak Catatan: opsi { ns: '/notes', query }).
const { io } = require('socket.io-client');
const Y = require('yjs');

async function editor(base, cookie, id, { ns = '/collab', query = {} } = {}) {
  const s = io(`${base}${ns}`, { transports: ['websocket'], extraHeaders: { cookie }, query, forceNew: true, reconnection: false });
  const ydoc = new Y.Doc();
  const saved = [];
  s.on('collab:update', (u) => Y.applyUpdate(ydoc, new Uint8Array(u), 'remote'));
  s.on('collab:saved', (x) => saved.push(x));
  ydoc.on('update', (u, origin) => { if (origin !== 'remote') s.emit('collab:update', u); });
  const connected = await new Promise((res) => { s.on('connect', () => res(true)); s.on('connect_error', (e) => res(e)); });
  if (connected !== true) return { error: connected.message, close: () => s.close() };
  const r = await new Promise((res) => s.emit('collab:join', { id }, res));
  if (r && r.ok) Y.applyUpdate(ydoc, new Uint8Array(r.state), 'remote');
  const text = ydoc.getText('md');
  return {
    s, ydoc, text, joined: r, saved,
    set(next) { ydoc.transact(() => { text.delete(0, text.length); text.insert(0, next); }); },
    close: () => s.close(),
  };
}
const wait = async (cond, ms = 2000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 15)); return cond(); };

module.exports = { editor, wait };
