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
//   {{daftar:Item}}, {{daftar:Item:Kategori}}, {{daftar:Status}}, {{daftar:Status:Debuff}}
//   {{rincian:Status}}, {{rincian:Status:Debuff}}   tiap status = judul ## sendiri + keterangan + skill yang menyebutnya
//                                     (satu baris sendiri) tabel seluruh item / status dari tab Data
// Penanda yang tidak dikenal tampil dengan ikon peringatan + {{...}} supaya DM tahu ada yang salah.
//
// Penanda {{…}} hanya mengenal skill Class Lists. Unlockable Skill ada di halaman class & Skill (wiki-data.js) dan bisa ditautkan [[Nama]].
const crypto = require('crypto');
const MarkdownIt = require('markdown-it');
const { icon, has: hasIcon } = require('./icons');
const wikiStyle = require('./wiki-style');
const rules = require('./rules');
const wikiDb = require('./wiki-db');
const wikiData = require('./wiki-data');
const skills = require('./skills');
const { isSpoilerHead, isUpgradeHead } = require('./spoiler-head');
const { readSkillTitle, plain: mdPlain } = require('./classlist');
const { outline } = require('./unlockable');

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
    if (t.info === 'dm') return `<div class="box box-dm"><div class="box-label">${icon('eye-off')} DM saja — pemain tidak melihat bagian ini</div>\n`;
    if (t.info === 'terkunci') {
      return t.meta
        ? `<div class="box box-lock" data-lock="${esc(t.meta)}"><div class="box-label">${icon('lock')} Terkunci: ${esc(t.meta)}</div>\n`
        : `<div class="box box-lock"><div class="box-label">${icon('alert-triangle')} Blok terkunci tanpa nama (tulis :::terkunci Nama) — tidak bisa dibuka</div>\n`;
    }
    if (t.info === 'terbuka') return `<div class="box box-open"><div class="box-label">${icon('lock-open')} Terbuka</div>\n`;
    return `<div class="box box-${t.info}">\n`;
  };
  mdi.renderer.rules.container_close = (tokens, idx) => (tokens[idx].info === 'spoiler' ? '</details>\n' : '</div>\n');
}

/** Buang metadata YAML di awal catatan; juga blok kedua yang menempel sesudahnya (mis. ekspor HackMD: title/tags dua kali). */
function stripMeta(source) {
  let text = String(source).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  if (text !== String(source)) text = text.replace(/^\s*---[ \t]*\r?\n(?:[ \t]*(?:[\w-]+:[^\n]*|- [^\n]*)?\r?\n)+?---[ \t]*(?:\r?\n|$)/, '');
  return text;
}

/**
 * Bersihkan sintaks khusus HackMD sebelum diubah ke HTML:
 * blok <style>, komentar <!-- --> dan {%hackmd ... %} dibuang; ==teks== dan ++teks++ ditandai token (jadi <mark> / <ins> = garis bawah ala HackMD setelahnya).
 * Visibilitas (lihat atas): {{lore:Nama}} disisipkan; blok :::dm / :::terkunci yang tidak boleh dilihat penonton
 * DIBUANG di sini (jadi tidak masuk HTML, daftar isi, maupun indeks pencarian).
 * Isi blok kode ``` tidak diubah.
 * @param {object} view { dm, open: Set kunci terbuka, lore(nama) → { body, visibility } | null }
 * @param {Set<string>} locks nama blok terkunci yang ditemui (diisi; untuk tombol buka DM)
 */
function preprocess(text, nonce, view = {}, locks = new Set(), wikiLinks = []) {
  let inFence = false;
  let inStyle = false;
  let inComment = false; // di dalam komentar HTML <!-- ... --> (HackMD menyembunyikannya)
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
    if (lm && !view.dm && !hideDepth) continue; // lore tidak ada: pemain tidak melihat apa pun (DM melihat penanda merah)
    // {{daftar:Item}} / {{daftar:Status:Debuff}} di baris sendiri → tabel dari tab Data. Di blok tersembunyi tetap ikut terbuang.
    const dl = !inFence && !hideDepth && !queue[i].lore
      && /^\s*\\?\{\\?\{\s*(daftar|rincian)\s*:\s*([a-z]+)\s*(?::\s*([^{}]+?)\s*)?\\?\}\\?\}\s*$/i.exec(line);
    const table = dl && view.list ? view.list(dl[2], (dl[3] || '').replace(/\\(.)/g, '$1'), dl[1].toLowerCase() === 'rincian') : null;
    if (table) {
      queue.splice(i + 1, 0, ...['', ...table, ''].map((l) => ({ line: l, lore: true })));
      continue;
    }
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
      out.push(wikiLinkTokens(line, nonce, wikiLinks).replace(/==(?=\S)((?:[^=\n]|=(?!=))*?\S)==/g, `MK${nonce}O$1MK${nonce}C`)
        .replace(/\+\+(?=\S)((?:[^+\n]|\+(?!\+))*?\S)\+\+/g, `UL${nonce}O$1UL${nonce}C`));
    } else out.push(line);
  }
  return out.join('\n');
}

/**
 * Link wiki [[…]] (ditulis lewat editor tracker, ketik "[["): [[Nama]], [[jenis:Nama]], [[Nama|teks tampil]],
 * [[halaman:Judul#Bagian]], [[skill:Nama (Class)]]. Diganti token dulu (di luar `kode`), jadi <a> setelah markdown.
 */
function wikiLinkTokens(line, nonce, out) {
  if (!line.includes('[[')) return line;
  return line.split(/(`+[^`]*`+)/).map((part, i) => (i % 2 ? part : part.replace(/\[\[([^[\]\n|]{1,120})(?:\|([^[\]\n]{1,120}))?\]\]/g, (all, ref, label) => {
    out.push({ ref: ref.trim(), label: (label || '').trim() });
    return `WL${nonce}N${out.length - 1}E`;
  }))).join('');
}

const LINK_KINDS = { halaman: 'halaman', page: 'halaman', note: 'halaman', catatan: 'halaman', status: 'status', skill: 'skill', item: 'item',
  class: 'class', bestiary: 'bestiary', musuh: 'bestiary', karakter: 'karakter', char: 'karakter', istilah: 'istilah' };
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
// Urutan kalau jenis tidak ditulis: halaman dulu, lalu data.
const KIND_ORDER = ['halaman', 'status', 'skill', 'item', 'class', 'bestiary', 'karakter', 'istilah'];

/**
 * Istilah (Bonus Action, Dodge, …) = judul "## Nama" di halaman tracker yang judulnya memuat "Istilah" → [[Bonus Action]];
 * keterangan saat disorot = paragraf pertamanya. Isi blok ::: (DM, terkunci, spoiler), kode, dan komentar tidak dibaca.
 */
function termTargets(pages, worldId) {
  const out = [];
  for (const p of pages) {
    if (!/\bistilah\b/i.test(p.title) || p.visibility !== 'semua') continue;
    const body = wikiDb.source(worldId, p.id).body;
    if (!body) continue;
    let depth = 0; let fence = false; let cur = null;
    for (const line of body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
      if (fence) continue;
      if (/^\s*:::\s*\S/.test(line)) { depth++; continue; }
      if (/^\s*:::\s*$/.test(line)) { depth = Math.max(0, depth - 1); continue; }
      if (depth) continue;
      const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (h) {
        cur = h[1].length === 2 && !/[[\]|{}]/.test(h[2]) ? { kind: 'istilah', name: mdPlain(h[2]), href: `${encodeURIComponent(p.noteId)}/${encodeURIComponent(hackmdSlug(h[2]))}`, cls: 'stl st-term', tip: '' } : null;
        if (cur) { cur.tip = cur.name; out.push(cur); }
      } else if (cur && line.trim() && !/^\s*(\{\{|\||-{3,})/.test(line)) { cur.tip += `\n${mdPlain(line)}`; cur = null; }
    }
  }
  return out;
}

/** Semua tujuan link yang boleh dilihat penonton ini: { kind, name, href (tanpa /wiki#), detail?, cls?, tip? }. */
function linkTargets(viewer) {
  const { pages, chars, guide } = viewOf(viewer);
  const out = [{ kind: 'halaman', name: guide.title, href: guide.id }, { kind: 'halaman', name: guide.oldTitle, href: guide.id, alias: true }];
  for (const p of pages) {
    if (isMerged(p, viewer.worldId)) out.push({ kind: 'halaman', name: p.title, href: 'class', to: movedTo(p.noteId).to });
    else out.push({ kind: 'halaman', name: p.title, href: encodeURIComponent(p.noteId) });
  }
  try { out.push(...wikiData.targets(viewer, chars)); } catch (err) { console.warn('[wiki] tujuan link data tidak terbaca:', err.message); }
  const known = new Set(out.map((t) => norm(t.name)));
  out.push(...termTargets(pages, viewer.worldId).filter((t) => !known.has(norm(t.name))));
  return out;
}

/** Cari tujuan [[ref]] di daftar. null = tidak ada / tidak boleh dilihat penonton ini. */
function findLink(targets, ref) {
  let kind = null;
  let name = ref;
  const m = /^([a-z]+)\s*:\s*(.+)$/i.exec(ref);
  if (m && LINK_KINDS[m[1].toLowerCase()]) { kind = LINK_KINDS[m[1].toLowerCase()]; name = m[2]; }
  let anchor = '';
  const h = name.indexOf('#');
  if (h >= 0 && (!kind || kind === 'halaman')) { anchor = name.slice(h + 1).trim(); name = name.slice(0, h); }
  let cls = null;
  const c = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(name);
  const want = norm(name);
  for (const k of kind ? [kind] : KIND_ORDER) {
    let hit = targets.find((x) => x.kind === k && norm(x.name) === want);
    if (!hit && c && k === 'skill') { cls = norm(c[2]); hit = targets.find((x) => x.kind === k && norm(x.name) === norm(c[1]) && norm(x.detail) === cls); }
    if (hit) return { ...hit, href: anchor && hit.to ? hit.to(hackmdSlug(anchor)) : anchor ? `${hit.href}/${encodeURIComponent(hackmdSlug(anchor))}` : hit.href, anchor };
  }
  return null;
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
    if (st && key(parts[2]) in { maksstack: 1, maxstack: 1 }) return st.maxStack >= defs.NO_LIMIT ? 'tanpa batas' : st.maxStack ?? 1;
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
  const wl = [];
  const text = preprocess(stripMeta(source), nonce, view, locks, wl); // buang metadata YAML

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
    clean: (s) => s.replace(new RegExp(`(?:MK|UL)${nonce}[OC]`, 'g'), '')
      .replace(new RegExp(`WL${nonce}N(\\d+)E`, 'g'), (all, i) => wl[Number(i)].label || wl[Number(i)].ref.replace(/^[a-z]+\s*:\s*/i, '').replace(/#.*$/, ''))
      .replace(new RegExp(`PH${nonce}N(\\d+)E`, 'g'), (all, i) => String(found[Number(i)].value ?? `{{${found[Number(i)].inner}}}`))
      .replace(/\s*:upgradable:/gi, ''),
  };
  let html = md.render(withTokens, env)
    .replace(new RegExp(`MK${nonce}O`, 'g'), '<mark>')
    .replace(new RegExp(`MK${nonce}C`, 'g'), '</mark>')
    .replace(new RegExp(`UL${nonce}O`, 'g'), '<ins>')
    .replace(new RegExp(`UL${nonce}C`, 'g'), '</ins>');
  // :ic-nama: = ikon Tabler (mis. :ic-lock:), hanya nama yang dikenal (src/icons.json); lainnya tetap teks.
  html = html.replace(/:ic-([a-z0-9-]{1,40}):/g, (all, name) => (hasIcon(name) ? icon(name) : all));
  // Penanda tak dikenal di dalam `kode` = contoh penulisan (mis. di Panduan), bukan kesalahan → tampil apa adanya.
  html = html.replace(/<code[^>]*>[^<]*<\/code>/g, (code) => code.replace(new RegExp(`PH${nonce}N(\\d+)E`, 'g'), (all, i) => {
    const f = found[Number(i)];
    if (f.value !== undefined) return all;
    f.literal = true;
    return `{{${esc(f.inner)}}}`;
  }));
  html = html.replace(new RegExp(`PH${nonce}N(\\d+)E`, 'g'), (all, i) => {
    const f = found[Number(i)];
    return f.value === undefined
      ? `<span class="ph bad" title="Penanda tidak dikenal">${icon('alert-triangle')}{{${esc(f.inner)}}}</span>`
      : `<span class="ph" title="{{${esc(f.inner)}}}">${esc(f.value)}</span>`;
  });

  // Link wiki [[…]] → <a> ke halaman tracker. Tidak ada / tidak boleh dilihat: pemain = teks biasa, DM = merah + ikon peringatan (salah tulis?).
  const brokenLinks = [];
  const linked = new Set(); // id halaman tujuan (untuk backlink "Ditautkan dari")
  const pageOf = (href) => { try { return decodeURIComponent(String(href).split('/')[0]); } catch { return String(href).split('/')[0]; } };
  if (wl.length) {
    const targets = view.targets ? view.targets() : [];
    html = html.replace(new RegExp(`WL${nonce}N(\\d+)E`, 'g'), (all, i) => {
      const w = wl[Number(i)];
      const hit = findLink(targets, w.ref);
      const text = esc(w.label || (hit ? (hit.anchor || hit.name) : w.ref.replace(/^[a-z]+\s*:\s*/i, '').replace(/#.*$/, '')));
      if (!hit) {
        brokenLinks.push(`[[${w.ref}]]`);
        if (!view.dm) return text;
        // DM: link ke halaman yang belum ada → bisa diklik untuk membuat halaman itu (seperti Obsidian).
        const nm = /^([a-z]+)\s*:\s*(.+)$/i.exec(w.ref);
        const kind = nm && LINK_KINDS[nm[1].toLowerCase()];
        const title = (kind ? nm[2] : w.ref).replace(/#.*$/, '').trim();
        const canNew = (!kind || kind === 'halaman') && title && title.length <= 80;
        return `<span class="ph bad${canNew ? ' wl-new' : ''}"${canNew ? ` data-new="${esc(title)}"` : ''} title="Link tidak ditemukan: [[${esc(w.ref)}]]${canNew ? ' — klik untuk membuat halaman ini' : ''}">${icon('alert-triangle')}${text}</span>`;
      }
      linked.add(pageOf(hit.href));
      return `<a class="wl${hit.cls ? ` ${esc(hit.cls)}` : ''}" href="/wiki#${hit.href}"${hit.tip ? ` data-tip="${esc(hit.tip).replace(/\r?\n/g, '&#10;')}"` : ''}>${text}</a>`;
    });
  }
  // :upgradable: = penanda "Upgradable" (sama dengan Unlockable Skill yang punya versi upgrade); [[Nama Ex|:upgradable:]] = bisa diklik.
  // Tidak di dalam kode / atribut.
  html = html.replace(/<a class="wl[^"]*" href="([^"]*)"[^>]*>:upgradable:<\/a>|<code[\s\S]*?<\/code>|<[^>]*>|:upgradable:/gi,
    (all, href) => (href ? wikiData.exStar(href) : all[0] === ':' ? wikiData.exStar() : all));
  // Link ke note lain yang ada di daftar (HackMD dll.) → buka di tracker, termasuk #Bagian
  // (alamat tracker: /wiki#<id catatan>/<bagian>). ?query diabaikan.
  if (links.map && links.map.size) {
    html = html.replace(/href="([^"#?]+)(?:\?[^"#]*)?(?:#([^"]*))?"/g, (all, url, anchor) => {
      const id = links.map.get(url.replace(/\/+$/, ''));
      if (!id) return all;
      if (links.map.moved && links.map.moved.id === id) { // note Class Lists = Kompendium → Class
        const to = links.map.moved.to(anchor);
        linked.add(to.split('/')[0]);
        return `href="/wiki#${to}"`;
      }
      linked.add(id);
      return `href="/wiki#${encodeURIComponent(id)}${anchor ? `/${anchor}` : ''}"`;
    });
  }
  // Link "#Bagian" di catatan yang sama.
  if (links.self) {
    // Halaman data dari Class Lists (links.classList): "#Warrior--Petarung" di teksnya = judul di Class Lists → halaman class itu.
    html = html.replace(/href="#([^"]+)"/g, (all, anchor) => (links.classList && links.map.moved && links.map.moved.has(anchor)
      ? `href="#${links.map.moved.to(anchor)}"` : `href="#${encodeURIComponent(links.self)}/${anchor}"`));
  }
  // [TOC] ala HackMD → tempat daftar isi (diisi di browser, bisa dilipat).
  html = html.replace(new RegExp(`<p>TOC${nonce}X</p>`, 'g'), '<div class="wiki-toc-inline"></div>');
  // Blok terkunci (pemain, belum dibuka): isinya sudah dibuang, hanya tanda "???".
  html = html.replace(new RegExp(`<p>LOCK${nonce}X</p>`, 'g'), LOCKED_HTML);
  // Link keluar dibuka di tab baru.
  html = html.replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener noreferrer" href="$1');

  return { html, unresolved: [...found.filter((f) => f.value === undefined && !f.literal).map((f) => f.inner), ...brokenLinks], toc: env.headings, locks: [...locks], linked: [...linked] };
}

const LOCKED_HTML = '<div class="wiki-locked">??? <span>Bagian ini belum terbuka.</span></div>';

// ===== Sumber: HackMD =====

const cache = new Map(); // id → { at, text }
const HACKMD_CACHE_MS = Number(process.env.HACKMD_CACHE_MS ?? 2 * 60 * 1000);

// ===== Class Lists (TODO 9 tahap B2) =====
// Note di daftar wiki yang link-nya = CLASSLIST_URL menampilkan Class Lists milik tracker setelah dipindah.
let classList = null;
/** Dipasang server.js: sumber Class Lists (classlist-source.js), atau null kalau CLASSLIST_URL kosong. */
function setClassList(src) { classList = src; }
const clUrl = () => (classList ? wikiDb.noteRef(classList.status().url)?.url || null : null);
const isClassListNote = (meta) => !!(classList && meta && meta.noteId && clUrl() && (meta.aliases || []).includes(clUrl()));

/**
 * Class Lists sudah di tracker → note-nya DILEBUR ke Kompendium → Class (permintaan pemilik repo 2026-12-26): satu tempat, satu editor.
 * Selama masih dibaca dari HackMD, note-nya tetap halaman biasa (di sana ada tombol "Pindahkan ke tracker").
 */
const isMerged = (meta, worldId) => isClassListNote(meta) && classList.owned() && worldId != null
  && skills.ruleWorld(worldId) === skills.firstWorldId() && skills.hasClassData(skills.firstWorldId());

/** Bagian Class Lists untuk penonton ini: tanpa class "DM saja" kalau bukan DM (namanya pun tidak dikirim). */
function anchorsFor(viewer) {
  const all = classListAnchors();
  const hide = viewer.dm ? [] : [...skills.hiddenClasses(viewer.worldId)].map((n) => `class-${wikiData.slugOf(n)}`);
  return hide.length ? new Map([...all].filter(([, to]) => !hide.includes(to.split('/')[0]))) : all;
}

let anchorCache = { text: null, map: new Map() };
/** Bagian di teks Class Lists (id judul ala HackMD) → alamat di Kompendium: "class-warrior/Skill", "class/Kapasitas", … */
function classListAnchors() {
  const text = classList.doc().text;
  if (anchorCache.text === text) return anchorCache.map;
  const map = new Map();
  let group = false; let cls = null; let section = null; let skip = 0;
  for (const m of render(text, {}, { dm: true }).html.matchAll(/<h([1-6]) id="h-([^"]*)">([\s\S]*?)<\/h[1-6]>/g)) {
    const level = Number(m[1]); const id = decode(m[2]); const title = plain(m[3]);
    if (level === 1) { group = /^(melee|ranged|extra)$/i.test(title); cls = section = null; skip = 0; map.set(id, group ? `class/${title}` : 'class'); continue; }
    if (!group) { // pembuka (aturan): id-nya sama di halaman Class; daftar link class per grup tidak ditampilkan di sana
      if (level <= (skip || 6)) skip = 0;
      if (level === 2 && /^(melee|ranged|extra)$/i.test(title)) { skip = 2; map.set(id, `class/${title}`); } else map.set(id, skip ? 'class' : `class/${encodeURIComponent(id)}`);
      continue;
    }
    if (level === 2) { cls = `class-${wikiData.slugOf(title.split('//')[0])}`; section = null; map.set(id, cls); continue; }
    if (!cls) { map.set(id, 'class'); continue; }
    if (level === 3) {
      section = /^(default |base )?skills?$/i.test(title) ? 'skill' : isUpgradeHead(title) ? 'upgrade' : isSpoilerHead(title) ? 'unlock' : null;
      map.set(id, section === 'skill' ? `${cls}/Skill` : section === 'unlock' ? `${cls}/Unlockable-Skill` : section === 'upgrade' ? `${cls}/Upgraded-Skill` : cls);
      const old = /^(?:Default-|Base-)?Skills?(-\d+)?$/.exec(id); // alamat lama sebelum "Skills" jadi "Base Skills"
      if (old && !map.has(`Skills${old[1] || ''}`)) map.set(`Skills${old[1] || ''}`, `${cls}/Skill`);
      continue;
    }
    const sk = level === 4 && section === 'skill' ? readSkillTitle(title) : null;
    map.set(id, sk ? `${cls}/${encodeURIComponent(wikiData.hid(sk.name))}` : cls);
  }
  anchorCache = { text, map };
  return map;
}

/** Alamat HackMD → id catatan, untuk link antar catatan. `.moved` = note Class Lists yang dilebur: to(bagian) → alamat Kompendium. */
function aliasMap(pages, viewer) {
  const map = new Map(pages.flatMap((p) => (p.aliases || []).map((a) => [a, p.noteId])));
  const meta = pages.find((p) => isMerged(p, viewer.worldId));
  if (meta) map.moved = movedTo(meta.noteId, viewer);
  return map;
}
function movedTo(noteId, viewer = { dm: true }) {
  const anchors = anchorsFor(viewer);
  const read = (a) => { try { return decodeURIComponent(decode(String(a || ''))); } catch { return String(a || ''); } };
  return { id: noteId, has: (a) => anchors.has(read(a)), to: (a) => anchors.get(read(a)) || 'class' };
}
/** Note Class Lists yang sudah dilebur di dunia ini: { id, to(bagian) } atau null (untuk memindahkan komentar & bookmark lamanya). */
function mergedNote(worldId) {
  const meta = wikiDb.list(worldId).find((p) => isMerged(p, worldId));
  return meta ? movedTo(meta.noteId) : null;
}

/** Pembuka Class Lists (sebelum # Melee): aturan umum untuk halaman Class. Judul utama & daftar link class per grup tidak ikut. */
function classRules(viewer, text = null) {
  if (!classList || !classList.owned() || skills.ruleWorld(viewer.worldId) !== skills.firstWorldId()) return '';
  // Note-nya terdaftar tapi tidak boleh dilihat penonton ini (DM saja / terkunci / campaign lain) → pembukanya juga tidak.
  if (wikiDb.list(viewer.worldId).some(isClassListNote) && !wikiDb.pagesFor(viewer).some((p) => isClassListNote(p) && !p.locked)) return '';
  const out = []; let skip = false; let style = false;
  for (const { line, h, title } of outline(stripMeta(text ?? classList.doc().text))) {
    if (h === 1 && /^(melee|ranged|extra)$/i.test(title.trim())) break;
    if (/^\s*<style[\s>]/i.test(line)) style = true;
    if (style) { if (/<\/style>/i.test(line)) style = false; continue; }
    if (h && h <= 2) skip = h === 2 && /^(melee|ranged|extra)$/i.test(title.trim());
    if (skip || h === 1 || /^\s*(\[toc\]|-{3,})\s*$/i.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').trim();
}

/** Isi note HackMD terbaru (tanpa simpanan; untuk "Pindahkan ke tracker"). */
async function fetchFresh(meta) {
  cache.delete(meta.id);
  const { text, stale } = await fetchPage(meta);
  if (stale) throw new Error('HackMD tidak bisa dihubungi. Coba lagi nanti.');
  return text;
}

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

/** Folder halaman buatan tracker = folder note pertama dunia itu (untuk semua campaign). */
const baseFolder = (pages) => (pages.find((p) => p.campaignId == null) || pages[0] || {}).folder || '';

// ===== Halaman buatan tracker: panduan pemakaian (src/guide.md) =====
// Selalu ada di setiap dunia (juga dunia tanpa note wiki), paling atas. Bagian :::dm hanya terlihat DM.
const GUIDE_PAGE = { id: 'panduan', title: 'Panduan penggunaan tracker', oldTitle: 'Cara pakai tracker' }; // judul lama tetap bisa di-link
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
    return titleCharacters(sheet.wikiCharacters(worldId)).map((c) => ({
      id: `${CHAR_PREFIX}${c.id}`, title: c.title, folder: [folder, 'Karakter', String(c.campaign).replace(/\//g, '-')].filter(Boolean).join('/'), char: c,
    }));
  } catch (err) {
    console.warn('[wiki] halaman karakter tidak terbaca:', err.message);
    return [];
  }
}

/**
 * Judul halaman karakter. Nama unik = polos. Nama sama (di antara halaman yang tampil) = "Nama (Campaign)",
 * ditambah ID kalau campaign-nya juga sama; `twins` = karakter lain bernama sama (untuk catatan di atas halaman).
 */
function titleCharacters(list) {
  const byName = new Map();
  for (const c of list) { const k = norm(c.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(c); }
  const titled = new Map();
  for (const group of byName.values()) {
    for (const c of group) {
      const sameCamp = group.filter((x) => x.campaign === c.campaign).length > 1;
      titled.set(c.id, group.length > 1 ? `${c.name} (${c.campaign}${sameCamp ? ` · ${c.id}` : ''})` : c.name);
    }
  }
  return list.map((c) => ({
    ...c, title: titled.get(c.id),
    twins: byName.get(norm(c.name)).filter((x) => x.id !== c.id).map((x) => ({ id: `${CHAR_PREFIX}${x.id}`, title: titled.get(x.id) })),
  }));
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
  // Dunia tanpa wiki: panduan + halaman data (tanpa halaman karakter).
  const chars = pages.length ? charPages(viewer.worldId, pages) : [];
  // Halaman dari database (menu "Kompendium": Class, Skill, Item, Status, Bestiary, Karakter) — TODO 9.
  let data = [];
  try { data = wikiData.pages(viewer, chars); } catch (err) { console.warn('[wiki] halaman data tidak terbaca:', err.message); }
  return { pages, chars, guide: GUIDE_PAGE, data };
}

/** Halaman data (daftar + anaknya) menurut id. */
const dataMeta = (data, id) => data.flatMap((p) => [p, ...p.children]).find((p) => p.id === id) || null;

/**
 * Pratinjau editor = halaman class yang SEBENARNYA (keputusan pemilik repo: tampilan editor & halaman harus sama persis).
 * Isi yang belum disimpan ditulis ke database di dalam transaksi, halamannya dirakit seperti biasa, lalu semuanya DIBATALKAN (rollback).
 * draft = { data, extra } hasil baca Class Lists rakitan (classlist-source.checkDoc).
 */
function draftClassPage(viewer, name, draft) {
  const { db } = require('./db');
  const undo = new Error('batalkan pratinjau');
  let out = null;
  try {
    db.transaction(() => {
      const w = skills.firstWorldId();
      skills.importClassList(w, draft.data);
      if (draft.extra) skills.importExtra(w, draft.extra);
      const { data, chars } = viewOf(viewer);
      const meta = data.flatMap((p) => p.children || []).find((p) => p.data === 'class' && p.name === name);
      out = meta ? buildData(meta, viewer, chars) : null;
      throw undo;
    })();
  } catch (err) { if (err !== undo) throw err; } finally { skills.clearCache(); }
  return out;
}
/** Pratinjau "Aturan umum" = kotak aturan di bawah kartu class. */
function draftClassRules(viewer, body) {
  const map = aliasMap(wikiDb.pagesFor(viewer), viewer);
  const r = render(classRules(viewer, body), { map, self: 'class', classList: true }, renderView(viewer));
  return { html: `<div class="ent-index"><div class="ent-rules">${wikiData.markStatuses(r.html, viewer.worldId)}</div></div>`, toc: r.toc };
}

/** HTML halaman data untuk penonton ini (teks berformat lewat render biasa: :::dm, lore, link note tetap berlaku). */
function buildData(meta, viewer, chars, map) {
  const view = renderView(viewer);
  const links = { map: map || aliasMap(wikiDb.pagesFor(viewer), viewer), self: meta.id, classList: /^class/.test(meta.data) };
  const ctx = { worldId: viewer.worldId, viewer, chars, md: (text) => render(text, links, view).html };
  ctx.editClass = !!(classList && classList.owned()); // kartu class: tombol Edit per class (DM)
  ctx.drafts = viewer.dm && ctx.editClass ? classList.draftNames() : new Set(); // DM-ONLY: class yang punya draf
  if (meta.data === 'class-index') { const src = classRules(viewer); if (src) ctx.rules = render(src, links, view); }
  return wikiData.build(meta, ctx);
}

/** Pilihan render untuk penonton ini. */
function renderView(viewer) {
  let targets = null;
  return {
    worldId: viewer.worldId,
    dm: !!viewer.dm,
    open: wikiDb.openKeys(viewer),
    lore: (name) => (viewer.worldId == null ? null : wikiDb.loreByName(viewer.worldId, name)),
    list: (kind, filter, detail) => (detail ? wikiData.detailMarkdown(viewer, kind, filter) : wikiData.listMarkdown(viewer, kind, filter)),
    targets: () => { if (!targets) targets = linkTargets(viewer); return targets; }, // dibuat sekali per penonton, saat dibutuhkan
  };
}

/** Isi markdown satu halaman (note HackMD / buatan tracker). Note terkunci (pemain) tidak pernah diambil. */
async function sourceOf(meta) {
  if (meta.data) throw new Error('Halaman data tidak punya teks sumber.'); // dibuat oleh buildData
  if (meta.id === GUIDE_PAGE.id) return { text: guideText(), stale: false };
  if (meta.stored) return { text: wikiDb.q.one.get(meta.id)?.body_md ?? '', stale: false }; // isi di tracker (tahap B)
  if (isClassListNote(meta) && classList.owned()) return { text: classList.doc().text, stale: false }; // Class Lists di tracker (B2)
  return fetchPage(meta);
}

/** Daftar catatan sebagai pohon folder. Note terkunci diberi locked: true (judul terlihat, isi belum). */
async function tree(viewer) {
  const { pages, guide, data } = viewOf(viewer);
  const root = { children: [{ id: guide.id, title: guide.title, children: [] }] };
  // Menu "Kompendium" (jenis data + jumlah; halaman per entri ikut sebagai anak, tidak ditampilkan di menu).
  const dataTree = data.length ? [{ title: 'Kompendium', data: true, children: data.map((p) => ({
    id: p.id, title: p.title, icon: p.icon, count: p.count, data: true,
    children: p.children.map((c) => ({ id: c.id, title: c.title, data: true, children: [] })),
  })) }] : [];
  for (const p of pages) {
    if (isMerged(p, viewer.worldId)) continue; // ada di Kompendium → Class
    addToTree(root, p.folder || '', {
      id: p.noteId, title: p.title, children: [],
      ...(p.locked ? { locked: true } : {}),
      ...(viewer.dm && p.visibility !== 'semua' ? { visibility: p.visibility } : {}),
      ...(viewer.dm && p.campaignId != null ? { campaign: p.campaign } : {}),
      ...(viewer.dm && !p.stored && p.src && !(isClassListNote(p) && classList.owned()) ? { hackmd: true, folder: p.folder } : viewer.dm ? { folder: p.folder } : {}),
    });
  }
  // Halaman karakter ada di menu "Kompendium" → Karakter (bukan di pohon catatan lagi).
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
 * Diambil dari HTML yang SUDAH dibersihkan untuk penonton ini (blok DM & blok terkunci sudah dibuang),
 * jadi pemain hanya mendapat teks yang memang bisa dibacanya di halaman wiki. Note terkunci: judul saja.
 * @returns {Promise<{id, title, tags, error?, sections: {id, heading, level, text}[]}[]>}
 */
async function index(viewer) {
  const { pages, chars, guide, data } = viewOf(viewer);
  const view = renderView(viewer);
  const all = [guide, ...data.flatMap((p) => [p, ...p.children]), ...pages.filter((p) => !isMerged(p, viewer.worldId))];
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
    const { pages, chars, guide, data } = viewOf(viewer);
    const meta = (id === guide.id ? guide : null) || pages.find((p) => p.noteId === id)
      || dataMeta(data, id);
    if (!meta) return { status: 404, error: 'Catatan ini tidak ada di daftar wiki.' };
    // Alamat lama note Class Lists → browser pindah ke halaman class (bagiannya ikut).
    if (isMerged(meta, viewer.worldId)) return { status: 200, id, title: meta.title, moved: 'class', anchors: Object.fromEntries(anchorsFor(viewer)), html: '', toc: [], unresolved: [], tags: [], editUrl: null, stale: false };
    if (meta.data) {
      const map = aliasMap(pages, viewer);
      const b = buildData(meta, viewer, chars, map);
      // DM: tombol Edit → sumbernya. Class/Skill: note Class Lists (sementara, sampai editor di tracker — TODO 9 tahap B);
      // Item/Status/Bestiary: tab Data dashboard DM; karakter: kartu di dashboard DM.
      let editUrl = null; let editLabel = '';
      if (viewer.dm && /^class|^skill/.test(meta.data)) {
        if (classList && classList.owned()) { // Class Lists di tracker (tahap B2) → editor: HANYA class itu / aturan umumnya
          editUrl = meta.name ? `/wiki-edit#class:${encodeURIComponent(meta.name)}` : meta.data === 'class-index' ? '/wiki-edit#class:aturan' : null; // halaman Skill: diedit di class-nya
          editLabel = (meta.data === 'class-index' ? 'Edit aturan umum' : 'Edit') + (editUrl && classList.draftNames().has(meta.name || '') ? ' (draf)' : '');
        } else {
          editUrl = process.env.CLASSLIST_URL ? process.env.CLASSLIST_URL.replace(/\/download$/, '') : null;
          editLabel = 'Edit (Class Lists di HackMD)';
        }
      } else if (viewer.dm && !viewer.admin) { // Admin tidak punya dashboard DM
        // Item/Status/Bestiary → tab Data jenis itu (tiap entri juga punya tombol pensil sendiri); karakter → kartunya.
        const kind = { 'item-index': 'item', 'status-index': 'status', 'bestiary-index': 'bestiary' }[meta.data];
        if (kind) { editUrl = wikiData.dataEditUrl(kind); editLabel = 'Edit di tab Data'; }
        else if (meta.data === 'char' && meta.char) { editUrl = `/dm#karakter/${encodeURIComponent(meta.char.id || meta.char)}`; editLabel = 'Edit di dashboard'; }
        else { editUrl = '/dm'; editLabel = /^char/.test(meta.data) ? 'Edit di dashboard' : 'Edit di tab Data'; }
      }
      return { status: 200, id, title: meta.title, html: b.html, unresolved: [], toc: b.toc, tags: b.tags, head: b.head, data: true, editUrl, editLabel, stale: false,
        css: [wikiStyle.cssFor(viewer.worldId), meta.data === 'class-index' && classList && classList.owned() ? wikiStyle.cssInside(wikiStyle.getClassList(), '.ent-rules') : ''].filter(Boolean).join('\n') };
    }
    if (meta.locked) {
      return { status: 200, id, title: meta.title, locked: true, html: LOCKED_HTML.replace('Bagian ini', 'Catatan ini'), unresolved: [], toc: [], tags: [], editUrl: null, stale: false, css: wikiStyle.cssFor(viewer.worldId) };
    }
    const { text, stale } = await sourceOf(meta);
    const map = aliasMap(pages, viewer);
    const rendered = render(text, { map, self: id }, renderView(viewer));
    const { unresolved, toc, locks } = rendered;
    const html = wikiData.markStatuses(rendered.html, viewer.worldId); // nama status → tanda berwarna + keterangan
    // Gaya: dunia + halaman (Class Lists di tracker: kv; halaman tracker: kolom style_css). Note HackMD: gaya dunia saja.
    const pageCss = isClassListNote(meta) && classList.owned() ? wikiStyle.getClassList() : meta.noteId && meta.stored ? wikiStyle.getPage(viewer.worldId, meta.noteId) : '';
    const out = { status: 200, id, title: meta.title, html, unresolved, toc, tags: parseTags(text), editUrl: null, stale, css: wikiStyle.cssFor(viewer.worldId, pageCss) };
    if (viewer.dm && meta.noteId) {
      // Halaman tracker → editor tracker; note HackMD → HackMD + tombol "Pindahkan ke tracker" (sekali).
      if (isClassListNote(meta)) {
        if (classList.owned()) Object.assign(out, { editUrl: '/wiki-edit#classlist', editLabel: 'Edit', stored: true, version: classList.version() });
        else Object.assign(out, { editUrl: meta.edit || null, editLabel: 'Edit di HackMD', canMove: true });
      } else if (meta.stored) Object.assign(out, { editUrl: `/wiki-edit#${encodeURIComponent(meta.noteId)}`, editLabel: wikiDb.draftOf(meta.id) ? 'Edit (draf)' : 'Edit', stored: true, version: meta.version, updatedBy: meta.updatedBy, updatedAt: meta.updatedAt });
      else Object.assign(out, { editUrl: meta.edit || null, editLabel: 'Edit di HackMD', canMove: true });
    }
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

/**
 * Backlink: catatan yang menautkan ke halaman id (lewat [[…]] atau link HackMD), dari sudut pandang penonton ini —
 * link di blok :::dm / :::terkunci yang tidak boleh dilihat sudah dibuang saat render, note terkunci/DM tidak ikut.
 */
async function backlinks(id, viewer) {
  const { pages, guide } = viewOf(viewer);
  const view = renderView(viewer);
  const map = aliasMap(pages, viewer);
  const all = [guide, ...pages].filter((m) => !m.locked && !isMerged(m, viewer.worldId) && (m.noteId || m.id) !== id);
  const hits = await Promise.all(all.map(async (meta) => {
    try {
      const { text } = await sourceOf(meta);
      if (!/\[\[|hackmd\.io/i.test(text)) return null;
      return render(text, { map, self: meta.noteId || meta.id }, view).linked.includes(id) ? { id: meta.noteId || meta.id, title: meta.title } : null;
    } catch { return null; }
  }));
  return hits.filter(Boolean);
}

/**
 * Perawatan wiki (DM/Admin): link & penanda yang rusak per catatan, catatan yang tidak ditautkan dari mana pun,
 * dan catatan yang isinya masih dibaca dari HackMD. Versi DM (semua blok terlihat).
 * @returns {Promise<{ broken: {id, title, items: string[]}[], orphans: {id, title}[], hackmd: {id, title}[], errors: {id, title, error}[], total: number }>}
 */
async function maintenance(viewer) {
  const { pages, guide } = viewOf(viewer);
  const view = renderView(viewer);
  const map = aliasMap(pages, viewer);
  const all = [guide, ...pages];
  const linkedTo = new Set();
  const broken = [];
  const errors = [];
  await Promise.all(all.map(async (meta) => {
    const id = isMerged(meta, viewer.worldId) ? 'class' : meta.noteId || meta.id;
    try {
      const { text } = await sourceOf(meta);
      const r = render(text, { map, self: id }, view);
      for (const l of r.linked) if (l !== id) linkedTo.add(l);
      // Catatan di folder Template: {{judul}} dll. memang belum terisi → tidak dianggap rusak.
      if (r.unresolved.length && !(meta.stored && /^templ(?:ate|at)(?:\/|$)/i.test(meta.folder || ''))) broken.push({ id, title: meta.title, items: [...new Set(r.unresolved)] });
    } catch (err) { errors.push({ id, title: meta.title, error: errMsg(err) }); }
  }));
  const order = (a, b) => a.title.localeCompare(b.title, 'id');
  return {
    broken: broken.sort(order),
    orphans: pages.filter((p) => !isMerged(p, viewer.worldId) && !linkedTo.has(p.noteId) && !/\b(home|beranda)\b/i.test(p.title)).map((p) => ({ id: p.noteId, title: p.title })).sort(order),
    hackmd: pages.filter((p) => !p.stored && p.src && !(isClassListNote(p) && classList.owned())).map((p) => ({ id: p.noteId, title: p.title })).sort(order),
    errors: errors.sort(order),
    total: pages.length,
  };
}

/** Tujuan satu [[ref]] untuk penonton ini: alamat (tanpa /wiki#) atau null. */
function resolveLink(ref, viewer) {
  const hit = findLink(linkTargets(viewer), String(ref || '').replace(/\|.*$/, '').trim());
  return hit ? hit.href : null;
}

module.exports = { draftClassPage, draftClassRules, backlinks, maintenance, resolveLink, render, page, tree, resolve, clearCache, index, parseTags, LOCKED_HTML, linkTargets, renderView, fetchFresh, viewOf, setClassList, isClassListNote, aliasMap, mergedNote };
