// dm-requests.js — antrean yang menunggu DM: pelajari skill, pengajuan uang, laporan aksi pemain.
// Dimuat dm.html (skrip biasa, global bersama). Urutan: dm-core → dm-cards → dm-encounter → dm-requests → dm-campaign → dm.js (terakhir: connect).

/** Permintaan "Pelajari skill": Setujui (poin dikurangi, skill menempel) / Tolak, + catatan untuk pemain. */
function renderSkillRequests(reqs) {
  $('skillReqSection').hidden = !reqs.length;
  $('skillReqCount').textContent = reqs.length ? `(${reqs.length})` : '';
  const box = $('skillReqs');
  const sig = JSON.stringify(reqs.map((r) => [r.id, r.points, r.charName]));
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...reqs.map((r) => {
    const dmNote = el('input', { maxlength: 300, placeholder: 'Catatan untuk pemain (opsional)', 'aria-label': 'Catatan untuk pemain', class: 'grow' });
    const short = r.cost > r.points;
    return el('div', { class: 'report-row' },
      el('div', { class: 'report-text' },
        el('strong', {}, r.charName), ' ingin mempelajari ', el('strong', {}, r.names),
        el('span', { class: `chip small${short ? ' rep-miss' : ''}`, title: 'Harga / skill point karakter' }, `${r.cost} / ${r.points} poin`),
        r.note ? el('div', { class: 'rep-note' }, `“${r.note}”`) : ''),
      el('div', { class: 'report-edit skill-req-edit' }, dmNote,
        el('button', { type: 'button', class: 'primary small', disabled: short || null, title: short ? 'Skill point karakter tidak cukup' : '',
          onclick: () => send('skillRequestResolve', { id: r.id, approve: true, note: dmNote.value }) }, 'Setujui'),
        el('button', { type: 'button', class: 'ghost danger small', onclick: () => send('skillRequestResolve', { id: r.id, approve: false, note: dmNote.value }) }, 'Tolak')));
  }));
}

/** Pengajuan uang pemain: Bayar (mis. beli) / Kirim ke teman → Setujui (boleh jadi minus = utang) / Tolak. */
function renderWalletRequests(reqs, money) {
  $('walletReqSection').hidden = !reqs.length;
  $('walletReqCount').textContent = reqs.length ? `(${reqs.length})` : '';
  const box = $('walletReqs');
  const sig = JSON.stringify(reqs.map((r) => [r.id, r.wallet, r.charName, r.toName]));
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...reqs.map((r) => {
    const dmNote = el('input', { maxlength: 300, placeholder: 'Catatan untuk pemain (opsional)', 'aria-label': 'Catatan untuk pemain', class: 'grow' });
    const after = r.wallet - r.amount;
    return el('div', { class: 'report-row' },
      el('div', { class: 'report-text' },
        el('strong', {}, r.charName), r.kind === 'kirim' ? ' ingin mengirim ' : ' ingin membayar ',
        el('strong', {}, `${r.amount} ${money}`), r.kind === 'kirim' ? [' ke ', el('strong', {}, r.toName)] : '',
        el('span', { class: `chip small${after < 0 ? ' rep-miss' : ''}`, title: 'Isi dompet sekarang → sesudah disetujui' }, ic('coin', `${r.wallet} → ${after}${after < 0 ? ' (utang)' : ''}`)),
        r.note ? el('div', { class: 'rep-note' }, `“${r.note}”`) : ''),
      el('div', { class: 'report-edit skill-req-edit' }, dmNote,
        el('button', { type: 'button', class: 'primary small', onclick: () => send('walletRequestResolve', { id: r.id, approve: true, note: dmNote.value }) }, 'Setujui'),
        el('button', { type: 'button', class: 'ghost danger small', onclick: () => send('walletRequestResolve', { id: r.id, approve: false, note: dmNote.value }) }, 'Tolak')));
  }));
}

function renderReports(reports) {
  $('reportsSection').hidden = !reports.length;
  $('reportCount').textContent = reports.length ? `(${reports.length})` : '';
  const box = $('reports');
  const sig = JSON.stringify(reports.map((r) => [r.id, r.charName, r.targetName]));
  if (box.dataset.sig === sig) return; // jangan hapus isian yang sedang diubah DM
  box.dataset.sig = sig;
  box.replaceChildren(...reports.map((r) => {
    const inter = r.kind === 'interaksi';
    const amount = inter ? null : el('input', { type: 'number', min: 0, max: 9999, value: r.amount, placeholder: '0', 'aria-label': r.kind === 'heal' ? 'Heal' : 'Damage' });
    const status = el('input', { value: r.status, maxlength: 40, placeholder: inter ? 'mis. Takut, Terpikat' : 'mis. Stun', 'aria-label': 'Status' });
    const statusBox = el('span', { class: 'st-name' }, status);
    attachStatusPicker(status, () => (last ? last.rules.statuses : []));
    const turns = el('input', { type: 'number', min: 1, max: 99, value: r.turns ?? '', placeholder: 'tanpa batas', 'aria-label': 'Lama status (turn); kosong = tanpa batas', title: 'Berapa turn status bertahan. Kosong = tanpa batas.' });
    /** Kotak isian berlabel (label kecil di atas, seperti form pemain). */
    const field = (label, input, cls = '') => el('label', { class: `rep-f ${cls}` }, el('span', {}, label), input);
    // Interaksi: tanpa damage/heal; DM boleh memasang status (kosong = diterima tanpa efek).
    const apply = el('button', { type: 'button', class: 'primary small' }, inter ? 'Terima' : r.hit ? 'Terapkan' : 'Oke (meleset)');
    apply.addEventListener('click', () => send('reportResolve', inter
      ? { id: r.id, apply: true, status: status.value, turns: turns.value }
      : r.hit ? { id: r.id, apply: true, amount: amount.value, status: status.value, turns: turns.value } : { id: r.id, apply: true }));
    const reject = el('button', { type: 'button', class: 'ghost danger small' }, 'Tolak');
    reject.addEventListener('click', () => send('reportResolve', { id: r.id, apply: false }));
    return el('div', { class: 'report-row' },
      el('div', { class: 'report-text' },
        el('strong', {}, r.reporter), ` — ${inter ? 'Interaksi' : r.skill} → `, el('strong', {}, r.target),
        inter ? el('span', { class: 'chip small rep-inter' }, 'interaksi') : el('span', { class: `chip small ${r.hit ? 'rep-kena' : 'rep-miss'}` }, r.hit ? 'kena' : 'meleset'),
        r.roll != null ? el('span', { class: 'chip small', title: 'Angka dadu dari meja' }, ic('dice-5', String(r.roll))) : '',
        el('span', { class: 'muted small' }, ` ${r.encounter}`),
        r.note ? el('div', { class: inter ? 'rep-note' : 'muted small' }, inter ? `“${r.note}”` : `Catatan: ${r.note}`) : ''),
      el('div', { class: 'report-edit' },
        inter || r.hit ? [
          amount ? field(r.kind === 'heal' ? 'Heal' : 'Damage', amount, 'num') : '',
          field(inter ? 'Pasang status (opsional)' : 'Status (opsional)', statusBox, 'grow'),
          field('Lama (turn)', turns, 'turns'),
        ] : el('span', { class: 'muted small grow' }, 'Meleset — tidak ada perubahan.'),
        el('div', { class: 'report-btns' }, apply, reject)));
  }));
}
