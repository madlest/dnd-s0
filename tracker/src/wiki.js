// wiki.js — tampilkan catatan wiki di tracker, dengan penanda angka diganti data aturan.
//
// Sumber catatan: HackMD (lewat link /download, tanpa API & kuota). Daftar dari tab "Wiki" di Sheet.
//
// Penanda (huruf besar/kecil & spasi diabaikan):
//   {{Warrior.HPMax}}                 statistik class: HPMax, MPMax, AC, INIT, ATKMelee, ATKRanged, DEF, Gerakan, Jangkauan, Grup
//   {{Warrior.ShieldSlam.MP}}         skill: MP, HP, Slot, Deskripsi
//   {{Warrior.ShieldSlam.Boost2.MP}}  boost ke-2 skill itu: MP, Efek  (Boost = Boost1)
//   {{Item.HealingHerb.PulihHP}}      item: PulihHP (jumlah HP dari Efek Pakai), EfekPakai, Deskripsi (nama lama: Efek)
//   {{Status.Tenet.MaksStack}}        status: MaksStack, Kategori, Deskripsi
// Penanda yang tidak dikenal tampil sebagai ⚠{{...}} supaya DM tahu ada yang salah.
//
// Extra Skill TIDAK PERNAH dipakai di sini (spoiler; tidak boleh ditulis di HackMD), KECUALI halaman buatan tracker
// "Extra Skill terbuka" yang hanya berisi Extra Skill yang DM tandai "Tampilkan di wiki" (lihat extraPage).
const crypto = require('crypto');
const MarkdownIt = require('markdown-it');
const rules = require('./rules');


// html: false → HTML mentah di catatan tidak dijalankan (aman). breaks: true seperti HackMD.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.use(containerPlugin);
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
 * Blok ":::" ala HackMD (dibuat sendiri, tanpa library tambahan):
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
const ITEM_FIELDS = { pulihhp: 'healHp', healhp: 'healHp', efekpakai: 'useEffect', deskripsi: 'effect', desc: 'effect', efek: 'effect', effect: 'effect' };
const STATUS_FIELDS = { maksstack: 'maxStack', maxstack: 'maxStack', kategori: 'category', deskripsi: 'desc', desc: 'desc' };

/** Nilai satu penanda, atau undefined kalau tidak dikenal. */
function resolve(inner) {
  // Hanya bagian umum yang dipakai (class, skill, boost, item, status). Item & status: dunia wiki (dunia pertama).
  // TODO(campaign): tahap 5 — dunia dari note yang dibuka.
  const { firstCampaignId } = require('./db');
  const defs = require('./defs');
  const w = defs.worldOfCampaign(firstCampaignId());
  const all = { ...rules.dmRules(), items: defs.items(w), statuses: defs.statuses(w) };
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

/**
 * Ubah markdown catatan jadi HTML aman.
 * @param {string} source isi catatan
 * @param {object} [links] { map: Map alamat note → id, self: id catatan ini (untuk link "#Bagian" di catatan yang sama) }
 * @returns {{ html, unresolved, toc: {level, text, id}[] }} toc = heading H1–H3 (id tanpa awalan "h-")
 */
function render(source, links = {}) {
  const nonce = crypto.randomBytes(4).toString('hex');
  const text = preprocess(String(source).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''), nonce); // buang metadata YAML

  // Penanda diganti token dulu, lalu token diganti <span> setelah markdown diubah jadi HTML.
  // Editor kadang menulis "\{\{...\}\}", jadi garis miring terbalik diabaikan.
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
  // Link keluar dibuka di tab baru.
  html = html.replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener noreferrer" href="$1');

  return { html, unresolved: found.filter((f) => f.value === undefined).map((f) => f.inner), toc: env.headings };
}

// ===== Sumber: HackMD =====

const cache = new Map(); // id → { at, text }
const HACKMD_CACHE_MS = Number(process.env.HACKMD_CACHE_MS ?? 2 * 60 * 1000);

/** Hapus simpanan isi note (tombol "Segarkan" DM). */
function clearCache() {
  cache.clear();
}

/**
 * Ambil isi note. HackMD: lewat link download (bukan API → tidak memakai kuota), disimpan 2 menit;
 * kalau HackMD gagal, versi terakhir tetap ditampilkan (stale = true).
 */
async function fetchPage(meta) {
  if (!meta.src) throw new Error('Link note belum diisi di tab Wiki.');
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

// ===== Halaman buatan tracker: Extra Skill yang DM tampilkan di wiki =====
// Extra Skill tetap spoiler: hanya yang DM tandai "Tampilkan di wiki" (tab Data → Skill) yang masuk sini.
// Isi dibuat dari database (bukan HackMD). Nama skill ditulis tebal (bukan judul), supaya tidak ikut
// terbuang oleh pengaman "bagian berjudul Extra Skill".
const EXTRA_PAGE = { id: 'extra-skill-terbuka', title: 'Extra Skill terbuka' };

function extraPage() {
  const skills = require('./skills');
  let list = [];
  try { list = skills.publicExtras(skills.firstWorldId()); } catch (err) {
    console.warn('[wiki] daftar Extra Skill terbuka tidak terbaca:', err.message); // mis. database belum/tidak terbuka (uji)
  }
  if (!list.length) return null;
  const folder = (rules.wikiPages()[0] || {}).folder || '';
  return { ...EXTRA_PAGE, folder, list };
}

function extraMarkdown(list) {
  const out = ['---', 'tags: dnd-s0, skill', '---', 'Extra Skill yang sudah dibuka DM untuk semua pemain. Halaman ini dibuat otomatis oleh tracker.', ''];
  const byCls = new Map();
  for (const x of list) { if (!byCls.has(x.cls)) byCls.set(x.cls, []); byCls.get(x.cls).push(x); }
  for (const [cls, arr] of byCls) {
    out.push(`## ${cls || 'Umum'}`, '');
    for (const x of arr) {
      out.push(`**${x.name.replace(/([*_`[\]\\<>])/g, '\\$1')}** — ${x.mp} MP${x.level ? ` · terbuka di Level ${x.level}` : ''}`, '', x.desc || '', '');
    }
  }
  return out.join('\n');
}

// ===== Halaman buatan tracker: karakter (profil + skill) =====
// Satu halaman per karakter aktif di dunia wiki, folder "<folder wiki>/Karakter/<campaign>". DM bisa menyembunyikan
// per karakter (tombol di kartu). Isi dari database (char-sheet.wikiCharacters): tanpa stat, dompet, catatan DM.
const CHAR_PREFIX = 'karakter-';

function charPages() {
  try {
    const skills = require('./skills');
    const sheet = require('./char-sheet');
    const folder = (rules.wikiPages()[0] || {}).folder || '';
    return sheet.wikiCharacters(skills.firstWorldId()).map((c) => ({
      id: `${CHAR_PREFIX}${c.id}`, title: c.name, folder: [folder, 'Karakter', String(c.campaign).replace(/\//g, '-')].filter(Boolean).join('/'), char: c,
    }));
  } catch (err) {
    console.warn('[wiki] halaman karakter tidak terbaca:', err.message); // mis. database belum/tidak terbuka (uji)
    return [];
  }
}

/** Teks bebas dari pemain → markdown biasa (tanda baca di-escape: tidak bisa membuat judul, link, atau penanda {{…}}). */
const mdText = (t) => String(t || '').replace(/([\\`*_{}[\]()#+\-.!<>|:~=])/g, '\\$1');

function charMarkdown(c) {
  const slug = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const out = ['---', `tags: karakter, ${slug(c.class)}`, '---',
    `**${mdText(c.class)}** · Level ${c.level} · ${c.dmPlayed ? 'Dimainkan DM' : c.player ? `Pemain: ${mdText(c.player)}` : 'Pemain'} · Campaign: ${mdText(c.campaign)}`, '',
    '## Deskripsi', '', c.descr ? mdText(c.descr) : '_Belum ada deskripsi._', '', '## Skill', ''];
  if (!c.skills.length) out.push('_Belum ada skill._');
  for (const s of c.skills) {
    const cost = [s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`].filter(Boolean).join(' + ');
    out.push(`**${mdText(s.name)}** — ${mdText(s.slot)}${cost ? ` · ${cost}` : ''}`, '', s.desc ? mdText(s.desc) : '', '');
  }
  out.push('', '_Halaman ini dibuat otomatis oleh tracker dari data karakter._');
  return out.join('\n');
}

/** Tambah halaman ke pohon di folder "A/B/C" (folder dibuat kalau belum ada). */
function addToTree(root, folder, leaf) {
  let node = root;
  for (const name of folder.split('/').filter(Boolean)) {
    let f = node.children.find((x) => !x.id && x.title === name);
    if (!f) { f = { title: name, children: [] }; node.children.push(f); }
    node = f;
  }
  node.children.push(leaf);
}

// ===== Dipakai server.js =====

const errMsg = (err) => (err.name === 'TimeoutError' ? 'Wiki tidak menjawab.' : err.message);

/** Daftar catatan sebagai pohon folder. */
async function tree() {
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
  const ex = extraPage();
  if (ex) {
    let node = root;
    for (const name of ex.folder.split('/').filter(Boolean)) node = node.children.find((c) => !c.id && c.title === name) || node;
    node.children.push({ id: ex.id, title: ex.title, children: [] });
  }
  for (const cp of charPages()) addToTree(root, cp.folder, { id: cp.id, title: cp.title, children: [] });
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
  const ex = extraPage();
  const pages = [...rules.wikiPages(), ...(ex ? [ex] : []), ...charPages()];
  return Promise.all(pages.map(async (meta) => {
    try {
      const { text } = meta.char ? { text: charMarkdown(meta.char) } : meta.id === EXTRA_PAGE.id ? { text: extraMarkdown(meta.list) } : await fetchPage(meta);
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
    const pages = rules.wikiPages();
    const ex = id === EXTRA_PAGE.id ? extraPage() : null;
    const cp = String(id).startsWith(CHAR_PREFIX) ? charPages().find((p) => p.id === id) : null;
    const meta = ex || cp || pages.find((p) => p.id === id);
    if (!meta) return { status: 404, error: 'Catatan ini tidak ada di daftar wiki.' };
    const { text, stale } = cp ? { text: charMarkdown(cp.char), stale: false } : ex ? { text: extraMarkdown(ex.list), stale: false } : await fetchPage(meta);
    const map = new Map();
    for (const p of pages) for (const a of p.aliases || []) map.set(a, p.id);
    const { html, unresolved, toc } = render(text, { map, self: id });
    const editUrl = forDM ? meta.edit || null : null;
    return { status: 200, id, title: meta.title, html, unresolved, toc, tags: parseTags(text), editUrl, stale };
  } catch (err) {
    return { status: err.status || 502, error: errMsg(err) };
  }
}

module.exports = { render, page, tree, resolve, clearCache, index, parseTags };
