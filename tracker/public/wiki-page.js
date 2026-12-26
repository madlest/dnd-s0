// wiki-page.js — skrip halaman wiki.html (dipisah dari HTML supaya CSP bisa melarang skrip inline).
let list = { tree: [] };
const allPages = () => {
  const out = [];
  const walk = (nodes) => nodes.forEach((n) => { if (n.id) out.push(n); walk(n.children || []); });
  list.tree.forEach((c) => walk(c.children));
  return out;
};
const $ = (id) => document.getElementById(id);
// Nama campaign di judul (wiki per campaign).
let campName = '';
fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((me) => {
  if (!me || !me.campaign) return;
  campName = me.campaign;
  $('wikiTitle').textContent = `Wiki ${campName}`;
});

/**
 * Lipat bertingkat per heading (seperti Obsidian): setiap heading jadi <details>,
 * isinya semua elemen sampai heading berikutnya yang levelnya sama atau lebih tinggi.
 */
function foldHeadings(root) {
  const nodes = [...root.childNodes];
  root.replaceChildren();
  const stack = [{ level: 0, body: root }];
  for (const n of nodes) {
    const m = n.nodeType === 1 && /^H([1-6])$/.exec(n.tagName);
    if (!m) { stack[stack.length - 1].body.append(n); continue; }
    const level = Number(m[1]);
    while (stack[stack.length - 1].level >= level) stack.pop();
    const details = el('details', { class: `fold fold-h${level}`, open: true });
    const summary = el('summary');
    summary.append(n);
    const body = el('div', { class: 'fold-body' });
    details.append(summary, body);
    stack[stack.length - 1].body.append(details);
    stack.push({ level, body });
  }
}

/** Alamat: #<id catatan> atau #<id catatan>/<bagian> (bagian = id heading ala HackMD). */
const pageHref = (id, anchor) => `#${encodeURIComponent(id)}${anchor ? `/${encodeURIComponent(anchor)}` : ''}`;
function parseHash() {
  const h = location.hash.slice(1);
  const i = h.indexOf('/');
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  return i < 0 ? { id: dec(h), anchor: '' } : { id: dec(h.slice(0, i)), anchor: dec(h.slice(i + 1)) };
}

/**
 * Daftar isi H1–H3 yang bisa dilipat: heading yang punya sub-bagian jadi <details>.
 * Awalnya terlipat semua (kecuali kalau hanya ada satu judul utama).
 */
function buildToc(headings, pageId) {
  if (!headings || !headings.length) return null;
  const root = { children: [] };
  const stack = [{ level: 0, node: root }];
  for (const h of headings) {
    while (stack[stack.length - 1].level >= h.level) stack.pop();
    const node = { h, children: [] };
    stack[stack.length - 1].node.children.push(node);
    stack.push({ level: h.level, node });
  }
  const item = (n, depth) => {
    const a = el('a', { href: pageHref(pageId, n.h.id), class: `toc-l${n.h.level}` }, n.h.text);
    if (!n.children.length) return el('li', { class: 'toc-leaf' }, a);
    const d = el('details', { class: 'toc-fold', open: (depth === 0 && root.children.length === 1) || null });
    d.append(el('summary', {}, a), el('ul', {}, ...n.children.map((c) => item(c, depth + 1))));
    return el('li', {}, d);
  };
  return el('ul', { class: 'wiki-toc' }, ...root.children.map((c) => item(c, 0)));
}

/**
 * Daftar isi di dalam halaman (tempat [TOC]): kartu bernomor (1, 2 … / 1.1, 1.2 …), dua tingkat, dua kolom di layar lebar.
 * Kalau seluruh catatan berada di bawah satu judul utama, anak-anaknya yang jadi daftar.
 */
function buildInlineToc(headings, pageId) {
  if (!headings || !headings.length) return null;
  const root = { children: [] };
  const stack = [{ level: 0, node: root }];
  for (const h of headings) {
    while (stack[stack.length - 1].level >= h.level) stack.pop();
    const node = { h, children: [] };
    stack[stack.length - 1].node.children.push(node);
    stack.push({ level: h.level, node });
  }
  const top = root.children.length === 1 && root.children[0].children.length ? root.children[0].children : root.children;
  const link = (n, num, cls) => el('a', { href: pageHref(pageId, n.h.id), class: cls }, el('span', { class: 'toc-num' }, num), el('span', { class: 'toc-text' }, n.h.text));
  const list = el('ol', { class: 'toc-card-list' }, ...top.map((n, i) => el('li', {},
    link(n, String(i + 1), 'toc-main'),
    n.children.length ? el('ol', { class: 'toc-card-sub' }, ...n.children.map((c, j) => el('li', {}, link(c, `${i + 1}.${j + 1}`, 'toc-subl')))) : '')));
  const subCount = top.reduce((s, n) => s + n.children.length, 0);
  const d = el('details', { class: 'toc-card', open: true },
    el('summary', {}, ...ic('list', 'Daftar isi'), el('span', { class: 'toc-count' }, `${top.length} bagian${subCount ? ` · ${subCount} sub-bagian` : ''}`)),
    list);
  if (top.length >= 6) d.classList.add('toc-cols');
  return d;
}

/** Lompat ke bagian: buka semua lipatan di atasnya, gulir, lalu sorot sebentar. */
function goToAnchor(anchor) {
  if (!anchor) return;
  let target = document.getElementById(`h-${anchor}`);
  if (!target) {
    const want = `h-${anchor}`.toLowerCase();
    target = [...$('content').querySelectorAll('[id^="h-"]')].find((x) => x.id.toLowerCase() === want);
  }
  if (!target && /^extra-skill$/i.test(anchor)) target = document.getElementById('h-Unlockable-Skill'); // link lama
  if (!target) return;
  // Tandai bagian ini di daftar isi menu kiri (dan buka lipatannya).
  $('toc').querySelectorAll('a.active').forEach((a) => a.classList.remove('active'));
  const link = $('toc').querySelector(`a[href="${CSS.escape(pageHref(loadedId, target.id.slice(2)))}"]`);
  if (link) {
    link.classList.add('active');
    for (let p = link.parentElement; p && p !== $('toc'); p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    link.scrollIntoView({ block: 'nearest' });
  }
  for (let p = target.parentElement; p && p !== document.body; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
  target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  target.classList.remove('flash');
  void target.offsetWidth;
  target.classList.add('flash');
}

// ===== Pencarian & filter tag (seperti Obsidian) =====
// Indeks = isi semua catatan per bagian + tag, dari /api/wiki-index.
// Kotak cari: kata biasa (semua harus ada), "tag:rules" atau "#rules" = filter tag.
let index = null;
const activeTags = new Set();
const tagsOf = (id) => ((index || []).find((p) => p.id === id) || {}).tags || [];
const passTags = (id) => [...activeTags].every((t) => tagsOf(id).includes(t));

// ===== Tanda "Baru" / "Diperbarui" di menu kiri =====
// Sidik = isi halaman VERSI PENONTON INI dari indeks (blok DM/terkunci sudah dibuang di server), jadi DM mengedit bagian rahasia
// tidak memunculkan tanda untuk pemain; kunci yang dibuka = isi berubah = "Diperbarui". Disimpan di browser (localStorage
// wiki.seen:<me>); kunjungan pertama menganggap semua sudah dibaca. Menu Kompendium: halaman induk + semua anaknya.
let seen = null;
const seenKey = () => `wiki.seen:${list.me || list.role || ''}`;
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
function sigOf(id) {
  const p = (index || []).find((x) => x.id === id);
  if (!p || p.error) return null;
  const kids = ((list.tree.find((c) => c.data) || { children: [] }).children.find((t) => t.id === id) || { children: [] }).children;
  const all = [p, ...kids.map((c) => (index || []).find((x) => x.id === c.id)).filter(Boolean)];
  return fnv(JSON.stringify(all.map((x) => [x.title, x.locked ? 1 : 0, x.sections])));
}
function saveSeen() { try { localStorage.setItem(seenKey(), JSON.stringify(seen)); } catch { /* penuh / diblokir */ } }
function initSeen() {
  // Tunggu indeks DAN daftar menu (dimuat bersamaan): tanpa daftar, kunci & sidik Kompendium salah.
  if (seen || !index || !index.length || !list.me) return;
  try { seen = JSON.parse(localStorage.getItem(seenKey())); } catch { seen = null; }
  if (!seen || typeof seen !== 'object') { // pertama kali: semua dianggap sudah dibaca
    seen = {};
    for (const p of index) { const s = sigOf(p.id); if (s) seen[p.id] = s; }
    saveSeen();
  }
  if (loadedId) markSeen(loadedId, true);
}
/** 'baru' | 'diperbarui' | null */
function freshOf(id) {
  if (!seen || id === loadedId) return null;
  const s = sigOf(id);
  if (!s) return null;
  if (!(id in seen)) return 'baru';
  return seen[id] === s ? null : 'diperbarui';
}
function markSeen(id, quiet = false) {
  if (!seen) return;
  const s = sigOf(id);
  if (!s || seen[id] === s) return;
  seen[id] = s;
  saveSeen();
  if (!quiet) renderNav(loadedId);
}
function freshBadge(id) {
  const f = freshOf(id);
  const t = f === 'baru' ? 'Halaman baru' : 'Diperbarui sejak terakhir kamu baca';
  return f ? el('span', { class: `nav-fresh dot ${f}`, title: t, 'aria-label': t, role: 'img' }) : '';
}

async function loadIndex() {
  try {
    const r = await fetch('/api/wiki-index');
    if (!r.ok) throw new Error();
    index = (await r.json()).pages;
  } catch { index = []; }
  initSeen();
  renderTagBar();
  runSearch();
  renderNav(loadedId);
}

function parseQuery() {
  const tags = new Set(activeTags);
  const words = [];
  for (const w of $('q').value.toLowerCase().split(/\s+/).filter(Boolean)) {
    const m = /^(?:tag:#?|#)(.+)$/.exec(w);
    if (m) tags.add(m[1]); else words.push(w);
  }
  return { words, tags: [...tags] };
}

function tagChip(t, onClick) {
  return el('button', { type: 'button', class: `tag${activeTags.has(t) ? ' on' : ''}`, onclick: onClick, title: activeTags.has(t) ? 'Hapus filter tag' : 'Filter tag ini' }, `#${t}`);
}
function toggleTag(t) {
  if (activeTags.has(t)) activeTags.delete(t); else activeTags.add(t);
  renderTagBar();
  renderNav(loadedId);
  runSearch();
}
function renderTagBar() {
  const count = new Map();
  for (const p of index || []) for (const t of p.tags) count.set(t, (count.get(t) || 0) + 1);
  // Terlipat (rapi): urut terbanyak dulu, dua kolom sama lebar, jumlah rata kanan. Tag aktif tetap terlihat di judul lipatan.
  const tags = [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || a.localeCompare(b));
  $('tagBox').hidden = !tags.length;
  $('tagCount').textContent = tags.length ? `(${tags.length})` : '';
  $('tagBar').replaceChildren(...tags.map((t) => {
    const b = tagChip(t, () => toggleTag(t));
    b.append(el('span', { class: 'tag-n' }, count.get(t)));
    return b;
  }));
  $('tagOn').replaceChildren(...[...activeTags].map((t) => {
    const b = tagChip(t, (e) => { e.preventDefault(); toggleTag(t); });
    b.append(el('span', { class: 'tag-x', 'aria-hidden': 'true' }, icon('x')));
    b.title = 'Hapus filter tag';
    return b;
  }));
  $('pageTags').replaceChildren(...tagsOf(loadedId).map((t) => tagChip(t, () => toggleTag(t))));
}

/** Potongan teks di sekitar kata pertama yang cocok, kata yang cocok disorot. */
function snippet(text, words) {
  const low = text.toLowerCase();
  const at = Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0));
  const start = Number.isFinite(at) ? Math.max(0, at - 60) : 0;
  const cut = text.slice(start, start + 200);
  return highlight(`${start > 0 ? '…' : ''}${cut}${start + 200 < text.length ? '…' : ''}`, words);
}
function highlight(text, words) {
  if (!words.length) return [text];
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? el('mark', {}, part) : part));
}

function runSearch() {
  const { words, tags } = parseQuery();
  const searching = words.length > 0 || tags.length > 0;
  $('results').hidden = !searching;
  $('pageView').hidden = searching;
  if (!searching) return;
  if (!index) { $('resultsInfo').textContent = 'Memuat isi wiki…'; $('resultsList').replaceChildren(); return; }
  const pages = index.filter((p) => tags.every((t) => p.tags.includes(t)));
  const items = [];
  if (!words.length) {
    // Hanya tag: daftar catatan bertag itu.
    for (const p of pages) items.push(el('li', {}, el('a', { href: pageHref(p.id), class: 'res-title' }, p.title),
      el('div', { class: 'wiki-tags' }, ...p.tags.map((t) => el('span', { class: 'tag' }, `#${t}`)))));
    $('resultsTitle').textContent = `Tag ${tags.map((t) => `#${t}`).join(' ')}`;
    $('resultsInfo').textContent = `${pages.length} catatan.`;
  } else {
    const hits = [];
    pages.forEach((p, pi) => p.sections.forEach((s, si) => {
      const head = `${p.title} ${s.heading}`.toLowerCase();
      const hay = `${head} ${s.text.toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) return;
      const inHead = words.every((w) => s.heading.toLowerCase().includes(w)) ? 2 : words.some((w) => head.includes(w)) ? 1 : 0;
      hits.push({ p, s, score: inHead, pi, si });
    }));
    hits.sort((a, b) => b.score - a.score || a.pi - b.pi || a.si - b.si);
    const shown = hits.slice(0, 100);
    let last = null;
    for (const h of shown) {
      if (h.p !== last) { items.push(el('li', { class: 'res-note' }, h.p.title)); last = h.p; }
      items.push(el('li', {}, el('a', { href: pageHref(h.p.id, h.s.id), class: 'res-hit' },
        el('span', { class: 'res-title' }, ...highlight(h.s.heading || h.p.title, words)),
        h.s.text ? el('span', { class: 'res-snip' }, ...snippet(h.s.text, words)) : null)));
    }
    $('resultsTitle').textContent = 'Hasil pencarian';
    $('resultsInfo').textContent = hits.length
      ? `${hits.length} bagian cocok${hits.length > shown.length ? ` (100 pertama ditampilkan)` : ''}.`
      : 'Tidak ada yang cocok.';
  }
  const broken = index.filter((p) => p.error).map((p) => p.title);
  if (broken.length) $('resultsInfo').textContent += ` Tidak bisa dicari: ${broken.join(', ')}.`;
  $('resultsList').replaceChildren(...items);
}

function closeSearch() {
  $('q').value = '';
  activeTags.clear();
  renderTagBar();
  renderNav(loadedId);
  runSearch();
}

/** Menu "Kompendium" (Class, Skill, …): satu baris per jenis + jumlah; aktif juga saat membuka entrinya. */
function renderDataNav(activeId) {
  const box = $('dataNav');
  const col = list.tree.find((c) => c.data);
  box.hidden = !col;
  if (!col) return;
  $('dataList').replaceChildren(...col.children.map((t) => {
    const on = t.id === activeId || (t.children || []).some((c) => c.id === activeId);
    return el('li', {}, el('a', { href: pageHref(t.id), class: `data-link${on ? ' active' : ''}${freshOf(t.id) ? ' fresh' : ''}` },
      el('span', { class: 'data-ico', 'aria-hidden': 'true' }, t.icon ? icon(t.icon) : '•'), el('span', { class: 'data-name' }, t.title),
      freshBadge(t.id), t.count != null ? el('span', { class: 'data-n' }, t.count) : ''));
  }));
}

/** Daftar catatan sebagai pohon folder (collection → dokumen → subdokumen). */
function renderNav(activeId) {
  renderDataNav(activeId);
  const ul = $('pages');
  if (!allPages().some((p) => !p.data)) {
    ul.replaceChildren(el('li', { class: 'muted small' }, list.error || 'Belum ada catatan untuk campaign ini.'));
    return;
  }
  const contains = (n) => n.id === activeId || (n.children || []).some(contains);
  // Filter tag: sembunyikan catatan tanpa tag itu (folder kosong ikut hilang).
  const visible = (n) => (n.id && passTags(n.id)) || (n.children || []).some(visible);
  const item = (n) => {
    if (activeTags.size && !visible(n)) return null;
    // Tanda: ikon kunci = note terkunci (pemain: belum dibuka); DM juga melihat "DM saja" & note khusus campaign.
    const badges = n.id ? [
      n.locked || n.visibility === 'terkunci' ? el('span', { class: 'nav-badge lock', title: n.locked ? 'Belum terbuka' : 'Note terkunci untuk pemain' }, icon('lock')) : '',
      n.visibility === 'dm' ? el('span', { class: 'nav-badge dm', title: 'Hanya DM yang melihat note ini' }, 'DM') : '',
      n.campaign ? el('span', { class: 'nav-badge', title: 'Hanya campaign ini' }, n.campaign) : '',
      freshBadge(n.id),
    ] : [];
    const link = n.id
      ? el('a', { href: `#${encodeURIComponent(n.id)}`, class: [n.id === activeId ? 'active' : '', freshOf(n.id) ? 'fresh' : ''].filter(Boolean).join(' ') || null }, n.title, ...badges)
      : el('span', { class: 'nav-folder-name' }, n.title); // folder (tanpa halaman)
    if (!n.children || !n.children.length) return el('li', {}, link);
    const d = el('details', { class: 'nav-folder', open: contains(n) || null });
    const kidFresh = !n.id && n.children.some(function f(c) { return (c.id && freshOf(c.id)) || (c.children || []).some(f); });
    d.append(el('summary', {}, link, kidFresh ? el('span', { class: 'nav-fresh dot', title: 'Ada yang baru di folder ini' }) : ''), el('ul', {}, ...n.children.map(item).filter(Boolean)));
    return el('li', {}, d);
  };
  ul.replaceChildren(...list.tree.filter((c) => !c.data).map((c) => {
    const kids = c.children.map(item).filter(Boolean);
    if (!c.title) return kids;
    const d = el('details', { class: 'nav-folder nav-collection', open: true });
    d.append(el('summary', {}, c.title), el('ul', {}, ...kids));
    return el('li', {}, d);
  }).flat());
}

let loadedId = null;

// ===== DM: buka / kunci lagi bagian wiki (per karakter, campaign ini, atau seluruh dunia) =====
/** Ringkasan "terbuka untuk": { world, campaign, chars } → teks. */
function openSummary(st, chars) {
  const names = (st.chars || []).map((id) => (chars.find((c) => c.id === id) || { name: id }).name);
  const parts = [st.world && 'seluruh dunia', st.campaign && 'semua karakter campaign ini', names.length && names.join(', ')].filter(Boolean);
  return parts.length ? `terbuka: ${parts.join(' · ')}` : 'belum dibuka';
}
/** Pilihan target + tombol Buka / Kunci lagi. payload = { lock } atau { page }. */
function unlockControls(payload, st, chars) {
  const sel = el('select', { 'aria-label': 'Buka untuk' },
    el('option', { value: 'campaign' }, 'Semua karakter campaign ini'),
    el('option', { value: 'world' }, 'Seluruh dunia (semua campaign)'),
    ...chars.map((c) => el('option', { value: `char:${c.id}` }, c.name)));
  const isOn = () => (sel.value === 'campaign' ? !!st.campaign : sel.value === 'world' ? !!st.world : (st.chars || []).includes(sel.value.slice(5)));
  const btn = el('button', { type: 'button', class: 'small' });
  const sync = () => setLabel(btn, isOn() ? ic('lock', 'Kunci lagi') : ic('lock-open', 'Buka'));
  sel.addEventListener('change', sync);
  sync();
  btn.addEventListener('click', async () => {
    const scope = sel.value.startsWith('char:') ? 'char' : sel.value;
    btn.disabled = true;
    try {
      const r = await fetch('/api/wiki-unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, scope, charId: scope === 'char' ? sel.value.slice(5) : undefined, unlock: !isOn() }) });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) { toast(res.error || 'Gagal.', 'error'); btn.disabled = false; return; }
      toast(res.message || 'Disimpan.');
      const y = window.scrollY;
      await show(loadedId);
      window.scrollTo(0, y);
    } catch { toast('Server tidak bisa dihubungi.', 'error'); btn.disabled = false; }
  });
  return el('span', { class: 'wiki-unlock' }, el('span', { class: 'muted' }, openSummary(st, chars)), el('span', { class: 'wiki-unlock-row' }, sel, btn));
}
function addUnlockControls(data) {
  const chars = data.chars || [];
  for (const box of $('content').querySelectorAll('.box-lock[data-lock]')) {
    const name = box.dataset.lock;
    const st = (data.locks || []).find((l) => l.name === name) || {};
    const label = box.querySelector(':scope > .box-label');
    if (label) label.append(unlockControls({ lock: name }, st, chars));
  }
  if (data.noteLock) {
    $('content').prepend(el('div', { class: 'wiki-note-lock' }, el('strong', {}, ic('lock', 'Note ini terkunci untuk pemain')), unlockControls({ page: data.id }, data.noteLock, chars)));
  } else if (data.visibility === 'dm') {
    $('content').prepend(el('div', { class: 'wiki-note-lock dm-only' }, el('strong', {}, ic('eye', 'Note ini hanya terlihat DM'))));
  }
}

async function show(id, anchor = '') {
  loadedId = id;
  renderNav(id);
  $('tocBox').hidden = true;
  const edit = $('edit');
  edit.hidden = true;
  $('move').hidden = true;
  if (!id) { $('title').textContent = 'Wiki'; $('content').replaceChildren(); $('info').textContent = ''; return; }
  $('openAll').hidden = $('closeAll').hidden = id === 'perawatan'; // halaman perawatan tanpa lipatan
  if (id === 'perawatan') { showMaintenance(); return; }

  $('info').textContent = 'Memuat…';
  const r = await fetch(`/api/wiki/${encodeURIComponent(id)}`);
  if (r.status === 401) { location.replace('/'); return; }
  const data = await r.json().catch(() => ({ error: 'Jawaban server tidak terbaca.' }));
  if (data.moved) { // note Class Lists dilebur ke Kompendium → Class: alamat lama diteruskan ke bagian yang sama
    location.replace(`#${(data.anchors || {})[anchor] || data.moved}`);
    return;
  }
  const meta = allPages().find((p) => p.id === id);
  $('title').textContent = data.title || (meta && meta.title) || 'Wiki';
  document.title = `${$('title').textContent} — Wiki ${campName}`;
  // Halaman data: jejak (Class › Melee), alias "// Petarung", dan chip grup di samping judul.
  const head = data.head || {};
  $('crumb').hidden = !(head.crumb && head.crumb.length);
  $('crumb').replaceChildren(...(head.crumb || []).flatMap((c, i) => [i ? el('span', { class: 'sep', 'aria-hidden': 'true' }, '›') : '',
    el('a', { href: `#${c.id.split('/').map(encodeURIComponent).join('/')}` }, c.text)]));
  if (head.crumb && head.crumb.length) $('crumb').append(el('span', { class: 'sep', 'aria-hidden': 'true' }, '›'), el('span', {}, data.title));
  if (head.alias) $('title').append(' ', el('span', { class: 'ent-alias' }, `// ${head.alias}`));
  for (const c of head.chips || []) $('title').append(' ', el('span', { class: `ent-chip ${c.cls || ''}` }, c.text));
  $('pageView').classList.toggle('is-data', !!data.data);
  if (!r.ok) { $('info').textContent = data.error || 'Gagal memuat catatan.'; $('content').replaceChildren(); return; }

  edit.hidden = !data.editUrl; // hanya DM
  if (data.editUrl) edit.href = data.editUrl;
  setLabel(edit, ic('pencil', data.editLabel || 'Edit di wiki'));
  edit.target = edit.href.startsWith(location.origin) ? '' : '_blank';
  $('move').hidden = !data.canMove; // DM: note HackMD → pindahkan sekali ke tracker
  const box = $('content');
  box.innerHTML = data.html; // HTML sudah dibersihkan di server (markdown-it tanpa HTML mentah)
  applyUserCss(data.css);
  if (!data.data) foldHeadings(box); // halaman data sudah tersusun (kartu), tidak dilipat per judul
  if (list.role === 'DM' && !list.viewAs) addUnlockControls(data);
  // Daftar isi: di menu kiri, dan di tempat [TOC] kalau catatan memakainya.
  const toc = buildToc(data.toc, id);
  $('toc').replaceChildren(...(toc ? [toc] : []));
  $('tocBox').hidden = !toc;
  box.querySelectorAll('.wiki-toc-inline').forEach((slot) => {
    const t = buildInlineToc(data.toc, id);
    if (t) { slot.replaceChildren(t); slot.classList.add('has-card'); }
  });
  renderTagBar();
  goToAnchor(anchor);
  // Panel kanan (B3): judul bagian untuk pilihan komentar, riwayat baca, bookmark & komentar halaman ini.
  lastToc = (data.toc || []).filter((h) => $('content').querySelector(`[id="h-${CSS.escape(h.id)}"]`));
  if (!anchor && restoreY != null) { window.scrollTo(0, restoreY); }
  restoreY = null;
  rememberPage(id, $('title').firstChild ? $('title').firstChild.textContent : data.title);
  markSeen(id);
  loadPanel();
  loadBacklinks(id);
  const warn = [
    data.stale ? 'HackMD sedang tidak bisa dihubungi; ini versi terakhir yang tersimpan.' : '',
    data.unresolved.length && data.editUrl ? `${data.unresolved.length} penanda tidak dikenal (ditandai merah).` : '',
  ].filter(Boolean).join(' ');
  setLabel($('info'), warn ? ic('alert-triangle', warn) : '');
}

// ===== DM/Admin: halaman "Perawatan wiki" (/wiki#perawatan) — link rusak, catatan tanpa tautan masuk, masih di HackMD =====
async function showMaintenance() {
  $('title').textContent = 'Perawatan wiki';
  document.title = `Perawatan wiki — Wiki ${campName}`;
  $('crumb').hidden = true;
  $('pageView').classList.remove('is-data');
  const box = $('content');
  box.replaceChildren(el('p', { class: 'muted' }, 'Memeriksa semua catatan…'));
  $('info').textContent = '';
  let d;
  try {
    const r = await fetch('/api/wiki-maintenance');
    d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Gagal memeriksa.');
  } catch (err) { box.replaceChildren(el('p', { class: 'muted' }, err.message)); return; }
  if (loadedId !== 'perawatan') return;
  const pageLink = (p) => el('a', { href: pageHref(p.id) }, p.title);
  const editLink = (p) => el('a', { class: 'small', href: `/wiki-edit#${encodeURIComponent(p.id)}` }, ic('pencil', 'Edit'));
  // Satu kotak per pemeriksaan; yang bersih cukup satu baris.
  const section = (title, hint, items, row) => [el('section', { class: `maint-sec${items.length ? ' has' : ''}` },
    el('div', { class: 'maint-h' }, el('strong', {}, title), items.length ? el('span', { class: 'chip' }, String(items.length)) : el('span', { class: 'small ok-text' }, ic('check', 'Bersih'))),
    items.length ? [el('p', { class: 'muted small' }, hint), el('ul', { class: 'maint-list' }, ...items.map((p) => el('li', {}, ...row(p))))] : '')];
  box.replaceChildren(
    el('p', { class: 'muted' }, `${d.total} catatan diperiksa (versi DM: semua blok terlihat).`),
    ...section('Link & penanda rusak', 'Link [[…]] ke halaman yang tidak ada, atau penanda {{…}} yang tidak dikenal. Link merah di halaman bisa diklik untuk membuat halamannya.',
      d.broken, (p) => [pageLink(p), p.id === 'panduan' ? '' : [' ', editLink(p)], el('div', { class: 'maint-items' }, ...p.items.map((x) => el('code', {}, x)))]),
    ...section('Catatan tanpa tautan masuk', 'Tidak ditautkan dari catatan lain (Home/Beranda tidak dihitung). Bukan kesalahan, tapi mungkin sulit ditemukan pemain selain lewat menu.',
      d.orphans, (p) => [pageLink(p)]),
    ...section('Masih dibaca dari HackMD', 'Isinya belum dipindah ke tracker (tombol "Pindahkan ke tracker" di catatan itu).', d.hackmd, (p) => [pageLink(p)]),
    ...(d.errors.length ? section('Gagal dibaca', 'Catatan yang tidak bisa diambil saat ini.', d.errors, (p) => [pageLink(p), el('span', { class: 'muted small' }, ` — ${p.error}`)]) : []),
  );
}

/** Pindah sesuai alamat: catatan lain → muat; catatan yang sama → cukup lompat ke bagiannya. */
function route(force = false) {
  const { id, anchor } = parseHash();
  // Membuka catatan/bagian (mis. dari hasil pencarian) menutup tampilan hasil; filter tag tetap.
  if ($('q').value) { $('q').value = ''; }
  $('results').hidden = true;
  $('pageView').hidden = false;
  if (!force && id && id === loadedId) { goToAnchor(anchor); return; }
  show(id, anchor);
}

// ===== DM: halaman baru & pindahkan note HackMD ke tracker (TODO 9 tahap B) =====
const post = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
};
function renderEditorTools() {
  const dm = (list.role === 'DM' && !list.viewAs) || list.role === 'Admin';
  $('editorTools').hidden = !dm;
  if (!dm) return;
  const n = allPages().filter((p) => p.hackmd).length;
  $('moveAll').hidden = !n;
  $('moveAll').textContent = `Pindahkan ${n} note HackMD ke tracker`;
}
// Halaman baru: formulir kecil (judul, folder, template). Template = bawaan + catatan di folder "Template".
function showNewForm(on) {
  $('newForm').hidden = !on;
  $('newPage').setAttribute('aria-expanded', String(on));
  if (!on) return;
  $('newFolder').value = (allPages().find((p) => p.id === loadedId) || {}).folder || '';
  $('newTitle').focus();
  fetch('/api/wiki-templates').then((r) => (r.ok ? r.json() : { templates: [] })).then(({ templates = [] }) => {
    const keep = $('newTpl').value;
    const opt = (t) => el('option', { value: t.id }, t.title);
    const own = templates.filter((t) => t.own);
    $('newTpl').replaceChildren(el('option', { value: '' }, 'Kosong'),
      el('optgroup', { label: 'Bawaan' }, ...templates.filter((t) => !t.own).map(opt)),
      ...(own.length ? [el('optgroup', { label: 'Folder Template' }, ...own.map(opt))] : []));
    if ([...$('newTpl').options].some((o) => o.value === keep)) $('newTpl').value = keep;
  }).catch(() => {});
}
$('newPage').addEventListener('click', () => showNewForm($('newForm').hidden));
$('newCancel').addEventListener('click', () => showNewForm(false));
$('newForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('newTitle').value.trim();
  if (!title) return;
  const btn = $('newForm').querySelector('[type=submit]');
  btn.disabled = true;
  const { ok, data } = await post('/api/wiki-new', { title, folder: $('newFolder').value.trim(), template: $('newTpl').value || undefined });
  btn.disabled = false;
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  location.href = `/wiki-edit#${encodeURIComponent(data.id)}`;
});
async function movePages(body, btn) {
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Memindahkan…';
  const { ok, data } = await post('/api/wiki-move', body);
  btn.disabled = false;
  btn.textContent = old;
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  toast([data.message, ...(data.errors || [])].join(' '), data.errors && data.errors.length ? 'error' : 'ok');
  await reloadTree();
  route(true);
  loadIndex();
}
$('move').addEventListener('click', () => movePages({ id: loadedId }, $('move')));
$('moveAll').addEventListener('click', () => {
  if (window.confirm('Pindahkan semua note HackMD ke tracker? Isinya diambil sekali; setelah itu perubahan di HackMD tidak dibaca lagi.')) movePages({ all: true }, $('moveAll'));
});
async function reloadTree() {
  const r = await fetch('/api/wiki');
  if (r.ok) { list = await r.json(); renderNav(loadedId); renderEditorTools(); }
}

/** Halaman yang dibuka tanpa alamat: catatan berjudul Home / Beranda → catatan pertama → panduan. */
function startPage() {
  const notes = allPages().filter((p) => !p.data && !p.locked && p.id !== 'panduan');
  return notes.find((p) => /\b(home|beranda)\b/i.test(p.title)) || notes[0] || allPages().find((p) => p.id === 'panduan') || allPages()[0];
}

// ===== DM: "Lihat sebagai" karakter (wiki versi pemain itu, hanya baca; cookie sesi dari /wiki?sebagai=K1) =====
function renderViewAs() {
  // Admin: pindah dunia langsung dari wiki (sama dengan tombol Wiki per dunia di /admin).
  if (list.role === 'Admin' && list.worlds && list.worlds.length) {
    const sel = el('select', { class: 'view-as-sel', 'aria-label': 'Dunia wiki', title: 'Pindah ke wiki dunia lain' },
      ...(list.worldId == null ? [el('option', { value: '' }, 'Pilih dunia…')] : []),
      ...list.worlds.map((w) => el('option', { value: w.id, selected: w.id === list.worldId ? true : null }, `Dunia: ${w.name}`)));
    sel.addEventListener('change', () => { if (sel.value) location.href = `/wiki?dunia=${encodeURIComponent(sel.value)}`; });
    document.querySelector('.top-actions').prepend(sel);
    return;
  }
  if (list.role !== 'DM' || !list.chars) return;
  const go = (id) => { location.href = `/wiki?sebagai=${encodeURIComponent(id)}${location.hash}`; };
  const sel = el('select', { class: 'view-as-sel', 'aria-label': 'Lihat wiki sebagai', title: 'Lihat wiki persis seperti yang dilihat pemain ini (cek spoiler & kunci)' },
    el('option', { value: '' }, 'Tampilan DM'),
    ...list.chars.map((c) => el('option', { value: c.id, selected: list.viewAs && list.viewAs.id === c.id ? true : null }, `Lihat sebagai ${c.name}`)));
  sel.addEventListener('change', () => go(sel.value));
  document.querySelector('.top-actions').prepend(sel);
  if (list.viewAs) {
    document.body.classList.add('viewing-as');
    const back = el('button', { type: 'button', class: 'small' }, ic('eye-off', 'Kembali ke tampilan DM'));
    back.addEventListener('click', () => go(''));
    document.querySelector('.wiki-main').prepend(el('div', { class: 'view-as-bar', role: 'status' },
      ic('eye', ''), el('span', {}, 'Melihat wiki sebagai ', el('strong', {}, list.viewAs.name), ' — persis seperti yang dilihat pemain ini. Hanya baca.'), back));
  }
}

async function init() {
  const r = await fetch('/api/wiki');
  if (r.status === 401) { location.replace('/'); return; }
  list = await r.json();
  initSeen();
  renderEditorTools();
  renderViewAs();
  $('back').href = list.role === 'DM' ? '/dm' : list.role === 'Admin' ? '/admin' : '/pemain';
  if (isGuest()) { // tamu: tanpa Kembali/Keluar (tidak login) → tombol Masuk; tanpa tab Komentar
    document.body.classList.add('wiki-guest');
    $('back').hidden = true;
    const out = document.querySelector('[data-logout]');
    if (out) out.replaceWith(el('a', { class: 'button ghost', href: '/', title: 'Masuk dengan kode pemain / DM' }, 'Masuk'));
    $('wpTabComments').hidden = true;
    $('panelTitle').textContent = 'Bookmark';
    setPanelTab('marks');
    campName = list.world ? `dunia ${list.world}` : '';
    $('wikiTitle').textContent = list.world ? `Wiki — ${list.world}` : 'Wiki';
  }
  if (list.role === 'Admin') { // Admin: wiki satu dunia (dipilih di /admin)
    campName = list.world ? `dunia ${list.world}` : '';
    $('wikiTitle').textContent = list.world ? `Wiki — dunia ${list.world}` : 'Wiki';
    if (!list.world) $('pages').replaceChildren(el('li', { class: 'muted small' }, 'Pilih dunia dari halaman Admin (tombol Wiki dunia ini).'));
  }
  if (window.matchMedia('(max-width: 720px)').matches) $('tocBox').open = false; // HP: daftar isi terlipat
  const first = startPage();
  if (!parseHash().id && first) { location.replace(pageHref(first.id)); }
  route(true);
}

window.addEventListener('hashchange', () => { closeDrawer(); route(); });

// ===== HP: menu samping sebagai laci (tombol Menu) =====
function openDrawer() { document.body.classList.add('nav-open'); $('menuBtn').setAttribute('aria-expanded', 'true'); }
function closeDrawer() { document.body.classList.remove('nav-open'); $('menuBtn').setAttribute('aria-expanded', 'false'); }
$('menuBtn').addEventListener('click', () => (document.body.classList.contains('nav-open') ? closeDrawer() : openDrawer()));
$('navShade').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
// Link daftar isi di halaman yang sama tidak mengganti alamat kalau sama → tutup laci juga saat diklik.
document.querySelector('.wiki-nav').addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) closeDrawer(); });

// ===== Keterangan status (nama status di halaman data): muncul saat disorot / fokus; diklik = ke halaman Status =====
const tip = el('div', { class: 'stl-tip', role: 'tooltip', hidden: true });
document.body.append(tip);
let tipFor = null;
function showTip(t) {
  tipFor = t;
  const [head, ...rest] = t.dataset.tip.split('\n');
  tip.replaceChildren(el('strong', {}, head), ...(rest.length ? [el('div', {}, rest.join(' '))] : []));
  tip.hidden = false;
  const r = t.getBoundingClientRect();
  const w = tip.offsetWidth;
  tip.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - w - 8))}px`;
  tip.style.top = `${window.scrollY + r.bottom + 6}px`;
}
function hideTip() { tip.hidden = true; tipFor = null; }
$('content').addEventListener('mouseover', (e) => { const t = e.target.closest('.stl[data-tip]'); if (t) showTip(t); });
$('content').addEventListener('mouseout', (e) => { if (e.target.closest('.stl[data-tip]')) hideTip(); });
$('content').addEventListener('focusin', (e) => { const t = e.target.closest('.stl[data-tip]'); if (t) showTip(t); });
$('content').addEventListener('focusout', hideTip);
document.addEventListener('click', hideTip); // nama status = link ke halaman Status (diketuk di HP → pindah ke sana)
window.addEventListener('scroll', () => { if (!tip.hidden && tipFor) showTip(tipFor); }, { passive: true });
$('reload').addEventListener('click', () => { route(true); loadIndex(); });

// ===== Ditautkan dari (backlink, seperti Obsidian): catatan lain yang menulis [[halaman ini]] — disaring di server =====
let backlinkSeq = 0;
async function loadBacklinks(id) {
  const seq = ++backlinkSeq;
  $('backlinks').hidden = true;
  if (!id) return;
  let pages = [];
  try {
    const r = await fetch(`/api/wiki-backlinks/${encodeURIComponent(id)}`);
    if (r.ok) ({ pages } = await r.json());
  } catch { /* abaikan */ }
  if (seq !== backlinkSeq || id !== loadedId) return;
  $('backlinks').hidden = !pages.length;
  $('backlinkCount').textContent = pages.length ? `(${pages.length})` : '';
  $('backlinkList').replaceChildren(...pages.map((p) => el('li', {}, el('a', { href: `#${encodeURIComponent(p.id)}` }, ic('file-text', p.title)))));
}

// ===== Link [[…]] ke halaman yang belum ada (DM): klik → buat halaman itu lalu buka editornya =====
async function createFromLink(title) {
  if (!window.confirm(`Halaman "${title}" belum ada. Buat sekarang?`)) return;
  const { ok, data } = await post('/api/wiki-new', { title, folder: (allPages().find((p) => p.id === loadedId) || {}).folder || '' });
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  toast(`Halaman "${title}" dibuat.`);
  window.open(`/wiki-edit#${encodeURIComponent(data.id)}`, '_blank', 'noopener');
  await reloadTree();
  route(true);
}
// Class baru (halaman Class, DM/Admin) → langsung ke editornya.
$('content').addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-new-class]');
  if (!form) return;
  e.preventDefault();
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true;
  const { ok, data } = await post('/api/class-new', { title: form.elements.title.value, group: form.elements.group.value });
  btn.disabled = false;
  if (!ok) { toast(data.error || 'Gagal.', 'error'); return; }
  location.href = `/wiki-edit#${data.id}`;
});
// Logo class (Kompendium → Class), DM/Admin: gambar dikecilkan di browser (maks. 320 px, latar transparan tetap) lalu diunggah.
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(bmp.width * k));
  cv.height = Math.max(1, Math.round(bmp.height * k));
  const cx = cv.getContext('2d');
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((ok, no) => { cv.toBlob((b) => (b ? ok(b) : no(new Error('gagal'))), 'image/webp', 0.9); }); // browser tanpa WebP → PNG
}
$('content').addEventListener('click', async (e) => {
  const up = e.target.closest('button[data-logo]');
  const del = e.target.closest('button[data-logo-del]');
  if (del) {
    if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = 'Yakin?'; return; }
    del.disabled = true;
    const { ok, data } = await post(`/api/class-logo-remove?cls=${encodeURIComponent(del.dataset.logoDel)}`, {});
    toast(ok ? 'Logo dihapus.' : data.error || 'Gagal.', ok ? undefined : 'error');
    return show(loadedId);
  }
  if (!up) return;
  const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  input.addEventListener('change', async () => {
    if (!input.files[0]) return;
    up.disabled = true;
    try {
      const blob = await shrinkImage(input.files[0]).catch(() => { throw new Error('Berkas ini tidak terbaca sebagai gambar (pakai PNG, JPG, atau WebP).'); });
      const r = await fetch(`/api/class-logo?cls=${encodeURIComponent(up.dataset.logo)}`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Gagal mengunggah.');
      toast(`Logo ${up.dataset.logo} disimpan.`);
      show(loadedId);
    } catch (err) { up.disabled = false; toast(err.message, 'error'); }
  });
  input.click();
});
$('content').addEventListener('click', (e) => {
  const t = e.target.closest('.wl-new[data-new]');
  if (!t) return;
  e.preventDefault();
  createFromLink(t.dataset.new);
});

// ===== Pratinjau link saat disorot (layar dengan mouse): kotak kecil berisi awal isi halaman / bagian tujuan =====
const peek = el('div', { class: 'wl-peek', role: 'tooltip', hidden: true });
document.body.append(peek);
const peekCache = new Map(); // id → Promise<data halaman>
let peekTimer = null;
let peekFor = null;
const canHover = () => window.matchMedia('(hover: hover)').matches;
function peekTarget(a) {
  const h = (a.getAttribute('href') || '').replace(/^\/wiki/, '');
  if (!h.startsWith('#') || a.closest('.wl-peek')) return null;
  const [page, ...rest] = h.slice(1).split('/');
  try { return { page: decodeURIComponent(page), anchor: rest.length ? decodeURIComponent(rest.join('/')) : '' }; } catch { return null; }
}
/** Teks pratinjau dari HTML halaman: bagian (anchor) sampai judul berikutnya yang setara, atau awal halaman. */
function peekText(html, anchor) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const root = tpl.content;
  root.querySelectorAll('.h-acts, .wiki-toc-inline, script, style').forEach((n) => n.remove());
  let heading = '';
  let nodes;
  const h = anchor ? root.querySelector(`[id="h-${CSS.escape(anchor)}"]`) : null;
  if (h) {
    heading = h.textContent.trim();
    // Lipatan bagian (fold) → isinya; kalau tidak dilipat: saudara sesudahnya sampai judul setara.
    const fold = h.closest('details');
    if (fold && fold.querySelector(':scope > summary') && fold.querySelector(':scope > summary').contains(h)) nodes = [...fold.children].filter((n) => n.tagName !== 'SUMMARY');
    else {
      nodes = [];
      const lvl = Number(h.tagName.slice(1)) || 6;
      for (let n = h.nextElementSibling; n; n = n.nextElementSibling) {
        if (/^H[1-6]$/.test(n.tagName) && Number(n.tagName.slice(1)) <= lvl) break;
        nodes.push(n);
      }
    }
  } else nodes = [...root.children];
  const text = nodes.map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  return { heading, text: text.length > 320 ? `${text.slice(0, 320).replace(/\s+\S*$/, '')} …` : text };
}
async function showPeek(a) {
  const t = peekTarget(a);
  if (!t || !t.page) return;
  if (!peekCache.has(t.page)) peekCache.set(t.page, fetch(`/api/wiki/${encodeURIComponent(t.page)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const data = await peekCache.get(t.page);
  if (peekFor !== a) return;
  if (!data || !data.html) { peek.hidden = true; return; }
  const { heading, text } = data.locked ? { heading: '', text: 'Catatan ini belum terbuka.' } : peekText(data.html, t.anchor);
  peek.replaceChildren(el('div', { class: 'wl-peek-title' }, data.title, heading && heading !== data.title ? el('span', { class: 'muted' }, ` › ${heading}`) : ''),
    el('div', { class: 'wl-peek-body' }, text || 'Halaman ini masih kosong.'));
  peek.hidden = false;
  const r = a.getBoundingClientRect();
  const w = peek.offsetWidth;
  peek.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - w - 8))}px`;
  const below = r.bottom + 8 + peek.offsetHeight < window.innerHeight;
  peek.style.top = `${window.scrollY + (below ? r.bottom + 6 : r.top - peek.offsetHeight - 6)}px`;
}
function hidePeek() { clearTimeout(peekTimer); peekFor = null; peek.hidden = true; }
$('content').addEventListener('mouseover', (e) => {
  const a = e.target.closest('a.wl:not(.stl), #backlinkList a');
  if (!a || !canHover() || a === peekFor) return;
  hidePeek();
  peekFor = a;
  peekTimer = setTimeout(() => showPeek(a), 350);
});
$('content').addEventListener('mouseout', (e) => { const a = e.target.closest('a.wl:not(.stl)'); if (a && !a.contains(e.relatedTarget)) hidePeek(); });
$('backlinks').addEventListener('mouseover', (e) => {
  const a = e.target.closest('a');
  if (!a || !canHover() || a === peekFor) return;
  hidePeek();
  peekFor = a;
  peekTimer = setTimeout(() => showPeek(a), 350);
});
$('backlinks').addEventListener('mouseout', (e) => { const a = e.target.closest('a'); if (a && !a.contains(e.relatedTarget)) hidePeek(); });
document.addEventListener('click', hidePeek);
window.addEventListener('scroll', hidePeek, { passive: true });
$('q').addEventListener('input', runSearch);
$('q').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); });
$('clearSearch').addEventListener('click', closeSearch);
// "/" atau Ctrl+K = fokus ke kotak cari.
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); $('q').focus(); }
});
loadIndex();
$('openAll').addEventListener('click', () => document.querySelectorAll('#content details').forEach((d) => { d.open = true; }));
$('closeAll').addEventListener('click', () => document.querySelectorAll('#content details').forEach((d) => { d.open = false; }));
init();

// ===== Panel kanan: bookmark & komentar (TODO 9 tahap B3) =====
// Disaring di server (wiki-notes.js): hanya bagian yang boleh dibaca penonton ini. "Terakhir dibaca" = browser ini saja.
let panel = { pins: [], favs: [], comments: [], counts: {}, canPin: false };
// Tamu (wiki tanpa login, /tamu/<alamat>): tanpa komentar; favorit disimpan di browser ini saja (localStorage).
const isGuest = () => !!list && list.role === 'Tamu';
const guestFavKey = () => `wiki.guestFavs:${list.me || ''}`;
function guestFavs() { try { return JSON.parse(localStorage.getItem(guestFavKey()) || '[]'); } catch { return []; } }
let panelFilter = 'all';
let replyTo = null;
let lastToc = [];
const RECENT_KEY = 'wiki.recent';
const recentList = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
const saveRecent = (l) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(l.slice(0, 10))); } catch { /* penuh / diblokir */ } };
let restoreY = null;

function rememberPage(id, title) {
  if (!id) return;
  const old = recentList().find((r) => r.id === id);
  saveRecent([{ id, title, y: old ? old.y : 0, at: Date.now() }, ...recentList().filter((r) => r.id !== id)]);
}
let scrollTimer = null;
window.addEventListener('scroll', () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    if (!loadedId) return;
    saveRecent(recentList().map((r) => (r.id === loadedId ? { ...r, y: Math.round(window.scrollY) } : r)));
  }, 400);
}, { passive: true });

// Panel kanan = laci di tepi layar. Layar lebar: panel terbuka selalu menggeser isi halaman (beranimasi, body.panel-shift).
// Ikon pin = dikunci: terbuka lagi setelah muat ulang, dan Esc tidak menutupnya. Di HP selalu laci (dengan bayangan).
const narrow = () => window.matchMedia('(max-width: 1100px)').matches;
const isOpen = () => document.body.classList.contains('panel-on');
const isPinned = () => localStorage.getItem('wiki.panelPin') === '1';
const docked = () => isOpen() && isPinned() && !narrow();
function syncPanel() {
  document.body.classList.toggle('panel-docked', docked());
  document.body.classList.toggle('panel-shift', isOpen() && !narrow());
  $('panelBtn').setAttribute('aria-expanded', String(isOpen()));
  $('panelPin').setAttribute('aria-pressed', String(isPinned()));
  setLabel($('panelPin'), icon(isPinned() ? 'pinned-fill' : 'pin'));
  $('panelPin').title = isPinned() ? 'Lepas kunci panel' : 'Kunci panel: terbuka lagi setelah halaman dimuat ulang';
}
function setPanel(on) {
  document.body.classList.toggle('panel-on', on);
  if (on) setTimeout(seeReplies, 0);
  if (isPinned() && !narrow()) { try { localStorage.setItem('wiki.panel', on ? '1' : '0'); } catch { /* abaikan */ } }
  syncPanel();
}
$('panelBtn').addEventListener('click', () => setPanel(!isOpen()));
$('panelClose').addEventListener('click', () => setPanel(false));
$('panelShade').addEventListener('click', () => setPanel(false));
$('panelPin').addEventListener('click', () => {
  try { localStorage.setItem('wiki.panelPin', isPinned() ? '0' : '1'); localStorage.setItem('wiki.panel', '1'); } catch { /* abaikan */ }
  syncPanel();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen() && !docked()) setPanel(false); });
// Layar lebar: klik di luar TIDAK menutup panel (isi sudah bergeser, tidak ada yang tertutupi); tutup lewat panah / ✕ / Esc.
// Layar sempit: ketuk bayangan di luar (panelShade) atau buka link dari panel.
document.addEventListener('click', (e) => {
  if (isOpen() && narrow() && e.target instanceof Element && e.target.closest('.wiki-panel a[href^="#"]')) setPanel(false);
});
window.addEventListener('resize', () => { syncPanel(); setPanelWidth(panelWidth()); });

// Lebar panel: tarik garis di tepi kirinya (layar lebar). Disimpan di localStorage 'wiki.panelW'.
// Klik dua kali = lebar bawaan; keyboard: panah kiri/kanan.
const PANEL_W = { def: 320, min: 260, max: 760 };
const maxPanelW = () => Math.max(PANEL_W.min, Math.min(PANEL_W.max, Math.round(window.innerWidth * 0.6)));
const panelWidth = () => {
  const n = Number(localStorage.getItem('wiki.panelW'));
  return Number.isFinite(n) && n > 0 ? n : PANEL_W.def;
};
function setPanelWidth(w, save) {
  const v = Math.round(Math.min(maxPanelW(), Math.max(PANEL_W.min, w)));
  document.documentElement.style.setProperty('--wp-w', `${v}px`);
  if (save) { try { localStorage.setItem('wiki.panelW', String(v)); } catch { /* abaikan */ } }
  $('panelResize').setAttribute('aria-valuenow', String(v));
  return v;
}
setPanelWidth(panelWidth());
$('panelResize').setAttribute('aria-valuemin', String(PANEL_W.min));
$('panelResize').addEventListener('pointerdown', (e) => {
  if (narrow() || e.button !== 0) return;
  e.preventDefault();
  const grip = e.currentTarget;
  grip.setPointerCapture(e.pointerId);
  document.body.classList.add('wp-resizing');
  $('panelResize').setAttribute('aria-valuemax', String(maxPanelW()));
  const move = (ev) => setPanelWidth(window.innerWidth - ev.clientX);
  const done = (ev) => {
    setPanelWidth(window.innerWidth - ev.clientX, true);
    document.body.classList.remove('wp-resizing');
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', done);
    grip.removeEventListener('pointercancel', done);
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', done);
  grip.addEventListener('pointercancel', done);
});
$('panelResize').addEventListener('dblclick', () => setPanelWidth(PANEL_W.def, true));
$('panelResize').addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 80 : 20;
  if (e.key === 'ArrowLeft') setPanelWidth(panelWidth() + step, true);
  else if (e.key === 'ArrowRight') setPanelWidth(panelWidth() - step, true);
  else return;
  e.preventDefault();
});
// Mulai: terbuka hanya kalau dikunci & terakhir terbuka (layar lebar).
// Saat halaman dibuka: tanpa animasi (panel yang dikunci langsung di tempatnya).
document.body.classList.add('wp-noanim');
setPanel(!narrow() && isPinned() && localStorage.getItem('wiki.panel') !== '0');
requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('wp-noanim')));

const jpost = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Gagal.');
  return data;
};
const when = (iso) => {
  const d = new Date(`${String(iso).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const isFav = (page, section = '') => panel.favs.some((b) => b.page === page && b.section === section);
const isPin = (page, section = '') => panel.pins.some((b) => b.page === page && b.section === section);

// ===== Balasan untukmu: tanda titik di tab panel & tab Komentar sampai tab Komentar dibuka =====
// Terakhir dilihat = id balasan terbesar, di localStorage wiki.replySeen:<me>. Diperbarui saat pindah halaman (paling sering tiap 30 detik).
let replies = [];
let repliesAt = 0;
const replyKey = () => `wiki.replySeen:${list.me || list.role || ''}`;
const replySeen = () => { try { return Number(localStorage.getItem(replyKey())) || 0; } catch { return 0; } };
async function loadReplies(force = false) {
  if (!force && Date.now() - repliesAt < 30000) return;
  repliesAt = Date.now();
  try {
    const r = await fetch('/api/wiki-replies');
    if (!r.ok) return;
    replies = (await r.json()).replies || [];
  } catch { return; }
  renderReplies();
}
function renderReplies() {
  const seenId = replySeen();
  const unread = replies.some((r) => r.id > seenId);
  $('wpTabDot').hidden = !unread;
  $('panelDot').hidden = !unread;
  $('wpRepliesBox').hidden = !replies.length;
  $('wpReplies').replaceChildren(...replies.slice(0, 8).map((r) => el('li', { class: r.id > seenId ? 'new' : null },
    el('a', { href: pageHref(r.page, r.section) },
      el('span', {}, el('strong', {}, r.author), ` di ${r.title}${r.sectionTitle ? ` › ${r.sectionTitle}` : ''}`),
      el('span', { class: 'muted small wp-reply-body' }, r.body)))));
}
function seeReplies() {
  if (!isOpen() || $('wpComments').hidden || !replies.length) return;
  const max = Math.max(...replies.map((r) => r.id));
  if (max <= replySeen()) return;
  try { localStorage.setItem(replyKey(), String(max)); } catch { /* abaikan */ }
  // Daftar tetap menandai yang baru sampai panel digambar ulang berikutnya; titik di tab langsung hilang.
  $('wpTabDot').hidden = true;
  $('panelDot').hidden = true;
}

async function loadPanel() {
  if (isGuest()) {
    const known = new Set(allPages().map((p) => p.id));
    panel = { pins: [], favs: guestFavs().filter((b) => known.has(b.page)), comments: [], counts: {}, canPin: false };
    renderPanel();
    decorateHeadings();
    return;
  }
  try {
    const r = await fetch(`/api/wiki-panel?page=${encodeURIComponent(loadedId || '')}`);
    if (!r.ok) return;
    panel = await r.json();
  } catch { return; }
  renderPanel();
  decorateHeadings();
  loadReplies();
}

function markItem(b, kind) {
  const href = pageHref(b.page, b.section);
  const remove = el('button', { type: 'button', class: 'ghost small wp-x', title: kind === 'pin' ? 'Lepas sematan' : 'Hapus dari favorit', 'aria-label': 'Hapus' }, icon('x'));
  remove.addEventListener('click', () => toggleMark(b.page, b.section, kind, false));
  return el('li', {}, el('a', { href }, el('span', {}, b.title), b.sectionTitle ? el('span', { class: 'muted small' }, ` › ${b.sectionTitle}`) : ''),
    kind === 'fav' || panel.canPin ? remove : '');
}

// Tab panel: Bookmark (sematan, favorit, terakhir dibaca) · Komentar. Pilihan terakhir di localStorage 'wiki.panelTab'.
function setPanelTab(tab) {
  const t = tab === 'comments' ? 'comments' : 'marks';
  for (const b of document.querySelectorAll('.wp-tab')) {
    const on = b.dataset.tab === t;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  $('wpMarks').hidden = t !== 'marks';
  $('wpComments').hidden = t !== 'comments';
  try { localStorage.setItem('wiki.panelTab', t); } catch { /* abaikan */ }
  if (t === 'comments') setTimeout(seeReplies, 0);
}
for (const b of document.querySelectorAll('.wp-tab')) b.addEventListener('click', () => setPanelTab(b.dataset.tab));
setPanelTab(localStorage.getItem('wiki.panelTab'));

function renderPanel() {
  // Tombol untuk halaman ini.
  const page = loadedId;
  const pageTitle = $('title').firstChild ? $('title').firstChild.textContent : '';
  const favBtn = el('button', { type: 'button', class: `ghost small${isFav(page) ? ' on' : ''}` }, isFav(page) ? ic('star-fill', 'Difavoritkan') : ic('star', 'Favoritkan halaman'));
  favBtn.addEventListener('click', () => toggleMark(page, '', 'fav', !isFav(page)));
  const pinBtn = panel.canPin ? el('button', { type: 'button', class: `ghost small${isPin(page) ? ' on' : ''}`, title: 'Muncul di panel semua pemain campaign ini' }, isPin(page) ? ic('flag-fill', 'Disematkan') : ic('flag', 'Sematkan untuk pemain')) : '';
  if (pinBtn) pinBtn.addEventListener('click', () => toggleMark(page, '', 'pin', !isPin(page)));
  $('wpPage').replaceChildren(...(page ? [favBtn, pinBtn] : []));

  $('wpPinsBox').hidden = !panel.pins.length && !panel.canPin;
  $('wpPins').replaceChildren(...(panel.pins.length ? panel.pins.map((b) => markItem(b, 'pin'))
    : [el('li', { class: 'muted small' }, ['Belum ada. Tekan ', icon('flag'), ' di halaman atau judul bagian.'])]));
  $('wpFavs').replaceChildren(...(panel.favs.length ? panel.favs.map((b) => markItem(b, 'fav'))
    : [el('li', { class: 'muted small' }, ['Belum ada. Tekan ', icon('star'), ' di halaman atau judul bagian.'])]));
  // Hanya halaman yang bisa dibuka orang yang sedang login (HP/laptop bisa dipakai bergantian DM & pemain).
  const known = new Set(allPages().map((p) => p.id));
  const rec = recentList().filter((r) => r.id !== loadedId && known.has(r.id)).slice(0, 6);
  $('wpRecent').replaceChildren(...(rec.length ? rec.map((r) => {
    const a = el('a', { href: pageHref(r.id) }, r.title || r.id);
    a.addEventListener('click', () => { restoreY = r.y || 0; });
    return el('li', {}, a);
  }) : [el('li', { class: 'muted small' }, 'Belum ada.')]));

  // Komentar per bagian (urut seperti daftar isi; komentar halaman dulu).
  const total = panel.comments.length;
  $('panelBadge').hidden = !total;
  $('panelBadge').textContent = total;
  $('wpTabCount').textContent = total ? String(total) : '';
  const list = panel.comments.filter((c) => panelFilter === 'all' || c.kind === panelFilter);
  const order = ['', ...lastToc.map((h) => h.id)];
  const secs = [...new Set(list.filter((c) => !c.parent).map((c) => c.section))].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
  $('wpThreads').replaceChildren(...(secs.length ? secs.map((sec) => {
    const roots = list.filter((c) => !c.parent && c.section === sec);
    const title = sec ? (roots[0].sectionTitle || sec) : 'Halaman ini';
    return el('div', { class: 'wp-thread', 'data-sec': sec },
      el('div', { class: 'wp-thread-h' }, sec ? el('a', { href: pageHref(loadedId, sec) }, `§ ${title}`) : el('span', {}, title)),
      ...roots.map((c) => commentNode(c, list.filter((r) => r.parent === c.id))));
  }) : [el('p', { class: 'muted small' }, total ? 'Tidak ada komentar dengan saringan ini.' : 'Belum ada komentar di halaman ini.')]));

  // Pilihan "Untuk": halaman atau satu bagian.
  const sel = $('wpTarget');
  const cur = sel.value;
  sel.replaceChildren(el('option', { value: '' }, 'Halaman ini'), ...lastToc.map((h) => el('option', { value: h.id }, `${'· '.repeat(Math.max(0, h.level - 1))}${h.text}`)));
  if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
  $('wpForm').hidden = !loadedId;
}

function commentNode(c, replies) {
  // Kutipan di awal komentar ("> teks", dari kotak sorotan) tampil sebagai kotak kutipan; tetap teks biasa (tanpa HTML).
  const qm = /^((?:> ?.*(?:\n|$))+)\n*([\s\S]*)$/.exec(c.body);
  const body = qm ? el('div', { class: 'wp-body' }, el('blockquote', { class: 'wp-quote' }, qm[1].replace(/^> ?/gm, '').trim()), qm[2])
    : el('div', { class: 'wp-body' }, c.body);
  const acts = el('div', { class: 'wp-acts' });
  if (c.kind === 'umum') {
    const rb = el('button', { type: 'button', class: 'ghost small' }, 'Balas');
    rb.addEventListener('click', () => startReply(c));
    acts.append(rb);
  }
  if (c.canEdit) {
    const eb = el('button', { type: 'button', class: 'ghost small' }, 'Ubah');
    eb.addEventListener('click', () => editInline(c, body));
    acts.append(eb);
  }
  if (c.canDelete) {
    const db = el('button', { type: 'button', class: 'ghost small' }, 'Hapus');
    let armed = null;
    db.addEventListener('click', async () => {
      if (!armed) { db.textContent = 'Yakin?'; armed = setTimeout(() => { armed = null; db.textContent = 'Hapus'; }, 3000); return; }
      clearTimeout(armed);
      try { await jpost('/api/wiki-comment-delete', { id: c.id }); loadPanel(); } catch (err) { toast(err.message, 'error'); }
    });
    acts.append(db);
  }
  return el('div', { class: `wp-c${c.kind === 'pribadi' ? ' pribadi' : ''}${c.parent ? ' reply' : ''}` },
    el('div', { class: 'wp-meta' }, el('strong', {}, c.author), c.kind === 'pribadi' ? el('span', { class: 'chip' }, ic('lock', 'Pribadi')) : '',
      el('span', { class: 'muted small' }, `${when(c.created)}${c.edited ? ' · diubah' : ''}`)),
    c.orphan && c.sectionTitle ? el('div', { class: 'muted small' }, `(bagian lama: ${c.sectionTitle})`) : '',
    body, acts, ...(replies || []).map((r) => commentNode(r, [])));
}

function editInline(c, body) {
  const ta = el('textarea', { rows: 3, maxlength: 2000 }, c.body);
  const save = el('button', { type: 'button', class: 'primary small' }, 'Simpan');
  const cancel = el('button', { type: 'button', class: 'ghost small' }, 'Batal');
  const box = el('div', { class: 'wp-edit' }, ta, el('div', { class: 'wp-acts' }, save, cancel));
  body.replaceWith(box);
  ta.focus();
  cancel.addEventListener('click', () => box.replaceWith(body));
  save.addEventListener('click', async () => {
    try { await jpost('/api/wiki-comment-edit', { id: c.id, body: ta.value }); loadPanel(); } catch (err) { toast(err.message, 'error'); }
  });
}

function startReply(c) {
  replyTo = c;
  const x = el('button', { type: 'button', class: 'ghost small', 'aria-label': 'Batal membalas' }, icon('x'));
  x.addEventListener('click', stopReply);
  $('wpReply').replaceChildren(el('span', {}, `Membalas ${c.author}`), x);
  $('wpReply').hidden = false;
  $('wpTarget').closest('label').hidden = true;
  document.querySelector('.wp-kind').hidden = true;
  $('wpBody').focus();
}
function stopReply() {
  replyTo = null;
  $('wpReply').hidden = true;
  $('wpTarget').closest('label').hidden = false;
  document.querySelector('.wp-kind').hidden = false;
}

$('wpForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = $('wpBody').value.trim();
  if (!body) return;
  const kind = document.querySelector('input[name="wpKind"]:checked').value;
  try {
    await jpost('/api/wiki-comment', { page: loadedId, section: $('wpTarget').value, kind, body, parent: replyTo ? replyTo.id : null });
    $('wpBody').value = '';
    stopReply();
    await loadPanel();
    toast(kind === 'pribadi' && !replyTo ? 'Catatan pribadi disimpan (hanya kamu yang melihat).' : 'Komentar terkirim.');
  } catch (err) { toast(err.message, 'error'); }
});
$('wpFilter').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  panelFilter = b.dataset.f;
  $('wpFilter').querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b));
  renderPanel();
});

async function toggleMark(page, section, kind, on) {
  if (isGuest()) {
    const rest = guestFavs().filter((b) => !(b.page === page && b.section === section));
    const title = page === loadedId ? ($('title').firstChild ? $('title').firstChild.textContent : page) : ((allPages().find((p) => p.id === page) || {}).title || page);
    const sectionTitle = section ? ((lastToc.find((h) => h.id === section) || {}).text || section) : '';
    try { localStorage.setItem(guestFavKey(), JSON.stringify(on ? [...rest, { page, section, title, sectionTitle }].slice(-100) : rest)); } catch { /* abaikan */ }
    await loadPanel();
    toast(on ? 'Ditambahkan ke favorit (di browser ini).' : 'Dihapus.');
    return;
  }
  try {
    await jpost('/api/wiki-bookmark', { page, section, kind, on });
    await loadPanel();
    toast(on ? (kind === 'pin' ? 'Disematkan untuk pemain campaign ini.' : 'Ditambahkan ke favorit.') : 'Dihapus.');
  } catch (err) { toast(err.message, 'error'); }
}

/** Tombol kecil di judul halaman (sec = '' = seluruh halaman) dan setiap judul bagian: komentar + jumlah (buka panel ke sana), favorit, sematan (DM). */
function headingActs(sec) {
  const what = sec ? 'bagian ini' : 'halaman ini';
  const n = panel.counts[sec] || 0;
  const talk = el('button', { type: 'button', class: `h-act${n ? ' has' : ''}`, title: n ? `${n} komentar` : `Komentari ${what}`, 'aria-label': n ? `${n} komentar` : `Komentari ${what}` }, n ? ic('message-circle', String(n)) : icon('message-circle'));
  const fav = el('button', { type: 'button', class: `h-act${isFav(loadedId, sec) ? ' on' : ''}`, title: isFav(loadedId, sec) ? 'Hapus dari favorit' : `Favoritkan ${what}` }, icon(isFav(loadedId, sec) ? 'star-fill' : 'star'));
  const pin = panel.canPin ? el('button', { type: 'button', class: `h-act${isPin(loadedId, sec) ? ' on' : ''}`, title: isPin(loadedId, sec) ? 'Lepas sematan' : 'Sematkan untuk pemain' }, icon(isPin(loadedId, sec) ? 'flag-fill' : 'flag')) : '';
  // Di dalam <summary>: preventDefault saja (JANGAN stopPropagation fase capture — lihat CLAUDE.md "Pelajaran bug").
  talk.addEventListener('click', (e) => {
    e.preventDefault();
    setPanel(true);
    setPanelTab('comments');
    stopReply();
    $('wpTarget').value = sec;
    const th = sec ? $('wpThreads').querySelector(`[data-sec="${CSS.escape(sec)}"]`) : null;
    (th || $('wpForm')).scrollIntoView({ block: 'nearest' });
    $('wpBody').focus({ preventScroll: !!th });
  });
  fav.addEventListener('click', (e) => { e.preventDefault(); toggleMark(loadedId, sec, 'fav', !isFav(loadedId, sec)); });
  if (pin) pin.addEventListener('click', (e) => { e.preventDefault(); toggleMark(loadedId, sec, 'pin', !isPin(loadedId, sec)); });
  return el('span', { class: 'h-acts' }, isGuest() ? '' : talk, fav, pin);
}
function decorateHeadings() {
  const title = $('title');
  title.querySelector(':scope > .h-acts')?.remove();
  if (loadedId) title.append(headingActs(''));
  for (const h of $('content').querySelectorAll('h1[id^="h-"], h2[id^="h-"], h3[id^="h-"]')) {
    h.querySelector(':scope > .h-acts')?.remove();
    h.append(headingActs(h.id.slice(2)));
  }
}

// ===== Kotak kecil saat teks halaman disorot (seperti HackMD): Komentari (kutipan) · Favoritkan bagian · Salin link =====
// Bagian = judul H1–H3 terakhir sebelum awal sorotan ('' = seluruh halaman). Tanpa data baru: memakai komentar & bookmark yang ada.
const selPop = el('div', { class: 'sel-pop', role: 'toolbar', 'aria-label': 'Teks yang disorot', hidden: true });
document.body.append(selPop);
function selSection(range) {
  let sec = '';
  for (const h of $('content').querySelectorAll('h1[id^="h-"], h2[id^="h-"], h3[id^="h-"]')) {
    const pos = h.compareDocumentPosition(range.startContainer);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING || pos & Node.DOCUMENT_POSITION_CONTAINED_BY) sec = h.id.slice(2);
    else break;
  }
  return sec;
}
function hideSelPop() { selPop.hidden = true; }
function showSelPop() {
  const s = window.getSelection();
  if (!loadedId || list.viewAs || !s || s.isCollapsed || !s.rangeCount) { hideSelPop(); return; }
  const range = s.getRangeAt(0);
  if (!$('content').contains(range.commonAncestorContainer)) { hideSelPop(); return; }
  const text = s.toString().replace(/\s+/g, ' ').trim();
  if (!text) { hideSelPop(); return; }
  const sec = selSection(range);
  const what = sec ? 'bagian' : 'halaman';
  const talk = el('button', { type: 'button', class: 'ghost small' }, ic('message-circle', 'Komentari'));
  const fav = el('button', { type: 'button', class: `ghost small${isFav(loadedId, sec) ? ' on' : ''}`, title: `Favorit untuk ${what} tempat teks ini` },
    isFav(loadedId, sec) ? ic('star-fill', `Hapus favorit ${what}`) : ic('star', `Favoritkan ${what}`));
  const link = el('button', { type: 'button', class: 'ghost small' }, ic('link', 'Salin link'));
  talk.addEventListener('click', () => {
    const quote = text.length > 300 ? `${text.slice(0, 300)}…` : text;
    hideSelPop();
    setPanel(true);
    setPanelTab('comments');
    stopReply();
    const target = $('wpTarget');
    target.value = [...target.options].some((o) => o.value === sec) ? sec : '';
    const box = $('wpBody');
    box.value = `> ${quote}\n\n${box.value.replace(/^> .*\n\n?/, '')}`;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  });
  fav.addEventListener('click', () => { hideSelPop(); toggleMark(loadedId, sec, 'fav', !isFav(loadedId, sec)); });
  link.addEventListener('click', async () => {
    hideSelPop();
    const url = `${location.origin}${isGuest() && list.guestSlug ? `/tamu/${encodeURIComponent(list.guestSlug)}` : '/wiki'}#${encodeURIComponent(loadedId)}${sec ? `/${encodeURIComponent(sec)}` : ''}`;
    try { await navigator.clipboard.writeText(url); toast(`Link ${what} disalin.`); } catch { toast('Link tidak bisa disalin otomatis.', 'error'); }
  });
  selPop.replaceChildren(...(isGuest() ? [] : [talk]), fav, link);
  selPop.hidden = false;
  // Layar sentuh / sempit: menempel di bawah layar (menu salin bawaan HP muncul di dekat sorotan; sorotan bisa di tepi bawah).
  // Layar lebar: di atas sorotan, atau di bawahnya kalau tidak muat.
  const docked = window.matchMedia('(hover: none), (max-width: 720px)').matches;
  selPop.classList.toggle('docked', docked);
  if (docked) { selPop.style.left = ''; selPop.style.top = ''; } else {
    const r = range.getBoundingClientRect();
    const w = selPop.offsetWidth;
    const h = selPop.offsetHeight;
    const above = r.top - h - 8 > 0;
    selPop.style.left = `${window.scrollX + Math.max(8, Math.min(r.left + r.width / 2 - w / 2, document.documentElement.clientWidth - w - 8))}px`;
    selPop.style.top = `${window.scrollY + (above ? r.top - h - 8 : r.bottom + 8)}px`;
  }
}
let selTimer = null;
document.addEventListener('selectionchange', () => {
  clearTimeout(selTimer);
  // Tunggu sorotan selesai (mouse dilepas / jari berhenti) supaya kotak tidak melompat-lompat.
  selTimer = setTimeout(() => { if (!selDragging) showSelPop(); }, 250);
});
let selDragging = false;
$('content').addEventListener('mousedown', () => { selDragging = true; hideSelPop(); });
document.addEventListener('mouseup', () => { if (selDragging) { selDragging = false; setTimeout(showSelPop, 0); } });
selPop.addEventListener('mousedown', (e) => e.preventDefault()); // klik tombol tidak menghapus sorotan
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideSelPop(); });
window.addEventListener('resize', () => { if (!selPop.hidden) showSelPop(); }); // HP: bilah alamat muncul/hilang = resize → hitung ulang posisi
window.addEventListener('hashchange', hideSelPop);
