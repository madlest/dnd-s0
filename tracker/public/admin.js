// admin.js — skrip halaman admin.html (dipisah dari HTML supaya CSP bisa melarang skrip inline).
const $ = (id) => document.getElementById(id);

/** Tombol yang harus diklik dua kali (tanpa dialog browser). */
function twoClick(label, confirmLabel, cls, action) {
  const btn = el('button', { type: 'button', class: cls }, label);
  let armed = null;
  btn.addEventListener('click', () => {
    if (armed) { clearTimeout(armed); armed = null; setLabel(btn, label); action(); return; }
    setLabel(btn, confirmLabel);
    armed = setTimeout(() => { armed = null; setLabel(btn, label); }, 3000);
  });
  return btn;
}

function campaignCard(c) {
  const name = el('input', { value: c.name, maxlength: 60, 'aria-label': 'Nama campaign', class: 'grow' });
  name.addEventListener('change', () => send('campaignEdit', { id: c.id, name: name.value }));
  const cat = createCampCatPicker(c.category);
  const catSave = el('button', { type: 'button', class: 'small' }, 'Simpan kategori');
  catSave.addEventListener('click', () => send('campaignEdit', { id: c.id, category: cat.value() }));
  const dmName = (code) => {
    const input = el('input', { value: c.dmNames[code], maxlength: 40, placeholder: 'Nama DM', 'aria-label': `Nama DM untuk kode ${code}`, title: 'Tersimpan saat Enter atau pindah kotak' });
    input.addEventListener('change', () => send('dmCodeName', { code, name: input.value }));
    return input;
  };
  const codes = el('ul', { class: 'admin-codes' }, c.dmCodes.map((code) => el('li', {},
    dmName(code), el('code', {}, code),
    c.dmCodes.length > 1 ? twoClick('Cabut', 'Yakin?', 'ghost danger small', () => send('dmCodeRemove', { code })) : '')));
  return el('div', { class: `card admin-camp${c.archived ? ' archived' : ''}` },
    el('div', { class: 'admin-head' },
      name,
      campCatChip(c.category),
      c.archived ? el('span', { class: 'chip' }, 'Diarsipkan') : '',
      c.world ? el('span', { class: 'chip', title: 'Dunia (berbagi item, status, wiki)' }, ic('world', c.world.name)) : '',
      c.hasWiki ? el('span', { class: 'chip', title: 'Dunia ini punya wiki' }, 'Wiki') : ''),
    el('p', { class: 'small muted' },
      `${c.characters} karakter aktif · ${c.enemies} musuh · mata uang ${c.currencyName} (${c.currencyShort}) · dibuat ${c.createdAt.slice(0, 10)}`),
    el('div', { class: 'admin-actions' }, el('span', { class: 'small' }, 'Kategori:'), cat.node, catSave),
    el('div', { class: 'small' }, 'Kode DM:'), codes,
    el('div', { class: 'admin-actions' },
      el('button', { type: 'button', class: 'small', onclick: () => send('dmCodeAdd', { id: c.id }) }, '+ Kode DM'),
      el('button', { type: 'button', class: 'small', title: 'Keluar dari Admin lalu masuk dengan kode DM ini', onclick: () => switchCode(c.dmCodes[0]) }, 'Masuk sebagai DM'),
      c.world ? el('a', { class: 'button small ghost', href: `/wiki?dunia=${c.world.id}`, title: `Baca & edit wiki dunia "${c.world.name}" (dipakai semua campaign di dunia itu)` }, ic('book', 'Wiki dunia ini')) : '',
      c.archived
        ? el('button', { type: 'button', class: 'small', onclick: () => send('campaignEdit', { id: c.id, archived: false }) }, 'Pulihkan')
        : twoClick('Arsipkan', 'Yakin? Semua kodenya berhenti', 'ghost danger small', () => send('campaignEdit', { id: c.id, archived: true }))));
}

function guestRow(w) {
  const input = el('input', { value: w.guestSlug, maxlength: 40, placeholder: 'mis. project-s0', 'aria-label': `Alamat wiki tamu dunia ${w.name}`, class: 'grow' });
  const save = el('button', { type: 'button', class: 'small primary' }, w.guestSlug ? 'Simpan' : 'Nyalakan');
  save.addEventListener('click', () => send('worldGuest', { id: w.id, slug: input.value }));
  const url = w.guestSlug ? `${location.origin}/tamu/${w.guestSlug}` : '';
  const copy = el('button', { type: 'button', class: 'small ghost' }, ic('link', 'Salin link'));
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(url); toast('Link disalin.'); } catch { toast(url); } });
  return el('div', { class: 'card admin-camp' },
    el('div', { class: 'admin-head' }, el('strong', {}, ic('world', w.name)),
      el('span', { class: `chip${w.guestSlug ? ' ok' : ''}` }, w.guestSlug ? 'Menyala' : 'Mati')),
    el('div', { class: 'admin-actions' }, el('span', { class: 'small muted' }, `${location.origin}/tamu/`), input, save,
      w.guestSlug ? twoClick('Matikan', 'Yakin? Link berhenti', 'ghost danger small', () => send('worldGuest', { id: w.id, slug: '' })) : ''),
    w.guestSlug ? el('div', { class: 'admin-actions' }, el('a', { class: 'button small ghost', href: url, target: '_blank', rel: 'noopener' }, ic('external-link', 'Buka')), copy) : '');
}

let key = '';
const { send } = connect((state) => {
  if (state.role !== 'Admin') { location.replace(homeOf(state.role)); return; }
  const k = JSON.stringify([state.campaigns, state.worlds]);
  if (k === key) return;
  key = k;
  $('count').textContent = `(${state.campaigns.length})`;
  const ws = $('worldSel');
  const keep = ws.value;
  ws.replaceChildren(...state.worlds.map((w) => el('option', { value: String(w.id) }, w.name)), el('option', { value: 'new' }, 'Dunia baru…'));
  ws.value = [...ws.options].some((o) => o.value === keep) ? keep : 'new';
  $('worldNameBox').hidden = ws.value !== 'new';
  $('list').replaceChildren(...state.campaigns.map(campaignCard));
  $('guestList').replaceChildren(...state.worlds.map(guestRow));
});

$('worldSel').addEventListener('change', (e) => { $('worldNameBox').hidden = e.target.value !== 'new'; });
$('newForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const res = await send('campaignCreate', { name: f.elements.name.value, world: f.elements.world.value, worldName: f.elements.worldName.value });
  if (res && res.data) { toast(`Campaign dibuat. Kode DM: ${res.data.code}`); f.reset(); }
});
