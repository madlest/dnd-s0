// dm.js — render() utama + sambungan socket. HARUS dimuat terakhir.
// Dimuat dm.html (skrip biasa, global bersama). Urutan: dm-core → dm-cards → dm-encounter → dm-requests → dm-campaign → dm.js (terakhir: connect).

// Laporan aksi pemain, pelajari skill & uang: dm-requests.js. Encounter: dm-encounter.js.
function render(state) {
  last = state;
  renderCampaign(state);
  if (dataTab) dataTab.render(state);
  const grid = $('chars');
  const key = JSON.stringify(state.rules);
  if (key !== rulesKey) {
    rulesKey = key; cards.clear(); grid.replaceChildren();
    const clsSel = $('clsSelect');
    const keep = clsSel.value;
    clsSel.replaceChildren(...Object.keys(state.rules.classes).filter((n) => !state.rules.hiddenClasses.includes(n)).map((n) => el('option', { value: n }, n)));
    if (keep) clsSel.value = keep;
  }

  const invOf = (id) => state.inventory[id] || [];
  const money = (state.campaign && (state.campaign.currencyShort || state.campaign.currencyName)) || 'G';
  const stOf = (type, id) => state.statuses[type][String(id)] || [];
  syncCards(grid, cards, state.characters.filter((c) => !c.archived),
    (ch) => { const c = createCharCard(ch, state.rules, send, { compact: true, showPlayer: true, dm: true, inventory: invOf(ch.id), statuses: stOf('char', ch.id), unlocks: state.unlocks, skillView: state.charSkills[ch.id], stats: state.charStats[ch.id], currency: money, campaign: state.campaign, wiki: !!state.campaign.hasWiki, askClass }); cardFoot(c, ch, state.playerCodes[ch.id]); return c; },
    (card, ch) => { card.update(ch, invOf(ch.id), stOf('char', ch.id), { unlocks: state.unlocks, skillView: state.charSkills[ch.id], stats: state.charStats[ch.id], currency: money, campaign: state.campaign, wiki: !!state.campaign.hasWiki }); cardFoot(card, ch, state.playerCodes[ch.id]); });
  renderArchive(state.characters.filter((c) => c.archived));

  renderTurnBar(state);
  renderTurnCard(state);
  renderTurnEffects(state);
  renderReports(state.reports || []);
  renderSkillRequests(state.skillRequests || []);
  renderWalletRequests(state.walletRequests || [], money);
  renderEncounterSelect(state);
  renderEncounterPanel(state);
  for (const ch of state.characters) if (cards.has(ch.id)) turnJoin(cards.get(ch.id), 'char', ch, state);

  // Musuh milik encounter yang dipilih
  const encId = selected === NO_ENC ? null : Number(selected);
  const enemies = selected === '' ? [] : state.enemies.filter((e) => (e.encounter_id ?? null) === encId);
  const enemyExtra = {
    chars: state.characters.filter((c) => !c.archived).map((c) => ({ id: c.id, name: c.char_name || c.id })),
    unlocks: state.bestiaryUnlocks || [],
  };
  syncCards($('enemies'), enemyCards, enemies,
    (en) => createEnemyCard(en, send, state.rules.statuses, stOf('enemy', en.id), enemyExtra),
    (card, en) => card.update(en, stOf('enemy', en.id), enemyExtra));
  for (const en of enemies) turnJoin(enemyCards.get(en.id), 'enemy', en, state);
  const alive = enemies.filter((e) => e.hp > 0).length;
  $('enemyCount').textContent = enemies.length ? `(${alive}/${enemies.length} hidup)` : '';
  $('enemyEmpty').hidden = enemies.length > 0 || selected === '';
  $('clearEnemies').hidden = !enemies.length;
  $('enemyForm').hidden = selected === '' || selected === NO_ENC; // musuh baru selalu masuk encounter
  const loose = selected === NO_ENC && enemies.length > 0;
  $('looseMove').hidden = !loose;
  if (loose) {
    const sel = $('looseTarget');
    const sig = JSON.stringify(state.encounters.map((e) => [e.id, e.name]));
    if (sel.dataset.sig !== sig) {
      const keep = sel.value;
      sel.replaceChildren(...state.encounters.map((e) => el('option', { value: String(e.id) }, e.name)), el('option', { value: 'new' }, '+ Encounter baru'));
      sel.dataset.sig = sig;
      sel.value = keep && [...sel.options].some((o) => o.value === keep) ? keep : sel.options[0].value;
    }
    $('looseNewName').hidden = sel.value !== 'new';
  }

  logOpts.charNames = Object.fromEntries(state.characters.map((c) => [c.id, c.char_name || c.id]));
  if (!logView) logView = createLogView($('log'), send, logOpts);
  logView.set(state.log);
  $('logClear').hidden = !state.log.length;
  renderUndo(state.undo);
  renderSync(state.sync);
  renderClassList(state.classlist);
}

/** Ringkasan sebelum ganti class (hanya baca). */
const askClass = (payload) => new Promise((resolve) => {
  socket.timeout(8000).emit('classPreview', payload, (err, res) => resolve(err ? { error: 'Server tidak merespons. Coba lagi.' } : res));
});

const { send, socket } = connect((state) => {
  if (state.role !== 'DM') { location.replace(homeOf(state.role)); return; }
  if (state.version) { $('appVersion').textContent = `Tracker v${state.version}`; $('syncBox').hidden = false; }
  if (state.sheetUrl) $('sheetLink').href = state.sheetUrl;
  $('sheetLink').hidden = !state.sheetUrl;
  render(state);
});
dataTab = createDataTab($('dataHost'), send);
if (last) dataTab.render(last);

// Alamat dari tombol Edit di wiki: #data/<jenis>/<nama> → tab Data + form entri itu; #karakter/<id> → kartu karakter.
function openFromHash() {
  const parts = location.hash.slice(1).split('/').map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  if (parts[0] === 'data' && parts[1]) {
    showTab(workspaceButtons.find((b) => b.getAttribute('aria-controls') === 'dataWorkspace'));
    dataTab.open(parts[1], parts.slice(2).join('/'));
  } else if (parts[0] === 'karakter' && parts[1]) {
    showTab(workspaceButtons.find((b) => b.getAttribute('aria-controls') === 'partyWorkspace'));
    const go = () => {
      const card = cards.get(parts[1]);
      if (!card) return false;
      const node = card.root || card.el || card.node || card;
      if (node instanceof Element) { node.scrollIntoView({ behavior: 'smooth', block: 'start' }); node.classList.remove('flash-form'); void node.offsetWidth; node.classList.add('flash-form'); }
      return true;
    };
    if (!go()) { let n = 0; const t = setInterval(() => { if (go() || ++n > 40) clearInterval(t); }, 100); }
  } else return;
  history.replaceState(null, '', location.pathname); // sekali pakai: muat ulang tidak membuka lagi
}
openFromHash();
window.addEventListener('hashchange', openFromHash);

socket.on('sync', renderSync);
$('refreshSources').addEventListener('click', async (e) => {
  e.target.disabled = true;
  e.target.textContent = 'Menyegarkan…';
  const ok = await send('refreshSources', {});
  e.target.disabled = false;
  e.target.textContent = 'Segarkan sekarang';
  if (ok) toast('Class Lists & wiki disegarkan.');
});

// Tambah pemain: isi senjata & item awal class yang dipilih ditunjukkan dulu (sumbernya halaman class di wiki).
let kitSeq = 0;
function showKit() {
  const f = $('charForm').elements;
  const info = $('kitInfo');
  const mine = ++kitSeq;
  if (!f.kit.checked || !f.cls.value) { info.hidden = true; return; }
  socket.timeout(8000).emit('kitPreview', { cls: f.cls.value }, (err, res) => {
    if (mine !== kitSeq) return;
    info.hidden = !!err || !res.ok;
    if (info.hidden) return;
    const d = res.data;
    const list = [...d.items.map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`), ...(d.money ? [`${d.money} ${d.currency}`] : [])];
    const unknown = d.items.filter((i) => !i.known).map((i) => i.name);
    info.replaceChildren(el('strong', {}, `Senjata & item awal ${f.cls.value}: `),
      list.length ? `${list.join(', ')} (${d.slots} slot).` : 'belum ditulis di halaman class ini.',
      ...(unknown.length ? [el('span', { class: 'muted' }, ` Belum ada di tab Data → Item, jadi tanpa keterangan: ${unknown.join(', ')}.`)] : []));
  });
}
$('charForm').elements.cls.addEventListener('change', showKit);
$('charForm').elements.kit.addEventListener('change', showKit);
$('charAddPanel').addEventListener('toggle', () => { if ($('charAddPanel').open) showKit(); });

// Tambah pemain
$('charForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const v = (n) => f.elements[n].value;
  const dmPlayed = f.elements.dmPlayed.checked;
  if (await send('charAdd', { charName: v('charName'), playerName: v('playerName'), cls: v('cls'), level: v('level'), dmPlayed, kit: f.elements.kit.checked })) {
    f.reset();
    showKit();
    toast(dmPlayed ? 'Karakter DM ditambahkan. Mainkan lewat tombol "Mainkan" di kartunya.' : 'Pemain ditambahkan. Kode login ada di kartunya.');
  }
});

twoClick($('logClear'), 'Hapus semua', 'Yakin hapus semua log?', () => send('logRemove', { all: true }));

// Batalkan aksi DM terakhir (undo.js di server). Tidak bisa kalau sesudahnya ada perubahan lain (mis. Cast pemain).
function renderUndo(u) {
  $('undoBox').hidden = !u;
  if (!u) return;
  $('undoBtn').disabled = !u.ok;
  $('undoLabel').textContent = u.ok ? u.label : `${u.label} — tidak bisa dibatalkan lagi (ada perubahan sesudahnya)`;
  $('undoBox').classList.toggle('stale', !u.ok);
}
$('undoBtn').addEventListener('click', () => send('undo', {}));
