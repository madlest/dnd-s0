// dm-core.js — dasar dashboard DM: $(), tab, variabel bersama (state terakhir, encounter dipilih), syncCards, twoClick.
// Dimuat dm.html (skrip biasa, global bersama). Urutan: dm-core → dm-cards → dm-encounter → dm-requests → dm-campaign → dm.js (terakhir: connect).

const $ = (id) => document.getElementById(id);
// Tab dashboard: Pemain · Musuh · Encounter · Data · Catatan. Tab terakhir diingat per browser (hanya tampilan).
const workspaceButtons = [...document.querySelectorAll('.work-nav button')];
function showTab(button) {
  for (const item of workspaceButtons) {
    const active = item === button;
    $(item.getAttribute('aria-controls')).hidden = !active;
    item.setAttribute('aria-pressed', String(active));
  }
  try { localStorage.setItem('dm.tab', button.getAttribute('aria-controls')); } catch { /* abaikan */ }
}
for (const button of workspaceButtons) button.addEventListener('click', () => showTab(button));
{
  let saved = '';
  try { saved = localStorage.getItem('dm.tab') || ''; } catch { /* abaikan */ }
  const b = workspaceButtons.find((x) => x.getAttribute('aria-controls') === saved);
  if (b) showTab(b);
}
// Tab Catatan: catatan DM (pribadi) + catatan bersama party (realtime, notes.js).
$('noteDm').append(createNoteBox('mine', { label: 'Catatan DM', rows: 14, placeholder: 'Rencana sesi, rahasia, NPC… hanya DM yang bisa membaca.' }).node);
$('noteShared').append(createNoteBox('shared', { label: 'Catatan bersama', rows: 14, placeholder: 'Catatan party: semua pemain & DM bisa membaca dan menulis.' }).node);
const cards = new Map();   // id karakter -> kartu
const enemyCards = new Map(); // id musuh -> kartu
let rulesKey = '';
let last = null; // state terbaru
let dataTab = null; // tab Data (data-tab.js), dibuat setelah socket siap
let logView = null; // log DM: saringan jenis + tampilkan lebih lama
const logOpts = { filters: true, showChar: true, charNames: {}, onDelete: (e) => send('logRemove', { id: e.id }) };

// Encounter yang sedang dibuka di layar (kenyamanan per browser; data tetap di server).
const NO_ENC = 'none';
let selected = (() => { try { return localStorage.getItem('dm.encounter') || ''; } catch { return ''; } })();
function select(id) {
  selected = String(id);
  try { localStorage.setItem('dm.encounter', selected); } catch { /* abaikan */ }
  if (last) render(last);
}

/** Sinkronkan daftar kartu dengan data terbaru: buat yang baru, update yang ada, hapus yang hilang. */
function syncCards(container, map, rows, make, update) {
  const seen = new Set();
  for (const row of rows) {
    seen.add(row.id);
    let card = map.get(row.id);
    if (card && card.key !== undefined && card.key !== row.class) { // ganti class: kartu dibuat ulang di tempat yang sama
      const fresh = make(row);
      card.root.replaceWith(fresh.root);
      map.set(row.id, fresh);
      continue;
    }
    if (card) update(card, row);
    else { const c = make(row); map.set(row.id, c); container.append(c.root); }
  }
  for (const [id, card] of map) if (!seen.has(id)) { card.root.remove(); map.delete(id); }
}

/** Tombol yang harus diklik dua kali dalam 3 detik. */
function twoClick(btn, label, confirmLabel, action) {
  let armed = null;
  btn.addEventListener('click', () => {
    if (armed) { clearTimeout(armed); armed = null; setLabel(btn, label); action(); return; }
    setLabel(btn, confirmLabel);
    armed = setTimeout(() => { armed = null; setLabel(btn, label); }, 3000);
  });
}
