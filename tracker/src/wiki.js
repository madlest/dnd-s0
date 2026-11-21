// wiki.js — tampilkan catatan HedgeDoc di tracker, dengan penanda angka diganti data aturan.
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
const CACHE_MS = 10 * 1000;

// html: false → HTML mentah di catatan tidak dijalankan (aman). breaks: true seperti HedgeDoc.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.use(containerPlugin);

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
    const m = /^:::\s*(spoiler|info|warning|success|danger)\b\s*(.*)$/.exec(lineAt(state, startLine));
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
 * blok <style> dan {%hackmd ... %} dibuang; ==teks== ditandai token (jadi <mark> setelahnya).
 * Isi blok kode ``` tidak diubah.
 */
function preprocess(text, nonce) {
  let inFence = false;
  let inStyle = false;
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence) {
      if (/^\s*<style[\s>]/i.test(line)) inStyle = true;
      if (inStyle) { if (/<\/style>/i.test(line)) inStyle = false; continue; }
      if (/^\s*\{%\s*hackmd\b.*%\}\s*$/i.test(line)) continue;
      out.push(line.replace(/==(?=\S)([^=\n]*?\S)==/g, `MK${nonce}O$1MK${nonce}C`));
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

/**
 * Ubah markdown catatan jadi HTML aman.
 * @param {string} source isi catatan
 * @param {Set<string>} pageIds catatan yang ada di daftar (link ke catatan ini dibuka di tracker)
 */
function render(source, pageIds = new Set()) {
  const nonce = crypto.randomBytes(4).toString('hex');
  const text = preprocess(String(source).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''), nonce); // buang metadata YAML

  // Penanda diganti token dulu, lalu token diganti <span> setelah markdown diubah jadi HTML.
  const found = [];
  const withTokens = text.replace(/\{\{([^{}\n]{1,120})\}\}/g, (all, inner) => {
    found.push({ inner: inner.trim(), value: resolve(inner) });
    return `PH${nonce}N${found.length - 1}E`;
  });

  let html = md.render(withTokens)
    .replace(new RegExp(`MK${nonce}O`, 'g'), '<mark>')
    .replace(new RegExp(`MK${nonce}C`, 'g'), '</mark>');
  html = html.replace(new RegExp(`PH${nonce}N(\\d+)E`, 'g'), (all, i) => {
    const f = found[Number(i)];
    return f.value === undefined
      ? `<span class="ph bad" title="Penanda tidak dikenal">⚠{{${esc(f.inner)}}}</span>`
      : `<span class="ph" title="{{${esc(f.inner)}}}">${esc(f.value)}</span>`;
  });

  if (WIKI_URL) {
    // Link ke catatan lain yang ada di daftar → buka di tracker.
    const base = WIKI_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`href="${base}/([A-Za-z0-9_-]+)(#[^"]*)?"`, 'g'),
      (all, id, hash) => (pageIds.has(id) ? `href="/wiki#${id}"` : all));
    // Gambar upload HedgeDoc dengan alamat relatif.
    html = html.replace(/src="\/uploads\//g, `src="${esc(WIKI_URL)}/uploads/`);
  }
  // Link keluar dibuka di tab baru.
  html = html.replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener noreferrer" href="$1');

  return { html, unresolved: found.filter((f) => f.value === undefined).map((f) => f.inner) };
}

const cache = new Map(); // id → { at, text }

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

/** Halaman wiki siap tampil, atau error. */
async function page(id) {
  const pages = rules.wikiPages();
  const meta = pages.find((p) => p.id === id);
  if (!meta) return { status: 404, error: 'Catatan ini tidak ada di daftar wiki.' };
  try {
    const { html, unresolved } = render(await fetchNote(id), new Set(pages.map((p) => p.id)));
    return { status: 200, id, title: meta.title, html, unresolved };
  } catch (err) {
    return { status: 502, error: err.name === 'TimeoutError' ? 'Wiki tidak menjawab.' : err.message };
  }
}

module.exports = { render, page, resolve, WIKI_URL };
