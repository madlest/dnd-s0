// player.js — skrip halaman player.html (dipisah dari HTML supaya CSP bisa melarang skrip inline).
function revealHistory() {
  if (location.hash === '#history') document.getElementById('history').open = true;
}
window.addEventListener('hashchange', revealHistory);
document.querySelector('a[href="#history"]').addEventListener('click', () => { document.getElementById('history').open = true; });
revealHistory();
let card = null;
let learnBox = null; // kotak "Pelajari skill"
let logView = null; // riwayat: + "Tampilkan lebih lama"
const FOE_OPEN = new Set(); // musuh yang deskripsinya sedang dibuka (bertahan walau daftar digambar ulang)
let rulesKey = '';
let last = null;
const repForm = document.getElementById('report');
// Pilihan status di laporan: status umum + status khusus class-ku.
attachStatusPicker(repForm.elements.status, () => (last ? last.rules.statuses || [] : [])
  .filter((d) => !(d.classes || []).length || d.classes.includes(last.character.class)), { wrapClass: 'grow' });
// DM memainkan karakter (karakter "Dimainkan DM"): /pemain?as=K5. Aksi langsung diterapkan.
const asId = new URLSearchParams(location.search).get('as') || '';
const viewAs = new URLSearchParams(location.search).get('lihat') === '1';
let dmMode = false;
function enterDmMode() {
  dmMode = true;
  document.getElementById('dmBanner').hidden = false;
  document.getElementById('repHint').textContent = 'Isi dari hasil di meja. Kamu DM: langsung diterapkan.';
  document.getElementById('repSubmit').textContent = 'Terapkan';
}
const moneyOf = (st) => (st.campaign && (st.campaign.currencyShort || st.campaign.currencyName)) || 'G';
const inEncounter = () => last && last.encounter && last.encounter.order.some((x) => x.me);

// Jenis aksi: Serang (damage) · Bantu (heal) · Interaksi (catatan + dadu, tanpa angka).
const REP_TYPE = {
  damage: { title: 'Serang', amount: 'Damage', note: 'Catatan (opsional) ', ph: 'mis. mengincar kaki, dari balik tiang' },
  heal: { title: 'Bantu', amount: 'Heal', note: 'Catatan (opsional) ', ph: 'mis. membalut luka di lengan' },
  interaksi: { title: 'Interaksi', amount: '', note: 'Apa yang kamu lakukan? ', ph: 'mis. membujuk penjaga agar membuka gerbang' },
};
/** Tampilkan kolom sesuai jenis aksi. keepTarget = target dipilih pemain (jangan diganti otomatis). */
function applyRepType(kind, keepTarget) {
  const t = REP_TYPE[kind];
  const inter = kind === 'interaksi';
  repForm.elements.jenis.value = kind;
  document.getElementById('repEffect').hidden = inter;
  syncHit();
  document.getElementById('repAmountLabel').textContent = t.amount;
  repForm.elements.note.required = inter;
  document.getElementById('repNoteLabel').firstChild.textContent = t.note;
  repForm.elements.note.placeholder = t.ph;
  const skill = repForm.dataset.fromSkill;
  document.getElementById('repTitle').textContent = skill ? `Aksi: ${skill}` : `Aksi: ${t.title}`;
  if (!keepTarget && last) {
    const order = last.encounter.order;
    const me = order.find((x) => x.me);
    const foe = order.find((x) => x.kind === 'enemy');
    repForm.elements.target.value = String((kind === 'heal' ? me : foe || order[0]).id);
  }
}
/** Meleset → kolom angka/status tidak perlu diisi. */
function syncHit() {
  const miss = repForm.elements.hit.value === '0';
  repForm.querySelectorAll('#repEffect .rep-num').forEach((l) => { l.hidden = miss; });
}
repForm.querySelectorAll('input[name=hit]').forEach((r) => r.addEventListener('change', syncHit));
repForm.querySelectorAll('input[name=jenis]').forEach((r) => r.addEventListener('change', () => applyRepType(r.value, repForm.dataset.pinned === '1')));

/**
 * Buka formulir aksi (tombol Aksi, atau setelah Cast skill). Hanya saat ikut encounter berjalan.
 * skillName kosong = aksi biasa; targetId = musuh yang dipilih dari daftar.
 */
function openReport(skillName, kind = 'damage', targetId) {
  if (!inEncounter()) return;
  const order = last.encounter.order;
  repForm.dataset.fromSkill = skillName || '';
  repForm.dataset.pinned = targetId != null ? '1' : '';
  const sel = repForm.elements.target;
  sel.replaceChildren(...order.map((x) => el('option', { value: String(x.id) }, `${x.name}${x.me ? ' (kamu)' : x.kind === 'enemy' ? ' (musuh)' : ''}`)));
  if (targetId != null) sel.value = String(targetId);
  repForm.elements.hit.value = '1';
  for (const n of ['amount', 'status', 'turns', 'note', 'roll']) repForm.elements[n].value = '';
  applyRepType(kind, targetId != null);
  repForm.hidden = false;
  repForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  (kind === 'interaksi' ? repForm.elements.note : repForm.elements.amount).focus({ preventScroll: true });
}
// Pemain mengganti target sendiri → jangan diganti otomatis saat jenis aksi diubah.
repForm.elements.target.addEventListener('change', () => { repForm.dataset.pinned = '1'; });

repForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = repForm.elements;
  if (dmMode) {
    // DM: langsung terapkan lewat Aksi cepat (pelaku = karakter ini).
    const me = last.encounter.order.find((x) => x.me);
    if (f.jenis.value === 'interaksi') {
      const ok = await send('encAction', { id: last.encounter.id, actorPartId: me ? me.id : null, targetPartId: f.target.value,
        kind: 'interaksi', note: f.note.value, roll: f.roll.value }); // status: pasang dari kartu bila perlu (kolom efek tersembunyi)
      if (ok) { repForm.hidden = true; toast('Interaksi dicatat.'); }
      return;
    }
    if (f.hit.value !== '1') { repForm.hidden = true; toast('Meleset — tidak ada perubahan.'); return; }
    const done = await send('encAction', {
      id: last.encounter.id, actorPartId: me ? me.id : null, targetPartId: f.target.value,
      kind: f.jenis.value === 'heal' ? 'heal' : 'damage', amount: f.amount.value, status: f.status.value, turns: f.turns.value,
    });
    if (done) { repForm.hidden = true; toast('Aksi diterapkan.'); }
    return;
  }
  const kind = f.jenis.value;
  const skill = repForm.dataset.fromSkill || { damage: 'Serangan', heal: 'Bantuan', interaksi: 'Interaksi' }[kind];
  const ok = await send('actionReport', {
    skill, targetPartId: f.target.value, hit: f.hit.value === '1', kind,
    amount: f.amount.value, status: f.status.value, turns: f.turns.value, note: f.note.value, roll: f.roll.value,
  });
  if (ok) { repForm.hidden = true; toast('Laporan dikirim ke DM.'); }
});
document.getElementById('repClose').addEventListener('click', () => { repForm.hidden = true; });

const REP_STATE = { menunggu: 'menunggu DM', diterapkan: 'diterapkan', ditolak: 'ditolak' };
function renderReports(reports) {
  const box = document.getElementById('myReports');
  box.hidden = !reports.length;
  if (!reports.length) return;
  box.replaceChildren(el('div', { class: 'section-title small-title' }, 'Laporanmu'),
    el('ul', {}, ...reports.map((r) => el('li', {},
      el('span', { class: 'grow' }, r.kind === 'interaksi'
        ? `Interaksi → ${r.target}: “${r.note}”${r.roll != null ? ` · dadu ${r.roll}` : ''}`
        : `${r.skill} → ${r.target}: ${r.hit ? [r.amount ? `${r.kind === 'heal' ? 'heal' : 'dmg'} ${r.amount}` : '', r.status].filter(Boolean).join(', ') || 'kena' : 'meleset'}${r.roll != null ? ` · dadu ${r.roll}` : ''}`),
      el('span', { class: `chip rep-${r.state}` }, REP_STATE[r.state])))));
}

/** Urutan giliran encounter yang sedang berjalan (hanya nama & giliran). */
function renderTurn(enc) {
  const box = document.getElementById('turn');
  box.hidden = !enc;
  if (!enc) { repForm.hidden = true; return; }
  const cur = enc.order.find((x) => x.current);
  const mine = cur && cur.me;
  box.classList.toggle('my-turn', !!mine);
  box.replaceChildren(
    el('div', { class: 'turn-title' },
      el('strong', {}, ic('swords', enc.name)), ' ', el('span', { class: 'chip' }, `Ronde ${enc.round}`),
      mine ? el('span', { class: 'chip chip-me' }, 'Giliranmu!') : cur ? el('span', { class: 'muted small' }, ` Giliran: ${cur.name}`) : ''),
    el('ol', { class: 'turn-order' }, ...enc.order.map((x) =>
      el('li', { class: [x.current ? 'current' : '', x.me ? 'me' : '', x.kind === 'enemy' ? 'enemy' : ''].filter(Boolean).join(' ') || null }, x.name))),
    enc.order.some((x) => x.me)
      ? el('div', { class: 'turn-actions' }, el('button', { type: 'button', class: mine ? 'primary small' : 'small', onclick: () => openReport('') }, dmMode ? ic('sword', 'Aksi') : ic('sword', 'Aksi (lapor ke DM)')))
      : '',
  );
  if (!enc.order.some((x) => x.me)) repForm.hidden = true;
}


// ===== Tab Karakter / Party =====
function showPlayerTab(party) {
  document.getElementById('tabChar').setAttribute('aria-pressed', String(!party));
  document.getElementById('tabParty').setAttribute('aria-pressed', String(party));
  document.getElementById('partyView').hidden = !party;
  document.querySelector('.p-left').hidden = party;
  document.querySelector('.p-right').hidden = party;
  document.getElementById('tabLinks').hidden = party;
  try { localStorage.setItem('p.tab', party ? 'party' : 'char'); } catch { /* abaikan */ }
}
document.getElementById('tabChar').addEventListener('click', () => showPlayerTab(false));
document.getElementById('tabParty').addEventListener('click', () => showPlayerTab(true));
try { if (localStorage.getItem('p.tab') === 'party') showPlayerTab(true); } catch { /* abaikan */ }
for (const a of document.querySelectorAll('#tabLinks a')) a.addEventListener('click', () => showPlayerTab(false));

/** Meter kecil hanya-baca (tab Party). */
function miniMeter(label, kind, v, max, temp = 0) {
  const pct = (n) => (max ? (n / Math.max(max, v + temp)) * 100 : 0);
  return el('div', { class: 'mini-meter' },
    el('div', { class: 'label' }, el('span', {}, label), el('span', { class: 'v' }, String(v), temp ? el('span', { class: 'temp-plus', title: 'Temp HP' }, ` +${temp}`) : '', ` / ${max}`)),
    el('div', { class: `bar ${kind}` }, el('div', { style: `width:${pct(v)}%` }), temp ? el('div', { class: 'temp-fill', style: `width:${pct(temp)}%` }) : ''));
}
let partySig = '';
function renderParty(state) {
  const party = state.party || [];
  document.getElementById('partyCount').textContent = party.length ? `(${party.length})` : '';
  const sig = JSON.stringify(party);
  if (sig === partySig) return;
  partySig = sig;
  const defs = new Map((state.rules.statuses || []).map((d) => [d.name, d]));
  document.getElementById('partyGrid').replaceChildren(...(party.length ? party.map((m) => el('article', { class: 'card party-card' },
    el('div', { class: 'party-title' }, el('h3', {}, m.name),
      m.wiki && state.campaign && state.campaign.hasWiki ? el('a', { class: 'button small ghost', href: `/wiki#karakter-${encodeURIComponent(m.id)}`, title: 'Halaman wiki karakter ini' }, ic('book', 'Wiki')) : ''),
    el('div', { class: 'chips' },
      el('span', { class: 'chip' }, m.class), el('span', { class: 'chip' }, `Level ${m.level}`),
      m.dmPlayed ? el('span', { class: 'chip chip-dm' }, ic('dice-5', 'DM')) : m.player ? el('span', { class: 'chip' }, m.player) : ''),
    miniMeter('HP', 'hp', m.hp, m.hpMax, m.tempHp),
    state.rules.charge ? el('div', { class: 'mini-charges' }, 'Charge', m.charges.map(([v, max], i) => el('span', {}, `T${i + 1} `, el('b', {}, `${v}/${max}`)))) : miniMeter('MP', 'mp', m.mp, m.mpMax),
    m.statuses.length ? el('div', { class: 'st-list' }, m.statuses.map((r) => {
      const d = defs.get(r.status);
      const g = statusGroupOf(d);
      return el('span', { class: `st ${g.cls}`, title: [d ? d.category || g.label : '', d && d.desc].filter(Boolean).join(' — ') },
        el('b', {}, r.status), r.stack > 1 ? el('span', { class: 'st-n' }, `×${r.stack}`) : '',
        r.turns != null ? el('span', { class: 'st-t' }, `${r.turns} turn`) : '');
    })) : '',
    m.descr ? el('p', { class: 'party-desc' }, m.descr) : el('p', { class: 'party-desc muted small' }, 'Belum ada deskripsi.')))
    : [el('p', { class: 'muted' }, 'Belum ada teman se-party.')]));
}

// ===== Dompet: pengajuan Bayar / Kirim ke teman (DM menyetujui) =====
const WREQ_STATE = { pending: 'menunggu DM', approved: 'disetujui', rejected: 'ditolak', cancelled: 'dibatalkan' };
const WREQ_CLS = { pending: 'rep-menunggu', approved: 'rep-diterapkan', rejected: 'rep-ditolak', cancelled: 'muted' };
const wallet = (() => {
  const amountIn = el('input', { type: 'number', min: 1, max: 9999999, inputmode: 'numeric', class: 'qty', required: true, 'aria-label': 'Jumlah' });
  const kindSel = el('select', { 'aria-label': 'Jenis' });
  const noteIn = el('input', { maxlength: 300, placeholder: 'untuk apa? (mis. beli pedang)', 'aria-label': 'Keterangan' });
  const head = el('div', { class: 'wallet-head' });
  const list = el('ul');
  const form = el('form', { class: 'wallet-form', onsubmit: async (e) => {
    e.preventDefault();
    const v = kindSel.value;
    const ok = await send('walletRequest', v === 'bayar'
      ? { kind: 'bayar', amount: amountIn.value, note: noteIn.value }
      : { kind: 'kirim', toChar: v, amount: amountIn.value, note: noteIn.value });
    if (ok) { amountIn.value = ''; noteIn.value = ''; }
  } },
  el('label', {}, 'Jenis', kindSel),
  el('label', {}, 'Jumlah', amountIn),
  el('label', { class: 'grow' }, 'Keterangan', noteIn),
  el('button', { type: 'submit', class: 'primary' }, 'Ajukan ke DM'));
  const hint = el('p', { class: 'muted small' }, 'Pemakaian uang diajukan ke DM dulu. Boleh sampai minus (utang) kalau DM setuju.');
  const node = el('div', {}, el('div', { class: 'section-title' }, 'Dompet'), el('div', { class: 'card wallet-box' }, head, form, hint, list));
  let optSig = '';
  return {
    node,
    render(state) {
      const c = state.campaign || {};
      const cur = c.currencyShort || c.currencyName || 'G';
      const w = state.character.wallet || 0;
      head.replaceChildren(el('span', { class: 'muted small' }, c.currencyName || 'Uang'), el('strong', { class: w < 0 ? 'neg' : '' }, `${w} ${cur}${w < 0 ? ' (utang)' : ''}`));
      form.hidden = !!state.asDM; hint.hidden = !!state.asDM; // DM mengubah dompet langsung di dashboard
      const opts = [['bayar', 'Bayar / beli'], ...(state.party || []).map((m) => [m.id, `Kirim ke ${m.name}`])];
      const sig = JSON.stringify(opts);
      if (sig !== optSig) {
        optSig = sig;
        const keep = kindSel.value;
        kindSel.replaceChildren(...opts.map(([v, t]) => el('option', { value: v }, t)));
        if (opts.some(([v]) => v === keep)) kindSel.value = keep;
      }
      noteIn.required = kindSel.value === 'bayar';
      list.replaceChildren(...(state.walletRequests || []).map((r) => el('li', {},
        el('span', { class: 'grow' }, r.kind === 'kirim' ? `Kirim ${r.amount} ${cur} ke ${r.toName}` : `Bayar ${r.amount} ${cur}`,
          r.note ? el('span', { class: 'muted' }, ` — ${r.note}`) : '', r.dmNote ? el('span', { class: 'muted' }, ` · DM: “${r.dmNote}”`) : ''),
        el('span', { class: `chip ${WREQ_CLS[r.state]}` }, WREQ_STATE[r.state]),
        r.state === 'pending' && !state.asDM ? el('button', { type: 'button', class: 'ghost small', onclick: () => send('walletRequestCancel', { id: r.id }) }, 'Batalkan') : '')));
      list.hidden = !(state.walletRequests || []).length;
    },
    kindSel, noteIn,
  };
})();
wallet.kindSel.addEventListener('change', () => { wallet.noteIn.required = wallet.kindSel.value === 'bayar'; });
document.getElementById('walletHost').append(wallet.node);
// Catatan pribadi + bersama (realtime). "Lihat sebagai pemain": hanya catatan bersama, hanya baca.
document.getElementById('notesHost').append(createNotesCard({
  query: asId ? { as: asId, ...(viewAs ? { lihat: '1' } : {}) } : {}, viewOnly: viewAs }).node);

const { send } = connect((state) => {
  if (state.error) { toast(state.error, 'error'); return; }
  if (state.role !== 'Pemain') { location.replace(homeOf(state.role)); return; }
  if (state.asDM && !dmMode) enterDmMode(); // hanya kalau server memastikan ini memang DM
  if (state.viewAs) { document.getElementById('viewBanner').hidden = false; document.body.classList.add('view-as'); }

  // Buat ulang kartu hanya kalau aturan berubah; selain itu cukup update angka.
  const key = JSON.stringify(state.rules);
  if (!card || key !== rulesKey) {
    rulesKey = key;
    document.getElementById('invHost').replaceChildren(); // kartu dibuat ulang → inventory lama dibuang dulu
    card = createCharCard(state.character, state.rules, send, {
      inventory: state.inventory, statuses: state.statuses, stats: state.stats, currency: moneyOf(state), campaign: state.campaign,
      inventoryHost: document.getElementById('invHost'), // kolom kanan (atau di bawah skill di HP)
      onCast: (skill) => openReport(skill.name, /\bheal/i.test(skill.desc || '') ? 'heal' : 'damage'),
    });
    document.getElementById('char').replaceChildren(card.root);
  } else {
    card.update(state.character, state.inventory, state.statuses, { stats: state.stats, currency: moneyOf(state), campaign: state.campaign });
  }
  renderParty(state);
  wallet.render(state);
  const campName = state.campaign ? state.campaign.name : 'Tracker';
  if (!learnBox) { learnBox = createLearnBox(send); document.getElementById('learnHost').append(learnBox.node); }
  learnBox.render(state);
  document.getElementById('campTitle').textContent = campName;
  placeCampCat(document.getElementById('campTitle'), state.campaign && state.campaign.category);
  document.title = `${dmMode ? '[DM] ' : viewAs ? '[Lihat] ' : ''}${state.character.char_name} — ${campName}`;
  last = state;
  renderTurn(state.encounter);
  /** Nama musuh; musuh dari bestiary bisa diklik → deskripsi (atau "???" kalau DM belum membukanya). */
  function foeName(pt) {
    if (!pt.desc && !pt.descLocked) return el('span', { class: 'grow' }, pt.name);
    const d = el('details', { class: 'grow foe-info', open: FOE_OPEN.has(pt.id) || null },
      el('summary', {}, pt.name, el('span', { class: 'muted small' }, ' ⓘ')),
      pt.desc ? el('p', { class: 'inv-quote' }, `“${pt.desc}”`) : el('p', { class: 'inv-quote locked' }, '“???”'));
    d.addEventListener('toggle', () => { if (d.open) FOE_OPEN.add(pt.id); else FOE_OPEN.delete(pt.id); });
    return d;
  }
  const foes = (state.encounter?.order || []).filter((pt) => pt.kind === 'enemy');
  document.getElementById('foes').hidden = !foes.length;
  document.getElementById('foeList').replaceChildren(...foes.map((pt) =>
    el('li', { class: 'turn-row' },
      foeName(pt),
      pt.current ? el('span', { class: 'chip' }, 'Sedang giliran') : '',
      inEncounter() ? el('button', { type: 'button', class: 'small', 'aria-label': `Aksi ke ${pt.name}`, title: 'Serang, bantu, atau interaksi (bicara, bujuk, periksa, …)',
        onclick: () => openReport('', 'damage', pt.id) }, 'Aksi') : '')));
  renderReports(dmMode ? [] : state.reports || []);
  if (!logView) logView = createLogView(document.getElementById('log'), send);
  logView.set(state.log);
}, { query: asId ? { as: asId, ...(viewAs ? { lihat: '1' } : {}) } : {} });
