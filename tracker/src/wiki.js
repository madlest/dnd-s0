// wiki.js — tampilkan catatan wiki di tracker, dengan penanda angka diganti data aturan.
//
// Sumber catatan:
//   - Outline (kalau OUTLINE_URL & OUTLINE_API_KEY diisi): daftar = semua collection/dokumen yang
//     bisa dibaca user Outline pemilik kunci API (user "Pemain", peran Guest). DM membagikan
//     collection ke "Pemain" = collection itu tampil di tracker, lengkap dengan foldernya.
//   - HedgeDoc (lama): daftar dari tab "Wiki" di Sheet.
//
// Penanda (huruf besar/kecil & spasi diabaikan):
//   {{Warrior.HPMax}}                 statistik class: HPMax, MPMax, AC, INIT, ATKMelee, ATKRanged, DEF, Gerakan, Jangkauan, Grup
//   {{Warrior.ShieldSlam.MP}}         skill: MP, HP, Slot, Deskripsi
//   {{Warrior.ShieldSlam.Boost2.MP}}  boost ke-2 skill itu: MP, Efek  (Boost = Boost1)
//   {{Item.HealingHerb.PulihHP}}      item: PulihHP, Efek
//   {{Status.Tenet.MaksStack}}        status: MaksStack, Kategori, Deskripsi
// Penanda yang tidak dikenal tampil sebagai ⚠{{...}} supaya DM tahu ada yang salah.
//
// Extra Skill TIDAK PERNAH dipakai di sini (spoiler; memang tidak boleh ditulis di wiki).
const crypto = require('crypto');
const MarkdownIt = require('markdown-it');
const rules = require('./rules');

const WIKI_INTERNAL = (process.env.WIKI_INTERNAL_URL || '').replace(/\/+$/, ''); // dari server tracker ke HedgeDoc
const WIKI_URL = (process.env.WIKI_URL || '').replace(/\/+$/, ''); // alamat publik wiki
const OUTLINE_URL = (process.env.OUTLINE_URL || '').replace(/\/+$/, ''); // dari server tracker ke Outline
const OUTLINE_API_KEY = process.env.OUTLINE_API_KEY || '';
const MODE = OUTLINE_URL && OUTLINE_API_KEY ? 'outline' : 'hedgedoc';
// Outline memakai FORCE_HTTPS: permintaan internal (http) harus mengaku datang lewat HTTPS
// (sama seperti yang dikirim nginx), kalau tidak ditolak 405.
const OUTLINE_HEADERS = { Authorization: `Bearer ${OUTLINE_API_KEY}`, 'X-Forwarded-Proto': 'https' };
const CACHE_MS = 10 * 1000;

// html: false → HTML mentah di catatan tidak dijalankan (aman). breaks: true seperti HedgeDoc.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.use(containerPlugin);
md.use(togglePlugin);
md.use(headingIdPlugin);

/**
 * Id heading sama seperti HackMD (spasi → "-", tanda baca dibuang, huruf besar/kecil tetap;
 * heading kembar → "-1", "-2", …), supaya link "note#Bagian" dari HackMD tetap mengarah ke bagian yang benar.
 * Di HTML id diberi awalan "h-" supaya tidak bentrok dengan id halaman tracker.
 * Heading H1–H3 dikumpulkan ke env.headings untuk daftar isi.
 */
function hackmdSlug(text) {
  return String(text).trim().replace(/\s+/g, '-').replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/g, '');
}
function headingIdPlugin(mdi) {
  mdi.core.ruler.push('heading_ids', (state) => {
    const env = state.env || {};
    const seen = env.seenIds || (env.seenIds = new Map());
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'heading_open') continue;
      const inline = tokens[i + 1];
      const raw = (inline.children || []).filter((c) => c.type === 'text' || c.type === 'code_inline').map((c) => c.content).join('');
      const text = (env.clean ? env.clean(raw) : raw).trim();
      const slug = hackmdSlug(text);
      if (!slug) continue;
      let id = slug;
      if (seen.has(slug)) { const n = seen.get(slug) + 1; seen.set(slug, n); id = `${slug}-${n}`; } else seen.set(slug, 0);
      tokens[i].attrSet('id', `h-${id}`);
      const level = Number(tokens[i].tag.slice(1));
      if (env.headings && level <= 3) env.headings.push({ level, text, id });
    }
  });
}

/**
 * Toggle block Outline: "+++" (3 atau lebih) ... "+++" dengan jumlah sama.
 * Paragraf pertama di dalamnya = judul yang selalu terlihat (<summary>).
 */
function togglePlugin(mdi) {
  const lineAt = (state, n) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
  mdi.block.ruler.before('fence', 'toggle', (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const m = /^(\+{3,})\s*$/.exec(lineAt(state, startLine));
    if (!m) return false;
    if (silent) return true;
    let next = startLine;
    while (++next < endLine) if (lineAt(state, next).trim() === m[1]) break;
    const oldMax = state.lineMax;
    state.lineMax = next;
    const open = state.push('toggle_open', 'details', 1);
    open.block = true;
    open.map = [startLine, next];
    const first = state.tokens.length;
    state.md.block.tokenize(state, startLine + 1, next);
    // Paragraf pertama jadi <summary>.
    if (state.tokens[first] && state.tokens[first].type === 'paragraph_open') {
      state.tokens[first].tag = 'summary';
      const close = state.tokens.findIndex((t, i) => i > first && t.type === 'paragraph_close' && t.level === state.tokens[first].level);
      if (close > 0) state.tokens[close].tag = 'summary';
    }
    state.push('toggle_close', 'details', -1).block = true;
    state.lineMax = oldMax;
    state.line = Math.min(next + 1, endLine);
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  mdi.renderer.rules.toggle_open = () => '<details class="spoiler">\n';
}

/**
 * Blok ":::" ala HackMD/HedgeDoc (dibuat sendiri, tanpa library tambahan):
 *   :::spoiler Judul ... :::   → <details> yang bisa dibuka
 *   :::info / warning / success / danger ... ::: → kotak berwarna
 * Boleh bersarang.
 */
function containerPlugin(mdi) {
  const lineAt = (state, n) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
  mdi.block.ruler.before('fence', 'container', (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const m = /^:::\s*(spoiler|info|warning|success|danger|tip)\b\s*(.*)$/.exec(lineAt(state, startLine));
    if (!m) return false;
    if (silent) return true;
    let next = startLine;
    let depth = 1;
    while (++next < endLine) {
      const l = lineAt(state, next).trim();
      if (/^:::\s*\S/.test(l)) depth += 1;
      else if (l === ':::' && --depth === 0) break;
    }
    const oldParent = state.parentType;
    const oldMax = state.lineMax;
    state.parentType = 'container';
    state.lineMax = next;
    const open = state.push('container_open', 'div', 1);
    open.block = true;
    open.info = m[1];
    open.meta = m[2].trim();
    open.map = [startLine, next];
    state.md.block.tokenize(state, startLine + 1, next);
    const close = state.push('container_close', 'div', -1);
    close.block = true;
    close.info = m[1];
    state.parentType = oldParent;
    state.lineMax = oldMax;
    state.line = Math.min(next + 1, endLine);
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  mdi.renderer.rules.container_open = (tokens, idx) => {
    const t = tokens[idx];
    if (t.info === 'spoiler') return `<details class="spoiler"><summary>${mdi.renderInline(t.meta || 'Spoiler')}</summary>\n`;
    return `<div class="box box-${t.info}">\n`;
  };
  mdi.renderer.rules.container_close = (tokens, idx) => (tokens[idx].info === 'spoiler' ? '</details>\n' : '</div>\n');
}

/**
 * Bersihkan sintaks khusus HackMD sebelum diubah ke HTML:
 * blok <style>, komentar <!-- --> dan {%hackmd ... %} dibuang; ==teks== ditandai token (jadi <mark> setelahnya).
 * Isi blok kode ``` tidak diubah.
 */
function preprocess(text, nonce) {
  let inFence = false;
  let inStyle = false;
  let inComment = false; // di dalam komentar HTML <!-- ... --> (HackMD menyembunyikannya)
  let skipLevel = 0; // >0 = sedang membuang bagian "Extra Skill" (sampai heading setingkat/lebih tinggi)
  const out = [];
  for (let line of text.split(/\r?\n/)) {
    // Komentar HTML dibuang (boleh lebih dari satu baris), kecuali di dalam blok kode.
    if (!inFence) {
      if (inComment) {
        const end = line.indexOf('-->');
        if (end < 0) continue;
        inComment = false;
        line = line.slice(end + 3);
        if (!line.trim()) continue;
      }
      line = line.replace(/<!--[\s\S]*?-->/g, '');
      const start = line.indexOf('<!--');
      if (start >= 0) { inComment = true; line = line.slice(0, start); if (!line.trim()) continue; }
    }
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence && /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      if (skipLevel && h[1].length <= skipLevel) skipLevel = 0;
      // DM-ONLY: Extra Skill = spoiler. Bagian ini SELALU dibuang, walau ada yang menulisnya di note.
      if (!skipLevel && /^extra\s*skills?\b/i.test(h[2].trim())) skipLevel = h[1].length;
    }
    if (skipLevel) continue;
    if (!inFence) {
      if (/^\s*<style[\s>]/i.test(line)) inStyle = true;
      if (inStyle) { if (/<\/style>/i.test(line)) inStyle = false; continue; }
      if (/^\s*\{%\s*hackmd\b.*%\}\s*$/i.test(line)) continue;
      // [TOC] ala HackMD → paragraf sendiri berisi token (jadi tempat daftar isi setelah diubah ke HTML).
      if (/^\s*\[toc\]\s*$/i.test(line)) { out.push('', `TOC${nonce}X`, ''); continue; }
      out.push(line.replace(/==(?=\S)((?:[^=\n]|=(?!=))*?\S)==/g, `MK${nonce}O$1MK${nonce}C`));
    } else out.push(line);
  }
  return out.join('\n');
}

const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const findBy = (list, name, get) => list.find((x) => key(get(x)) === key(name));

const CLASS_FIELDS = {
  hpmax: 'hpMax', mpmax: 'mpMax', ac: 'ac', init: 'init', atkmelee: 'atkMelee', atkranged: 'atkRanged',
  def: 'def', gerakan: 'moveFeet', movefeet: 'moveFeet', jangkauan: 'reach', reach: 'reach', grup: 'group', group: 'group',
};
const SKILL_FIELDS = { mp: 'mp', biayamp: 'mp', hp: 'hp', biayahp: 'hp', slot: 'slot', deskripsi: 'desc', desc: 'desc' };
const BOOST_FIELDS = { mp: 'mp', biayamp: 'mp', efek: 'effect', effect: 'effect' };
const ITEM_FIELDS = { pulihhp: 'healHp', healhp: 'healHp', efek: 'effect', effect: 'effect' };
const STATUS_FIELDS = { maksstack: 'maxStack', maxstack: 'maxStack', kategori: 'category', deskripsi: 'desc', desc: 'desc' };

/** Nilai satu penanda, atau undefined kalau tidak dikenal. */
function resolve(inner) {
  const all = rules.dmRules(); // hanya bagian umum yang dipakai (class, skill, boost, item, status)
  const parts = inner.split('.').map((p) => p.trim());
  const pick = (obj, fields, f) => (obj && key(f) in fields ? obj[fields[key(f)]] ?? '—' : undefined);

  if (parts.length === 3 && key(parts[0]) === 'item') return pick(findBy(all.items, parts[1], (i) => i.name), ITEM_FIELDS, parts[2]);
  if (parts.length === 3 && key(parts[0]) === 'status') {
    const st = findBy(all.statuses, parts[1], (s) => s.name);
    if (st && key(parts[2]) in { maksstack: 1, maxstack: 1 }) return st.maxStack ?? 1;
    return pick(st, STATUS_FIELDS, parts[2]);
  }
  const cls = findBy(Object.values(all.classes), parts[0], (c) => c.name);
  if (!cls) return undefined;
  if (parts.length === 2) return pick(cls, CLASS_FIELDS, parts[1]);
  const skill = all.skills.find((s) => s.cls === cls.name && key(s.name) === key(parts[1]));
  if (!skill) return undefined;
  if (parts.length === 3) return pick(skill, SKILL_FIELDS, parts[2]);
  const m = /^boost(\d*)$/.exec(key(parts[2]));
  if (parts.length === 4 && m) {
    const boost = all.boosts.filter((b) => b.skill === skill.id)[Number(m[1] || 1) - 1];
    return pick(boost, BOOST_FIELDS, parts[3]);
  }
  return undefined;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Ubah markdown catatan jadi HTML aman.
 * @param {string} source isi catatan
 * @param {object} [links] { ids: Set id catatan di daftar, urls: Map url Outline → id,
 *   map: Map alamat note → id, self: id catatan ini (untuk link "#Bagian" di catatan yang sama) }
 * @returns {{ html, unresolved, toc: {level, text, id}[] }} toc = heading H1–H3 (id tanpa awalan "h-")
 */
function render(source, links = {}) {
  const ids = links.ids || new Set();
  const urls = links.urls || new Map();
  const nonce = crypto.randomBytes(4).toString('hex');
  const text = preprocess(String(source).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''), nonce); // buang metadata YAML

  // Penanda diganti token dulu, lalu token diganti <span> setelah markdown diubah jadi HTML.
  // Editor Outline kadang menulis "\{\{...\}\}", jadi garis miring terbalik diabaikan.
  const found = [];
  const withTokens = text.replace(/\\?\{\\?\{([^{}\n]{1,120}?)\\?\}\\?\}/g, (all, inner) => {
    const clean = inner.replace(/\\(.)/g, '$1').trim();
    found.push({ inner: clean, value: resolve(clean) });
    return `PH${nonce}N${found.length - 1}E`;
  });

  const env = {
    headings: [],
    // Teks heading untuk id & daftar isi: tanda ==mark== dibuang, penanda diganti nilainya.
    clean: (s) => s.replace(new RegExp(`MK${nonce}[OC]`, 'g'), '')
      .replace(new RegExp(`PH${nonce}N(\\d+)E`, 'g'), (all, i) => String(found[Number(i)].value ?? `{{${found[Number(i)].inner}}}`)),
  };
  let html = md.render(withTokens, env)
    .replace(new RegExp(`MK${nonce}O`, 'g'), '<mark>')
    .replace(new RegExp(`MK${nonce}C`, 'g'), '</mark>');
  html = html.replace(new RegExp(`PH${nonce}N(\\d+)E`, 'g'), (all, i) => {
    const f = found[Number(i)];
    return f.value === undefined
      ? `<span class="ph bad" title="Penanda tidak dikenal">⚠{{${esc(f.inner)}}}</span>`
      : `<span class="ph" title="{{${esc(f.inner)}}}">${esc(f.value)}</span>`;
  });

  // Link ke note lain yang ada di daftar (HackMD dll.) → buka di tracker, termasuk #Bagian
  // (alamat tracker: /wiki#<id catatan>/<bagian>). ?query diabaikan.
  if (links.map && links.map.size) {
    html = html.replace(/href="([^"#?]+)(?:\?[^"#]*)?(?:#([^"]*))?"/g, (all, url, anchor) => {
      const id = links.map.get(url.replace(/\/+$/, ''));
      if (!id) return all;
      return `href="/wiki#${encodeURIComponent(id)}${anchor ? `/${anchor}` : ''}"`;
    });
  }
  // Link "#Bagian" di catatan yang sama.
  if (links.self) {
    html = html.replace(/href="#([^"]+)"/g, (all, anchor) => `href="#${encodeURIComponent(links.self)}/${anchor}"`);
  }
  // [TOC] ala HackMD → tempat daftar isi (diisi di browser, bisa dilipat).
  html = html.replace(new RegExp(`<p>TOC${nonce}X</p>`, 'g'), '<div class="wiki-toc-inline"></div>');
  // Link Outline (/doc/judul-xxxx, relatif atau lengkap) ke dokumen di daftar → buka di tracker.
  const base = WIKI_URL ? `(?:${reEsc(WIKI_URL)})?` : '';
  html = html.replace(new RegExp(`href="${base}(/doc/[A-Za-z0-9_-]+)(#[^"]*)?"`, 'g'),
    (all, url) => (urls.has(url) ? `href="/wiki#${urls.get(url)}"` : all));
  // Gambar Outline butuh login → diambil lewat tracker.
  html = html.replace(/src="(?:[^"]*)\/api\/attachments\.redirect\?id=([0-9a-f-]{36})"/g, 'src="/api/wiki-file/$1"');
  if (WIKI_URL) {
    // HedgeDoc: link ke catatan lain yang ada di daftar → buka di tracker.
    html = html.replace(new RegExp(`href="${reEsc(WIKI_URL)}/([A-Za-z0-9_-]+)(#[^"]*)?"`, 'g'),
      (all, id) => (ids.has(id) ? `href="/wiki#${id}"` : all));
    // Gambar upload HedgeDoc dengan alamat relatif.
    html = html.replace(/src="\/uploads\//g, `src="${esc(WIKI_URL)}/uploads/`);
  }
  // Link keluar dibuka di tab baru.
  html = html.replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener noreferrer" href="$1');

  return { html, unresolved: found.filter((f) => f.value === undefined).map((f) => f.inner), toc: env.headings };
}

// ===== Sumber: Outline =====

async function outline(method, body) {
  const r = await fetch(`${OUTLINE_URL}/api/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...OUTLINE_HEADERS },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 401) throw new Error('Kunci API Outline tidak berlaku.');
  if (r.status === 403 || r.status === 404) throw Object.assign(new Error('Dokumen tidak bisa dibaca tracker.'), { status: 404 });
  if (!r.ok) throw new Error(`Outline membalas ${r.status}.`);
  return (await r.json()).data;
}

let treeCache = { at: 0, value: null };

/** Pohon folder: [{ title, children: [{ id, title, url, children }] }] (disimpan 10 detik). */
async function outlineTree() {
  if (treeCache.value && Date.now() - treeCache.at < CACHE_MS) return treeCache.value;
  const cols = [];
  for (let offset = 0; ; offset += 100) {
    const page = await outline('collections.list', { limit: 100, offset });
    cols.push(...page);
    if (page.length < 100) break;
  }
  const strip = (n) => ({ id: n.id, title: n.title || 'Tanpa judul', url: n.url, children: (n.children || []).map(strip) });
  const tree = [];
  for (const c of cols.sort((a, b) => String(a.index || '').localeCompare(String(b.index || '')) || a.name.localeCompare(b.name))) {
    const docs = await outline('collections.documents', { id: c.id });
    tree.push({ title: c.name, children: docs.map(strip) });
  }
  treeCache = { at: Date.now(), value: tree };
  return tree;
}

function flatten(tree) {
  const out = [];
  const walk = (nodes) => { for (const n of nodes) { if (n.id) out.push(n); walk(n.children || []); } };
  walk(tree);
  return out;
}

// ===== Sumber: HedgeDoc (lama) =====

const cache = new Map(); // id → { at, text }
const HACKMD_CACHE_MS = Number(process.env.HACKMD_CACHE_MS ?? 2 * 60 * 1000);

/** Hapus simpanan isi note (tombol "Segarkan" DM). */
function clearCache() {
  cache.clear();
  treeCache = { at: 0, value: null };
}

/**
 * Ambil isi note. HackMD: lewat link download (bukan API → tidak memakai kuota), disimpan 2 menit;
 * kalau HackMD gagal, versi terakhir tetap ditampilkan (stale = true).
 */
async function fetchPage(meta) {
  if (!meta.src) return { text: await fetchNote(meta.id), stale: false };
  const hit = cache.get(meta.id);
  if (hit && Date.now() - hit.at < HACKMD_CACHE_MS) return { text: hit.text, stale: false };
  try {
    const r = await fetch(meta.src, { redirect: 'follow', signal: AbortSignal.timeout(10000) });
    const allowed = new URL(process.env.HACKMD_ORIGIN || 'https://hackmd.io').host;
    if (new URL(r.url).host.replace(/^www\./, '') !== allowed) throw new Error('Alamat note dialihkan ke situs lain.');
    if (r.status === 401 || r.status === 403) throw new Error('Note ini tidak bisa dibaca lewat link (izinnya privat). Ubah izin baca di HackMD.');
    if (r.status === 404) throw new Error('Note tidak ditemukan di HackMD. Cek link di tab Wiki.');
    if (!r.ok) throw new Error(`HackMD membalas ${r.status}.`);
    const text = await r.text();
    if (/^\s*<!doctype html/i.test(text)) throw new Error('Note ini tidak bisa dibaca lewat link (izinnya privat?).');
    cache.set(meta.id, { at: Date.now(), text });
    return { text, stale: false };
  } catch (err) {
    if (hit) return { text: hit.text, stale: true };
    throw err;
  }
}

/** Ambil isi catatan dari HedgeDoc (disimpan 10 detik). */
async function fetchNote(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text;
  if (!WIKI_INTERNAL) throw new Error('Wiki belum diatur di server (WIKI_INTERNAL_URL).');
  const r = await fetch(`${WIKI_INTERNAL}/${encodeURIComponent(id)}/download`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  if (r.status === 403 || r.status === 401 || (r.status >= 300 && r.status < 400)) {
    throw new Error('Catatan ini tidak bisa dibaca tamu (izinnya privat). Ubah izinnya di wiki.');
  }
  if (r.status === 404) throw new Error('Catatan tidak ditemukan di wiki. Cek link di tab Wiki.');
  if (!r.ok) throw new Error(`Wiki membalas ${r.status}.`);
  const text = await r.text();
  cache.set(id, { at: Date.now(), text });
  return text;
}

// ===== Dipakai server.js =====

const errMsg = (err) => (err.name === 'TimeoutError' ? 'Wiki tidak menjawab.' : err.message);

/** Daftar catatan sebagai pohon folder. */
async function tree() {
  if (MODE === 'outline') return outlineTree();
  // Daftar dari tab Wiki di Sheet; kolom Folder "A/B" = folder bertingkat.
  const root = { children: [] };
  for (const p of rules.wikiPages()) {
    let node = root;
    for (const name of (p.folder || '').split('/').filter(Boolean)) {
      let f = node.children.find((c) => !c.id && c.title === name);
      if (!f) { f = { title: name, children: [] }; node.children.push(f); }
      node = f;
    }
    node.children.push({ id: p.id, title: p.title, children: [] });
  }
  return [{ title: null, children: root.children }];
}

/**
 * Tag catatan dari metadata YAML ala HackMD/Obsidian:
 *   tags: a, b   ·   tags: [a, b]   ·   tags:\n  - a\n  - b   ·   ###### tags: `a` `b` (HackMD lama)
 * Hasil: huruf kecil, tanpa "#", tanpa dobel.
 */
function parseTags(text) {
  const out = [];
  const src = String(text);
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src);
  if (fm) {
    const m = /^tags\s*:[ \t]*(.*)$/im.exec(fm[1]);
    if (m && m[1].trim()) out.push(...m[1].replace(/^\[|\]$/g, '').split(','));
    else if (m) {
      const after = fm[1].slice(m.index + m[0].length).split(/\r?\n/);
      for (const l of after) { const li = /^\s*-\s*(.+)$/.exec(l); if (!li) { if (l.trim()) break; continue; } out.push(li[1]); }
    }
  }
  const old = /^#{1,6}\s*tags\s*:\s*(.+)$/im.exec(src);
  if (old) out.push(...(old[1].match(/`([^`]+)`/g) || []).map((t) => t.slice(1, -1)));
  const clean = out.map((t) => t.trim().replace(/^["']|["']$/g, '').replace(/^#/, '').toLowerCase()).filter(Boolean);
  return [...new Set(clean)];
}

const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (all, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));
// Tag blok → spasi, tag sebaris (<strong>, <a>, <mark>, …) → dibuang supaya "kena <b>Stun</b>." tetap rapi.
const plain = (html) => decode(html
  .replace(/<\/?(?:p|li|ul|ol|h[1-6]|div|details|summary|table|thead|tbody|tr|td|th|br|hr|blockquote|pre)\b[^>]*>/gi, ' ')
  .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/**
 * Isi catatan sebagai teks per bagian (untuk pencarian di browser) + tag.
 * Diambil dari HTML yang SUDAH dibersihkan (Extra Skill sudah dibuang), jadi pemain hanya
 * mendapat teks yang memang bisa dibacanya di halaman wiki.
 * @returns {Promise<{id, title, tags, error?, sections: {id, heading, level, text}[]}[]>}
 */
async function index() {
  if (MODE === 'outline') return [];
  const pages = rules.wikiPages();
  return Promise.all(pages.map(async (meta) => {
    try {
      const { text } = await fetchPage(meta);
      const { html } = render(text, { self: meta.id });
      const sections = [];
      // Potong di setiap heading: teks sebelum heading pertama = bagian tanpa judul.
      const parts = html.split(/(<h[1-6] id="h-[^"]*">[\s\S]*?<\/h[1-6]>)/);
      let cur = { id: '', heading: '', level: 0, text: '' };
      for (const part of parts) {
        const h = /^<h([1-6]) id="h-([^"]*)">([\s\S]*?)<\/h[1-6]>$/.exec(part);
        if (h) {
          if (cur.heading || cur.text) sections.push(cur);
          cur = { id: decode(h[2]), heading: plain(h[3]), level: Number(h[1]), text: '' };
        } else cur.text = `${cur.text} ${plain(part)}`.trim();
      }
      if (cur.heading || cur.text) sections.push(cur);
      return { id: meta.id, title: meta.title, tags: parseTags(text), sections };
    } catch (err) {
      return { id: meta.id, title: meta.title, tags: [], sections: [], error: errMsg(err) };
    }
  }));
}

/**
 * Halaman wiki siap tampil, atau error.
 * @param {boolean} forDM tambahkan alamat edit (hanya untuk DM)
 */
async function page(id, forDM = false) {
  try {
    if (MODE === 'outline') {
      const all = flatten(await outlineTree());
      const meta = all.find((n) => n.id === id);
      if (!meta) return { status: 404, error: 'Catatan ini tidak ada di daftar wiki.' };
      const doc = await outline('documents.info', { id });
      const urls = new Map(all.map((n) => [n.url, n.id]));
      const { html, unresolved, toc } = render(doc.text || '', { urls });
      return { status: 200, id, title: doc.title || meta.title, html, unresolved, toc, editUrl: forDM && WIKI_URL ? `${WIKI_URL}${meta.url}` : null };
    }
    const pages = rules.wikiPages();
    const meta = pages.find((p) => p.id === id);
    if (!meta) return { status: 404, error: 'Catatan ini tidak ada di daftar wiki.' };
    const { text, stale } = await fetchPage(meta);
    const map = new Map();
    for (const p of pages) for (const a of p.aliases || []) map.set(a, p.id);
    const { html, unresolved, toc } = render(text, { ids: new Set(pages.map((p) => p.id)), map, self: id });
    const editUrl = !forDM ? null : meta.edit || (WIKI_URL && !meta.src ? `${WIKI_URL}/${id}` : null);
    return { status: 200, id, title: meta.title, html, unresolved, toc, tags: parseTags(text), editUrl, stale };
  } catch (err) {
    return { status: err.status || 502, error: errMsg(err) };
  }
}

/**
 * Ambil file/gambar dari Outline untuk ditampilkan di tracker (pemain tidak punya akun Outline).
 * Hanya file yang bisa dibaca user "Pemain" di Outline.
 * @returns {Promise<Response|null>}
 */
async function file(id) {
  if (MODE !== 'outline' || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const first = await fetch(`${OUTLINE_URL}/api/attachments.redirect?id=${id}`, {
    headers: OUTLINE_HEADERS,
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (first.ok) return first;
  const loc = first.headers.get('location');
  if (first.status < 300 || first.status >= 400 || !loc) return null;
  // Alamat file (bertanda tangan) diarahkan ke jaringan internal, bukan lewat internet.
  const target = new URL(loc, OUTLINE_URL);
  const internal = new URL(OUTLINE_URL);
  if (WIKI_URL && target.origin === new URL(WIKI_URL).origin) { target.protocol = internal.protocol; target.host = internal.host; }
  if (target.origin !== internal.origin) return null; // hanya file dari Outline sendiri
  const r = await fetch(target, { headers: { 'X-Forwarded-Proto': 'https' }, signal: AbortSignal.timeout(15000) });
  return r.ok ? r : null;
}

module.exports = { render, page, tree, file, resolve, clearCache, index, parseTags, WIKI_URL, MODE };
