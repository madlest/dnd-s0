// dm-recap.js — "Ringkasan sesi" di kolom log DM: log satu sesi → markdown untuk note Session di HackMD (recap.js di server).
// Dimuat dm.html sebelum dm.js (memakai `send` dari dm.js saat tombol ditekan).

{
  const host = $('recapHost');
  let open = false;
  let res = null; // { markdown, from, to, count }
  let forPlayers = true;
  // ISO → nilai <input type="datetime-local"> (waktu browser).
  const local = (iso) => {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  async function load(range) {
    const r = await send('sessionRecap', { ...range, forPlayers });
    if (r && r.data) res = r.data;
    draw();
  }

  function draw() {
    if (!open) { host.replaceChildren(); return; }
    if (!res) { host.replaceChildren(el('p', { class: 'muted small' }, 'Memuat…')); return; }
    const from = el('input', { type: 'datetime-local', value: local(res.from), 'aria-label': 'Mulai' });
    const to = el('input', { type: 'datetime-local', value: local(res.to), 'aria-label': 'Selesai' });
    // Detik dibulatkan ke menit di kotak isian: "selesai" diberi +59 detik supaya log di menit terakhir ikut.
    const range = () => ({ from: new Date(from.value).toISOString(), to: new Date(new Date(to.value).getTime() + 59999).toISOString() });
    const who = el('input', { type: 'checkbox', checked: forPlayers || null });
    who.addEventListener('change', () => { forPlayers = who.checked; load(range()); });
    const area = el('textarea', { rows: 12, readonly: true, class: 'md-out', 'aria-label': 'Markdown ringkasan sesi' }, res.markdown);
    host.replaceChildren(el('div', { class: 'card recap-card' },
      el('p', {}, el('strong', {}, 'Ringkasan sesi'), el('span', { class: 'muted small' }, ` · ${res.count} log`)),
      el('p', { class: 'small muted' }, 'Bawaan: sesi terakhir (log terbaru mundur sampai jeda ≥ 4 jam). Ubah waktunya lalu tekan "Buat ulang".'),
      el('div', { class: 'recap-range' },
        el('label', { class: 'small' }, 'Mulai', from),
        el('label', { class: 'small' }, 'Selesai', to)),
      el('label', { class: 'check small' }, who, ' Versi untuk pemain (tanpa info DM-only: HP & aksi musuh, catatan)'),
      area,
      el('div', { class: 'admin-actions' },
        el('button', { type: 'button', onclick: () => load(range()) }, 'Buat ulang'),
        el('button', { type: 'button', class: 'primary', onclick: async () => {
          try { await navigator.clipboard.writeText(res.markdown); toast('Ringkasan disalin.'); } catch { area.select(); toast('Tekan Ctrl+C untuk menyalin.', 'error'); }
        } }, 'Salin'),
        el('button', { type: 'button', class: 'ghost', onclick: () => { open = false; draw(); } }, 'Tutup'))));
  }

  $('recapBtn').addEventListener('click', () => {
    open = !open;
    if (open) { res = null; draw(); load({}); } else draw();
  });
}
