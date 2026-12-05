// dm-encounter.js — encounter & giliran: pilihan encounter, panel encounter, bilah giliran header, panel Giliran kanan, aksi cepat, status massal, inisiatif, tambah/pindah musuh.
// Dimuat dm.html (skrip biasa, global bersama). Urutan: dm-core → dm-cards → dm-encounter → dm-requests → dm-campaign → dm.js (terakhir: connect).

// ===== Encounter =====
const STATE_LABEL = { persiapan: 'Persiapan', berjalan: 'Berjalan', selesai: 'Selesai' };

function renderEncounterSelect(state) {
  const sel = $('encSelect');
  const encs = state.encounters;
  const loose = state.enemies.some((e) => e.encounter_id == null);
  const valid = new Set([...encs.map((e) => String(e.id)), ...(loose ? [NO_ENC] : [])]);
  if (!valid.has(selected)) {
    const running = encs.find((e) => e.state === 'berjalan');
    selected = running ? String(running.id) : encs.length ? String(encs[encs.length - 1].id) : loose ? NO_ENC : '';
  }
  const sorted = [...encs].sort((a, b) => (b.is_default || 0) - (a.is_default || 0) || a.id - b.id); // "Penjelajahan" paling atas
  const opts = sorted.map((e) => el('option', { value: String(e.id) }, `${e.name}${e.state === 'berjalan' ? ' (berjalan)' : e.state === 'selesai' ? ' (selesai)' : ''}`));
  if (loose) opts.push(el('option', { value: NO_ENC }, 'Musuh tanpa encounter'));
  if (!opts.length) opts.push(el('option', { value: '' }, '— belum ada encounter —'));
  const sig = JSON.stringify(opts.map((o) => [o.value, o.textContent]));
  if (sel.dataset.sig !== sig) { sel.replaceChildren(...opts); sel.dataset.sig = sig; }
  sel.value = selected;
  // Pilihan encounter yang sama di tab Musuh.
  const sel2 = $('enemyEncSelect');
  if (sel2.dataset.sig !== sig) { sel2.replaceChildren(...opts.map((o) => o.cloneNode(true))); sel2.dataset.sig = sig; }
  sel2.value = selected;
}

function renderEncounterPanel(state) {
  const enc = state.encounters.find((e) => String(e.id) === selected);
  $('encPanel').hidden = !enc;
  if (!enc) return;
  if (document.activeElement !== $('encName')) $('encName').value = enc.name;
  if (document.activeElement !== $('encNotes')) $('encNotes').value = enc.notes;
  const paused = enc.is_default && enc.state === 'persiapan' && enc.round > 0;
  $('encState').textContent = paused ? 'Dijeda' : STATE_LABEL[enc.state];
  $('encState').className = `chip enc-state-${enc.state}`;
  $('encRound').textContent = enc.state === 'persiapan' && !paused ? 'Belum mulai' : `Ronde ${enc.round}`;
  $('encStart').textContent = paused ? 'Lanjutkan' : enc.state === 'berjalan' ? 'Mulai ulang' : 'Mulai';
  $('encStart').hidden = enc.is_default && enc.state === 'berjalan'; // jangan reset giliran di luar combat tanpa sengaja
  $('encDelete').hidden = !!enc.is_default;
  $('encName').readOnly = !!enc.is_default;
  $('encEnd').textContent = enc.is_default ? 'Jeda' : 'Selesai';
  $('encPrev').disabled = enc.state !== 'berjalan';
  $('encNext').disabled = enc.state !== 'berjalan';
  $('encEnd').hidden = enc.state !== 'berjalan';
  const other = state.encounters.find((e) => e.state === 'berjalan' && e.id !== enc.id);
  $('encHint').textContent = [
    enc.is_default ? 'Penjelajahan = giliran di luar combat (aksi & jalan). Dijeda otomatis saat combat dimulai, lanjut lagi saat combat selesai.' : '',
    other ? (other.is_default ? 'Menekan Mulai akan menjeda giliran "Penjelajahan".' : `Encounter "${other.name}" sedang berjalan; menekan Mulai di sini akan menyelesaikannya.`) : '',
    enc.state === 'berjalan' ? 'Giliran berikutnya: Sisa Turn status milik peserta yang gilirannya selesai berkurang 1.' : 'Isi inisiatif, lalu tekan Mulai. Pemain melihat urutan giliran (dengan nama musuh) selama encounter berjalan.',
  ].filter(Boolean).join(' ');

  const settings = document.querySelector('.initiative-settings');
  const phase = `${enc.id}/${enc.state}`;
  if (settings.dataset.phase !== phase) {
    settings.open = enc.state !== 'berjalan';
    settings.dataset.phase = phase;
  }
  const missing = enc.participants.filter((pt) => pt.initiative == null);
  $('initProgress').textContent = `Inisiatif terisi: ${enc.participants.length - missing.length} dari ${enc.participants.length}`;
  const guide = $('initGuide');
  guide.hidden = !missing.length;
  const nextId = missing.length ? String(missing[0].id) : '';
  if (guide.dataset.part !== nextId) {
    guide.dataset.part = nextId;
    $('initTotal').value = '';
  }
  $('initLabel').textContent = missing.length ? `Inisiatif ${missing[0].name}` : '';

  // Urutan giliran
  const enemyById = new Map(state.enemies.map((e) => [String(e.id), e]));
  $('turnList').replaceChildren(...enc.participants.map((pt) => {
    const enemy = pt.kind === 'enemy' ? enemyById.get(pt.ref_id) : null;
    const ini = el('input', { type: 'number', class: 'qty', value: pt.initiative ?? '', placeholder: '—', 'aria-label': `Inisiatif ${pt.name}`, inputmode: 'numeric' });
    ini.addEventListener('change', () => send('encSetInitiative', { partId: pt.id, initiative: ini.value }));
    const del = el('button', { type: 'button', class: 'ghost small', title: 'Keluarkan dari giliran', 'aria-label': 'Keluarkan dari giliran' }, icon('x'));
    del.addEventListener('click', () => send('encRemovePart', { partId: pt.id }));
    return el('li', { class: `turn-row${pt.id === enc.current_participant ? ' current' : ''}${enemy && enemy.hp <= 0 ? ' is-down' : ''}` },
      el('span', { class: 'turn-mark' }, pt.id === enc.current_participant ? icon('player-play-fill') : ''),
      el('span', { class: 'grow' }, pt.name, ' ', el('span', { class: `chip small ${pt.kind === 'enemy' ? 'chip-enemy' : ''}` }, pt.kind === 'enemy' ? 'Musuh' : 'Pemain'),
        enemy && enemy.hidden ? el('span', { class: 'hid-mark', title: 'Tersembunyi dari pemain' }, icon('eye-off')) : ''),
      ini, del);
  }));
  if (!enc.participants.length) $('turnList').replaceChildren(el('li', { class: 'muted small' }, 'Belum ada peserta.'));

  // Aksi cepat: pelaku ikut giliran sekarang (kecuali DM sedang memilih manual).
  const opt = (pt) => el('option', { value: String(pt.id) }, `${pt.name}${pt.kind === 'enemy' ? ' (musuh)' : ''}`);
  const actorSel = $('actActor');
  const targetSel = $('actTarget');
  const sig = JSON.stringify(enc.participants.map((p) => [p.id, p.name]));
  if (actorSel.dataset.sig !== sig) {
    const keepT = targetSel.value;
    actorSel.replaceChildren(el('option', { value: '' }, '(DM)'), ...enc.participants.map(opt));
    targetSel.replaceChildren(...enc.participants.map(opt));
    actorSel.dataset.sig = sig;
    // Status massal: kotak centang per peserta (pilihan lama dipertahankan).
    const keep = new Set([...document.querySelectorAll('#bulkTargets input:checked')].map((i) => i.value));
    $('bulkTargets').replaceChildren(...enc.participants.map((pt) => el('label', { class: `check bulk-t ${pt.kind}` },
      el('input', { type: 'checkbox', value: String(pt.id), 'data-kind': pt.kind, checked: keep.has(String(pt.id)) || null }),
      `${pt.name}${pt.kind === 'enemy' ? ' (musuh)' : ''}`)));
    // Pertahankan target sebelumnya kalau masih ada di encounter ini; kalau tidak, pilih peserta pertama.
    if ([...targetSel.options].some((o) => o.value === keepT)) targetSel.value = keepT;
    else if (targetSel.options.length) targetSel.selectedIndex = 0;
  }
  if (actorSel.dataset.turn !== String(enc.current_participant) && document.activeElement !== actorSel) {
    actorSel.value = enc.current_participant ? String(enc.current_participant) : '';
    actorSel.dataset.turn = String(enc.current_participant);
  }

  // Belum ikut giliran: pemain yang belum ikut + musuh milik encounter ini yang tadinya dikeluarkan.
  const inEnc = new Set(enc.participants.filter((p) => p.kind === 'char').map((p) => p.ref_id));
  const inEncFoes = new Set(enc.participants.filter((p) => p.kind === 'enemy').map((p) => String(p.ref_id)));
  const avail = state.characters.filter((c) => !c.archived && !inEnc.has(c.id));
  const outFoes = state.enemies.filter((e) => e.encounter_id === enc.id && !inEncFoes.has(String(e.id)));
  $('encAddChar').hidden = !avail.length && !outFoes.length;
  const keepAdd = $('encCharSelect').value;
  $('encCharSelect').replaceChildren(
    ...avail.map((c) => el('option', { value: `c:${c.id}` }, c.char_name || c.id)),
    ...outFoes.map((e) => el('option', { value: `e:${e.id}` }, `${e.name} (musuh)`)));
  if ([...$('encCharSelect').options].some((o) => o.value === keepAdd)) $('encCharSelect').value = keepAdd;
}

// Bilah giliran di header (encounter yang sedang berjalan).
let runningId = null;
function renderTurnBar(state) {
  const enc = state.encounters.find((e) => e.state === 'berjalan');
  runningId = enc ? enc.id : null;
  $('turnBar').hidden = !enc;
  if (!enc) return;
  const cur = enc.participants.find((p) => p.id === enc.current_participant);
  $('tbName').textContent = enc.name;
  $('tbRound').textContent = `Ronde ${enc.round}`;
  $('tbCurrent').textContent = cur ? cur.name : '—';
}
$('tbNext').addEventListener('click', () => runningId && send('encNext', { id: runningId }));

// Panel giliran di kolom kanan.
let defaultId = null;
function renderTurnCard(state) {
  const enc = state.encounters.find((e) => e.state === 'berjalan');
  const def = state.encounters.find((e) => e.is_default);
  defaultId = def ? def.id : null;
  const running = !!enc;
  $('tcPrev').hidden = !running; $('tcNext').hidden = !running; $('tcPause').hidden = !running;
  $('tcStartDefault').hidden = running || !def;
  if (!running) {
    $('tcRound').textContent = '';
    $('tcName').textContent = def && def.round > 0 ? 'Penjelajahan sedang dijeda.' : 'Belum ada giliran berjalan.';
    $('tcOrder').replaceChildren();
    $('tcStartDefault').textContent = def && def.round > 0 ? 'Lanjutkan Penjelajahan' : 'Mulai Penjelajahan';
    return;
  }
  $('tcRound').textContent = `Ronde ${enc.round}`;
  setLabel($('tcName'), enc.is_default ? 'Penjelajahan' : ic('swords', enc.name));
  $('tcPause').textContent = enc.is_default ? 'Jeda' : 'Selesai';
  const enemyById = new Map(state.enemies.map((e) => [String(e.id), e]));
  const dmChars = new Set(state.characters.filter((c) => c.dm_played).map((c) => c.id));
  $('tcOrder').replaceChildren(...enc.participants.map((pt) => {
    const enemy = pt.kind === 'enemy' ? enemyById.get(pt.ref_id) : null;
    return el('li', { class: [pt.id === enc.current_participant ? 'current' : '', pt.kind === 'enemy' ? 'enemy' : '', enemy && enemy.hp <= 0 ? 'down' : ''].filter(Boolean).join(' ') || null },
      el('span', { class: 'tc-name' }, pt.name, enemy && enemy.hidden ? el('span', { class: 'hid-mark', title: 'Tersembunyi dari pemain' }, icon('eye-off')) : ''),
      pt.kind === 'char' && dmChars.has(pt.ref_id) ? el('a', { class: 'tc-play', href: `/pemain?as=${encodeURIComponent(pt.ref_id)}`, target: '_blank', rel: 'noopener', title: 'Mainkan karakter DM ini', 'aria-label': 'Mainkan karakter DM ini' }, icon('player-play')) : '',
      pt.initiative != null ? el('span', { class: 'tc-ini muted small' }, String(pt.initiative)) : '');
  }));
}
// Efek status per turn yang menunggu (semi-otomatis): Terapkan (dadu: isi hasil lemparan) / Lewati.
// Digambar ulang hanya kalau daftarnya berubah (angka dadu yang sedang diketik tidak hilang).
let fxSig = '';
function renderTurnEffects(state) {
  const list = state.turnEffects || [];
  const sig = JSON.stringify(list);
  if (sig === fxSig) return;
  fxSig = sig;
  const box = $('tcFx');
  box.hidden = !list.length;
  if (!list.length) { box.replaceChildren(); return; }
  const signed = (p) => `${p.sign < 0 ? '−' : '+'}${p.dice ? `${p.dice.n}d${p.dice.d}${p.dice.mod ? (p.dice.mod > 0 ? `+${p.dice.mod}` : `−${-p.dice.mod}`) : ''}` : p.amount} ${p.stat.toUpperCase()}`;
  box.replaceChildren(
    el('div', { class: 'tc-fx-head' }, el('span', { class: 'small-title' }, ...ic('sparkles', `Efek status (${list.length})`)),
      list.length > 1 ? el('button', { type: 'button', class: 'ghost small', onclick: () => send('turnEffectResolve', { all: true, apply: false }) }, 'Lewati semua') : ''),
    ...list.map((fx) => {
      const rolls = [];
      const parts = fx.parts.map((p) => {
        if (!p.dice) return el('span', { class: `tc-fx-amt ${p.sign < 0 ? 'neg' : 'pos'}` }, signed(p));
        const max = p.dice.n * p.dice.d + p.dice.mod;
        const input = el('input', { type: 'number', class: 'qty tc-fx-roll', min: String(Math.max(0, p.dice.n + p.dice.mod)), max: String(max), inputmode: 'numeric',
          placeholder: `${p.dice.n}d${p.dice.d}`, title: `Hasil dadu ${signed(p)}`, 'aria-label': `Hasil dadu ${signed(p)} untuk ${fx.targetName}` });
        rolls.push(input);
        return el('span', { class: `tc-fx-amt ${p.sign < 0 ? 'neg' : 'pos'}` }, p.sign < 0 ? '−' : '+', input, ` ${p.stat.toUpperCase()}`);
      });
      const apply = el('button', { type: 'button', class: 'primary small', onclick: async () => {
        if (rolls.some((r) => r.value === '')) { toast('Isi hasil dadunya dulu.', 'error'); rolls.find((r) => r.value === '').focus(); return; }
        apply.disabled = true;
        await send('turnEffectResolve', { id: fx.id, apply: true, rolls: rolls.map((r) => r.value) });
        apply.disabled = false;
      } }, 'Terapkan');
      return el('div', { class: `tc-fx-row${fx.targetType === 'enemy' ? ' enemy' : ''}` },
        el('div', { class: 'tc-fx-who' }, el('strong', {}, fx.targetName), el('span', { class: 'muted small' }, ` · ${fx.status} · ${fx.timing} giliran${fx.active ? '' : ' (status sudah lepas)'}`)),
        el('div', { class: 'tc-fx-do' }, el('span', { class: 'tc-fx-parts' }, ...parts), apply,
          el('button', { type: 'button', class: 'ghost small', title: 'Lewati efek ini', onclick: () => send('turnEffectResolve', { id: fx.id, apply: false }) }, 'Lewati')));
    }));
}

$('tcNext').addEventListener('click', () => runningId && send('encNext', { id: runningId }));
$('tcPrev').addEventListener('click', () => runningId && send('encPrev', { id: runningId }));
$('tcPause').addEventListener('click', () => runningId && send('encEnd', { id: runningId }));
$('tcStartDefault').addEventListener('click', () => defaultId && send('encStart', { id: defaultId }));
$('tbPrev').addEventListener('click', () => runningId && send('encPrev', { id: runningId }));

// Encounter
$('encSelect').addEventListener('change', (e) => select(e.target.value));
$('enemyEncSelect').addEventListener('change', (e) => select(e.target.value));
$('encForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const name = f.elements.name.value;
  if (await send('encCreate', { name })) {
    f.reset();
    const created = last && [...last.encounters].reverse().find((x) => x.name === name.trim());
    if (created) select(created.id);
  }
});
const encId = () => Number(selected);
$('encName').addEventListener('change', (e) => send('encEdit', { id: encId(), name: e.target.value }));
$('encNotes').addEventListener('change', (e) => send('encEdit', { id: encId(), notes: e.target.value }));
$('encStart').addEventListener('click', () => send('encStart', { id: encId() }));
$('encNext').addEventListener('click', () => send('encNext', { id: encId() }));
$('encPrev').addEventListener('click', () => send('encPrev', { id: encId() }));
$('encEnd').addEventListener('click', () => send('encEnd', { id: encId() }));
attachStatusPicker($('actForm').elements.status, () => (last ? last.rules.statuses : []));
$('actForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const v = (n) => f.elements[n].value;
  const ok = await send('encAction', { id: encId(), actorPartId: v('actor') || null, targetPartId: v('target'), kind: v('kind'), amount: v('amount'), status: v('status'), turns: v('turns') });
  if (ok) {
    const t = $('actTarget').selectedOptions[0];
    toast(`${v('kind') === 'heal' ? 'Heal' : 'Damage'} diterapkan ke ${t ? t.textContent : 'target'}.`);
    f.elements.amount.value = '';
    f.elements.status.value = '';
    f.elements.turns.value = '';
  }
});

// ===== Status massal =====
const BULK_HINT = {
  add: ['Turn', 'min', 1, '∞', 'Pasang ke semua target. Turn kosong = tanpa batas. Status bertumpuk: +1 stack.'],
  remove: [null, null, null, null, 'Status kosong = lepas SEMUA status target (kecuali mekanik class).'],
  turns: ['± turn', 'min', -99, '+1 / −1', 'Angka positif menambah, negatif mengurangi (0 = lepas). Status kosong = semua status berdurasi.'],
  stack: ['± stack', 'min', -99, '+1 / −1', 'Positif menambah stack (sampai batas), negatif mengurangi (0 = lepas).'],
};
function bulkMode() {
  const [label, , min, ph, hint] = BULK_HINT[$('bulkOp').value];
  $('bulkNumLabel').hidden = !label;
  if (label) { $('bulkNumText').textContent = label; $('bulkNum').min = String(min); $('bulkNum').placeholder = ph; }
  $('bulkStatus').placeholder = $('bulkOp').value === 'remove' || $('bulkOp').value === 'turns' ? 'semua status' : '—';
  $('bulkHint').textContent = hint;
}
$('bulkOp').addEventListener('change', bulkMode);
bulkMode();
attachStatusPicker($('bulkStatus'), () => (last ? last.rules.statuses : []), { wrapClass: 'grow' });
document.querySelectorAll('#bulkForm [data-pick]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.pick;
  document.querySelectorAll('#bulkTargets input').forEach((i) => { i.checked = k === 'all' || i.dataset.kind === k; });
}));
$('bulkForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const op = $('bulkOp').value;
  const targets = [...document.querySelectorAll('#bulkTargets input:checked')].map((i) => Number(i.value));
  if (!targets.length) { toast('Pilih minimal satu target.', 'error'); return; }
  const num = $('bulkNum').value;
  const payload = { id: encId(), op, targets, status: $('bulkStatus').value };
  if (op === 'add') payload.turns = num;
  if (op === 'turns' || op === 'stack') payload.delta = num;
  if (await send('statusBulk', payload)) { $('bulkStatus').value = ''; $('bulkNum').value = ''; }
});

$('initGuide').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  if (form.hidden || form.dataset.saving) return;
  form.dataset.saving = '1';
  try {
    const ok = await send('encSetInitiative', { partId: form.dataset.part, initiative: $('initTotal').value });
    if (ok && !form.hidden) $('initTotal').focus();
  } finally {
    delete form.dataset.saving;
  }
});
$('encAddChar').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('encCharSelect').value;
  if (v.startsWith('c:')) send('encAddChar', { id: encId(), charId: v.slice(2) });
  else if (v.startsWith('e:')) send('encAddEnemy', { id: encId(), enemyId: v.slice(2) });
});
twoClick($('encDelete'), 'Hapus encounter', 'Yakin? Musuhnya ikut terhapus', () => send('encDelete', { id: encId() }));

$('enemyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const v = (n) => f.elements[n].value; // f.name = nama form, jadi pakai f.elements
  const encounterId = selected === NO_ENC ? null : encId();
  const ok = await send('enemyAdd', { name: v('name'), hpMax: v('hpMax'), mpMax: v('mpMax'), ac: v('ac'), count: v('count'), encounterId, defId: enemyDef ? enemyDef.id : null });
  if (ok) { f.reset(); setEnemyDef(null); f.elements.name.focus(); }
});
// Tambah dari bestiary: pilih nama → HP/MP/AC terisi (boleh diubah); stat, catatan & skill ikut dari bestiary.
let enemyDef = null;
function setEnemyDef(d) {
  enemyDef = d;
  $('enemyFromDef').textContent = d ? '· dari bestiary' : '';
}
attachPicker($('enemyName'), () => (last && last.bestiary || []).map((d) => ({
  name: d.name, id: d.id,
  desc: [d.category, `HP ${d.hpMax}`, d.mpMax != null ? `MP ${d.mpMax}` : '', d.ac != null ? `AC ${d.ac}` : '', d.skills.length ? `${d.skills.length} skill` : ''].filter(Boolean).join(' · '),
})), {
  emptyText: 'Tidak ada di bestiary — nama bebas tetap bisa dipakai.',
  onChoose: (pick) => {
    const d = (last.bestiary || []).find((x) => x.id === pick.id);
    if (!d) return;
    const f = $('enemyForm');
    f.elements.hpMax.value = d.hpMax;
    f.elements.mpMax.value = d.mpMax ?? '';
    f.elements.ac.value = d.ac ?? '';
    setEnemyDef(d);
  },
});
$('enemyName').addEventListener('input', () => { if (enemyDef && $('enemyName').value.trim() !== enemyDef.name) setEnemyDef(null); });

$('looseTarget').addEventListener('change', () => { $('looseNewName').hidden = $('looseTarget').value !== 'new'; });
$('looseMove').addEventListener('submit', async (e) => {
  e.preventDefault();
  const target = $('looseTarget').value;
  const newName = $('looseNewName').value;
  const before = last ? last.encounters.map((x) => x.id) : [];
  if (await send('enemyMove', { loose: true, encounterId: target, newName })) {
    $('looseNewName').value = '';
    const created = last && last.encounters.find((x) => !before.includes(x.id));
    select(target === 'new' && created ? created.id : target);
    toast('Musuh dipindahkan dan ikut giliran.');
  }
});

// Hapus semua musuh di encounter yang dipilih: klik dua kali (tanpa dialog browser).
twoClick($('clearEnemies'), 'Hapus semua', 'Yakin hapus semua?', () =>
  send('enemyRemove', { all: true, encounterId: selected === NO_ENC ? null : encId() }));
