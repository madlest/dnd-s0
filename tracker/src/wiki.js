// wiki.js — tampilkan catatan wiki di tracker, dengan penanda angka diganti data aturan.
//
// Sumber catatan: HackMD (lewat link /download, tanpa API & kuota). Daftar note MILIK DUNIA di database
// (tab Data → Wiki, wiki-db.js); tiap campaign melihat note dunianya (+ note khusus campaign itu).
//
// Visibilitas (TODO 6):
//   note: semua / terkunci (isi "???" sampai DM membuka) / dm (pemain tidak melihatnya sama sekali)
//   :::dm … :::               bagian DM saja (DIBUANG sebelum dikirim ke pemain)
//   :::terkunci Nama … :::    pemain melihat "???" sampai DM membuka "Nama" (per karakter / campaign / seluruh dunia)
//   {{lore:Nama}}             (satu baris sendiri) sisipkan lore dari tracker (tab Data → Lore; tidak ada di HackMD)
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
const wikiDb = require('./wiki-db');
const wikiData = require('./wiki-data');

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
    const m = /^:::\s*(spoiler|info|warning|success|danger|tip|dm|terkunci|terbuka)\b\s*(.*)$/.exec(lineAt(state, startLine));
    if (!m) return false;
    if (silent) return true;
    let next = startLine;
    let depth = 1;
    let fence = false; // ":::" di dalam blok kode bukan penutup
    while (++next < endLine) {
      const l = lineAt(state, next).trim();
      if (/^(```|~~~)/.test(l)) { fence = !fence; continue; }
      if (fence) continue;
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
    // Hanya sampai ke sini kalau penonton BOLEH melihat isinya (lihat preprocess): dm/terkunci = DM, terbuka = pemain.
    if (t.info === 'dm') return '<div class="box box-dm"><div class="box-label">👁 DM saja — pemain tidak melihat bagian ini</div>\n';
    if (t.info === 'terkunci') {
      return t.meta
        ? `<div class="box box-lock" data-lock="${esc(t.meta)}"><div class="box-label">🔒 Terkunci: ${esc(t.meta)}</div>\n`
        : '<div class="box box-lock"><div class="box-label">⚠ Blok terkunci tanpa nama (tulis :::terkunci Nama) — tidak bisa dibuka</div>\n';
    }
    if (t.info === 'terbuka') return '<div class="box box-open"><div class="box-label">🔓 Terbuka</div>\n';
    return `<div class="box box-${t.info}">\n`;
  };
  mdi.renderer.rules.container_close = (tokens, idx) => (tokens[idx].info === 'spoiler' ? '</details>\n' : '</div>\n');
}

/**
 * Bersihkan sintaks khusus HackMD sebelum diubah ke HTML:
 * blok <style>, komentar <!-- --> dan {%hackmd ... %} dibuang; ==teks== ditandai token (jadi <mark> setelahnya).
 * Visibilitas (lihat atas): {{lore:Nama}} disisipkan; blok :::dm / :::terkunci yang tidak boleh dilihat penonton
 * DIBUANG di sini (jadi tidak masuk HTML, daftar isi, maupun indeks pencarian).
 * Isi blok kode ``` tidak diubah.
 * @param {object} view { dm, open: Set kunci terbuka, lore(nama) → { body, visibility } | null }
 * @param {Set<string>} locks nama blok terkunci yang ditemui (diisi; untuk tombol buka DM)
 */
function preprocess(text, nonce, view = {}, locks = new Set()) {
  let inFence = false;
  let inStyle = false;
  let inComment = false; // di dalam komentar HTML <!-- ... --> (HackMD menyembunyikannya)
  let skipLevel = 0; // >0 = sedang membuang bagian "Extra Skill" (sampai heading setingkat/lebih tinggi)
  let hideDepth = 0; // >0 = di dalam blok :::dm / :::terkunci yang tidak boleh dilihat (hitung ::: bersarang)
  const out = [];
  const queue = text.split(/\r?\n/).map((line) => ({ line, lore: false }));
  for (let i = 0; i < queue.length; i++) {
    let { line } = queue[i];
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
    // {{lore:Nama}} di baris sendiri → isi lore dari tracker (dibungkus blok sesuai visibilitasnya). Tidak bersarang.
    const lm = !inFence && !queue[i].lore && /^\s*\\?\{\\?\{\s*lore\s*:\s*([^{}]+?)\s*\\?\}\\?\}\s*$/i.exec(line);
    const lore = lm && view.lore ? view.lore(lm[1].replace(/\\(.)/g, '$1')) : null;
    if (lore) {
      const body = String(lore.body || '').split(/\r?\n/);
      const wrap = lore.visibility === 'semua' ? body : [`:::${lore.visibility === 'dm' ? 'dm' : `terkunci ${lore.name}`}`, ...body, ':::'];
      queue.splice(i + 1, 0, ...['', ...wrap, ''].map((l) => ({ line: l, lore: true })));
      continue;
    }
    if (lm && !view.dm && !hideDepth) continue; // lore tidak ada: pemain tidak melihat apa pun (DM melihat ⚠ penanda)
    const h = !inFence && /^(#{1,6})\s+(.*)$/.exec(line);
    if (h && !hideDepth) {
      if (skipLevel && h[1].length <= skipLevel) skipLevel = 0;
      // DM-ONLY: Extra Skill = spoiler. Bagian ini SELALU dibuang, walau ada yang menulisnya di note.
      if (!skipLevel && /^extra\s*skills?\b/i.test(h[2].trim())) skipLevel = h[1].length;
    }
    if (skipLevel) continue;
    // Blok tersembunyi: buang sampai ":::" penutupnya (blok ::: lain di dalamnya ikut dihitung).
    if (hideDepth) {
      if (!inFence && /^\s*:::\s*\S/.test(line)) hideDepth += 1;
      else if (!inFence && /^\s*:::\s*$/.test(line)) hideDepth -= 1;
      continue;
    }
    const blk = !inFence && /^\s*:::\s*(dm|terkunci)\b\s*(.*)$/i.exec(line);
    if (blk) {
      const kind = blk[1].toLowerCase();
      const name = blk[2].trim().replace(/\s+/g, ' ').slice(0, 60);
      if (kind === 'terkunci' && name) locks.add(name);
      if (view.dm) { out.push(`:::${kind}${name ? ` ${name}` : ''}`); continue; }
      if (kind === 'terkunci' && name && view.open && view.open.has(wikiDb.lockKey(name))) { out.push(':::terbuka'); continue; }
      hideDepth = 1;
      if (kind === 'terkunci') out.push('', `LOCK${nonce}X`, '');
      continue;
    }
    if (!inFence && /^\s*:::\s*terbuka\b/i.test(line)) { out.push(line.replace(/terbuka.*/i, 'info')); continue; } // bukan untuk ditulis tangan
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
function resolve(inner, worldId) {
  // Hanya bagian umum yang dipakai (class, skill, boost, item, status) dari dunia note yang dibuka.
  const defs = require('./defs');
  let w = worldId;
  if (w == null) { const { firstCampaignId } = require('./db'); w = defs.worldOfCampaign(firstCampaignId()); }
  const all = { ...rules.dmRules(w), items: defs.items(w), statuses: defs.statuses(w) };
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
 * @param {object} [view] penonton: { worldId, dm, open: Set kunci terbuka, lore(nama) }. Bawaan = pemain tanpa kunci terbuka.
 * @returns {{ html, unresolved, toc: {level, text, id}[], locks: string[] }} toc = heading H1–H3 (id tanpa awalan "h-")
 */
function render(source, links = {}, view = {}) {
  const nonce = crypto.randomBytes(4).toString('hex');
  const locks = new Set();
  const text = preprocess(String(source).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''), nonce, view, locks); // buang metadata YAML

  // Penanda diganti token dulu, lalu token diganti <span> setelah markdown diubah jadi HTML.
  // Editor kadang menulis "\{\{...\}\}", jadi garis miring terbalik diabaikan.
  const found = [];
  const withTokens = text.replace(/\\?\{\\?\{([^{}\n]{1,120}?)\\?\}\\?\}/g, (all, inner) => {
    const clean = inner.replace(/\\(.)/g, '$1').trim();
    found.push({ inner: clean, value: resolve(clean, view.worldId) });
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
  // Blok terkunci (pemain, belum dibuka): isinya sudah dibuang, hanya tanda "???".
  html = html.replace(new RegExp(`<p>LOCK${nonce}X</p>`, 'g'), LOCKED_HTML);
  // Link keluar dibuka di tab baru.
  html = html.replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener noreferrer" href="$1');

  return { html, unresolved: found.filter((f) => f.value === undefined).map((f) => f.inner), toc: env.headings, locks: [...locks] };
}

const LOCKED_HTML = '<div class="wiki-locked">??? <span>Bagian ini belum terbuka.</span></div>';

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

/** Folder halaman buatan tracker = folder note pertama dunia itu (untuk semua campaign). */
const baseFolder = (pages) => (pages.find((p) => p.campaignId == null) || pages[0] || {}).folder || '';

function extraPage(worldId, pages) {
  const skills = require('./skills');
  let list = [];
  try { list = skills.publicExtras(worldId); } catch (err) {
    console.warn('[wiki] daftar Extra Skill terbuka tidak terbaca:', err.message);
  }
  if (!list.length) return null;
  return { ...EXTRA_PAGE, folder: baseFolder(pages), list };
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

// ===== Halaman buatan tracker: panduan pemakaian (src/guide.md) =====
// Selalu ada di setiap dunia (juga dunia tanpa note wiki), paling atas. Bagian :::dm hanya terlihat DM.
const GUIDE_PAGE = { id: 'panduan', title: 'Cara pakai tracker' };
const GUIDE_FILE = require('path').join(__dirname, 'guide.md');
const guideText = () => require('fs').readFileSync(GUIDE_FILE, 'utf8');

// ===== Halaman buatan tracker: karakter (profil + skill) =====
// Satu halaman per karakter aktif di dunia itu, folder "<folder wiki>/Karakter/<campaign>". DM bisa menyembunyikan
// per karakter (tombol di kartu). Isi dari database (char-sheet.wikiCharacters): tanpa stat, dompet, catatan DM.
const CHAR_PREFIX = 'karakter-';

function charPages(worldId, pages) {
  try {
    const sheet = require('./char-sheet');
    const folder = baseFolder(pages);
    return sheet.wikiCharacters(worldId).map((c) => ({
      id: `${CHAR_PREFIX}${c.id}`, title: c.name, folder: [folder, 'Karakter', String(c.campaign).replace(/\//g, '-')].filter(Boolean).join('/'), char: c,
    }));
  } catch (err) {
    console.warn('[wiki] halaman karakter tidak terbaca:', err.message);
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
// viewer = { worldId, campaignId, charId (pemain) | null, dm: true|false }. Semua penyaringan visibilitas di sini.

const errMsg = (err) => (err.name === 'TimeoutError' ? 'Wiki tidak menjawab.' : err.message);

/** Semua halaman yang boleh dilihat penonton: note dunia (+ campaign-nya) + halaman buatan tracker. */
function viewOf(viewer) {
  const pages = wikiDb.pagesFor(viewer);
  // Halaman dari database (Class, Skill): ada di setiap dunia yang punya data class (TODO 9).
  let data = [];
  try { data = wikiData.pages(viewer.worldId); } catch (err) { console.warn('[wiki] halaman data tidak terbaca:', err.message); }
  // Dunia tanpa wiki: panduan + halaman data (tanpa halaman karakter / Extra Skill).
  if (!pages.length) return { pages, ex: null, chars: [], guide: GUIDE_PAGE, data };
  return { pages, ex: extraPage(viewer.worldId, pages), chars: charPages(viewer.worldId, pages), guide: GUIDE_PAGE, data };
}

/** Halaman data (daftar + anaknya) menurut id. */
const dataMeta = (data, id) => data.flatMap((p) => [p, ...p.children]).find((p) => p.id === id) || null;

/** HTML halaman data untuk penonton ini (teks berformat lewat render biasa: :::dm, lore, link note tetap berlaku). */
function buildData(meta, viewer, chars, map) {
  const view = renderView(viewer);
  return wikiData.build(meta, { worldId: viewer.worldId, chars, md: (text) => render(text, { map, self: meta.id }, view).html });
}

/** Pilihan render untuk penonton ini. */
function renderView(viewer) {
  return {
    worldId: viewer.worldId,
    dm: !!viewer.dm,
    open: wikiDb.openKeys(viewer),
    lore: (name) => (viewer.worldId == null ? null : wikiDb.loreByName(viewer.worldId, name)),
  };
}

/** Isi markdown satu halaman (note HackMD / buatan tracker). Note terkunci (pemain) tidak pernah diambil. */
async function sourceOf(meta) {
  if (meta.data) throw new Error('Halaman data tidak punya teks sumber.'); // dibuat oleh buildData
  if (meta.char) return { text: charMarkdown(meta.char), stale: false };
  if (meta.id === EXTRA_PAGE.id) return { text: extraMarkdown(meta.list), stale: false };
  if (meta.id === GUIDE_PAGE.id) return { text: guideText(), stale: false };
  return fetchPage(meta);
}

/** Daftar catatan sebagai pohon folder. Note terkunci diberi locked: true (judul terlihat, isi belum). */
async function tree(viewer) {
  const { pages, ex, chars, guide, data } = viewOf(viewer);
  const root = { children: [{ id: guide.id, title: guide.title, children: [] }] };
  // Menu "Data game" (jenis data + jumlah; halaman per entri ikut sebagai anak, tidak ditampilkan di menu).
  const dataTree = data.length ? [{ title: 'Data game', data: true, children: data.map((p) => ({
    id: p.id, title: p.title, icon: p.icon, count: p.count, data: true,
    children: p.children.map((c) => ({ id: c.id, title: c.title, data: true, children: [] })),
  })) }] : [];
  for (const p of pages) {
    addToTree(root, p.folder || '', {
      id: p.noteId, title: p.title, children: [],
      ...(p.locked ? { locked: true } : {}),
      ...(viewer.dm && p.visibility !== 'semua' ? { visibility: p.visibility } : {}),
      ...(viewer.dm && p.campaignId != null ? { campaign: p.campaign } : {}),
    });
  }
  if (ex) {
    let node = root;
    for (const name of ex.folder.split('/').filter(Boolean)) node = node.children.find((c) => !c.id && c.title === name) || node;
    node.children.push({ id: ex.id, title: ex.title, children: [] });
  }
  for (const cp of chars) addToTree(root, cp.folder, { id: cp.id, title: cp.title, children: [] });
  return [{ title: null, children: root.children }, ...dataTree]; // catatan dulu (bentuk lama), menu data sesudahnya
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
  .replace(/<div class="box-label">[\s\S]*?<\/div>/g, ' ') // label blok DM/terkunci bukan isi catatan
  .replace(/<\/?(?:p|li|ul|ol|h[1-6]|div|details|summary|table|thead|tbody|tr|td|th|br|hr|blockquote|pre)\b[^>]*>/gi, ' ')
  .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/**
 * Isi catatan sebagai teks per bagian (untuk pencarian di browser) + tag.
 * Diambil dari HTML yang SUDAH dibersihkan untuk penonton ini (Extra Skill, blok DM & blok terkunci sudah dibuang),
 * jadi pemain hanya mendapat teks yang memang bisa dibacanya di halaman wiki. Note terkunci: judul saja.
 * @returns {Promise<{id, title, tags, error?, sections: {id, heading, level, text}[]}[]>}
 */
async function index(viewer) {
  const { pages, ex, chars, guide, data } = viewOf(viewer);
  const view = renderView(viewer);
  const all = [guide, ...data.flatMap((p) => [p, ...p.children]), ...pages, ...(ex ? [ex] : []), ...chars];
  return Promise.all(all.map(async (meta) => {
    const id = meta.noteId || meta.id;
    if (meta.locked) return { id, title: meta.title, tags: [], sections: [], locked: true };
    try {
      let html; let tags;
      if (meta.data) ({ html, tags } = buildData(meta, viewer, chars));
      else {
        const { text } = await sourceOf(meta);
        ({ html } = render(text, { self: id }, view));
        tags = parseTags(text);
      }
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
      return { id, title: meta.title, tags, sections };
    } catch (err) {
      return { id, title: meta.title, tags: [], sections: [], error: errMsg(err) };
    }
  }));
}

/** Keadaan buka satu kunci untuk DM: { world, campaign, chars: [id] }. */
const stateOf = (states, key) => states.get(key) || { world: false, campaign: false, chars: [] };

/**
 * Halaman wiki siap tampil untuk penonton ini, atau error.
 * DM mendapat juga: alamat edit, visibilitas note, dan daftar kunci di note ini + keadaannya (untuk tombol buka).
 */
async function page(id, viewer) {
  try {
    const { pages, ex, chars, guide, data } = viewOf(viewer);
    const meta = (id === guide.id ? guide : null) || (id === EXTRA_PAGE.id ? ex : null) || chars.find((p) => p.id === id) || pages.find((p) => p.noteId === id)
      || dataMeta(data, id);
    if (!meta) return { status: 404, error: 'Catatan ini tidak ada di daftar wiki.' };
    if (meta.data) {
      const map = new Map();
      for (const p of pages) for (const a of p.aliases || []) map.set(a, p.noteId);
      const b = buildData(meta, viewer, chars, map);
      // DM: tombol Edit → sumbernya (sementara note Class Lists; nanti editor di tracker, TODO 9 tahap B).
      const editUrl = viewer.dm && process.env.CLASSLIST_URL ? process.env.CLASSLIST_URL.replace(/\/download$/, '') : null;
      return { status: 200, id, title: meta.title, html: b.html, unresolved: [], toc: b.toc, tags: b.tags, head: b.head, data: true, editUrl, stale: false };
    }
    if (meta.locked) {
      return { status: 200, id, title: meta.title, locked: true, html: LOCKED_HTML.replace('Bagian ini', 'Catatan ini'), unresolved: [], toc: [], tags: [], editUrl: null, stale: false };
    }
    const { text, stale } = await sourceOf(meta);
    const map = new Map();
    for (const p of pages) for (const a of p.aliases || []) map.set(a, p.noteId);
    const { html, unresolved, toc, locks } = render(text, { map, self: id }, renderView(viewer));
    const out = { status: 200, id, title: meta.title, html, unresolved, toc, tags: parseTags(text), editUrl: viewer.dm ? meta.edit || null : null, stale };
    if (viewer.dm) {
      const states = wikiDb.unlockState(viewer.worldId, viewer.campaignId);
      out.locks = locks.map((name) => ({ name, ...stateOf(states, wikiDb.lockKey(name)) }));
      if (meta.noteId) {
        out.visibility = meta.visibility;
        out.campaign = meta.campaign || null;
        if (meta.visibility === 'terkunci') out.noteLock = stateOf(states, wikiDb.noteKey(meta.noteId));
      }
    }
    return out;
  } catch (err) {
    return { status: err.status || 502, error: errMsg(err) };
  }
}

module.exports = { render, page, tree, resolve, clearCache, index, parseTags, LOCKED_HTML };
