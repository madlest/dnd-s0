// common.js — fungsi bersama halaman pemain & DM.
/* global io */

/** Buat elemen. Teks selalu lewat textContent (aman dari HTML berbahaya). */
/** Penanda "Upgradable" (tulisan saat disorot = CSS .ex-star::after): Unlockable Skill yang di note punya versi Ex. */
function exStar(skill) {
  const ex = skill && skill.ex;
  const tip = ex && ex.taken ? 'Sudah di-upgrade' : 'Upgradable';
  if (!ex) return el('span', { class: 'ex-star', role: 'img', 'aria-label': 'Upgradable', 'data-tip': 'Upgradable' }, icon('flare-fill'));
  return el('button', { type: 'button', class: `ex-star${ex.taken ? ' on' : ''}`, 'aria-label': `${tip}: lihat ${ex.name}`, 'data-tip': tip, 'aria-haspopup': 'dialog',
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); showExPop(e.currentTarget, skill); } }, icon('flare-fill'));
}
/** Kotak pratinjau versi upgrade (satu sekaligus): isi + "Lihat di wiki". Tutup: ✕, Esc, atau klik di luar. */
let exPop = null;
function closeExPop() {
  if (!exPop) return;
  exPop.node.remove();
  exPop.btn.removeAttribute('aria-expanded');
  document.removeEventListener('pointerdown', exPop.away, true);
  document.removeEventListener('keydown', exPop.esc, true);
  exPop = null;
}
function showExPop(btn, skill) {
  const again = exPop && exPop.id === skill.id;
  closeExPop();
  if (again) return;
  const ex = skill.ex;
  const node = el('div', { class: 'ex-pop', role: 'dialog', 'aria-label': `Versi upgrade: ${ex.name}` },
    el('div', { class: 'ex-pop-head' }, el('b', {}, ex.name), el('button', { type: 'button', class: 'ghost small', 'aria-label': 'Tutup', onclick: closeExPop }, icon('x'))),
    el('div', { class: 'ex-pop-meta small' }, el('span', { class: 'chip' }, `Upgrade dari ${skill.name}`), ex.level ? el('span', { class: 'chip' }, `Level ${ex.level}`) : '',
      el('span', { class: 'chip' }, ex.passive ? 'Pasif' : costLabel(ex))),
    el('p', {}, ex.desc || 'Belum ada keterangan.'),
    el('ul', { class: 'ex-need small' }, ex.taken ? el('li', { class: 'ok' }, ic('check', ex.levelOk ? 'Sudah diambil' : `Sudah diambil, aktif lagi di Level ${ex.level}`))
      : [el('li', { class: ex.taken === false ? 'ok' : '' }, ex.taken === false ? ic('check', `Punya ${skill.name}`) : ic('lock', `Harus punya ${skill.name} dulu`)),
        ex.level ? el('li', { class: ex.levelOk ? 'ok' : '' }, ic(ex.levelOk ? 'check' : 'lock', `Level ${ex.level}`)) : null]),
    skill.cls ? el('a', { class: 'btn small', href: wikiHref('skill', ex.name, skill.cls), target: '_blank', rel: 'noopener' }, ic('book', 'Lihat di wiki')) : '');
  btn.setAttribute('aria-expanded', 'true');
  document.body.append(node);
  const r = btn.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left - 12, document.documentElement.clientWidth - node.offsetWidth - 8));
  const below = r.bottom + 8 + node.offsetHeight <= window.innerHeight;
  node.style.left = `${left + window.scrollX}px`;
  node.style.top = `${(below ? r.bottom + 8 : Math.max(8, r.top - 8 - node.offsetHeight)) + window.scrollY}px`;
  const away = (e) => { if (!node.contains(e.target) && !(e.target.closest && e.target.closest('.ex-star'))) closeExPop(); };
  const esc = (e) => { if (e.key === 'Escape') closeExPop(); };
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', esc, true);
  exPop = { id: skill.id, btn, node, away, esc };
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

/** Label tombol/teks dengan ikon Tabler di depan (vendor/icons.js): ic('lock', 'Kunci lagi') → [<svg>, ' Kunci lagi']. */
const ic = (name, text) => (text == null || text === '' ? [icon(name)] : [icon(name, 'ic-l'), String(text)]);
/** Ganti isi node dengan label (teks, node, atau array dari ic()). */
const setLabel = (node, label) => node.replaceChildren(...[label].flat());

/** Gaya wiki dari server (sudah diperiksa & dibatasi ke .wiki-user-css): satu <style> per id. */
function applyUserCss(css, id = 'wikiUserCss') {
  let node = document.getElementById(id);
  if (!node) { node = document.createElement('style'); node.id = id; document.head.append(node); }
  node.textContent = css || '';
}

let toastTimer;
function toast(msg, kind = 'ok') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = kind;
  t.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = 'none'; }, 3500);
}

/** Sambung ke server realtime. onState dipanggil setiap ada data baru. */
/** Tinggi header → variabel CSS --header-h (kolom kanan DM menempel tepat di bawahnya). */
(function trackHeaderHeight() {
  const set = () => {
    const h = document.querySelector('header.top');
    if (h) document.documentElement.style.setProperty('--header-h', `${h.offsetHeight}px`);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', set); else set();
  window.addEventListener('resize', set);
  if (window.ResizeObserver) document.addEventListener('DOMContentLoaded', () => { const h = document.querySelector('header.top'); if (h) new ResizeObserver(set).observe(h); });
})();

function connect(onState, opts = {}) {
  const socket = io({ transports: ['websocket', 'polling'], query: opts.query || {} });
  const conn = document.getElementById('conn');
  // Lencana koneksi di samping judul: Terhubung / Menyambung ulang… / Terputus.
  const setConn = (on, text) => {
    conn.replaceChildren(el('span', { class: 'conn-dot' }), text || (on ? 'Terhubung' : 'Terputus'));
    conn.className = `conn ${on ? 'on' : 'off'}`;
    conn.title = on ? 'Data tersinkron realtime dengan server' : 'Koneksi ke server terputus; mencoba lagi otomatis';
  };
  setConn(false, 'Menghubungkan…');
  conn.className = 'conn wait';
  socket.io.on('reconnect_attempt', () => { setConn(false, 'Menyambung ulang…'); conn.className = 'conn wait'; });
  socket.on('connect', () => setConn(true));
  // Server memutus = sesi tidak berlaku lagi (kode diganti/kedaluwarsa). Sambung ulang sekali: kalau
  // memang tidak berlaku, connect_error "Belum login." membawa ke halaman login.
  socket.on('disconnect', (reason) => { setConn(false); if (reason === 'io server disconnect') socket.connect(); });
  socket.on('connect_error', (err) => {
    if (err.message === 'Belum login.' || err.message === 'Kode ini tidak bisa membuka tracker.') location.replace('/');
    else setConn(false);
  });
  socket.on('state', onState);

  /** Kirim aksi ke server, tampilkan hasilnya. */
  function send(event, payload) {
    return new Promise((resolve) => {
      socket.timeout(8000).emit(event, payload, (err, res) => {
        if (err) { toast('Server tidak merespons. Coba lagi.', 'error'); return resolve(false); }
        if (res && res.error) { toast(res.error, 'error'); return resolve(false); }
        if (res && res.message) toast(res.message);
        resolve(res || true); // objek balasan (mis. res.data) — tetap bernilai benar
      });
    });
  }
  return { socket, send };
}

/** Halaman milik tiap peran. Halaman yang salah peran WAJIB pindah ke sini (jangan menebak "kalau bukan A pasti B":
 *  dulu Admin yang membuka /dm dilempar bolak-balik antara /dm dan /pemain). */
const homeOf = (role) => (role === 'Admin' ? '/admin' : role === 'DM' ? '/dm' : role === 'Pemain' ? '/pemain' : '/');

/** Pindah login ke kode lain (mis. kode DM campaign baru) lalu buka halamannya. */
async function switchCode(code) {
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { toast(data.error || 'Gagal masuk.', 'error'); return; }
  location.replace(homeOf(data.role));
}

async function logout() {
  await fetch('/api/logout', { method: 'POST' });
  location.replace('/');
}

// Biaya cast di tampilan (hanya petunjuk; server tetap yang menentukan).
function costOf(skill, boost, times, hpMax) {
  if (skill.hpPct) return { mp: 0, tier: 0, hp: Math.max(skill.hpMin || 0, Math.ceil((hpMax * skill.hpPct) / 100)), keepAlive: true }; // % HP: tanpa Charge
  if (skill.tier != null) return { mp: 0, hp: skill.hp || 0, tier: boost ? boost.tier : skill.tier }; // Spell Charge
  let mp = skill.mp || 0;
  if (boost) mp += boost.mp * (boost.repeatable ? times : 1);
  return { mp, hp: skill.hp || 0 };
}

/** Nama slot untuk tampilan ("Extra Skill" = nama lama di database). */
const slotName = (slot) => (slot === 'Extra Skill' ? 'Unlockable Skill' : slot);

/** Biaya sebagai teks: "1 Charge T2 + 15 HP", "Gratis" (cantrip), atau "20 MP" (Class Lists format lama). */
function costLabel(c) {
  if (c.hpPct) return `${c.hpPct}% HP${c.hpMin ? ` (min. ${c.hpMin})` : ''}`;
  const main = c.tier != null ? (c.tier ? `1 Charge T${c.tier}` : '') : c.mp ? `${c.mp} MP` : '';
  return [main, c.hp && `${c.hp} HP`].filter(Boolean).join(' + ') || (c.tier != null ? 'Gratis' : '0 MP');
}

/**
 * Spell Charge di kartu (pengganti meter MP): satu baris per tier (titik terisi = sisa), − / +, Long Rest & Rest.
 * Rest biasa = pilih satu: +10 HP, +2 Charge T1, +1 Charge T2, atau +1 Charge T3.
 */
function createCharges(getChar, send, { dm = false, camp = () => null } = {}) {
  const price = () => ({ rest: camp()?.restCost ?? 0, long: camp()?.longRestCost ?? 0 }); // harga dalam Saturation
  const rows = [1, 2, 3].map((tier) => {
    const btn = (d) => el('button', { type: 'button', class: 'charge-btn', 'aria-label': `${d > 0 ? 'Tambah' : 'Kurangi'} Charge Tier ${tier}`,
      onclick: () => send('adjust', { charId: getChar().id, stat: `charge${tier}`, value: d, mode: 'delta' }) }, d > 0 ? '+' : '−');
    const pips = el('span', { class: 'charge-pips', 'aria-hidden': 'true' });
    const num = el('span', { class: 'charge-num' });
    const minus = btn(-1);
    const plus = btn(1);
    return { tier, pips, num, minus, plus, node: el('div', { class: 'charge-row' }, el('span', { class: 'charge-tier' }, `Tier ${tier}`), pips, num, minus, plus) };
  });
  // "Rest [ikon Saturation] 1"; harga 0 = tanpa harga.
  const showPrice = (btn, label, n) => {
    btn.replaceChildren(...(n ? [`${label} `, icon('meat'), ` ${n}`] : [label]));
    btn.setAttribute('aria-label', n ? `${label}, harga ${n} Saturation` : label);
  };
  const long = el('button', { type: 'button', class: 'ghost small' }, 'Long Rest');
  let armed = null;
  long.title = 'Semua Charge penuh (klik dua kali)';
  long.addEventListener('click', () => {
    if (!armed) { long.textContent = 'Yakin? Klik lagi'; armed = setTimeout(() => { armed = null; showPrice(long, 'Long Rest', price().long); }, 3000); return; }
    clearTimeout(armed); armed = null; showPrice(long, 'Long Rest', price().long);
    send('rest', { charId: getChar().id, kind: 'long' });
  });
  // Rest: pilih satu, HP atau Charge satu tier (angkanya = REST di actions.js).
  const pick = (what, label, title) => el('button', { type: 'button', class: 'small', title,
    onclick: async () => { if (await send('rest', { charId: getChar().id, kind: 'rest', ...what })) toggle(false); } }, label);
  const restHp = pick({ give: 'hp' }, '+10 HP', 'Pulihkan 10 HP');
  const restCharge = [[1, 2], [2, 1], [3, 1]].map(([tier, n]) => ({ tier, node: pick({ give: 'charge', tier }, `+${n} Charge T${tier}`, `Pulihkan ${n} Charge Tier ${tier}`) }));
  const pickBox = el('div', { class: 'rest-pick', role: 'group', 'aria-label': 'Rest: pilih satu', hidden: true }, el('span', { class: 'muted small' }, 'Pilih satu:'), restHp, restCharge.map((r) => r.node));
  const short = el('button', { type: 'button', class: 'ghost small', 'aria-expanded': 'false', title: 'Pilih pulihkan HP atau Charge satu tier', onclick: () => toggle(pickBox.hidden) }, 'Rest');
  const toggle = (on) => { pickBox.hidden = !on; short.setAttribute('aria-expanded', String(on)); };
  // Saturation: didapat dari item (Efek Pakai), dipakai untuk "membeli" istirahat; hanya DM yang mengubah langsung.
  const sat = createSideRow('Saturation', 'meat', 'Didapat dari item; dipakai untuk Rest & Long Rest', dm ? (value, mode) => send('adjust', { charId: getChar().id, stat: 'saturation', value, mode }) : null);
  const node = el('div', { class: 'stat charges' }, el('div', { class: 'label' }, el('span', { class: 'name', text: 'SPELL CHARGE' })),
    rows.map((r) => r.node), sat.node, el('div', { class: 'charge-rest' }, long, short, pickBox));
  return {
    node,
    set(ch) {
      rows.forEach((r) => {
        const v = ch[`charge${r.tier}`]; const max = ch[`charge${r.tier}_max`];
        r.pips.replaceChildren(...Array.from({ length: max }, (_, k) => el('i', { class: k < v ? 'on' : '' })));
        r.num.textContent = `${v}/${max}`;
        r.minus.disabled = v <= 0; r.plus.disabled = v >= max;
      });
      sat.set(ch.saturation);
      const p = price();
      const lack = (n) => ch.saturation < n;
      if (!armed) showPrice(long, 'Long Rest', p.long);
      showPrice(short, 'Rest', p.rest);
      long.disabled = lack(p.long);
      short.disabled = lack(p.rest);
      long.title = lack(p.long) ? `Butuh ${p.long} Saturation` : `Semua Charge penuh, harga ${p.long} Saturation (klik dua kali)`;
      short.title = lack(p.rest) ? `Butuh ${p.rest} Saturation` : `Pilih pulihkan HP atau Charge satu tier, harga ${p.rest} Saturation`;
      if (lack(p.rest)) toggle(false);
      restHp.disabled = ch.hp >= ch.hp_max;
      for (const r of restCharge) r.node.disabled = ch[`charge${r.tier}`] >= ch[`charge${r.tier}_max`];
    },
  };
}

const SLOT_ORDER = ['Passive', 'Cantrip 1', 'Cantrip 2', 'Spell Tier 1', 'Spell Tier 2', 'Spell Tier 3'];

/**
 * Meter HP/MP: angka, bar, kontrol "− [jumlah] +" (kosong = 1), tombol "Set" (jadikan angka itu), dan (opsional) slider.
 * onAdjust(value, mode) dipanggil dengan mode 'delta' atau 'set'.
 */
function createMeter(label, kind, onAdjust, opts = {}) {
  let cur = 0;
  let max = 0;
  let temp = 0;
  let dragging = false;
  const value = el('span', { class: 'value' });
  const fill = el('div');
  const tempFill = el('div', { class: 'temp-fill' }); // bagian Temp HP di bar (menyambung sesudah HP)
  const input = el('input', { type: 'number', inputmode: 'numeric', min: 0, placeholder: '1', class: 'amt', 'aria-label': `Jumlah ${label}` });
  const amount = () => {
    const n = Number.parseInt(input.value, 10);
    return Number.isInteger(n) && n > 0 ? n : 1;
  };
  const step = async (sign) => {
    if (await onAdjust(sign * amount(), 'delta')) input.value = '';
  };
  const doSet = async () => {
    if (input.value === '') { input.focus(); toast(`Isi angka ${label} dulu, lalu tekan Set.`, 'error'); return; }
    if (await onAdjust(input.value, 'set')) input.value = '';
  };

  // Slider: geser untuk melihat angka, lepas untuk menyimpan.
  let slider = null;
  if (opts.slider) {
    slider = el('input', { type: 'range', class: `slider ${kind}`, min: 0, step: 1, 'aria-label': `Geser ${label}` });
    slider.addEventListener('pointerdown', () => { dragging = true; });
    slider.addEventListener('input', () => {
      dragging = true;
      if (Number(slider.value) > max) slider.value = String(max); // ujung slider melebar karena Temp HP; HP tetap maks. HP max
      show(Number(slider.value), true);
    });
    slider.addEventListener('change', async () => {
      const v = Math.min(max, Number(slider.value));
      dragging = false;
      if (v !== cur) await onAdjust(v, 'set');
      render();
    });
  }

  function show(v, preview) {
    value.replaceChildren(
      preview && v !== cur ? el('span', { class: 'preview', text: `${cur} → ` }) : '',
      `${v}`, temp ? el('span', { class: 'temp-plus', title: 'Temp HP: habis duluan saat kena damage', text: ` +${temp}` }) : '', el('small', { text: ` / ${max}` }),
    );
    const pct = `${max ? Math.round((v / max) * 100) : 0}%`;
    const full = Math.max(max, (slider ? cur : v) + temp) || 1; // Temp HP membuat bar lebih penuh dari maksimum → skala ikut melebar
    fill.style.width = temp ? `${(v / full) * 100}%` : pct;
    tempFill.style.width = `${(temp / full) * 100}%`;
    if (slider) { // bagian terisi slider (warna HP/MP), lalu Temp HP (kuning), sisanya gelap
      slider.style.setProperty('--pct', temp ? `${(v / full) * 100}%` : pct);
      slider.style.setProperty('--pct2', temp ? `${((v + temp) / full) * 100}%` : pct);
    }
  }
  function render() {
    show(cur, false);
    if (slider && !dragging) { slider.max = String(Math.max(max, cur + temp)); slider.value = String(cur); }
  }

  const node = el('div', { class: 'stat' },
    el('div', { class: 'label' }, el('span', { class: 'name', text: label }), value),
    // Dengan slider (DM), slider sekaligus jadi bar — tidak perlu bar kedua.
    slider || el('div', { class: `bar ${kind}` }, fill, tempFill),
    el('div', { class: 'adjust amt-row' },
      el('button', { type: 'button', class: 'amt-btn', text: '−', title: `Kurangi ${label} sebanyak angka di kotak (kosong = 1)`, 'aria-label': `Kurangi ${label}`, onclick: () => step(-1) }),
      input,
      el('button', { type: 'button', class: 'amt-btn', text: '+', title: `Tambah ${label} sebanyak angka di kotak (kosong = 1)`, 'aria-label': `Tambah ${label}`, onclick: () => step(+1) }),
      el('button', { type: 'button', class: 'ghost small amt-set', text: 'Set', title: `Jadikan ${label} tepat angka di kotak`, 'aria-label': `Jadikan ${label} angka ini`, onclick: doSet }),
    ),
  );
  return {
    node,
    set(c, m, t = 0) { cur = c; max = m; temp = t; render(); },
  };
}

/**
 * Kontrol angka "− [jumlah] + Set" (sama dengan HP/MP). onAdjust(value, mode 'delta'|'set') → Promise<boolean>.
 * Kosong = 1 untuk − / +. Dipakai untuk stat & dompet.
 */
function amtControl(label, onAdjust) {
  const input = el('input', { type: 'number', inputmode: 'numeric', placeholder: '1', class: 'amt', 'aria-label': `Jumlah ${label}` });
  const amount = () => { const n = Number.parseInt(input.value, 10); return Number.isInteger(n) && n > 0 ? n : 1; };
  const step = async (sign) => { if (await onAdjust(sign * amount(), 'delta')) input.value = ''; };
  const doSet = async () => {
    if (input.value === '') { input.focus(); toast(`Isi angka ${label} dulu, lalu tekan Set.`, 'error'); return; }
    if (await onAdjust(input.value, 'set')) input.value = '';
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSet(); } });
  const node = el('div', { class: 'adjust amt-row' },
    el('button', { type: 'button', class: 'amt-btn', text: '−', 'aria-label': `Kurangi ${label}`, title: 'Kurangi sebanyak angka di kotak (kosong = 1)', onclick: () => step(-1) }),
    input,
    el('button', { type: 'button', class: 'amt-btn', text: '+', 'aria-label': `Tambah ${label}`, title: 'Tambah sebanyak angka di kotak (kosong = 1)', onclick: () => step(1) }),
    el('button', { type: 'button', class: 'ghost small amt-set', text: 'Set', title: `Jadikan ${label} tepat angka di kotak`, onclick: doSet }));
  return { node, input };
}

/** Baris kecil "ikon Nama N   − [jumlah] + Set" (Temp HP, Saturation). onAdjust kosong = hanya dibaca. */
function createSideRow(label, iconName, title, onAdjust) {
  const num = el('b', { class: 'side-n' });
  const node = el('div', { class: 'side-row', title }, el('span', { class: 'side-label' }, ic(iconName, label)), num, onAdjust ? amtControl(label, onAdjust).node : '');
  return { node, set(v) { num.textContent = String(v || 0); node.classList.toggle('zero', !v); } };
}

// Item box: jenis tumpukan item (sama dengan STACKS di src/defs.js; isi per slot dikirim server di item.stack, null = di luar item box).
const STACK_LABEL = { resource: 'Resource', consumable: 'Consumable', unstackable: 'Unstackable', unique: 'Unique', quest: 'Quest item', collectible: 'Collectible' };
const NO_DEF_STACK = 5; // item khusus (tidak ada di daftar item dunia) = consumable

/**
 * Modifier ala D&D dari skor (14 → +2). BELUM ditampilkan (keputusan 2026-11-29: angka saja dulu).
 * TODO(rules): tampilkan kalau aturan DnD S0 memakai modifier (salinan di char-sheet.js: modifierOf).
 */
const statModifier = (score) => Math.floor((Number(score) - 10) / 2);

/**
 * Teks panjang yang bisa diubah (deskripsi karakter / catatan DM): tampilan + tombol Ubah → kotak teks + Simpan/Batal.
 * Selama sedang diubah, teks baru dari server tidak menimpa ketikan.
 * @returns {{ node, set(text), editing(): boolean }}
 */
function createTextBlock(label, { placeholder = '', empty = 'Belum ada.', canEdit = true, onSave }) {
  let text = '';
  let edit = false;
  const node = el('div', { class: 'text-block' });
  function draw() {
    if (edit) {
      const ta = el('textarea', { rows: 4, maxlength: 2000, placeholder, 'aria-label': label }, text);
      const save = el('button', { type: 'button', class: 'primary small', onclick: async () => {
        if (await onSave(ta.value)) { edit = false; text = ta.value.trim(); draw(); }
      } }, 'Simpan');
      node.replaceChildren(ta, el('div', { class: 'text-block-actions' }, save,
        el('button', { type: 'button', class: 'ghost small', onclick: () => { edit = false; draw(); } }, 'Batal')));
      ta.focus();
      return;
    }
    node.replaceChildren(
      text ? el('p', { class: 'text-block-body' }, text) : el('p', { class: 'muted small text-block-body' }, empty),
      canEdit ? el('div', { class: 'text-block-actions' }, el('button', { type: 'button', class: 'ghost small', onclick: () => { edit = true; draw(); } }, text ? 'Ubah' : '+ Tulis')) : '');
  }
  draw();
  return { node, set(t) { const n = t || ''; if (n === text) return; text = n; if (!edit) draw(); }, editing: () => edit };
}

// Item inventori yang sedang terbuka, per karakter (bertahan walau kartu dibuat ulang).
const INV_OPEN = new Map();

/**
 * Kartu karakter: kepala, HP/MP, Inventory, daftar skill + Cast.
 * Dibuat sekali, lalu update(char, inventory) dipanggil tiap ada perubahan
 * supaya pilihan Boost / isian angka tidak hilang.
 *
 * opts.compact (dashboard DM): inventory & skill dilipat di dalam kartu.
 * opts.dm: tampilkan kontrol khusus DM (slider, atur jumlah item).
 */
/**
 * DM: ganti class (klik chip class di kartu). Pilih class → ringkasan perubahan dari server → "Ganti class".
 * ask(payload) → Promise<{ ok, data } | { error }>.
 */
function createClassBox(getChar, ruleset, send, ask) {
  const select = el('select', { 'aria-label': 'Class baru' });
  const keep = el('input', { type: 'checkbox' });
  const info = el('div', { class: 'class-summary small', 'aria-live': 'polite' });
  const apply = el('button', { type: 'submit', class: 'primary small', disabled: true }, 'Ganti class');
  let chipBtn = null;
  let seq = 0;
  const node = el('form', { class: 'class-row', hidden: true });
  const close = () => { node.hidden = true; chipBtn?.setAttribute('aria-expanded', 'false'); };
  async function preview() {
    const mine = ++seq;
    apply.disabled = true;
    if (!select.value) { info.replaceChildren(); return; }
    const res = await ask({ charId: getChar().id, cls: select.value, keepLearned: keep.checked });
    if (mine !== seq) return;
    if (!res.ok) { info.replaceChildren(el('div', {}, res.error || 'Gagal.')); return; }
    const d = res.data;
    const line = (label, text) => el('div', {}, el('strong', {}, `${label}: `), text);
    info.replaceChildren(...[
      line('HP', `${d.old.hp}/${d.old.hpMax} → ${d.hp}/${d.hpMax}`),
      d.charge ? null : line('MP', `${d.old.mp}/${d.old.mpMax} → ${d.mp}/${d.mpMax}`),
      line('Skill hilang', d.lost.join(', ') || 'tidak ada'),
      line('Skill didapat', d.gained.join(', ') || 'tidak ada'),
      d.statuses.length ? line('Status dilepas', d.statuses.join(', ')) : null,
      d.refund ? line('Skill point', `+${d.refund} (jadi ${d.points})`) : null,
      d.pendingRequest ? el('div', {}, 'Permintaan skill yang menunggu akan ditolak.') : null,
    ].filter(Boolean));
    apply.disabled = false;
  }
  select.addEventListener('change', preview);
  keep.addEventListener('change', preview);
  node.append(el('label', { class: 'class-pick' }, 'Class baru', select),
    el('label', { class: 'class-keep small' }, keep, 'Skill yang dipelajari tetap dimiliki'),
    info,
    el('div', { class: 'class-acts' }, apply, el('button', { type: 'button', class: 'ghost small', onclick: close }, 'Batal')));
  node.addEventListener('submit', async (e) => {
    e.preventDefault();
    apply.disabled = true;
    if (await send('charClass', { charId: getChar().id, cls: select.value, keepLearned: keep.checked })) close();
    else apply.disabled = false;
  });
  node.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return {
    node,
    chip(name) {
      chipBtn = el('button', { type: 'button', class: 'chip class-chip', title: 'Ganti class', 'aria-expanded': String(!node.hidden),
        onclick: () => {
          if (!node.hidden) { close(); return; }
          const names = Object.keys(ruleset.classes || {}).filter((n) => n !== getChar().class && !(ruleset.hiddenClasses || []).includes(n));
          select.replaceChildren(el('option', { value: '' }, 'Pilih class…'), ...names.map((n) => el('option', { value: n }, n)));
          keep.checked = false;
          info.replaceChildren();
          apply.disabled = true;
          node.hidden = false;
          chipBtn.setAttribute('aria-expanded', 'true');
          select.focus();
        } }, name, ' ', icon('pencil'));
      return chipBtn;
    },
  };
}

function createCharCard(initial, ruleset, send, opts = {}) {
  let ch = initial;
  const statCard = el('div', { class: 'card' });
  const root = opts.compact ? statCard : el('div', {}, statCard);

  // --- Kepala ---
  const title = el('h2');
  const chips = el('div', { class: 'chips' });
  // Stat (atribut/substat) di kanan atas kartu. DM: klik stat / dompet → baris − [jumlah] + Set di bawah kepala kartu.
  const attrBox = el('div', { class: 'attr-box' });
  const pickRow = el('div', { class: 'attr-edit', hidden: true });
  // DM: pensil di samping nama → ubah nama karakter & pemain. Isian diisi saat dibuka (tidak tertimpa pembaruan realtime).
  const renameRow = el('form', { class: 'rename-row', hidden: true });
  let renameBtn = null;
  if (opts.dm) {
    const fName = el('input', { maxlength: 60, required: true, autocomplete: 'off' });
    const fPlayer = el('input', { maxlength: 60, autocomplete: 'off' });
    const playerLabel = el('label', {}, 'Nama pemain', fPlayer);
    const close = () => { renameRow.hidden = true; renameBtn.setAttribute('aria-expanded', 'false'); };
    renameBtn = el('button', { type: 'button', class: 'ghost small rename-btn', title: 'Ubah nama', 'aria-label': 'Ubah nama', 'aria-expanded': 'false',
      onclick: () => {
        if (!renameRow.hidden) { close(); return; }
        fName.value = ch.char_name || '';
        fPlayer.value = ch.player_name || '';
        playerLabel.hidden = !!ch.dm_played;
        renameRow.hidden = false;
        renameBtn.setAttribute('aria-expanded', 'true');
        fName.focus();
      } }, icon('pencil'));
    renameRow.append(el('label', {}, 'Nama karakter', fName), playerLabel,
      el('button', { type: 'submit', class: 'primary small' }, 'Simpan'),
      el('button', { type: 'button', class: 'ghost small', onclick: close }, 'Batal'));
    renameRow.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (await send('charRename', { charId: ch.id, charName: fName.value, playerName: fPlayer.value })) close();
    });
    renameRow.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
  const classBox = opts.dm && opts.askClass ? createClassBox(() => ch, ruleset, send, opts.askClass) : null;
  statCard.append(el('div', { class: 'char-head' }, el('div', { class: 'char-id' }, renameBtn ? el('div', { class: 'char-name' }, title, renameBtn) : title, chips), attrBox), renameRow, classBox ? classBox.node : '', pickRow);
  let statsNow = opts.stats || [];
  let picked = null; // DM: 'wallet' atau id stat yang sedang diubah
  let pickedSig = '';
  const money = () => opts.currency || 'G';

  function renderAttrs() {
    const groups = [];
    for (const s of statsNow) {
      let g = groups.find((x) => x.name === s.group);
      if (!g) groups.push(g = { name: s.group, list: [] });
      g.list.push(s);
    }
    attrBox.hidden = !statsNow.length;
    attrBox.replaceChildren(...groups.map((g, i) => el('div', { class: 'attr-group' },
      i > 0 || g.name !== 'Atribut' ? el('div', { class: 'attr-group-name' }, g.name) : '',
      el('div', { class: 'attr-grid' }, g.list.map((s) => {
        const tip = [s.name, s.desc].filter(Boolean).join(' — ');
        const inner = [el('span', { class: 'attr-k' }, s.short || s.name), el('span', { class: 'attr-v' }, String(s.value))];
        return opts.dm
          ? el('button', { type: 'button', class: 'attr-tile', title: `${tip} (klik untuk mengubah)`, 'aria-pressed': String(picked === s.id),
            onclick: () => { picked = picked === s.id ? null : s.id; renderAttrs(); renderPick(); } }, inner)
          : el('div', { class: 'attr-tile', title: tip }, inner);
      })))));
  }

  /** Baris ubah angka untuk stat/dompet yang dipilih DM. */
  function renderPick() {
    if (!opts.dm) return;
    const s = picked === 'wallet' ? null : statsNow.find((x) => x.id === picked);
    if (picked !== 'wallet' && !s) picked = null;
    pickRow.hidden = picked == null;
    if (picked == null) { pickedSig = ''; return; }
    const label = s ? s.short || s.name : 'Dompet';
    const cur = s ? `${s.name}: ${s.value}${s.min != null || s.max != null ? ` (${s.min ?? '…'}–${s.max ?? '…'})` : ''}` : `Dompet: ${ch.wallet} ${money()}${ch.wallet < 0 ? ' (utang)' : ''}`;
    const sig = String(picked);
    if (pickedSig === sig) { pickRow.querySelector('.attr-edit-cur').textContent = cur; return; }
    pickedSig = sig;
    const ctl = amtControl(label, (value, mode) => (s
      ? send('statSet', { charId: ch.id, statId: s.id, value, mode })
      : send('walletAdjust', { charId: ch.id, value, mode })));
    pickRow.replaceChildren(el('span', { class: 'attr-edit-cur' }, cur), ctl.node,
      el('button', { type: 'button', class: 'ghost small', 'aria-label': 'Tutup', title: 'Tutup', onclick: () => { picked = null; renderAttrs(); renderPick(); } }, icon('x')));
    ctl.input.focus({ preventScroll: true });
  }

  // --- Mekanik class (mis. Tenet Paladin, Crest Magician): penghitung khusus ---
  // Status dengan kolom "Class" hanya untuk class itu (server juga menolak class lain).
  const allowedFor = (d) => !(d.classes || []).length || d.classes.includes(ch.class);
  const mechDefs = (ruleset.statuses || []).filter((d) => (d.classes || []).includes(ch.class));
  const mechNames = new Set(mechDefs.map((d) => d.name));
  let currentStatuses = [];
  const statusRowOf = (name) => currentStatuses.find((r) => r.status === name);
  const mechBox = el('div', { class: 'mech-box' });
  if (mechDefs.length) statCard.append(mechBox);

  function renderMech() {
    mechBox.replaceChildren(...mechDefs.map((d) => {
      const row = statusRowOf(d.name);
      const n = row ? row.stack : 0;
      const max = d.maxStack || 1;
      const pips = max <= 10
        ? el('span', { class: 'pips', 'aria-label': `${n} dari ${max}` }, ...Array.from({ length: max }, (_, i) => el('span', { class: i < n ? 'pip on' : 'pip' })))
        : null;
      return el('div', { class: 'mech', title: d.desc || '' },
        el('span', { class: 'mech-name', text: d.name }),
        pips,
        el('span', { class: 'mech-n', text: max <= 10 ? `${n}/${max}` : String(n) }),
        el('button', { type: 'button', class: 'small', text: '−', 'aria-label': `Kurangi ${d.name}`, disabled: !row,
          onclick: () => row && send('statusUpdate', { statusId: row.id, stackDelta: -1 }) }),
        el('button', { type: 'button', class: 'small', text: '+', 'aria-label': `Tambah ${d.name}`, disabled: n >= max,
          onclick: () => send('statusAdd', { target: 'char', id: ch.id, status: d.name }) }),
        el('button', { type: 'button', class: 'ghost small', text: 'Habiskan', 'aria-label': `Habiskan semua ${d.name}`, disabled: !row,
          onclick: () => row && send('statusRemove', { statusId: row.id }) }),
      );
    }));
  }

  // --- Status aktif ---
  const statusBox = createStatusBox('char', () => ch.id, (ruleset.statuses || []).filter(allowedFor), send, { foldForm: opts.compact });
  statCard.append(statusBox.node);

  // --- HP / MP ---
  const meters = {};
  // Temp HP: bertumpuk, habis duluan saat kena damage, hilang saat encounter selesai. Pemain & DM bisa mengubah.
  const tempRow = createSideRow('Temp HP', 'shield', 'Habis duluan saat HP dikurangi; hilang saat encounter selesai', (value, mode) => send('adjust', { charId: ch.id, stat: 'temp', value, mode }));
  for (const stat of ['hp', 'mp']) {
    meters[stat] = createMeter(stat.toUpperCase(), stat,
      (value, mode) => send('adjust', { charId: ch.id, stat, value, mode }), { slider: opts.dm });
    statCard.append(meters[stat].node);
    if (stat === 'hp') { tempRow.node.classList.add('under-hp'); statCard.append(tempRow.node); }
  }
  const charges = createCharges(() => ch, send, { dm: opts.dm, camp: () => opts.campaign }); // tampil menggantikan MP kalau Class Lists memakai Spell Charge
  statCard.append(charges.node);

  // --- Deskripsi (pemain & DM; terlihat teman di tab Party) + catatan DM (DM saja) ---
  const descBlock = createTextBlock('Deskripsi', {
    placeholder: 'Penampilan, latar belakang, sifat… (terlihat teman se-party)', empty: 'Belum ada deskripsi.',
    onSave: (text) => send('charText', { charId: ch.id, field: 'descr', text }),
  });
  const notesBlock = opts.dm ? createTextBlock('Catatan DM', {
    placeholder: 'Rahasia, rencana plot… (tidak pernah terlihat pemain)', empty: 'Belum ada catatan.',
    onSave: (text) => send('charText', { charId: ch.id, field: 'dmNotes', text }),
  }) : null;
  const descPeek = el('span', { class: 'muted small desc-peek' });
  // DM: halaman karakter di wiki dunia (profil + skill; terlihat semua campaign di dunia ini).
  const wikiRow = el('div', { class: 'wiki-row small', hidden: true });
  let wikiSig = '';
  function renderWikiRow() {
    const on = !!(opts.dm && opts.wiki);
    wikiRow.hidden = !on;
    const sig = JSON.stringify([on, ch.wiki_hidden]);
    if (!on || sig === wikiSig) return;
    wikiSig = sig;
    wikiRow.replaceChildren(...(ch.wiki_hidden
      ? [el('span', { class: 'muted grow' }, ic('book', 'Disembunyikan dari wiki')),
        el('button', { type: 'button', class: 'ghost small', onclick: () => send('charWikiHidden', { charId: ch.id, hidden: false }) }, 'Tampilkan di wiki')]
      : [el('a', { class: 'button small ghost', href: `/wiki#karakter-${encodeURIComponent(ch.id)}`, target: '_blank', rel: 'noopener', title: 'Profil + skill; terlihat semua campaign di dunia ini' }, ic('book', 'Lihat di wiki')),
        el('span', { class: 'grow' }),
        el('button', { type: 'button', class: 'ghost small', onclick: () => send('charWikiHidden', { charId: ch.id, hidden: true }) }, 'Sembunyikan dari wiki')]));
  }
  statCard.append(el('details', { class: 'fold desc-fold' },
    el('summary', {}, opts.dm ? 'Deskripsi & catatan DM' : 'Deskripsi', descPeek),
    wikiRow,
    descBlock.node,
    notesBlock ? el('div', { class: 'dm-notes' }, el('div', { class: 'small-title muted small' }, ic('lock', 'Catatan DM (hanya DM)')), notesBlock.node) : ''));

  // --- Inventory ---
  let invSection = null;
  const itemDefs = new Map((ruleset.items || []).map((i) => [i.name, i]));
  const defByLower = new Map((ruleset.items || []).map((i) => [i.name.toLowerCase(), i]));
  const stackOf = (name) => { const d = defByLower.get(name.toLowerCase()); return d ? d.stack : NO_DEF_STACK; };
  const slotsOf = (r) => { const s = stackOf(r.item); return s ? Math.ceil(r.qty / s) : 0; }; // sama dengan src/inv-slots.js
  // Halaman pemain: daftar dibatasi tingginya & bisa digulir (inventori panjang tidak mendorong kolom). Kartu DM tetap ringkas.
  const invList = el('div', { class: `inv${opts.compact ? '' : ' inv-scroll'}` });
  const invCount = el('span');
  const setAll = (open) => invList.querySelectorAll('details.inv-item').forEach((d) => { d.open = open; });
  // Cari item: nama, kategori, deskripsi (tetap berlaku saat daftar digambar ulang).
  const invSearch = el('input', { type: 'search', class: 'inv-search', placeholder: 'Cari item…', 'aria-label': 'Cari item di inventory', autocomplete: 'off' });
  const invNone = el('p', { class: 'muted small inv-none', hidden: true }, 'Tidak ada item yang cocok.');
  function filterInv() {
    const words = invSearch.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const d of invList.querySelectorAll('details.inv-item')) {
      const ok = words.every((w) => (d.dataset.search || '').includes(w));
      d.hidden = !ok;
      if (ok) shown += 1;
    }
    for (const g of invList.querySelectorAll('.inv-group')) g.hidden = ![...g.querySelectorAll('details.inv-item')].some((d) => !d.hidden);
    invNone.hidden = !words.length || shown > 0;
  }
  invSearch.addEventListener('input', filterInv);
  const invTools = el('div', { class: 'inv-tools', hidden: true }, invSearch,
    el('button', { type: 'button', class: 'ghost small', onclick: () => setAll(true) }, 'Buka semua'),
    el('button', { type: 'button', class: 'ghost small', onclick: () => setAll(false) }, 'Tutup semua'));
  const slotBox = el('div', { class: 'slot-box', hidden: true });
  const invBox = el('div', {}, slotBox, invTools, invNone, invList);
  if (opts.dm) invBox.append(addItemForm());
  if (opts.compact) {
    statCard.append(el('details', { class: 'fold' }, el('summary', {}, 'Inventory ', invCount), invBox));
  } else {
    // Ditaruh SETELAH skill (skill lebih sering dipakai saat main); opts.inventoryHost = kolom lain (halaman pemain).
    invSection = [el('div', { class: 'section-title' }, 'Inventory ', invCount), el('div', { class: 'card' }, invBox)];
  }

  function addItemForm() {
    const name = el('input', { placeholder: 'Nama item', 'aria-label': 'Nama item', class: 'grow' });
    const nameBox = el('span', { class: 'grow st-name' }, name);
    attachPicker(name, () => [...itemDefs.values()].map((d) => ({ name: d.name, desc: d.effect || d.desc || '' })), { wrapClass: 'grow', onChoose: () => qty.focus() });
    const qty = el('input', { type: 'number', min: 1, value: 1, inputmode: 'numeric', 'aria-label': 'Jumlah', class: 'qty' });
    const submit = async (e) => {
      e.preventDefault();
      const item = name.value.trim();
      const n = Number.parseInt(qty.value, 10);
      if (!item || !(n > 0)) return;
      const have = (currentInv.find((r) => r.item === item) || { qty: 0 }).qty;
      if (await send('setItemQty', { charId: ch.id, item, qty: have + n })) { name.value = ''; qty.value = 1; }
    };
    return el('form', { class: 'inv-add', onsubmit: submit },
      nameBox, qty, el('button', { type: 'submit', text: 'Tambah' }));
  }

  let currentInv = [];
  let unlocks = opts.unlocks || []; // DM: lore yang sudah dibuka [{ itemId, charId|null }]
  // Item yang sedang terbuka (dilipat/dibuka) tetap terbuka walau kartu digambar ulang.
  const openSet = INV_OPEN.get(ch.id) || new Set();
  INV_OPEN.set(ch.id, openSet);

  /** Tombol yang harus diklik dua kali (tanpa dialog browser). */
  function twice(label, confirmLabel, cls, action) {
    const b = el('button', { type: 'button', class: cls }, label);
    let armed = null;
    b.addEventListener('click', (e) => {
      e.preventDefault(); // tombol di dalam <summary>: jangan ikut membuka/menutup (JANGAN stopPropagation, lihat CLAUDE.md)
      if (armed) { clearTimeout(armed); armed = null; setLabel(b, label); action(); return; }
      setLabel(b, confirmLabel);
      armed = setTimeout(() => { armed = null; setLabel(b, label); }, 3000);
    });
    return b;
  }

  /**
   * Lore: kutipan kecil miring bertanda petik, DILIPAT di balik "▸ “…”" (tanpa kata "Lore" — keputusan pemilik repo).
   * Lore baru (tanda "Baru") langsung terbuka. Masih terkunci → "???" tanpa lipatan. Buka/tutup diingat seperti item.
   */
  function loreBlock(r, def, fresh) {
    if (!def || (!def.lore && !def.loreLocked)) return '';
    if (def.loreLocked) return el('p', { class: 'inv-quote locked', title: 'Belum terungkap' }, '“???”');
    const key = `lore\u0000${r.item}`;
    const d = el('details', { class: 'inv-lore', open: openSet.has(key) || fresh || null },
      el('summary', { title: 'Buka / tutup' }, '“…”'),
      el('p', { class: 'inv-quote' }, `“${def.lore}”`,
        opts.dm && def.loreVisibility !== 'semua' ? el('span', { class: `chip vis-${def.loreVisibility}` }, def.loreVisibility === 'dm' ? 'DM saja' : ic('lock', 'terkunci')) : ''));
    if (fresh) openSet.add(key);
    d.addEventListener('toggle', () => { if (d.open) openSet.add(key); else openSet.delete(key); });
    return d;
  }

  /** Kontrol DM: buka/kunci lore terkunci untuk karakter ini, evolusi item. */
  function dmControls(r, def) {
    if (!opts.dm || !def) return '';
    const out = [];
    if (def.lore && def.loreVisibility === 'terkunci') {
      const mine = unlocks.some((u) => u.itemId === def.id && u.charId === ch.id);
      const all = unlocks.some((u) => u.itemId === def.id && u.charId == null);
      if (all) out.push(el('span', { class: 'muted small' }, 'Lore terbuka untuk semua'));
      else if (mine) out.push(el('button', { type: 'button', class: 'ghost small', onclick: () => send('loreUnlock', { itemId: def.id, charId: ch.id, unlock: false }) }, ic('lock', 'Kunci lagi')));
      else out.push(twice(ic('lock-open', 'Buka lore'), 'Yakin? Klik lagi', 'small', () => send('loreUnlock', { itemId: def.id, charId: ch.id })));
    }
    if (def.evolvesTo) {
      out.push(twice(ic('sparkles', `Evolusi → ${def.evolvesTo}`), 'Yakin? Klik lagi', 'small evolve', () => send('itemEvolve', { charId: ch.id, item: r.item })));
      if (def.evolveNote) out.push(el('span', { class: 'muted small' }, `Syarat: ${def.evolveNote}`));
    }
    return out.length ? el('div', { class: 'inv-dm' }, out) : '';
  }

  /** Deretan slot item box: kotak terisi = terpakai. DM bisa mengubah slot tambahan karakter (backpack / pouch). */
  function renderSlots(used, cap) {
    slotBox.hidden = cap == null;
    if (cap == null) return;
    const extra = ch.inv_extra || 0;
    const btn = (d) => el('button', { type: 'button', class: 'lv-btn', 'aria-label': `${d > 0 ? 'Tambah' : 'Kurangi'} slot tambahan`, disabled: (d < 0 && !extra) || null,
      onclick: () => send('adjust', { charId: ch.id, stat: 'invExtra', value: d, mode: 'delta' }) }, d > 0 ? '+' : '−');
    slotBox.classList.toggle('over', used > cap);
    slotBox.replaceChildren(
      el('span', { class: 'slot-strip', 'aria-hidden': 'true' }, cap <= 40 ? Array.from({ length: cap }, (_, i) => el('i', { class: `${i < used ? 'on' : ''}${i >= cap - extra ? ' extra' : ''}` })) : ''),
      used >= cap || cap > 40 ? el('span', { class: 'small slot-n' }, used > cap ? `Kelebihan ${used - cap} slot` : used === cap ? 'Penuh' : `${cap - used} slot kosong`) : '',
      opts.dm ? el('span', { class: 'chip lv-chip', title: 'Slot tambahan karakter ini (mis. dari backpack / pouch)' }, btn(-1), `+${extra} slot`, btn(1)) : '');
  }

  function renderInv(inv) {
    currentInv = inv;
    const total = inv.reduce((a, r) => a + r.qty, 0);
    const base = opts.campaign ? opts.campaign.invSlots : 0;
    const cap = base ? base + (ch.inv_extra || 0) : null; // null = campaign tanpa batas slot
    const used = inv.reduce((a, r) => a + slotsOf(r), 0);
    invCount.textContent = cap != null ? `(${used}/${cap} slot)` : inv.length && inv.length !== total ? `(${inv.length} jenis · ${total})` : `(${total})`;
    renderSlots(used, cap);
    const rowOf = (r) => {
      const def = itemDefs.get(r.item) || defByLower.get(r.item.toLowerCase());
      const usable = !(def && def.notUsable);
      const useBtn = usable ? el('button', {
        type: 'button', class: 'use small', title: def && def.useEffect ? `Efek: ${def.useEffect}` : 'Pakai item ini',
        onclick: async (e) => {
          e.preventDefault(); // di dalam <summary>: jangan ikut membuka/menutup item
          if (await send('useItem', { charId: ch.id, item: r.item })) toast(`${r.item} dipakai.`);
        },
      }, def && def.useEffect && !opts.compact ? `Pakai · ${def.useEffect.replace(/; /g, ', ')}` : 'Pakai') : '';
      const qtyBtns = opts.dm ? [
        el('button', { type: 'button', class: 'small', text: '−', 'aria-label': `Kurangi ${r.item}`, onclick: (e) => { e.preventDefault(); send('setItemQty', { charId: ch.id, item: r.item, qty: r.qty - 1 }); } }),
        el('button', { type: 'button', class: 'small', text: '+', 'aria-label': `Tambah ${r.item}`, onclick: (e) => { e.preventDefault(); send('setItemQty', { charId: ch.id, item: r.item, qty: r.qty + 1 }); } }),
      ] : [];
      const newLore = def && def.loreUnlockedAt && (() => { try { return localStorage.getItem(`lore:${ch.id}:${def.id}`) !== def.loreUnlockedAt; } catch { return false; } })();
      const d = el('details', { class: 'inv-item', open: openSet.has(r.item) || null },
        el('summary', { class: 'inv-row' },
          el('span', { class: 'inv-main' },
            el('span', { class: 'inv-name', text: r.item }), el('span', { class: 'inv-qty', text: ` ×${r.qty}` }),
            newLore ? el('span', { class: 'chip new-chip', title: 'Ada lore baru' }, 'Baru') : '',
            def && def.category ? el('span', { class: 'chip inv-cat' }, def.category) : '',
            !def ? el('span', { class: 'chip inv-cat' }, 'Item khusus') : ''),
          el('span', { class: 'inv-act' }, qtyBtns, useBtn)),
        el('div', { class: 'inv-body' },
          def && def.effect ? el('p', { class: 'inv-desc' }, def.effect) : el('p', { class: 'muted small' }, def ? 'Tanpa deskripsi.' : 'Item khusus (tidak ada di daftar item dunia).'),
          opts.compact && def && def.useEffect ? el('p', { class: 'small' }, 'Efek pakai: ', el('code', { class: 'use-eff' }, def.useEffect)) : '', // kartu DM: tombolnya ringkas
          el('p', { class: 'muted small' }, stackOf(r.item)
            ? `${STACK_LABEL[def ? def.stackKind : 'consumable']} · ${stackOf(r.item) > 1 ? `maks. ${stackOf(r.item)} per slot` : '1 per slot'} · memakai ${slotsOf(r)} slot`
            : `${STACK_LABEL[def.stackKind]} · disimpan terpisah, tidak memakai slot`),
          loreBlock(r, def, newLore),
          def ? el('p', { class: 'wiki-ref-row' }, wikiRef('item', r.item)) : '',
          dmControls(r, def)));
      d.dataset.search = [r.item, def && def.category, def && def.effect].filter(Boolean).join(' ').toLowerCase();
      d.addEventListener('toggle', () => {
        if (d.open) openSet.add(r.item); else openSet.delete(r.item);
        // Lore baru dianggap sudah dibaca saat item dibuka → tanda "Baru" hilang.
        if (d.open && newLore) { try { localStorage.setItem(`lore:${ch.id}:${def.id}`, def.loreUnlockedAt); } catch { /* abaikan */ } d.querySelector('.new-chip')?.remove(); }
      });
      return d;
    };
    // Item box dulu; quest item & collectible disimpan terpisah (tidak memakai slot).
    const kindOf = (r) => defByLower.get(r.item.toLowerCase())?.stackKind;
    const outside = ['quest', 'collectible'].map((k) => [k, inv.filter((r) => kindOf(r) === k)]).filter(([, list]) => list.length);
    invList.replaceChildren(...inv.filter((r) => stackOf(r.item)).map(rowOf),
      ...outside.map(([k, list]) => el('div', { class: 'inv-group' }, el('div', { class: 'section-title small-title', title: 'Disimpan terpisah, tidak memakai slot' }, STACK_LABEL[k]), list.map(rowOf))));
    invTools.hidden = inv.length < 3;
    if (invTools.hidden) invSearch.value = '';
    filterInv();
    if (!inv.length) invList.append(el('p', { class: 'muted small', style: 'margin:0', text: 'Inventory kosong.' }));
  }

  // --- Skill ---
  // Skill MILIK karakter (dihitung server): pemain = ruleset (state.rules), DM = opts.skillView (state.charSkills[id]).
  // Daftar digambar ulang hanya kalau isinya berubah (pilihan Boost tetap kalau tidak ada yang berubah).
  let skillRows = [];
  let view = opts.skillView || ruleset;
  let skillSig = '';
  // Tampilan saja (per browser): sembunyikan skill pasif / terkunci. Urutan disimpan di server (skillOrder).
  const hideKey = `skillHide:${ch.id}`;
  let hide = { passive: false, locked: false };
  try { hide = { ...hide, ...JSON.parse(localStorage.getItem(hideKey) || '{}') }; } catch { /* abaikan */ }
  let ordering = false;
  const skillTools = el('div', { class: 'skill-tools' });
  const list = el('div', { class: 'skills' });
  const skillSummary = el('summary');
  const grantBox = opts.dm ? el('div', { class: 'skill-grant' }) : null;
  const skillWrap = el('div', {}, skillTools, list, grantBox || '');
  if (opts.compact) {
    statCard.append(el('details', { class: 'fold' }, skillSummary, skillWrap));
  } else {
    root.append(el('div', { class: 'section-title', text: 'Skill' }), skillWrap);
    if (invSection) (opts.inventoryHost || root).append(...invSection);
  }

  // --- Extra Skill class ini (hanya ada di data DM): DM memberikannya kalau level cukup ---
  const extraFold = el('details', { class: 'fold', hidden: true });
  if (opts.dm) statCard.append(extraFold);

  function renderSkills(force) {
    const sig = JSON.stringify([view.skills, view.boosts, view.feats, ch.level, ch.class, hide, ordering]);
    if (sig === skillSig && !force) return;
    skillSig = sig;
    skillRows = [];
    const mine = opts.skillView || ruleset.skills.every((s) => 'origin' in s) ? view.skills : view.skills.filter((s) => s.cls === ch.class);
    const hidden = (s) => !ordering && ((hide.passive && s.slot === 'Passive' && !(s.ex && s.ex.active && !s.ex.passive)) || (hide.locked && s.locked));
    const shown = mine.filter((s) => !hidden(s));
    list.replaceChildren(...shown.map((s) => skillRow(s, mine)));
    if (!mine.length) list.append(el('p', { class: 'muted small', text: 'Belum ada skill.' }));
    const nLocked = mine.filter((s) => s.locked).length;
    skillSummary.textContent = `Skill (${mine.length}${nLocked ? ` · ${nLocked} terkunci` : ''})`;
    renderSkillTools(mine, mine.length - shown.length);
    skillRows.forEach((r) => r()); // biaya & tombol Cast untuk baris baru
    if (opts.dm) renderGrant(mine);
  }

  /** Bilah kecil di atas daftar skill: atur urutan, sembunyikan pasif / terkunci. */
  function renderSkillTools(mine, nHidden) {
    const toggle = (label, key) => el('button', { type: 'button', class: 'ghost small', 'aria-pressed': String(hide[key]), disabled: ordering || null,
      onclick: () => { hide = { ...hide, [key]: !hide[key] }; try { localStorage.setItem(hideKey, JSON.stringify(hide)); } catch { /* abaikan */ } renderSkills(true); } }, label);
    const hasPassive = mine.some((s) => s.slot === 'Passive');
    const hasLocked = mine.some((s) => s.locked);
    skillTools.hidden = mine.length < 2;
    skillTools.replaceChildren(
      el('button', { type: 'button', class: 'ghost small', 'aria-pressed': String(ordering), title: 'Ubah urutan skill di kartu',
        onclick: () => { ordering = !ordering; renderSkills(true); } }, ordering ? ic('check', 'Selesai') : ic('arrows-sort', 'Atur urutan')),
      ordering ? el('button', { type: 'button', class: 'ghost small', onclick: () => send('skillOrder', { charId: ch.id, ids: [] }) }, ic('rotate-2', 'Urutan bawaan')) : '',
      hasPassive || hasLocked ? el('span', { class: 'muted small' }, 'Sembunyikan:') : '',
      hasPassive ? toggle('Pasif', 'passive') : '',
      hasLocked ? toggle('Terkunci', 'locked') : '',
      nHidden ? el('span', { class: 'muted small' }, `${nHidden} disembunyikan`) : '');
  }

  /** Pindahkan skill satu langkah (−1 naik, +1 turun) lalu simpan urutan semua skill. */
  function moveSkill(mine, id, d) {
    const ids = mine.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    send('skillOrder', { charId: ch.id, ids });
  }

  function renderGrant(mine) {
    const owned = new Set(mine.map((s) => s.id));
    // Skill lain di dunia ini (class lain, umum, yang "bisa dipelajari") — dikelompokkan per class.
    const cands = (ruleset.skills || []).filter((s) => !owned.has(s.id));
    const groups = new Map();
    for (const s of cands) { const g = s.cls || 'Umum'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }
    const sel = el('select', { 'aria-label': 'Skill yang diberikan', class: 'grow' }, el('option', { value: '' }, 'Pilih skill…'),
      ...[...groups].map(([g, arr]) => el('optgroup', { label: g }, arr.map((s) => el('option', { value: s.id }, `${s.name} · ${slotName(s.slot) || '—'}`)))));
    grantBox.replaceChildren(el('div', { class: 'row' }, sel,
      el('button', { type: 'button', class: 'small', onclick: () => sel.value && send('skillGrant', { charId: ch.id, skillId: Number(sel.value) }) }, '+ Beri skill')));
    grantBox.hidden = !cands.length;
    const extras = (ruleset.extraSkills || []).filter((x) => x.cls === ch.class);
    extraFold.hidden = !extras.length;
    extraFold.replaceChildren(
      el('summary', { text: `Unlockable Skill (${extras.length})` }),
      el('div', { class: 'skills' }, extras.map((x) => {
        const has = owned.has(x.id);
        const own = mine.find((s) => s.id === x.id); // milik karakter: membawa status versi upgrade
        const short = x.level != null && ch.level < x.level;
        return el('div', { class: 'skill extra' },
          el('div', { class: 'head' },
            el('span', { class: 'title' }, el('span', { class: 'name' }, x.name, x.ex ? [' ', exStar(own || x)] : ''), x.level != null ? el('span', { class: 'tag', text: `Lv ${x.level}` }) : ''),
            el('span', { class: 'cost', text: x.passive ? 'Pasif' : costLabel(x) }),
            has ? el('span', { class: 'tag owned', text: 'Dimiliki' })
              : el('button', { type: 'button', class: 'small', disabled: short || null, title: short ? `Butuh Level ${x.level}` : 'Berikan ke karakter ini',
                onclick: () => send('skillGrant', { charId: ch.id, skillId: x.id }) }, 'Beri')),
          el('p', { text: x.desc }),
          x.ex ? exRow(x, own) : null);
      })));
  }

  /** DM: ambil / lepas versi upgrade. own = skill dasar milik karakter (undefined = belum punya → tidak bisa). */
  function exRow(x, own) {
    const st = own && own.ex;
    const why = !st ? `Butuh ${x.name} dulu` : own.locked ? `${x.name} masih terkunci` : !st.levelOk ? `Butuh Level ${x.ex.level}` : '';
    return el('div', { class: 'ex-row' }, el('span', { class: 'grow' }, el('b', {}, x.ex.name), x.ex.level ? el('span', { class: 'tag', text: `Lv ${x.ex.level}` }) : '',
      why && !(st && st.taken) ? el('span', { class: 'muted small' }, ic('lock', why)) : ''),
    st && st.taken ? [el('span', { class: 'tag owned', text: 'Diambil' }), el('button', { type: 'button', class: 'ghost small', onclick: () => send('skillUpgrade', { charId: ch.id, skillId: x.id, ex: false }) }, 'Lepas')]
      : el('button', { type: 'button', class: 'small', disabled: !!why || null, title: why || `Upgrade ke ${x.ex.name}`, onclick: () => send('skillUpgrade', { charId: ch.id, skillId: x.id, ex: true }) }, 'Upgrade'));
  }

  function skillRow(skill, mine = []) {
    // Versi upgrade yang sudah diambil = pilihan Cast seperti Uptier (id 'ex'); skill dasar Pasif: hanya versi upgrade yang di-cast.
    const ex = skill.ex && skill.ex.active && !skill.ex.passive ? skill.ex : null;
    const boosts = [...view.boosts.filter((b) => b.skill === skill.id), ...(ex ? [{ id: 'ex', tier: ex.tier, effect: `${ex.name}: ${ex.desc}` }] : [])];
    const feats = view.feats.filter((f) => f.skill === skill.id); // view = milik karakter (dengan pilihan Key), juga di kartu DM
    const isPassive = skill.slot === 'Passive' && !ex;
    const onlyEx = skill.slot === 'Passive' && !!ex;
    const pick = { boostId: onlyEx ? 'ex' : '', times: 1 };
    const costEl = el('span', { class: 'cost' });
    const btn = el('button', {
      class: 'primary', type: 'button', text: 'Cast',
      onclick: async () => {
        btn.disabled = true;
        const ok = await send('cast', { charId: ch.id, skillId: skill.id, boostId: pick.boostId || null, times: pick.times });
        const used = pick.boostId === 'ex' ? { ...skill, name: ex.name } : skill;
        if (ok) toast(`${used.name} di-cast.`);
        if (ok && mechQuick) row.open = true; // tampilkan tombol mekanik (mis. +1 Crest kalau kena)
        if (ok && opts.onCast) opts.onCast(used); // halaman pemain: buka formulir laporan aksi
        refresh();
      },
    });

    const name = `boost-${ch.id}-${skill.id}`;
    const boostBox = boosts.length ? el('div', { class: 'boosts' },
      onlyEx ? null : el('label', { class: 'boost' },
        el('input', { type: 'radio', name, checked: true, onchange: () => { pick.boostId = ''; refresh(); } }),
        el('span', { class: 'muted', text: ex && boosts.length === 1 ? `${skill.name} biasa` : skill.tier != null ? 'Tanpa Uptier' : 'Tanpa Boost' })),
      boosts.map((b) => {
        const times = b.repeatable ? el('input', {
          type: 'number', min: 1, max: 20, value: 1, inputmode: 'numeric', 'aria-label': 'Jumlah',
          oninput: (e) => { pick.times = Math.max(1, Number.parseInt(e.target.value, 10) || 1); refresh(); },
        }) : null;
        return el('label', { class: 'boost' },
          el('input', { type: 'radio', name, checked: pick.boostId === b.id || null, onchange: () => { pick.boostId = b.id; refresh(); } }),
          el('span', { class: 'bcost', text: b.id === 'ex' && !b.tier ? costLabel(ex) : skill.tier != null ? `Tier ${b.tier}` : `+${b.mp}${b.repeatable ? '/x' : ''}` }),
          el('span', { text: b.effect }),
          times);
      }),
    ) : null;

    const featBox = feats.length ? el('details', { class: 'feat' },
      el('summary', { text: 'Feat' }),
      feats.map((f) => (f.keys && f.keys.length > 1
        ? el('div', { class: 'feat-keys small' }, f.level ? el('p', { class: 'muted' }, `Terbuka di Level ${f.level}`) : '',
          f.keys.map((k) => el('p', { class: k.key === skill.featKey ? 'on' : '' }, el('b', {}, `Key ${k.key} `), k.text, k.key === skill.featKey ? el('span', { class: 'chip feat-on' }, 'Aktif') : '')))
        : el('p', { class: 'small', text: `${f.level ? `Level ${f.level}: ` : ''}${f.effect}` }))),
    ) : el('span');

    // Upgrade milik karakter ini: Feat Key yang aktif + upgrade bebas dari DM (selalu terlihat, tidak dilipat).
    const custom = skill.upgrades || [];
    const activeKey = skill.featKey ? feats.flatMap((f) => f.keys || []).find((k) => k.key === skill.featKey) : null;
    const upBox = activeKey || custom.length ? el('div', { class: 'upgrades' }, el('div', { class: 'up-title' }, 'Upgrade'),
      activeKey ? el('p', {}, el('b', {}, `Key ${activeKey.key} `), activeKey.text) : null,
      custom.map((u) => el('p', { class: 'up-row' }, el('span', { class: 'grow' }, u.text),
        opts.dm ? el('button', { type: 'button', class: 'ghost small', title: 'Hapus upgrade ini', 'aria-label': 'Hapus upgrade ini',
          onclick: () => send('skillUpgrade', { charId: ch.id, skillId: skill.id, removeId: u.id }) }, icon('x')) : null))) : null;

    // Tombol cepat mekanik class yang disebut di skill ini (pemain menekan sesuai hasil di meja).
    const text = [skill.desc, ...boosts.map((b) => b.effect)].join(' ');
    const mentioned = mechDefs.filter((d) => new RegExp(`\\b${d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
    const mechQuick = mentioned.length ? el('div', { class: 'mech-quick' }, ...mentioned.flatMap((d) => [
      el('button', { type: 'button', class: 'small', text: `+1 ${d.name}`, onclick: () => send('statusAdd', { target: 'char', id: ch.id, status: d.name }) }),
      el('button', { type: 'button', class: 'ghost small', text: `Pakai semua ${d.name}`,
        onclick: () => { const r = statusRowOf(d.name); if (r) send('statusRemove', { statusId: r.id }); else toast(`Tidak punya ${d.name}.`, 'error'); } }),
    ])) : null;

    // Baris ringkas: nama, slot, biaya, tombol Cast. Klik baris = buka deskripsi, Boost, Feat.
    btn.classList.add('small');
    // Klik Cast tidak ikut membuka/menutup baris: cukup preventDefault (membatalkan toggle <details>).
    // JANGAN stopPropagation di fase capture: di Chrome itu ikut membatalkan handler Cast di tombol ini.
    btn.addEventListener('click', (e) => e.preventDefault());
    const lockTag = skill.locked
      ? el('span', { class: 'lock-tag', title: skill.lockBy === 'level' ? `Terbuka di Level ${skill.levelReq}` : 'Dikunci DM' },
        skill.lockBy === 'level' ? ic('lock', `Lv ${skill.levelReq}`) : ic('lock', 'Dikunci'))
      : null;
    const originTag = skill.source === 'extra' ? el('span', { class: 'origin extra', text: 'Unlockable' })
      : skill.origin === 'dm' ? el('span', { class: 'origin', text: 'DM', title: 'Diberikan DM' })
        : skill.origin === 'learn' ? el('span', { class: 'origin', text: 'Dipelajari' }) : null;
    const row = el('details', { class: `skill${isPassive ? ' passive' : ''}${skill.locked ? ' locked' : ''}` },
      el('summary', { class: 'head' },
        el('span', { class: 'title' },
          el('span', { class: 'slot', text: skill.slot === 'Extra Skill' && skill.tier ? `T${skill.tier}` : shortSlot(skill.slot), title: slotName(skill.slot) }),
          el('span', { class: 'name' }, skill.name, skill.ex ? [' ', exStar(skill)] : '', originTag ? ' ' : '', originTag || '',
            upBox ? [' ', el('span', { class: 'origin up', title: 'Skill ini punya upgrade' }, 'Upgrade')] : '',
            boosts.some((b) => b.id !== 'ex') ? [' ', el('span', { class: 'has-boost', title: skill.tier != null ? 'Punya Uptier' : 'Punya Boost', text: skill.tier != null ? '+U' : '+B' })] : '')), // tanda ikut turun baris bersama nama
        costEl,
        ordering ? el('span', { class: 'move-box' },
          el('button', { type: 'button', class: 'ghost small', 'aria-label': `Naikkan ${skill.name}`, disabled: mine[0]?.id === skill.id || null,
            onclick: (e) => { e.preventDefault(); moveSkill(mine, skill.id, -1); } }, '↑'),
          el('button', { type: 'button', class: 'ghost small', 'aria-label': `Turunkan ${skill.name}`, disabled: mine[mine.length - 1]?.id === skill.id || null,
            onclick: (e) => { e.preventDefault(); moveSkill(mine, skill.id, 1); } }, '↓'))
          : lockTag || (!isPassive && btn)),
      el('div', { class: 'skill-body' },
        skill.desc ? el('p', { text: skill.desc }) : null,
        upBox,
        boostBox,
        mechQuick,
        feats.length ? featBox : null,
        skill.source === 'classlist' && skill.cls ? el('p', { class: 'wiki-ref-row' }, wikiRef('skill', skill.name, skill.cls)) : null,
        opts.dm ? dmUpgradeTools(skill, feats) : null,
        opts.dm ? dmSkillTools(skill) : null),
    );

    function refresh() {
      if (isPassive) { costEl.textContent = 'Passive'; return; }
      const boost = boosts.find((b) => b.id === pick.boostId);
      const cost = pick.boostId === 'ex' ? costOf({ ...skill, hp: 0, tier: ex.tier, hpPct: ex.hpPct, hpMin: ex.hpMin }, null, 1, ch.hp_max) : costOf(skill, boost, pick.times, ch.hp_max);
      costEl.title = costLabel(cost); // baris sempit di HP: "−1 T2", lengkapnya saat disorot
      costEl.replaceChildren(cost.tier ? `−1 T${cost.tier}` : (pick.boostId === 'ex' ? ex : skill).hpPct ? '' : costLabel({ ...cost, hp: 0 }), cost.hp ? el('span', { class: 'hpc', text: `${cost.tier || cost.mp ? ' + ' : '−'}${cost.hp} HP` }) : '');
      const lackMp = cost.tier ? ch[`charge${cost.tier}`] < 1 : ch.mp < cost.mp;
      const lackHp = ch.hp < cost.hp || (cost.keepAlive && ch.hp <= cost.hp);
      btn.disabled = lackMp || lackHp;
      btn.textContent = lackMp ? (cost.tier ? 'Charge habis' : 'MP kurang') : lackHp ? 'HP kurang' : 'Cast';
    }
    skillRows.push(refresh);
    return row;
  }

  /** DM: pilih Feat Key yang aktif & tambah upgrade bebas untuk karakter ini. */
  function dmUpgradeTools(skill, feats) {
    if (!skill.upgrades) return null; // bukan skill milik karakter
    const up = (p) => send('skillUpgrade', { charId: ch.id, skillId: skill.id, ...p });
    const keys = feats.flatMap((f) => f.keys || []);
    const input = el('input', { type: 'text', maxlength: 300, placeholder: 'Upgrade lain, mis. +1d6 damage', 'aria-label': `Upgrade untuk ${skill.name}`, class: 'grow' });
    return el('div', { class: 'up-tools' },
      skill.ex ? exRow(skill, skill) : null,
      keys.length ? el('div', { class: 'row' }, el('span', { class: 'muted small' }, 'Feat aktif:'),
        [null, ...keys.map((k) => k.key)].map((k) => el('button', { type: 'button', class: 'small', 'aria-pressed': String(k === (skill.featKey || null)), onclick: () => up({ featKey: k }) }, k ? `Key ${k}` : 'Tidak ada'))) : null,
      el('form', { class: 'row', onsubmit: async (e) => { e.preventDefault(); if (input.value.trim() && await up({ text: input.value })) input.value = ''; } }, input,
        el('button', { type: 'submit', class: 'small' }, '+ Upgrade')));
  }

  /** Kontrol DM di dalam skill: kunci / buka untuk karakter ini, cabut skill pemberian DM. */
  function dmSkillTools(skill) {
    const lockBtn = (label, state, title) => el('button', { type: 'button', class: 'ghost small', title,
      onclick: (e) => { e.preventDefault(); send('skillLock', { charId: ch.id, skillId: skill.id, state }); } }, label);
    const tools = [];
    if (skill.lockOverride) tools.push(lockBtn(ic('rotate-2', 'Ikuti syarat level'), null, skill.levelReq ? `Terkunci sampai Level ${skill.levelReq}` : 'Tanpa syarat level = terbuka'));
    if (skill.locked) tools.push(lockBtn(ic('lock-open', 'Buka untuk karakter ini'), 'open', skill.lockBy === 'level' ? 'Buka lebih awal dari syarat level' : ''));
    else tools.push(lockBtn(ic('lock', 'Kunci untuk karakter ini'), 'locked', ''));
    if (skill.origin === 'dm' || skill.origin === 'learn') {
      // Pemberian DM: Cabut. Dipelajari: Respec (skill point kembali).
      const label = skill.origin === 'dm' ? ic('x', 'Cabut') : ic('arrow-back-up', `Respec (+${skill.costPaid} poin)`);
      const rm = el('button', { type: 'button', class: 'ghost small danger' }, label);
      let armed = null;
      rm.addEventListener('click', (e) => {
        e.preventDefault();
        if (!armed) { rm.textContent = 'Yakin? Klik lagi'; armed = setTimeout(() => { armed = null; setLabel(rm, label); }, 3000); return; }
        clearTimeout(armed);
        send(skill.origin === 'dm' ? 'skillRevoke' : 'skillRespec', { charId: ch.id, skillId: skill.id });
      });
      tools.push(rm);
    }
    return el('div', { class: 'skill-dm' }, tools);
  }

  /** "Cantrip 1" → "C1", "Spell Tier 2" → "T2", "Passive" → "Pasif". */
  function shortSlot(slot) {
    const s = String(slot || '');
    if (/^passive$/i.test(s)) return 'Pasif';
    const m = /^(cantrip|spell\s*tier)\s*(\d+)$/i.exec(s);
    return m ? `${/^c/i.test(m[1]) ? 'C' : 'T'}${m[2]}` : s;
  }

  function update(next, inv, statuses, extra = {}) {
    ch = next;
    if (extra.unlocks) unlocks = extra.unlocks;
    if (statuses) {
      currentStatuses = statuses;
      statusBox.set(statuses.filter((r) => !mechNames.has(r.status))); // mekanik class tampil di penghitungnya sendiri
      renderMech();
    }
    title.textContent = ch.char_name || ch.id;
    if (extra.skillView) view = extra.skillView;
    if (extra.stats) statsNow = extra.stats;
    if (extra.currency) opts.currency = extra.currency;
    if (extra.campaign) opts.campaign = extra.campaign; // slot inventory & harga istirahat
    if ('wiki' in extra) opts.wiki = extra.wiki;
    renderWikiRow();
    renderAttrs();
    renderPick();
    descBlock.set(ch.descr);
    if (notesBlock) notesBlock.set(ch.dm_notes);
    descPeek.textContent = ch.descr ? ` · ${ch.descr.length > 60 ? `${ch.descr.slice(0, 60)}…` : ch.descr}` : '';
    const wallet = ch.wallet || 0;
    const walletText = () => ic('coin', `${wallet} ${money()}`);
    const walletChip = opts.dm
      ? el('button', { type: 'button', class: `chip wallet-chip${wallet < 0 ? ' neg' : ''}`, 'aria-pressed': String(picked === 'wallet'), title: 'Dompet (klik untuk mengubah)',
        onclick: () => { picked = picked === 'wallet' ? null : 'wallet'; renderAttrs(); renderPick(); update(ch); } }, walletText())
      : el('span', { class: `chip wallet-chip${wallet < 0 ? ' neg' : ''}`, title: wallet < 0 ? 'Dompet (minus = utang)' : 'Dompet' }, walletText());
    const lvl = (d) => el('button', { type: 'button', class: 'lv-btn', 'aria-label': d > 0 ? 'Naik level' : 'Turun level', disabled: (d < 0 ? ch.level <= 1 : ch.level >= 99) || null,
      onclick: () => send('charLevel', { charId: ch.id, delta: d }) }, d > 0 ? '+' : '−');
    const sp = (d) => el('button', { type: 'button', class: 'lv-btn', 'aria-label': d > 0 ? 'Tambah skill point' : 'Kurangi skill point', disabled: (d < 0 && !ch.skill_points) || null,
      onclick: () => send('skillPoints', { charId: ch.id, value: d, mode: 'delta' }) }, d > 0 ? '+' : '−');
    chips.replaceChildren(
      classBox ? classBox.chip(ch.class) : el('span', { class: 'chip', text: ch.class }),
      opts.dm ? el('span', { class: 'chip lv-chip' }, lvl(-1), `Level ${ch.level}`, lvl(1)) : el('span', { class: 'chip', text: `Level ${ch.level}` }),
      opts.dm ? el('span', { class: 'chip lv-chip', title: 'Skill point (untuk "Pelajari skill")' }, sp(-1), `SP ${ch.skill_points || 0}`, sp(1))
        : ch.skill_points ? el('span', { class: 'chip sp-chip', text: `Skill point ${ch.skill_points}` }) : '',
      walletChip,
      opts.showPlayer && ch.player_name ? el('span', { class: 'chip', text: ch.player_name }) : '',
    );
    meters.hp.set(ch.hp, ch.hp_max, ch.temp_hp);
    tempRow.set(ch.temp_hp);
    meters.mp.set(ch.mp, ch.mp_max);
    const useCharge = !!(view.charge ?? ruleset.charge);
    meters.mp.node.hidden = useCharge;
    charges.node.hidden = !useCharge;
    charges.set(ch);
    if (inv) renderInv(inv);
    renderSkills();
    skillRows.forEach((r) => r());
  }

  update(ch, opts.inventory || [], opts.statuses || []);
  return { root, update, key: initial.class };
}

/**
 * Kotak "Pelajari skill" (halaman pemain): pilih skill yang ditandai DM "bisa dipelajari", total harga ≤ skill point,
 * kirim ke DM → DM menyetujui / menolak. Hanya satu permintaan menunggu per karakter.
 * @returns {{ node, render(state) }}
 */
function createLearnBox(send) {
  const title = el('div', { class: 'section-title' });
  const box = el('div', { class: 'card learn' });
  const node = el('div', { hidden: true }, title, box);
  const picked = new Set();
  let sig = '';
  let st = null;
  const note = el('input', { maxlength: 300, placeholder: 'Catatan untuk DM (opsional)', 'aria-label': 'Catatan untuk DM', class: 'grow' });

  function render(state) {
    st = state;
    const list = state.learnable || [];
    const reqs = state.skillRequests || [];
    const pending = reqs.find((r) => r.state === 'pending');
    const lastDone = reqs.find((r) => r.state === 'approved' || r.state === 'rejected');
    const points = state.character.skill_points || 0;
    node.hidden = state.asDM || (!list.length && !pending && !lastDone);
    title.replaceChildren('Pelajari skill ', el('span', { class: 'muted small' }, `(${points} skill point)`));
    const next = JSON.stringify([list, reqs.map((r) => [r.id, r.state]), points]);
    if (next === sig) return;
    sig = next;
    for (const id of [...picked]) if (!list.some((s) => s.id === id && s.levelOk)) picked.delete(id);

    const last = lastDone ? el('p', { class: `small learn-last ${lastDone.state}` },
      lastDone.state === 'approved' ? ic('check', 'Disetujui DM: ') : ic('x', 'Ditolak DM: '), lastDone.names,
      lastDone.dmNote ? el('span', { class: 'muted' }, ` — “${lastDone.dmNote}”`) : '') : '';
    if (pending) {
      box.replaceChildren(last,
        el('div', { class: 'learn-pending' },
          el('span', {}, ic('hourglass', 'Menunggu DM: '), el('strong', {}, pending.names), el('span', { class: 'muted' }, ` (${pending.cost} poin)`)),
          el('button', { type: 'button', class: 'ghost small', onclick: () => send('skillRequestCancel', { id: pending.id }) }, 'Batalkan')));
      return;
    }
    const total = el('span', { class: 'small' });
    const submit = el('button', { type: 'button', class: 'primary', onclick: async () => {
      if (await send('skillRequest', { skillIds: [...picked], note: note.value })) { picked.clear(); note.value = ''; sig = ''; render(st); }
    } }, 'Kirim ke DM');
    const refresh = () => {
      const cost = list.filter((s) => picked.has(s.id)).reduce((a, s) => a + s.cost, 0);
      total.replaceChildren(`Dipilih: ${cost} / ${points} poin`);
      total.classList.toggle('over', cost > points);
      submit.disabled = !picked.size || cost > points;
    };
    const rows = list.map((s) => {
      const cb = el('input', { type: 'checkbox', 'aria-label': `Pilih ${s.name}`, checked: picked.has(s.id) || null, disabled: !s.levelOk || null,
        onchange: (e) => { if (e.target.checked) picked.add(s.id); else picked.delete(s.id); refresh(); } });
      return el('div', { class: `learn-row${s.levelOk ? '' : ' locked'}` }, cb,
        el('details', { class: 'learn-skill' },
          el('summary', {},
            el('span', { class: 'name' }, s.name, s.ex ? [' ', exStar(s)] : '', el('span', { class: 'muted small' }, ` · ${s.cls || 'Umum'} · ${slotName(s.slot)}`)),
            el('span', { class: 'cost' }, costLabel(s)),
            el('span', { class: `learn-cost${s.levelOk ? '' : ' muted'}`, title: s.levelOk ? 'Harga skill point' : `Butuh Level ${s.levelReq}` },
              s.levelOk ? `${s.cost} poin` : ic('lock', `Lv ${s.levelReq}`))),
          s.desc ? el('p', { class: 'small' }, s.desc) : '',
          s.boosts.length ? el('p', { class: 'small' }, el('strong', {}, s.tier != null ? 'Uptier: ' : 'Boost: '), s.boosts.join(' · ')) : '',
          s.feats.length ? el('p', { class: 'small' }, el('strong', {}, 'Feat: '), s.feats.join(' · ')) : ''));
    });
    box.replaceChildren(last,
      list.length ? el('div', { class: 'learn-list' }, rows) : el('p', { class: 'muted small' }, 'Belum ada skill yang bisa dipelajari.'),
      list.length ? el('div', { class: 'learn-foot' }, total, note, submit) : '');
    refresh();
  }
  return { node, render };
}

/**
 * Kartu musuh (DM-only): HP + slider, AC, catatan, ubah, hapus.
 * Musuh dari bestiary (en.def): + stat salinan (klik → − [jumlah] + Set), skill dengan tombol Pakai (MP/HP musuh berkurang),
 * deskripsi + link wiki + buka deskripsi terkunci untuk satu karakter / semua pemain.
 * update(en, statuses, extra) — extra = { chars: [{ id, name }], unlocks: [{ defId, charId }] }.
 */
function createEnemyCard(initial, send, statusDefs, initialStatuses, initialExtra = {}) {
  let en = initial;
  let extra = initialExtra;
  // Status khusus class (Tenet, Crest, ...) tidak untuk musuh.
  const statusBox = createStatusBox('enemy', () => en.id, (statusDefs || []).filter((d) => !(d.classes || []).length), send, { foldForm: true });
  const title = el('h3', { class: 'enemy-name' });
  const chips = el('div', { class: 'chips' });
  const meter = createMeter('HP', 'hp', (value, mode) => send('enemyAdjust', { id: en.id, stat: 'hp', value, mode }), { slider: true });
  // MP opsional: disembunyikan kalau musuh tidak punya MP (mp_max kosong).
  const mpMeter = createMeter('MP', 'mp', (value, mode) => send('enemyAdjust', { id: en.id, stat: 'mp', value, mode }), { slider: true });

  const notes = el('textarea', { rows: 2, placeholder: 'Catatan (status, posisi, dll.)', 'aria-label': 'Catatan musuh' });
  notes.addEventListener('change', () => send('enemyEdit', { id: en.id, notes: notes.value }));

  // Ubah nama / HP max / MP max / AC: pensil di samping nama (seperti kartu karakter).
  const fName = el('input', { 'aria-label': 'Nama', class: 'grow' });
  const fHp = el('input', { type: 'number', min: 1, 'aria-label': 'HP max', class: 'qty' });
  const fMp = el('input', { type: 'number', min: 0, 'aria-label': 'MP max', class: 'qty', placeholder: '—' });
  const fAc = el('input', { type: 'number', min: 0, 'aria-label': 'AC', class: 'qty' });
  const editForm = el('form', {
    class: 'enemy-edit',
    onsubmit: async (e) => {
      e.preventDefault();
      if (await send('enemyEdit', { id: en.id, name: fName.value, hpMax: fHp.value, mpMax: fMp.value, ac: fAc.value })) closeEdit();
    },
  },
  el('label', {}, 'Nama', fName), el('label', {}, 'HP max', fHp), el('label', {}, 'MP max', fMp), el('label', {}, 'AC', fAc),
  el('button', { type: 'submit', class: 'primary small', text: 'Simpan' }),
  el('button', { type: 'button', class: 'ghost small', text: 'Batal', onclick: () => closeEdit() }));
  editForm.hidden = true;
  const editBtn = el('button', { type: 'button', class: 'ghost small rename-btn', title: 'Ubah musuh', 'aria-label': 'Ubah musuh', 'aria-expanded': 'false',
    onclick: () => {
      if (!editForm.hidden) { closeEdit(); return; }
      // Isian diisi saat dibuka (tidak tertimpa pembaruan realtime).
      fName.value = en.name; fHp.value = en.hp_max; fMp.value = en.mp_max ?? ''; fAc.value = en.ac ?? '';
      editForm.hidden = false;
      editBtn.setAttribute('aria-expanded', 'true');
      fName.focus();
    } }, icon('pencil'));
  function closeEdit() { editForm.hidden = true; editBtn.setAttribute('aria-expanded', 'false'); }
  editForm.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeEdit(); });

  // Hapus: klik dua kali (tanpa dialog browser).
  let armed = null;
  const del = el('button', {
    type: 'button', class: 'ghost danger', text: 'Hapus',
    onclick: () => {
      if (armed) { clearTimeout(armed); send('enemyRemove', { id: en.id }); return; }
      del.textContent = 'Yakin hapus?';
      armed = setTimeout(() => { armed = null; del.textContent = 'Hapus'; }, 3000);
    },
  });

  // Sembunyikan dari pemain (penyergap dsb.): tetap bergiliran, pemain tidak melihatnya sama sekali.
  const hideBtn = el('button', { type: 'button', class: 'ghost small enemy-hide',
    onclick: () => send('enemyHide', { id: en.id, hidden: !en.hidden }) });

  // --- Stat (salinan dari bestiary) di kanan atas, seperti kartu karakter ---
  const attrBox = el('div', { class: 'attr-box' });
  const pickRow = el('div', { class: 'attr-edit', hidden: true });
  let picked = null; // id stat, atau 'ac' (chip AC)
  let pickedSig = '';
  function renderAttrs() {
    const list = en.stats || [];
    attrBox.hidden = !list.length;
    if (picked === 'ac') { // chip AC diklik → − [jumlah] + Set (enemyAdjust stat 'ac')
      pickRow.hidden = false;
      const cur = `AC: ${en.ac ?? '—'}`;
      if (pickedSig === 'ac') { pickRow.querySelector('.attr-edit-cur').textContent = cur; return; }
      pickedSig = 'ac';
      const ctl = amtControl('AC', (value, mode) => send('enemyAdjust', { id: en.id, stat: 'ac', value, mode }));
      pickRow.replaceChildren(el('span', { class: 'attr-edit-cur' }, cur), ctl.node,
        el('button', { type: 'button', class: 'ghost small', 'aria-label': 'Tutup', title: 'Tutup', onclick: () => { picked = null; renderAttrs(); renderChips(); } }, icon('x')));
      ctl.input.focus({ preventScroll: true });
      return;
    }
    if (picked != null && !list.some((x) => x.id === picked)) picked = null;
    attrBox.replaceChildren(el('div', { class: 'attr-grid' }, list.map((x) => el('button', {
      type: 'button', class: 'attr-tile', title: `${[x.name, x.desc].filter(Boolean).join(' — ')} (klik untuk mengubah)`, 'aria-pressed': String(picked === x.id),
      onclick: () => { picked = picked === x.id ? null : x.id; renderAttrs(); renderChips(); },
    }, el('span', { class: 'attr-k' }, x.short || x.name), el('span', { class: 'attr-v' }, String(x.value))))));
    const x = list.find((y) => y.id === picked);
    pickRow.hidden = !x;
    if (!x) { pickedSig = ''; return; }
    const cur = `${x.name}: ${x.value}`;
    if (pickedSig === String(x.id)) { pickRow.querySelector('.attr-edit-cur').textContent = cur; return; }
    pickedSig = String(x.id);
    const ctl = amtControl(x.short || x.name, (value, mode) => send('enemyStatSet', { id: en.id, statId: x.id, value, mode }));
    pickRow.replaceChildren(el('span', { class: 'attr-edit-cur' }, cur), ctl.node,
      el('button', { type: 'button', class: 'ghost small', 'aria-label': 'Tutup', title: 'Tutup', onclick: () => { picked = null; renderAttrs(); } }, icon('x')));
    ctl.input.focus({ preventScroll: true });
  }

  // --- Skill musuh (dari bestiary): baris ringkas + Pakai; klik baris = deskripsi ---
  const skillBox = el('div', { class: 'skills enemy-skills' });
  const SKILL_OPEN = new Set();
  let skillSig = '';
  function renderSkills() {
    const list = (en.def && en.def.skills) || [];
    const sig = JSON.stringify([list, en.mp, en.hp, en.mp_max]);
    if (sig === skillSig) return;
    skillSig = sig;
    skillBox.hidden = !list.length;
    skillBox.replaceChildren(...list.map((sk) => {
      const cost = sk.passive ? 'Passive' : [sk.mp && `${sk.mp} MP`, sk.hp && `${sk.hp} HP`].filter(Boolean).join(' + ') || '0 MP';
      const short = (sk.mp && (en.mp_max == null || (en.mp ?? 0) < sk.mp)) || (sk.hp && en.hp < sk.hp);
      const btn = sk.passive ? null : el('button', {
        type: 'button', class: 'primary small', text: 'Pakai', disabled: short || null,
        title: short ? 'MP/HP musuh tidak cukup' : `Kurangi ${cost} dari ${en.name}`,
        onclick: async (e) => { e.preventDefault(); const r = await send('enemySkillUse', { id: en.id, skillId: sk.id }); if (r) toast(r.message || `${sk.name} dipakai.`); },
      });
      const row = el('details', { class: `skill${sk.passive ? ' passive' : ''}`, open: SKILL_OPEN.has(sk.id) || null },
        el('summary', { class: 'head' },
          el('span', { class: 'title' }, el('span', { class: 'name' }, sk.name)),
          el('span', { class: 'cost', text: cost }),
          btn || ''),
        el('div', { class: 'skill-body' }, el('p', { text: sk.desc || 'Tanpa deskripsi.' })));
      row.addEventListener('toggle', () => { if (row.open) SKILL_OPEN.add(sk.id); else SKILL_OPEN.delete(sk.id); });
      return row;
    }));
  }

  // --- Info bestiary: deskripsi (+ visibilitas), link wiki, buka deskripsi terkunci ---
  const infoBox = el('details', { class: 'fold enemy-info' });
  const infoSum = el('summary');
  const infoBody = el('div');
  infoBox.append(infoSum, infoBody);
  const unlockPick = el('select', { 'aria-label': 'Buka deskripsi untuk' });
  let infoSig = '';
  function renderInfo() {
    const d = en.def;
    infoBox.hidden = !d;
    if (!d) return;
    const opened = (extra.unlocks || []).filter((u) => u.defId === d.id);
    const chars = extra.chars || [];
    const sig = JSON.stringify([d.id, d.name, d.desc, d.descVisibility, d.wiki, d.category, opened, chars]);
    if (sig === infoSig) return;
    infoSig = sig;
    const all = opened.some((u) => u.charId == null);
    const who = all ? 'semua pemain' : opened.map((u) => (chars.find((c) => c.id === u.charId) || { name: u.charId }).name).join(', ');
    infoSum.replaceChildren(...ic('book', d.name), d.category ? el('span', { class: 'muted small' }, ` · ${d.category}`) : '');
    const visText = { semua: 'Terlihat semua pemain', dm: 'DM saja', terkunci: who ? ic('lock-open', `Terbuka untuk: ${who}`) : ic('lock', 'Terkunci (pemain lihat "???")') }[d.descVisibility];
    let unlock = '';
    if (d.desc && d.descVisibility === 'terkunci') {
      const keep = unlockPick.value;
      unlockPick.replaceChildren(el('option', { value: '' }, 'Semua pemain'), ...chars.map((c) => el('option', { value: c.id }, c.name)));
      if ([...unlockPick.options].some((o) => o.value === keep)) unlockPick.value = keep;
      const isOpen = () => opened.some((u) => (u.charId ?? '') === unlockPick.value);
      const btn = el('button', { type: 'button', class: 'small' });
      const label = () => setLabel(btn, isOpen() ? ic('lock', 'Kunci lagi') : ic('lock-open', 'Buka'));
      unlockPick.onchange = label;
      label();
      btn.addEventListener('click', () => send('enemyDescUnlock', { defId: d.id, charId: unlockPick.value || null, unlock: !isOpen() }));
      unlock = el('div', { class: 'data-unlock' }, el('span', { class: 'small muted' }, 'Deskripsi:'), unlockPick, btn);
    }
    infoBody.replaceChildren(
      d.desc ? el('p', { class: 'inv-quote' }, `“${d.desc}”`) : el('p', { class: 'muted small' }, 'Belum ada deskripsi.'),
      d.desc ? el('p', { class: 'muted small' }, visText) : '',
      unlock,
      d.wiki ? el('p', { class: 'small' }, el('a', { href: d.wiki, target: '_blank', rel: 'noopener' }, 'Buka di wiki ', icon('external-link'))) : '');
  }

  const root = el('div', { class: 'card enemy' },
    el('div', { class: 'char-head' }, el('div', { class: 'char-id' }, el('div', { class: 'char-name' }, title, editBtn), chips), attrBox, el('div', { class: 'enemy-head-acts' }, hideBtn, del)),
    editForm,
    pickRow,
    statusBox.node,
    meter.node, mpMeter.node, skillBox, notes, infoBox);

  function update(next, statuses, nextExtra) {
    en = next;
    if (nextExtra) extra = nextExtra;
    if (statuses) statusBox.set(statuses);
    renderAttrs();
    renderSkills();
    renderInfo();
    title.textContent = en.name;
    renderChips();
    root.classList.toggle('is-down', en.hp === 0);
    root.classList.toggle('is-hidden', !!en.hidden);
    hideBtn.replaceChildren(icon(en.hidden ? 'eye' : 'eye-off'));
    hideBtn.title = en.hidden ? 'Tampilkan lagi ke pemain' : 'Sembunyikan dari pemain (tetap bergiliran; pemain tidak melihatnya sama sekali)';
    hideBtn.setAttribute('aria-label', hideBtn.title);
    hideBtn.setAttribute('aria-pressed', String(!!en.hidden));
    meter.set(en.hp, en.hp_max);
    const hasMp = en.mp_max != null;
    mpMeter.node.hidden = !hasMp;
    if (hasMp) mpMeter.set(en.mp, en.mp_max);
    if (document.activeElement !== notes) notes.value = en.notes;
  }
  /** Chip di bawah nama: AC (klik = ubah), Tersembunyi, Tumbang. */
  function renderChips() {
    chips.replaceChildren(
      el('button', { type: 'button', class: 'chip chip-btn', 'aria-pressed': String(picked === 'ac'), title: 'Klik untuk mengubah AC',
        onclick: () => { picked = picked === 'ac' ? null : 'ac'; pickedSig = ''; renderAttrs(); renderChips(); } }, en.ac != null ? `AC ${en.ac}` : 'AC —'),
      en.hidden ? el('span', { class: 'chip chip-hidden', title: 'Pemain tidak melihat musuh ini' }, ...ic('eye-off', 'Tersembunyi')) : '',
      en.hp === 0 ? el('span', { class: 'chip down', text: 'Tumbang' }) : '',
    );
  }

  update(en, initialStatuses || []);
  return { root, update };
}

/** opts.onDelete(entry): tampilkan tombol hapus per entri (DM). */
function renderLog(ul, entries, opts = {}) {
  ul.replaceChildren(...entries.map((e) => el('li', {},
    // Waktu di database = UTC; tampilkan dalam jam lokal browser.
    el('span', { class: 't', text: new Date(`${e.time.replace(' ', 'T')}Z`).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) }),
    el('div', { class: 'log-body' },
      el('div', {}, opts.showChar && e.char_id ? el('b', { text: `${(opts.charNames && opts.charNames[e.char_id]) || e.char_id} · ` }) : '', e.action),
      el('div', { class: 'meta' }, e.change ? el('span', { class: 'chg', text: e.change }) : '', e.change ? ' · ' : '', `oleh ${e.actor}`),
    ),
    opts.onDelete ? el('button', { type: 'button', class: 'log-del', title: 'Hapus entri ini', 'aria-label': 'Hapus entri log', onclick: () => opts.onDelete(e) }, icon('x')) : null,
  )));
  if (!entries.length) ul.append(el('li', { class: 'empty', text: 'Belum ada aksi.' }));
}

// ===== Riwayat / log: saringan jenis + "Tampilkan lebih lama" =====

const LOG_KINDS = [
  { key: 'semua', label: 'Semua' },
  { key: 'hp', label: 'HP/MP' },
  { key: 'aksi', label: 'Aksi' },
  { key: 'status', label: 'Status' },
  { key: 'item', label: 'Item' },
  { key: 'lain', label: 'Lainnya' },
];
/** Jenis entri log dari teks aksinya. */
function logKindOf(e) {
  const a = String(e.action || '');
  if (/^(Ubah HP|Ubah MP|Damage|Heal)/.test(a)) return 'hp';
  if (/^(Cast|Lapor aksi|Laporan|Interaksi)/.test(a)) return 'aksi';
  if (/^Status/.test(a)) return 'status';
  if (/^(Pakai|Inventory|Item|Evolusi|Lore|Data Item|Impor Item)/.test(a)) return 'item';
  return 'lain';
}

/**
 * Daftar log yang bisa disaring per jenis (opts.filters) dan dimuat lebih lama dari server (event logPage).
 * set(entries) dipanggil tiap state baru (entri terbaru); entri lama yang sudah dimuat tetap ditampilkan.
 */
function createLogView(ul, send, opts = {}) {
  let latest = [];
  let older = [];
  let kind = 'semua';
  let more = true;
  const chips = opts.filters ? el('div', { class: 'log-filters', role: 'group', 'aria-label': 'Saring log' }, LOG_KINDS.map((k) => el('button', {
    type: 'button', class: 'ghost small', 'aria-pressed': String(k.key === kind), onclick: () => { kind = k.key; draw(); },
  }, k.label))) : null;
  const moreBtn = el('button', { type: 'button', class: 'ghost small log-more', onclick: loadMore }, 'Tampilkan lebih lama');
  if (chips) ul.before(chips);
  ul.after(moreBtn);

  function all() {
    const minLatest = latest.length ? Math.min(...latest.map((e) => e.id)) : Infinity;
    return [...latest, ...older.filter((e) => e.id < minLatest)];
  }
  function draw() {
    if (chips) [...chips.children].forEach((b, i) => b.setAttribute('aria-pressed', String(LOG_KINDS[i].key === kind)));
    const list = all().filter((e) => kind === 'semua' || logKindOf(e) === kind);
    renderLog(ul, list, opts);
    if (!list.length && kind !== 'semua') ul.replaceChildren(el('li', { class: 'empty', text: 'Tidak ada entri jenis ini (coba "Tampilkan lebih lama").' }));
    moreBtn.hidden = !more || !all().length;
  }
  async function loadMore() {
    const list = all();
    const before = list.length ? Math.min(...list.map((e) => e.id)) : 0;
    moreBtn.disabled = true;
    const res = await send('logPage', { before, limit: 50 });
    moreBtn.disabled = false;
    if (!res || !res.entries) return;
    older = [...older, ...res.entries];
    more = !!res.more;
    if (!res.entries.length) toast('Tidak ada riwayat yang lebih lama.');
    draw();
  }
  return {
    set(entries) {
      latest = entries || [];
      // Entri lama yang dihapus DM di jendela terbaru juga hilang dari tampilan.
      draw();
    },
  };
}

/** Tombol "kembali ke atas" (muncul setelah halaman digulir jauh). */
function initBackToTop() {
  const b = el('button', { type: 'button', class: 'to-top', title: 'Kembali ke atas', 'aria-label': 'Kembali ke atas', hidden: true,
    onclick: () => window.scrollTo({ top: 0, behavior: 'smooth' }) }, '↑');
  document.body.append(b);
  const onScroll = () => { b.hidden = window.scrollY < 700; };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', initBackToTop);

/**
 * Kelompok status dari kolom Kategori (tab Status Sheet). Urutan tampil: Buff, Debuff, DoT, Mekanik Class, lainnya.
 * "DoT" (damage over time) dikenali dari kata "DoT"; "Debuff" dicek sebelum "Buff".
 */
const STATUS_GROUPS = [
  { key: 'buff', label: 'Buff', cls: 'st-buff' },
  { key: 'kondisi', label: 'Kondisi', cls: 'st-kondisi' },
  { key: 'debuff', label: 'Debuff', cls: 'st-debuff' },
  { key: 'dot', label: 'DoT', cls: 'st-dot' },
  { key: 'class', label: 'Mekanik Class', cls: 'st-class' },
  { key: 'other', label: 'Lainnya', cls: 'st-other' },
];
function statusGroupOf(def) {
  const c = String((def && def.category) || '').toLowerCase();
  const g = (key) => STATUS_GROUPS.find((x) => x.key === key);
  if (!def) return g('other');
  if (/\bdot\b|damage over time/.test(c)) return g('dot');
  if (/debuff/.test(c)) return g('debuff');
  if (/mekanik/.test(c)) return g('class');
  // "Buff & Kondisi" (kategori gabungan lama) tetap Buff sampai DM mengganti kategorinya di tab Data.
  if (/buff/.test(c) || !c) return g('buff');
  if (/kondisi/.test(c)) return g('kondisi');
  return g('other');
}

/**
 * Daftar pilihan buatan sendiri untuk kotak isian (pengganti <datalist>, yang tidak muncul di sebagian browser, mis. Edge).
 * getItems() → [{ name, desc?, group? }]; group = salah satu STATUS_GROUPS (dikelompokkan) atau kosong.
 * Kotak isian dibungkus <span class="pick-wrap"> agar daftar bisa menempel di bawahnya. Teks bebas tetap boleh.
 */
function attachPicker(input, getItems, opts = {}) {
  const pickId = `pick-${Math.random().toString(36).slice(2, 9)}`;
  const wrap = el('span', { class: `pick-wrap${opts.wrapClass ? ` ${opts.wrapClass}` : ''}` });
  input.replaceWith(wrap);
  input.removeAttribute('list');
  Object.entries({ autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': pickId })
    .forEach(([k, v]) => input.setAttribute(k, v));
  const pick = el('div', { class: 'st-pick', id: pickId, role: 'listbox', hidden: true });
  wrap.append(input, pick);
  let options = [];
  let active = -1;

  function setActive(i) {
    options.forEach((o, j) => o.classList.toggle('on', j === i));
    active = i;
    if (options[i]) options[i].scrollIntoView({ block: 'nearest' });
  }
  function close() { pick.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; }
  function choose(d) {
    input.value = d.name;
    close();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (opts.onChoose) opts.onChoose(d);
  }
  function item(d) {
    const b = el('button', {
      type: 'button', role: 'option', class: 'st-pick-item', title: d.desc || '',
      onmousedown: (e) => e.preventDefault(), // fokus tetap di kotak isian
      onclick: () => choose(d),
    }, el('b', { text: d.name }), d.desc ? el('span', { class: 'small', text: d.desc }) : '');
    options.push(b);
    return b;
  }
  function open() {
    const all = getItems() || [];
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = all.filter((d) => words.every((w) => `${d.name} ${d.desc || ''} ${d.group ? d.group.label : ''}`.toLowerCase().includes(w)));
    options = [];
    if (shown.some((d) => d.group)) {
      const groups = STATUS_GROUPS.map((g) => ({ g, items: shown.filter((d) => d.group === g) })).filter((x) => x.items.length);
      pick.replaceChildren(...groups.map(({ g, items }) => el('div', { class: 'st-pick-group' },
        el('div', { class: `st-pick-head ${g.cls}`, text: g.label }), items.map(item))));
    } else pick.replaceChildren(...shown.map(item));
    if (!shown.length) pick.append(el('div', { class: 'small st-pick-empty', text: all.length ? (opts.emptyText || 'Tidak ada yang cocok — teks bebas tetap bisa dipakai.') : 'Daftar masih kosong.' }));
    pick.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    setActive(words.length && options.length ? 0 : -1);
  }
  input.addEventListener('focus', open);
  input.addEventListener('click', () => { if (pick.hidden) open(); });
  input.addEventListener('input', open);
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!pick.hidden) { e.preventDefault(); close(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (pick.hidden) open();
      if (!options.length) return;
      const n = options.length;
      setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n);
      return;
    }
    if (e.key === 'Enter' && !pick.hidden && options[active]) { e.preventDefault(); options[active].click(); }
  });
  return { close, open };
}

/** Pilihan status (dikelompokkan Buff/Kondisi/Debuff/DoT/…) untuk kotak isian nama status. */
function attachStatusPicker(input, getDefs, opts = {}) {
  return attachPicker(input, () => (getDefs() || []).map((d) => ({ name: d.name, desc: d.desc, group: statusGroupOf(d) })),
    { emptyText: 'Tidak ada yang cocok — status khusus tetap bisa dipasang.', ...opts });
}

/**
 * Daftar status aktif + form pasang status.
 * target: 'char' | 'enemy'. defs: daftar status dari aturan (untuk pilihan, warna, batas stack).
 */
// ===== Link ke Kompendium wiki (status / item / skill Class Lists) =====
// Sama dengan hid() & slugOf() di src/wiki-data.js (id judul ala HackMD; halaman class = class-<slug>).
const wikiHid = (t) => String(t).trim().replace(/\s+/g, '-').replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/g, '');
const wikiSlug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** kind: 'status' | 'item' | 'skill' (skill butuh cls). Dibuka di tab baru supaya halaman main tidak tertutup. */
function wikiHref(kind, name, cls) {
  const page = kind === 'skill' ? `class-${wikiSlug(cls)}` : kind;
  return `/wiki#${page}/${encodeURIComponent(wikiHid(name))}`;
}
function wikiRef(kind, name, cls) {
  return el('a', { class: 'wiki-ref small', href: wikiHref(kind, name, cls), target: '_blank', rel: 'noopener', title: `Buka ${name} di wiki` }, ic('book', 'Lihat di wiki'));
}

function createStatusBox(target, getId, defs, send, opts = {}) {
  defs = defs || [];
  const byName = new Map(defs.map((d) => [d.name, d]));
  const list = el('div', { class: 'st-rows' });
  const name = el('input', { placeholder: 'Pasang status…', 'aria-label': 'Nama status', class: 'grow' });
  const turns = el('input', { type: 'number', min: 1, max: 99, placeholder: 'turn', inputmode: 'numeric', 'aria-label': 'Jumlah turn (kosong = tanpa batas)', class: 'qty' });
  const nameBox = el('span', { class: 'grow st-name' }, name);
  const picker = attachStatusPicker(name, () => defs, { wrapClass: 'grow', onChoose: () => turns.focus() });

  const form = el('form', {
    class: 'st-add',
    onsubmit: async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return;
      picker.close();
      if (await send('statusAdd', { target, id: getId(), status: name.value.trim(), turns: turns.value })) { name.value = ''; turns.value = ''; }
    },
  },
  nameBox,
  turns, el('button', { type: 'submit', text: '+', 'aria-label': 'Pasang status' }));

  const node = el('div', { class: 'st-box' }, list,
    opts.foldForm ? el('details', { class: 'st-more' }, el('summary', {}, el('span', { class: 'st-open', text: '+ Pasang status' }), el('span', { class: 'st-shut', text: 'Tutup' })), form) : form);

  /** Pengatur angka: [−] nilai [+]. Lebar tetap supaya kolom semua baris sejajar. */
  const stepper = (cls, value, minus, plus) => el('span', { class: `st-step ${cls}` },
    el('button', { type: 'button', title: minus.title, 'aria-label': minus.title, onclick: minus.run }, '−'),
    el('span', { class: 'st-val' }, value),
    el('button', { type: 'button', title: plus.title, 'aria-label': plus.title, disabled: plus.disabled || null, onclick: plus.run }, '+'));

  /** Satu status per baris: nama | sisa turn | lepas. Status bertumpuk punya baris kedua untuk stack. Urut per kelompok. */
  function set(rows) {
    const items = rows.map((r) => {
      const def = byName.get(r.status);
      return { r, def, max: (def && def.maxStack) || 1, group: statusGroupOf(def) };
    }).sort((a, c) => STATUS_GROUPS.indexOf(a.group) - STATUS_GROUPS.indexOf(c.group));
    list.replaceChildren(...items.map(({ r, def, max, group }) => {
      const tip = [def ? def.category || group.label : 'Status khusus', def && def.desc].filter(Boolean).join(' — ');
      const update = (change) => () => send('statusUpdate', { statusId: r.id, ...change });
      return el('div', { class: `st-row grp-${group.key}`, title: tip },
        def ? el('a', { class: 'st-label', href: wikiHref('status', r.status), target: '_blank', rel: 'noopener', title: `${tip} · klik = buka di wiki` }, r.status)
          : el('b', { class: 'st-label', text: r.status }),
        r.turns != null
          ? stepper('turns', `${r.turns} turn`,
            { title: `Kurangi 1 turn ${r.status} (0 = lepas)`, run: update({ turnsDelta: -1 }) },
            { title: `Tambah 1 turn ${r.status}`, run: update({ turnsDelta: 1 }), disabled: r.turns >= 99 })
          : el('span', { class: 'st-step st-forever', title: 'Tanpa batas turn' }, 'tanpa batas'),
        el('button', { type: 'button', class: 'st-x', title: 'Lepas status', 'aria-label': `Lepas ${r.status}`, onclick: () => send('statusRemove', { statusId: r.id }) }, icon('x')),
        max > 1 ? el('span', { class: 'st-sub small' }, 'stack') : '',
        max > 1 ? stepper('stack', `×${r.stack}`,
          { title: `Kurangi stack ${r.status}`, run: update({ stackDelta: -1 }) },
          { title: `Tambah stack ${r.status}`, run: update({ stackDelta: 1 }), disabled: r.stack >= max }) : '');
    }));
    list.hidden = !rows.length;
  }
  return { node, set };
}

// Tombol di HTML (tanpa onclick="" karena CSP melarang skrip inline): data-logout = Keluar, data-close = tutup tab.
document.addEventListener('click', (e) => {
  const t = e.target instanceof Element ? e.target.closest('[data-logout], [data-close]') : null;
  if (!t) return;
  if (t.hasAttribute('data-logout')) logout();
  else window.close();
});

// ===== Catatan (pribadi + bersama, realtime; server notes.js, klien public/vendor/notes.js) =====

/**
 * Satu kotak catatan: textarea + baris status. id = 'mine' (pribadi) | 'shared' (bersama).
 * opts = { query (as/lihat seperti socket utama), readOnly, placeholder, rows, onUnavailable() }
 */
function createNoteBox(id, opts = {}) {
  const ta = el('textarea', { class: 'note-text', rows: opts.rows || 8, placeholder: opts.placeholder || '', 'aria-label': opts.label || 'Catatan', spellcheck: 'false' });
  const st = el('p', { class: 'note-status muted small', 'aria-live': 'polite' }, 'Menyambung…');
  const node = el('div', { class: 'note-box' }, ta, st);
  const time = (iso) => new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  if (!window.NoteSync) { st.textContent = 'Catatan tidak bisa dimuat.'; return { node, ta }; }
  window.NoteSync.connect({
    textarea: ta, id, query: opts.query || {}, readOnly: !!opts.readOnly,
    onStatus(s) {
      st.classList.toggle('bad', !!(s && s.error) || s === 'offline');
      if (s && s.error) { st.textContent = s.error; if (opts.onUnavailable) opts.onUnavailable(s.error); return; }
      st.textContent = { connecting: 'Menyambung…', offline: 'Terputus — ketikanmu disimpan setelah tersambung lagi.',
        online: opts.readOnly ? 'Hanya baca.' : 'Tersimpan otomatis.' }[s] || '';
    },
    onSaved(info) {
      if (info.error) { st.textContent = info.error; st.classList.add('bad'); return; }
      st.classList.remove('bad');
      st.textContent = `Tersimpan ${time(info.at)}${info.by ? ` · ${info.by}` : ''}`;
    },
  });
  return { node, ta };
}

/**
 * Kotak "Catatan" halaman pemain: tab Pribadi · Bersama (tab terakhir di localStorage note.tab).
 * opts.query = query socket (as/lihat); opts.viewOnly = "Lihat sebagai pemain" (pribadi disembunyikan, bersama hanya baca).
 */
function createNotesCard(opts = {}) {
  let tab = 'mine';
  try { tab = localStorage.getItem('note.tab') || 'mine'; } catch { /* abaikan */ }
  const mine = opts.viewOnly ? null : createNoteBox('mine', { query: opts.query, label: 'Catatan pribadi', placeholder: 'Catatan pribadimu: hanya kamu yang bisa membaca.',
    onUnavailable: () => { bMine.hidden = true; show('shared'); } });
  const shared = createNoteBox('shared', { query: opts.query, readOnly: !!opts.viewOnly, label: 'Catatan bersama', placeholder: 'Catatan bersama party: semua pemain & DM bisa membaca dan menulis.' });
  const hint = opts.viewOnly ? el('p', { class: 'muted small' }, 'Catatan pribadi pemain tidak ditampilkan.') : '';
  const bMine = el('button', { type: 'button', class: 'small', onclick: () => show('mine') }, ...ic('lock', 'Pribadi'));
  const bShared = el('button', { type: 'button', class: 'small', onclick: () => show('shared') }, ...ic('users', 'Bersama'));
  if (!mine) bMine.hidden = true;
  function show(t) {
    tab = mine && !bMine.hidden ? t : 'shared';
    if (mine) mine.node.hidden = tab !== 'mine';
    shared.node.hidden = tab !== 'shared';
    bMine.setAttribute('aria-pressed', String(tab === 'mine'));
    bShared.setAttribute('aria-pressed', String(tab === 'shared'));
    try { localStorage.setItem('note.tab', t); } catch { /* abaikan */ }
  }
  const node = el('div', { id: 'notes' }, el('div', { class: 'section-title' }, 'Catatan'),
    el('div', { class: 'card notes-card' }, el('div', { class: 'log-filters note-tabs', role: 'group', 'aria-label': 'Jenis catatan' }, bMine, bShared),
      mine ? mine.node : '', shared.node, hint));
  show(tab);
  return { node };
}

// ===== Kategori campaign (Homebrew / Official / One-shot / teks sendiri) — chip di header & Admin =====
const CAMP_CATEGORIES = ['Homebrew', 'Official', 'One-shot'];
/** Chip kategori (kosong = tidak ada chip). Warna per pilihan tetap; teks sendiri = abu-abu. */
function campCatChip(cat) {
  if (!cat) return '';
  const cls = { homebrew: 'cat-homebrew', official: 'cat-official', 'one-shot': 'cat-oneshot' }[String(cat).toLowerCase()] || 'cat-other';
  return el('span', { class: `chip cat-chip ${cls}`, title: 'Kategori campaign' }, cat);
}
/** Pasang chip kategori tepat sesudah node (diganti kalau sudah ada). */
function placeCampCat(after, cat) {
  const old = after.parentNode && after.parentNode.querySelector(':scope > .cat-chip');
  if (old) old.remove();
  const chip = campCatChip(cat);
  if (chip) after.after(chip);
}
/** Pemilih kategori: <select> (— / pilihan tetap / Lainnya…) + kotak teks untuk Lainnya. value() = teks kategori. */
function createCampCatPicker(current = '') {
  const sel = el('select', { 'aria-label': 'Kategori campaign' },
    el('option', { value: '' }, '—'), ...CAMP_CATEGORIES.map((c) => el('option', { value: c }, c)), el('option', { value: '*' }, 'Lainnya…'));
  const other = el('input', { maxlength: 20, placeholder: 'mis. Remake', 'aria-label': 'Kategori lain', class: 'cat-other-in' });
  const set = (v) => {
    const k = CAMP_CATEGORIES.includes(v);
    sel.value = !v ? '' : k ? v : '*';
    other.value = v && !k ? v : '';
    other.hidden = sel.value !== '*';
  };
  set(current);
  sel.addEventListener('change', () => { other.hidden = sel.value !== '*'; if (!other.hidden) other.focus(); });
  return { node: el('span', { class: 'cat-picker' }, sel, other), value: () => (sel.value === '*' ? other.value.trim() : sel.value), set };
}

/** Keterangan status & istilah (.stl[data-tip]) saat disorot / fokus; diklik = ke halamannya. Dipakai halaman wiki dan pratinjau editor. */
function initStatusTips(host) {
  const tip = el('div', { class: 'stl-tip', role: 'tooltip', hidden: true });
  document.body.append(tip);
  let on = null;
  const show = (t) => {
    on = t;
    const [head, ...rest] = t.dataset.tip.split('\n');
    tip.replaceChildren(el('strong', {}, head), ...(rest.length ? [el('div', {}, rest.join(' '))] : []));
    tip.hidden = false;
    const r = t.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${window.scrollY + r.bottom + 6}px`;
  };
  const hide = () => { tip.hidden = true; on = null; };
  const at = (e) => e.target.closest('.stl[data-tip]');
  host.addEventListener('mouseover', (e) => { const t = at(e); if (t) show(t); });
  host.addEventListener('mouseout', (e) => { if (at(e)) hide(); });
  host.addEventListener('focusin', (e) => { const t = at(e); if (t) show(t); });
  host.addEventListener('focusout', hide);
  document.addEventListener('click', hide); // di HP: diketuk = pindah ke halamannya
  window.addEventListener('scroll', () => { if (on && on.isConnected) show(on); else if (on) hide(); }, { passive: true, capture: true });
}

/**
 * Letakkan kotak kecil (.sel-pop) di dekat teks yang disorot. Layar sentuh / sempit: menempel di bawah layar (menu salin bawaan HP muncul
 * di dekat sorotan). Layar lebar: di atas sorotan, atau di bawahnya kalau tidak muat.
 */
function placeSelPop(pop, range) {
  const docked = window.matchMedia('(hover: none), (max-width: 720px)').matches;
  pop.classList.toggle('docked', docked);
  if (docked) { pop.style.left = ''; pop.style.top = ''; return; }
  const r = range.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  pop.style.left = `${window.scrollX + Math.max(8, Math.min(r.left + r.width / 2 - w / 2, document.documentElement.clientWidth - w - 8))}px`;
  pop.style.top = `${window.scrollY + (r.top - h - 8 > 0 ? r.top - h - 8 : r.bottom + 8)}px`;
}
