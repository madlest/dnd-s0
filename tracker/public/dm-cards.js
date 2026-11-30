// dm-cards.js — bagian kartu karakter/musuh khusus DM: ikut/keluar giliran, kaki kartu (kode login, Mainkan, Arsipkan), panel arsip.
// Dimuat dm.html (skrip biasa, global bersama). Urutan: dm-core → dm-cards → dm-encounter → dm-requests → dm-campaign → dm.js (terakhir: connect).

/**
 * Baris "ikut giliran / tidak ikut giliran" di kartu karakter & musuh, untuk satu encounter.
 * Musuh yang dilihat bukan di encounter yang berjalan bisa langsung dipindah ke sana (sekaligus masuk giliran).
 */
function turnJoin(card, kind, row, state) {
  let box = card.root.querySelector('.turn-join');
  if (!box) {
    box = el('div', { class: 'turn-join' });
    card.root.insertBefore(box, card.root.querySelector('.char-foot'));
  }
  const encs = state.encounters;
  const running = encs.find((e) => e.state === 'berjalan');
  const picked = encs.find((e) => String(e.id) === selected);
  // Karakter: encounter yang berjalan (kalau ada). Musuh: encounter pemiliknya.
  const enc = kind === 'char' ? running || picked : encs.find((e) => e.id === row.encounter_id);
  const part = enc && enc.participants.find((p) => p.kind === kind && String(p.ref_id) === String(row.id));
  const moveTo = kind === 'enemy' && running && (!enc || running.id !== enc.id) ? running : null;
  const sig = JSON.stringify([enc && [enc.id, enc.name], part && part.id, moveTo && [moveTo.id, moveTo.name]]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.hidden = !enc && !moveTo;
  const parts = [];
  if (enc) {
    const btn = el('button', { type: 'button', class: 'ghost small' }, part ? 'Keluar giliran' : 'Masuk giliran');
    btn.addEventListener('click', () => {
      if (part) send('encRemovePart', { partId: part.id });
      else if (kind === 'char') send('encAddChar', { id: enc.id, charId: row.id });
      else send('encAddEnemy', { id: enc.id, enemyId: row.id });
    });
    parts.push(el('div', { class: 'turn-join-row' },
      el('span', { class: `small ${part ? 'turn-in' : 'turn-out'}` }, `${part ? 'Ikut giliran' : 'Tidak ikut giliran'} · ${enc.name}`), btn));
  }
  if (moveTo) {
    const move = el('button', { type: 'button', class: 'ghost small turn-move', title: 'Musuh dipindahkan ke encounter ini dan ikut gilirannya' }, `Pindah & masuk ke ${moveTo.name}`);
    move.addEventListener('click', async () => {
      if (await send('enemyMove', { id: row.id, encounterId: moveTo.id })) toast(`${row.name} pindah ke ${moveTo.name}.`);
    });
    parts.push(move);
  }
  box.replaceChildren(...parts);
}

/**
 * Bagian bawah kartu karakter (DM saja): kode login atau tanda "Dimainkan DM",
 * tombol Mainkan (karakter DM), ubah pemain/DM, dan Arsipkan (klik dua kali).
 * Dibuat ulang hanya kalau isinya berubah (supaya klik dua kali tidak terputus).
 */
function cardFoot(card, ch, code) {
  let foot = card.root.querySelector('.char-foot');
  if (!foot) { foot = el('div', { class: 'char-foot' }); card.root.append(foot); }
  const sig = JSON.stringify([ch.dm_played, code]);
  if (foot.dataset.sig === sig) return;
  foot.dataset.sig = sig;
  const archive = el('button', { type: 'button', class: 'ghost small danger' }, 'Arsipkan');
  twoClick(archive, 'Arsipkan', 'Yakin arsipkan?', async () => {
    if (await send('charArchive', { id: ch.id, archived: true })) toast(`${ch.char_name || ch.id} diarsipkan.`);
  });
  let renew = null;
  if (!ch.dm_played && code) {
    renew = el('button', { type: 'button', class: 'ghost small', title: 'Buat kode login baru. Kode lama langsung tidak berlaku dan semua perangkat yang memakainya keluar.' }, 'Ganti kode');
    twoClick(renew, 'Ganti kode', 'Yakin ganti kode?', () => send('charCodeRenew', { id: ch.id }));
  }
  foot.replaceChildren(...[
    ch.dm_played
      ? el('span', { class: 'chip chip-dm', title: 'Dimainkan DM: tanpa kode login pemain' }, ic('dice-5', 'Dimainkan DM'))
      : el('span', { class: 'code-chip small muted' }, code ? `Kode login: ${code}` : 'Belum ada kode login (tab Akses).'),
    renew,
    el('span', { class: 'grow' }),
    el('a', { class: 'button small ghost', href: `/pemain?as=${encodeURIComponent(ch.id)}&lihat=1`, target: '_blank', rel: 'noopener', title: 'Buka tampilan pemain karakter ini (tab baru, hanya melihat)' }, ic('eye', 'Lihat')),
    ch.dm_played ? el('a', { class: 'button small primary', href: `/pemain?as=${encodeURIComponent(ch.id)}`, target: '_blank', rel: 'noopener', title: 'Buka halaman pemain karakter ini (tab baru)' }, ic('player-play', 'Mainkan')) : null,
    el('button', {
      type: 'button', class: 'ghost small',
      title: ch.dm_played ? 'Kembalikan ke pemain (kode login berlaku lagi / dibuatkan)' : 'Jadikan karakter yang dimainkan DM (kode login pemain tidak bisa dipakai)',
      onclick: () => send('charSetDmPlayed', { id: ch.id, dmPlayed: !ch.dm_played }),
    }, ch.dm_played ? 'Jadikan pemain' : 'Jadikan karakter DM'),
    archive,
  ].filter(Boolean));
}

/** Daftar karakter yang diarsipkan: Pulihkan / Hapus permanen (klik dua kali). */
function renderArchive(list) {
  $('archivePanel').hidden = !list.length;
  $('archiveCount').textContent = list.length ? `(${list.length})` : '';
  const sig = JSON.stringify(list.map((c) => [c.id, c.char_name, c.class, c.level, c.player_name]));
  if ($('archiveList').dataset.sig === sig) return;
  $('archiveList').dataset.sig = sig;
  $('archiveList').replaceChildren(...list.map((c) => {
    const del = el('button', { type: 'button', class: 'ghost small danger' }, 'Hapus permanen');
    twoClick(del, 'Hapus permanen', 'Yakin? Tidak bisa dibatalkan', async () => {
      if (await send('charDelete', { id: c.id })) toast(`${c.char_name || c.id} dihapus permanen.`);
    });
    return el('li', {},
      el('span', { class: 'grow' }, el('strong', {}, c.char_name || c.id), ` · ${c.class} Lv ${c.level}${c.player_name ? ` · ${c.player_name}` : ''}${c.dm_played ? ' · DM' : ''}`),
      el('button', { type: 'button', class: 'small', onclick: () => send('charArchive', { id: c.id, archived: false }) }, 'Pulihkan'),
      del);
  }));
}
