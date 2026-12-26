// dm-campaign.js — status sumber (Sheet, Class Lists) & panel Campaign (ubah, buat campaign baru).
// Dimuat dm.html (skrip biasa, global bersama). Urutan: dm-core → dm-cards → dm-encounter → dm-requests → dm-campaign → dm.js (terakhir: connect).

// Status baca note Class Lists (DM saja).
function renderClassList(st) {
  const box = $('clBox');
  box.hidden = !st;
  if (!st) return;
  $('syncBox').hidden = false;
  const ok = !st.error;
  $('clDot').className = `sync-dot ${ok ? 'ok' : 'bad'}`;
  const t = st.lastOk ? new Date(st.lastOk).toLocaleTimeString('id-ID') : '—';
  const c = st.counts ? `${st.counts.classes} class, ${st.counts.skills} skill, ${st.counts.boosts} boost` : 'belum ada data';
  $('clText').textContent = st.owner === 'tracker' ? `Class Lists disimpan di tracker (${c}) — edit di wiki → Class`
    : ok ? `Class Lists terbaca ${t} (${c})` : `${st.error} (terakhir benar ${t}, ${c})`;
  $('clWarnBox').hidden = !st.warnings.length;
  $('clWarnSum').textContent = `${st.warnings.length} hal perlu dicek di Class Lists`;
  $('clWarn').replaceChildren(...st.warnings.map((w) => el('li', {}, w)));
}

// Status sinkron Google Sheets (DM saja).
function renderSync(st) {
  const line = $('syncText').parentElement;
  line.hidden = !st;
  if (!st) { $('syncWarnBox').hidden = true; return; }
  $('syncBox').hidden = false;
  const ok = !st.error;
  $('syncDot').className = `sync-dot ${ok ? 'ok' : 'bad'}`;
  const t = st.lastOk ? new Date(st.lastOk).toLocaleTimeString('id-ID') : '—';
  $('syncText').textContent = ok ? `Salinan Sheet diperbarui ${t}` : `Salinan Sheet gagal diperbarui: ${st.error} (terakhir berhasil ${t})`;
  $('syncWarnBox').hidden = !st.warnings.length;
  $('syncWarnSum').textContent = `${st.warnings.length} peringatan Sheet`;
  $('syncWarn').replaceChildren(...st.warnings.map((w) => el('li', {}, w)));
}

// ===== Campaign =====
let campCat = null;
function renderCampaign(state) {
  const c = state.campaign;
  if (!c) return;
  $('campName').textContent = c.name;
  placeCampCat($('campName'), c.category);
  if (!campCat) { campCat = createCampCatPicker(c.category); $('campCatHost').replaceWith(campCat.node); }
  document.title = `Dashboard DM — ${c.name}`;
  const f = $('campForm');
  if (!f.contains(document.activeElement)) {
    f.elements.name.value = c.name;
    f.elements.currencyName.value = c.currencyName;
    f.elements.currencyShort.value = c.currencyShort;
    for (const k of ['invSlots', 'restCost', 'longRestCost']) f.elements[k].value = c[k];
    campCat.set(c.category);
  }
  if (c.world) $('campNewWorld').options[0].textContent = `Dunia yang sama (${c.world.name})`;
  $('dmCodes').replaceChildren(...(state.dmCodes || []).flatMap((code, i) => [i ? ', ' : '', el('code', {}, code)]));
}
$('campForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  send('campaignEdit', { invSlots: f.elements.invSlots.value, restCost: f.elements.restCost.value, longRestCost: f.elements.longRestCost.value,
    name: f.elements.name.value, currencyName: f.elements.currencyName.value, currencyShort: f.elements.currencyShort.value, category: campCat ? campCat.value() : undefined });
});
$('campNewForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const res = await send('campaignCreate', { name: f.elements.name.value, world: f.elements.world.value, worldName: f.elements.worldName.value });
  if (!res || !res.data) return;
  $('campNewName').textContent = f.elements.name.value.trim();
  $('campNewCode').textContent = res.data.code;
  $('campNew').hidden = false;
  f.reset();
  $('campNewWorldNameBox').hidden = true;
});
$('campNewWorld').addEventListener('change', (e) => { $('campNewWorldNameBox').hidden = e.target.value !== 'new'; });
$('campOpen').addEventListener('click', () => switchCode($('campNewCode').textContent));
