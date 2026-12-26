// wiki-data.js — halaman wiki yang dibuat dari DATABASE (TODO 9 tahap A, gaya "ensiklopedia" seperti Kanka):
//   class            daftar class per grup (Melee / Ranged / Extra)
//   class-<nama>     satu class: kotak Stats + bagian lain (Senjata, Item awal) di samping, skill sebagai kartu
//   skill            semua skill per class (tabel ringkas)
//   item / status / bestiary   satu halaman per jenis, tiap entri = kartu dengan judul sendiri (#item/Nama)
//   karakter         daftar karakter per campaign; karakter-K1 = profil + skill (dari char-sheet.wikiCharacters)
//
// Visibilitas (dicek DI SINI untuk setiap penonton, viewer = { worldId, campaignId, charId, dm }):
//   item     lore "dm" dibuang, lore "terkunci" = ??? sampai dibuka (defs.playerItems); evolusi & kontributor tidak pernah ke pemain
//   bestiary pemain hanya melihat entri yang deskripsinya "semua" atau sudah dibuka untuknya, dan HANYA nama, kategori,
//            deskripsi (HP/stat/skill/catatan DM tetap DM-ONLY). Entri lain tidak terlihat sama sekali (nama musuh = spoiler).
//
// Isi dari skills.js (class_defs/skill_defs/boost_defs/feat_defs, kolom *_md = markdown asli).
// HANYA skill dari Class Lists (source 'classlist') di daftar skill; skill buatan DM TIDAK PERNAH masuk.
// Unlockable Skill (dulu "Extra Skill") + versi upgrade-nya (Ex): bagian sendiri di halaman class-<nama> dan di halaman Skill,
// terbuka untuk semua orang (keputusan DM 2026-12-26; dulu di balik konfirmasi spoiler).
// Teks berformat diubah ke HTML lewat ctx.md (render wiki.js: aman, tanpa HTML mentah; :::dm dll. tetap berlaku).
// Semua teks lain di-escape di sini.
const skills = require('./skills');
const { isSpoilerHead } = require('./spoiler-head');
const defs = require('./defs');
const bestiary = require('./bestiary');
const { icon } = require('./icons');
const images = require('./wiki-images');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugOf = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Id heading seperti HackMD (sama dengan wiki.js), untuk daftar isi & link #Bagian. */
const hid = (text) => String(text).trim().replace(/\s+/g, '-').replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/g, '');
const signed = (n) => (n == null ? null : n > 0 ? `+${n}` : String(n));

const GROUPS = ['Melee', 'Ranged', 'Extra'];
const CLASS_INDEX = 'class';
const SKILL_INDEX = 'skill';
const CLASS_PREFIX = 'class-';
const CHAR_PREFIX = 'karakter-';
const STATUS_GROUPS = [['buff', 'Buff'], ['kondisi', 'Kondisi'], ['debuff', 'Debuff'], ['dot', 'DoT'], ['class', 'Mekanik Class'], ['other', 'Lainnya']];

/** Label slot singkat: Passive → PASIF, Cantrip 1 → C1, Spell Tier 2 → T2. */
function slotShort(slot) {
  const s = String(slot || '');
  if (/^passive$/i.test(s)) return 'PASIF';
  const c = /^cantrip\s*(\d+)/i.exec(s);
  if (c) return `C${c[1]}`;
  const t = /tier\s*(\d+)/i.exec(s);
  if (t) return `T${t[1]}`;
  if (s === 'Extra Skill') return 'UNLOCK'; // nama slot lama di database
  return s.toUpperCase();
}
const costOf = (s) => [s.tier && `1 Charge T${s.tier}`, s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`, s.hpPct && `${s.hpPct}% HP`].filter(Boolean).join(' + ');

/** Data class & skill dunia ini (hanya yang boleh dilihat semua orang). */
/** dm = penonton DM: class "DM saja" ikut (hidden: true). Bukan DM: class itu & skill-nya tidak ada sama sekali. */
function load(worldId, dm = false) {
  const w = skills.ruleWorld(worldId);
  if (w == null) return { classes: [], skills: [], boosts: new Map(), feats: new Map() };
  const hidden = skills.hiddenClasses(worldId);
  const classes = skills.q.classes.all(w).filter((c) => !c.missing && (dm || !hidden.has(c.name))).map((c) => (hidden.has(c.name) ? { ...c, hidden: true } : c));
  const list = skills.q.skillsOf.all(w, 'classlist').filter((s) => !s.missing && (dm || !hidden.has(s.cls))); // BUKAN 'extra' / 'manual'
  const ids = new Set(list.map((s) => s.id));
  const by = (rows) => {
    const m = new Map();
    for (const r of rows) if (ids.has(r.skill_id)) { if (!m.has(r.skill_id)) m.set(r.skill_id, []); m.get(r.skill_id).push(r); }
    return m;
  };
  if (skills.usesCharge(w)) { // Spell Charge: biaya = tier, MP tidak ditampilkan
    const tiers = new Map(list.map((s) => [s.id, skills.tierOf(s.slot)]));
    const boosts = by(skills.q.boosts.all(w).map((b) => ({ ...b, tier: skills.upTierOf(b, tiers.get(b.skill_id)) })));
    return { charge: true, classes: classes.map((c) => ({ ...c, mp_max: null })), skills: list.map((s) => ({ ...s, tier: tiers.get(s.id), mp: 0 })), boosts, feats: by(skills.q.feats.all(w)) };
  }
  return { classes, skills: list, boosts: by(skills.q.boosts.all(w)), feats: by(skills.q.feats.all(w)) };
}

/** Item dunia untuk penonton ini (pemain: lore disaring seperti di inventori). */
function itemsFor(viewer) {
  if (viewer.worldId == null) return [];
  if (viewer.dm) return defs.items(viewer.worldId);
  return defs.playerItems(viewer.worldId, viewer.campaignId, viewer.charId ?? null);
}

/** Entri bestiary yang boleh dilihat penonton ini (pemain: hanya nama, kategori, deskripsi yang terbuka). */
function bestiaryFor(viewer) {
  if (viewer.worldId == null) return [];
  const all = bestiary.list(viewer.worldId);
  if (viewer.dm) return all;
  return all.filter((b) => b.desc && (b.descVisibility === 'semua'
    || (b.descVisibility === 'terkunci' && bestiary.q.openFor.get(viewer.campaignId, b.id, viewer.charId ?? null))))
    .map((b) => ({ id: b.id, name: b.name, category: b.category, desc: b.desc, tags: b.tags }));
}

/** Teks dari database untuk sel tabel markdown: satu baris, semua tanda dimatikan (bukan format, link, atau penanda). */
const cell = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
  .replace(/[!-/:-@[-`{-~]/g, (c) => (c === '{' || c === '}' ? `&#${c.charCodeAt(0)};` : `\\${c}`)) || '—';
const linkCell = (kind, name) => (/[[\]|{}`]/.test(name) ? cell(name) : `[[${kind}:${name}]]`);

/**
 * {{daftar:Item}} / {{daftar:Status}} di catatan wiki → tabel markdown dari tab Data, disaring untuk penonton ini
 * (tanpa lore, evolusi & kontributor). filter = kategori item, atau kategori / kelompok status.
 * null = jenis tidak dikenal atau tidak ada isinya (penanda tampil merah, supaya salah tulis ketahuan).
 */
function listMarkdown(viewer, kind, filter = '') {
  if (viewer.worldId == null) return null;
  const want = String(filter).trim().toLowerCase();
  const is = (v) => String(v || '').trim().toLowerCase() === want;
  const k = String(kind).trim().toLowerCase();
  if (k === 'item') {
    const list = itemsFor(viewer).filter((i) => !want || is(i.category || 'Lainnya'));
    if (!list.length) return null;
    return ['| Item | Keterangan |', '| - | - |', ...list.map((i) => `| ${linkCell('item', i.name)} | ${cell(i.effect)} |`)];
  }
  if (k === 'status') {
    const list = statusesBy(viewer.worldId, filter);
    if (!list.length) return null;
    return ['| Status | Kategori | Keterangan |', '| - | - | - |', ...list.map((s) => `| ${linkCell('status', s.name)} | ${cell(s.category)} | ${cell(s.desc)} |`)];
  }
  return null;
}

/** Skill (Class Lists + Unlockable Skill + versi upgrade) beserta semua teksnya, untuk mencari nama status di dalamnya. */
function skillTexts(worldId) {
  const d = load(worldId); // tanpa class "DM saja", juga untuk DM: halamannya sama dengan yang dilihat pemain
  const up = d.charge ? 'Uptier' : 'Boost';
  const out = d.skills.map((s) => ({ name: s.name, cls: s.cls, texts: [['', s.descr], ...(d.boosts.get(s.id) || []).map((b) => [up, b.effect]), ...(d.feats.get(s.id) || []).map((f) => ['Feat', f.effect])] }));
  for (const c of d.classes) for (const x of skills.extrasOf(worldId, c.name)) for (const s of [x, x.ex]) if (s) out.push({ name: s.name, cls: c.name, texts: [['', s.desc]] });
  return out;
}

/**
 * {{rincian:Status:Debuff}} di catatan wiki → tiap status dari tab Data jadi judul "## Nama" (link …#Nama tetap jalan):
 * keterangan, batas (stack / class / efek per turn), dan skill yang menyebutnya (dicari di teks skill, jadi ikut Class Lists).
 */
function detailMarkdown(viewer, kind, filter = '') {
  if (viewer.worldId == null || String(kind).trim().toLowerCase() !== 'status') return null;
  const list = statusesBy(viewer.worldId, filter);
  if (!list.length) return null;
  const all = skillTexts(viewer.worldId);
  const out = [];
  for (const s of list) {
    // Huruf besar di awal wajib sama ("Mark", bukan "mark"); akhiran -ed / -ned / -s ikut (Poison → Poisoned).
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:n?ed|s)?(?![\\p{L}\\p{N}])`, 'u');
    const uses = all.map((k) => ({ k, where: [...new Set(k.texts.filter(([, t]) => re.test(t || '')).map(([w]) => w))] })).filter((x) => x.where.length);
    const facts = [s.maxStack > 1 && s.maxStack < defs.NO_LIMIT ? `Maks. ${s.maxStack} stack` : '', s.classes.length ? `Hanya ${s.classes.join(', ')}` : '',
      s.turnEffect ? `${s.turnEffect} tiap ${s.turnTiming === 'akhir' ? 'akhir' : 'awal'} giliran` : ''].filter(Boolean);
    out.push(`## ${cell(s.name)}`, '', s.desc ? cell(s.desc) : '*Belum ada keterangan.*', '');
    if (facts.length) out.push(`* **Aturan:** ${cell(facts.join(' · '))}`);
    if (uses.length) {
      // Nama yang sama di beberapa class digabung: "Sonic Beam: Warrior, Paladin".
      const names = new Map();
      for (const u of uses) { if (!names.has(u.k.name)) names.set(u.k.name, []); names.get(u.k.name).push(u); }
      const link = (k, label) => (/[[\]|{}`]/.test(k.name) ? cell(label) : `[[skill:${k.name} (${k.cls})|${label}]]`);
      const note = (where) => (where.includes('') ? '' : ` (${where.join(', ')})`);
      out.push(`* **Disebut di skill:** ${[...names].map(([name, same]) => (same.length === 1 ? `${link(same[0].k, name)}${note(same[0].where)}`
        : `${cell(name)} (${same.map((u) => link(u.k, u.k.cls)).join(', ')})`)).join(', ')}`);
    }
    out.push('');
  }
  return out;
}

/** Status dunia, disaring kategori atau kelompok (filter kosong = semua). */
function statusesBy(worldId, filter) {
  const want = String(filter || '').trim().toLowerCase();
  const is = (v) => String(v || '').trim().toLowerCase() === want;
  const labels = new Map(STATUS_GROUPS);
  return defs.statuses(worldId).filter((s) => !want || is(s.category) || is(labels.get(groupKey(s.category))));
}

/**
 * Halaman data untuk penonton ini (menu "Kompendium" & pencarian).
 * @param {object} viewer { worldId, campaignId, charId, dm }
 * @param {Array} chars halaman karakter yang boleh dilihat (wiki.js charPages)
 */
function pages(viewer, chars = []) {
  const out = [];
  const d = load(viewer.worldId, viewer.dm);
  if (d.classes.length) {
    const cls = d.classes.map((c) => ({ id: `${CLASS_PREFIX}${slugOf(c.name)}`, title: c.name, data: 'class', name: c.name }));
    out.push({ id: CLASS_INDEX, title: 'Class', data: 'class-index', icon: 'swords', count: d.classes.length, children: cls });
    out.push({ id: SKILL_INDEX, title: 'Skill', data: 'skill-index', icon: 'sparkles', count: d.skills.length + unlockables(d, viewer.worldId), children: [] });
  }
  const items = itemsFor(viewer);
  if (items.length) out.push({ id: 'item', title: 'Item', data: 'item-index', icon: 'backpack', count: items.length, children: [] });
  const sts = viewer.worldId == null ? [] : defs.statuses(viewer.worldId);
  if (sts.length) out.push({ id: 'status', title: 'Status', data: 'status-index', icon: 'spiral', count: sts.length, children: [] });
  const foes = bestiaryFor(viewer);
  if (foes.length) out.push({ id: 'bestiary', title: 'Bestiary', data: 'bestiary-index', icon: 'skull', count: foes.length, children: [] });
  if (chars.length) {
    out.push({ id: 'karakter', title: 'Karakter', data: 'char-index', icon: 'users', count: chars.length,
      children: chars.map((c) => ({ id: c.id, title: c.title, data: 'char', char: c.char })) });
  }
  return out;
}

/**
 * Nama status dunia ini di teks HTML → <span class="stl …" data-tip="…"> (keterangan muncul saat disorot / diketuk).
 * Hanya teks di luar tag, di luar <a>…</a>, judul, <summary> (supaya lipatan tetap bisa diklik) dan kode. Huruf besar/kecil harus sama (status ditulis kapital).
 */
function linkStatuses(html, statuses) {
  if (!statuses.length) return html;
  const byName = new Map(statuses.map((s) => [s.name, s]));
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  let inA = 0;
  return linkTerms(html, statuses).split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<(a|h[1-6]|summary|code|pre)[\s>]/i.test(part)) inA += 1;
      else if (/^<\/(a|h[1-6]|summary|code|pre)>/i.test(part)) inA = Math.max(0, inA - 1);
      return part;
    }
    if (inA) return part;
    return part.replace(re, (all, pre, name) => {
      const s = byName.get(name);
      return `${pre}${statusTag(s)}${name}</a>`;
    });
  }).join('');
}

/** Tanda pembuka nama status: warna kelompok + keterangan dari tab Data. &#10;: baris baru di atribut tidak ikut jadi <br> (md.plain). */
function statusTag(s) {
  const tip = [s.category ? `${s.name} · ${s.category}` : s.name, s.desc].filter(Boolean).join('\n');
  return `<a class="stl ${s.groupCls}" href="#status/${encodeURIComponent(hid(s.name))}" data-tip="${esc(tip).replace(/\r?\n/g, '&#10;')}">`;
}
/**
 * Status & istilah yang DITULIS sebagai link di note ([**Dazed**](…#Dazed "Tidak bisa Action")) → bentuk yang sama dengan yang ditandai
 * otomatis, supaya kotak keterangannya seragam: nama status = keterangan dari tab Data; istilah lain (Bonus Action, Dodge, Marked, …)
 * = keterangan yang ditulis di link-nya, tujuan link tetap. Hanya link ke wiki / HackMD tanpa kelas sendiri.
 */
function linkTerms(html, statuses) {
  const byName = new Map(statuses.map((s) => [s.name.toLowerCase(), s]));
  const byId = new Map(statuses.map((s) => [hid(s.name).toLowerCase(), s]));
  return html.replace(/<a ([^>]*)>((?:(?!<\/a>)[\s\S])*)<\/a>/g, (all, attrs, inner) => {
    const href = /(?:^|\s)href="([^"]*)"/.exec(attrs)?.[1] || '';
    if (/(?:^|\s)class="/.test(attrs) || !/^(?:\/wiki)?#|^https:\/\/hackmd\.io\//.test(href)) return all;
    const text = inner.replace(/<[^>]+>/g, '').trim();
    const s = byName.get(text.toLowerCase());
    if (s) return `${statusTag(s)}${inner}</a>`;
    const title = /(?:^|\s)title="([^"]*)"/.exec(attrs)?.[1];
    if (!title || !text) return all;
    let id = href.split(/[#/]/).pop();
    try { id = decodeURIComponent(id); } catch { /* alamat apa adanya */ }
    const near = byId.get(id.toLowerCase()); // "Marked" → warna Mark
    return `<a class="stl ${near ? near.groupCls : 'st-term'}" ${attrs.replace(/\s*\btitle="[^"]*"/, '')} data-tip="${text}&#10;${title}">${inner}</a>`;
  });
}

/** linkStatuses dengan status dunia ini — untuk catatan wiki biasa (halaman data sudah memakainya di build). */
function markStatuses(html, worldId) {
  if (worldId == null) return html;
  return linkStatuses(html, statusList(worldId));
}

const groupKey = defs.statusGroup;
const groupCls = (category) => `st-${groupKey(category)}`;
const statusList = (worldId) => defs.statuses(worldId)
  .map((s) => ({ name: s.name, category: s.category, desc: s.desc, groupCls: groupCls(s.category), full: s }));

/**
 * Buat satu halaman data.
 * @param {object} meta dari pages() (atau anaknya)
 * @param {object} ctx { worldId, md(text) → html, chars: [{ id, title, char }] }
 * @returns {{ html, toc, tags, head }} head = { alias, chips: [{ text, cls }], crumb: [{ text, id }] }
 */
function build(meta, ctx) {
  const d = load(ctx.worldId, !!(ctx.viewer && ctx.viewer.dm));
  const statuses = ctx.worldId == null ? [] : statusList(ctx.worldId);
  const md = (text) => linkStatuses(ctx.md(text || ''), statuses);
  md.plain = (text) => linkStatuses(esc(text), statuses).replace(/\r?\n/g, '<br>'); // teks polos (data lama tanpa markdown)
  if (meta.data === 'class-index') return classIndex(d, md, ctx.viewer || { worldId: ctx.worldId, dm: false }, ctx.rules, (html) => linkStatuses(html, statuses), ctx.editClass, ctx.drafts);
  if (meta.data === 'skill-index') return skillIndex(d, ctx.worldId);
  const viewer = ctx.viewer || { worldId: ctx.worldId, dm: false };
  if (meta.data === 'item-index') return itemIndex(itemsFor(viewer), md, viewer);
  if (meta.data === 'status-index') return statusIndex(statuses, md, viewer);
  if (meta.data === 'bestiary-index') return bestiaryIndex(bestiaryFor(viewer), md, viewer);
  if (meta.data === 'char-index') return charIndex(ctx.chars || [], viewer, load(viewer.worldId).classes);
  if (meta.data === 'char') return charPage(meta.char, d, md);
  const c = d.classes.find((x) => x.name === meta.name);
  if (!c) return { html: '<p class="muted">Class ini tidak ada lagi.</p>', toc: [], tags: [], head: {} };
  return classPage(c, d, md, ctx);
}

/** Teks pengantar class (di bawah judulnya di Class Lists) sebagai teks polos: kartu = link, jadi tidak boleh berisi link lain. */
const introText = (c, md) => (c.intro_md ? md(c.intro_md).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<br>|<\/(?:p|li|h\d|div)>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : ''); // sudah di-escape oleh md

/** Label kategori class (DPS, Healer, …) untuk kartu; kosong = tidak tampil. */
const rolesHtml = (c) => { const r = skills.rolesOf(c); return r.length ? `<span class="ent-roles">${r.map((x) => `<span class="ent-chip role role-${slugOf(x)}">${esc(x)}</span>`).join('')}</span>` : ''; };

/** Kartu per class: kiri nama, alias, pengantar, stats; kanan logo unggahan DM (tanpa logo = huruf depan). */
function classIndex(d, md, viewer, rules, linkRules, canEdit, drafts = new Set()) {
  const logos = images.classLogos(viewer.worldId);
  const toc = [];
  const out = ['<div class="ent-index">'];
  for (const g of [...GROUPS, '']) {
    const list = d.classes.filter((c) => (g ? c.grp === g : !GROUPS.includes(c.grp)));
    if (!list.length) continue;
    const title = g || 'Lainnya';
    toc.push({ level: 2, text: title, id: hid(title) });
    out.push(`<h2 id="h-${esc(hid(title))}">${esc(title)}</h2>`, '<div class="ent-cards">');
    for (const c of list) {
      const n = d.skills.filter((s) => s.cls === c.name).length;
      const logo = logos.get(c.name);
      const intro = introText(c, md);
      out.push('<div class="ent-class">');
      out.push(`<a class="ent-card" href="#${CLASS_PREFIX}${slugOf(c.name)}"><span class="ent-card-main"><strong>${esc(c.name)}</strong>${c.alias ? ` <span class="ent-alias">// ${esc(c.alias)}</span>` : ''}${c.hidden ? ` ${visBadge('dm')}` : ''}${rolesHtml(c)}${intro ? `<span class="ent-card-desc">${intro}</span>` : ''}`
        + `<span class="ent-card-stats"><span>HP <b>${c.hp_max}</b></span>${c.mp_max != null ? `<span>MP <b>${c.mp_max}</b></span>` : ''}${c.ac != null ? `<span>AC <b>${c.ac}</b></span>` : ''}</span>`
        + `<span class="ent-card-n">${n} skill</span></span>`
        + `<span class="ent-card-logo${logo ? '' : ' none'}" aria-hidden="true">${logo ? `<img src="${esc(logo.url)}" alt="" loading="lazy">` : esc(c.name.slice(0, 1))}</span></a>`);
      const draft = drafts.has(c.name);
      if (viewer.dm && canEdit) out.push(`<a class="ent-class-edit${draft ? ' draft' : ''}" href="/wiki-edit#class:${encodeURIComponent(c.name)}" title="Edit halaman ${esc(c.name)}" aria-label="Edit halaman ${esc(c.name)}">${icon('pencil')} ${draft ? 'Edit draf' : 'Edit'}</a>`);
      if (viewer.dm) {
        out.push(`<span class="ent-logo-acts"><button type="button" class="ghost small" data-logo="${esc(c.name)}" title="${logo ? 'Ganti' : 'Unggah'} logo ${esc(c.name)}" aria-label="${logo ? 'Ganti' : 'Unggah'} logo ${esc(c.name)}">${logo ? 'Logo' : '+ Logo'}</button>`
          + `${logo && logo.own ? `<button type="button" class="ghost small" data-logo-del="${esc(c.name)}" title="Hapus logo ${esc(c.name)}" aria-label="Hapus logo ${esc(c.name)}">${icon('x')}</button>` : ''}</span>`);
      }
      out.push('</div>');
    }
    out.push('</div>');
  }
  if (viewer.dm && canEdit) {
    out.push('<details class="ent-newclass"><summary>+ Class baru</summary><form data-new-class>'
      + '<label>Nama // julukan <input name="title" required maxlength="80" autocomplete="off" placeholder="Druid // Penjaga Hutan"></label>'
      + `<label>Grup <select name="group">${GROUPS.map((g) => `<option>${g}</option>`).join('')}</select></label>`
      + '<label class="ent-newclass-dm"><input type="checkbox" name="hidden"> DM saja dulu</label>'
      + '<button type="submit" class="primary">Buat &amp; edit</button></form></details>');
  }
  out.push(...upgradeRules(d, viewer.worldId, toc));
  if (rules) { // pembuka Class Lists (aturan umum, ditulis di editor yang sama)
    out.push(`<div class="ent-rules">${linkRules(rules.html)}</div>`);
    toc.push(...rules.toc);
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['class'], head: { chips: [{ text: `${d.classes.length} class` }] } };
}

/**
 * Aturan Unlockable & Upgradable Skill + tabel semua versi upgrade, dibuat dari database (jadi selalu sama dengan yang diperiksa tracker:
 * actions.skillUpgrade). TODO(rules): harga skill point versi upgrade belum ditentukan, sementara dipasang DM.
 */
function upgradeRules(d, worldId, toc) {
  const all = d.classes.map((c) => [c, skills.extrasOf(worldId, c.name)]);
  if (!all.some(([, l]) => l.length)) return [];
  toc.push({ level: 2, text: 'Aturan Skill Upgradable', id: 'Skill-Upgradable' });
  const out = ['<h2 id="h-Skill-Upgradable">Aturan Skill Upgradable</h2><ul class="ex-rules">',
    '<li><b>Base Skills</b>: skill bawaan class, otomatis dimiliki.</li>',
    '<li><b>Unlockable Skill</b>: skill tambahan yang bisa diambil mulai level yang tertulis.</li>',
    `<li><b>Upgradable</b> (${exStar()}): Unlockable Skill yang punya versi upgrade. Versi upgrade-nya ada di bagian <b>Upgraded Skill</b> halaman class, namanya berakhiran <b>Ex</b>.</li>`,
    '<li>Versi Ex hanya bisa diambil kalau <b>skill dasarnya sudah dimiliki</b> dan <b>level karakter cukup</b>. Tidak mengambil skill dasarnya = tidak bisa mengambil versi Ex-nya.</li>',
    '<li>Kalau skill dasarnya dilepas, versi Ex ikut lepas.</li>',
    '<li>Versi Ex dipasang oleh DM di kartu karakter.</li></ul>'];
  const rows = all.flatMap(([c, l]) => l.filter((x) => x.ex).map((x) => [c, x]));
  if (rows.length) {
    const lv = (n) => (n ? ` <span class="ent-chip">Level ${esc(n)}</span>` : '');
    out.push('<table class="ent-table ex-table"><thead><tr><th>Class</th><th>Skill dasar</th><th>Versi upgrade</th></tr></thead><tbody>',
      ...rows.map(([c, x]) => `<tr><td><a href="#${CLASS_PREFIX}${slugOf(c.name)}">${esc(c.name)}</a></td><td><a href="${skillHref(c.name, x.name)}">${esc(x.name)}</a>${lv(x.level)}</td><td><a href="${skillHref(c.name, x.ex.name)}">${esc(x.ex.name)}</a>${lv(x.ex.level)}</td></tr>`), '</tbody></table>');
  }
  return out;
}

/** Jumlah Unlockable Skill dunia ini (tanpa versi upgrade). */
const unlockables = (d, worldId) => d.classes.reduce((n, c) => n + skills.extrasOf(worldId, c.name).length, 0);
/** Unlockable Skill + versi upgrade (base = nama skill dasarnya) menurut level. */
function withUpgrades(list) {
  const cards = [...list];
  for (const x of list) {
    if (!x.ex) continue;
    let at = cards.indexOf(x) + 1;
    cards.forEach((c, i) => { if ((c.level || 0) <= (x.ex.level || 0)) at = Math.max(at, i + 1); });
    cards.splice(at, 0, { ...x.ex, base: x.name });
  }
  return cards;
}

function skillIndex(d, worldId) {
  const toc = [];
  const out = ['<div class="ent-index">'];
  for (const c of d.classes) {
    const list = d.skills.filter((s) => s.cls === c.name);
    const more = withUpgrades(skills.extrasOf(worldId, c.name));
    if (!list.length && !more.length) continue;
    toc.push({ level: 2, text: c.name, id: hid(c.name) });
    out.push(`<h2 id="h-${esc(hid(c.name))}">${esc(c.name)}</h2>`, '<table class="ent-table"><tbody>');
    for (const s of list) {
      out.push(`<tr><td class="ent-slot"><span class="slot">${esc(slotShort(s.slot))}</span></td>`
        + `<td><a href="#${CLASS_PREFIX}${slugOf(c.name)}/${encodeURIComponent(hid(s.name))}">${esc(s.name)}</a></td>`
        + `<td class="ent-cost">${costOf(s) ? `<span class="cost">${esc(costOf(s))}</span>` : ''}</td></tr>`);
    }
    for (const x of more) {
      out.push(`<tr><td class="ent-slot"><span class="slot unlock">${x.base ? 'UPGRADE' : 'UNLOCK'}</span></td>`
        + `<td><a href="${skillHref(c.name, x.name)}">${esc(x.name)}</a>${x.ex ? ` ${exStar(skillHref(c.name, x.ex.name))}` : ''}${x.level ? ` <span class="ent-chip">Level ${esc(x.level)}</span>` : ''}</td>`
        + `<td class="ent-cost">${costOf(x) ? `<span class="cost">${esc(costOf(x))}</span>` : ''}</td></tr>`);
    }
    out.push('</tbody></table>');
  }
  out.push('</div>');
  const extra = unlockables(d, worldId);
  return { html: out.join(''), toc, tags: ['skill'], head: { chips: [{ text: `${d.skills.length} skill` }, ...(extra ? [{ text: `${extra} Unlockable Skill` }] : [])] } };
}

function classPage(c, d, md, ctx) {
  const toc = [{ level: 2, text: 'Base Skills', id: 'Skill' }]; // id tetap "Skill": link, komentar & bookmark lama tetap kena
  const list = d.skills.filter((s) => s.cls === c.name);
  const main = [];
  if (c.intro_md) main.push(`<div class="ent-lead">${md(c.intro_md)}</div>`);
  main.push('<h2 id="h-Skill">Base Skills</h2>');
  if (!list.length) main.push('<p class="muted">Belum ada skill.</p>');
  for (const s of list) {
    toc.push({ level: 3, text: s.name, id: hid(s.name) });
    const passive = /^passive$/i.test(s.slot);
    const cost = costOf(s);
    const body = s.descr_md ? md(s.descr_md) : s.descr ? `<p>${md.plain(s.descr)}</p>` : '';
    const boosts = d.boosts.get(s.id) || [];
    const feats = d.feats.get(s.id) || [];
    const parts = [`<section class="ent-skill${passive ? ' pasif' : ''}">`,
      `<div class="ent-skill-h"><span class="slot">${esc(slotShort(s.slot))}</span><h3 id="h-${esc(hid(s.name))}">${esc(s.name)}</h3>${cost ? `<span class="cost">${esc(cost)}</span>` : ''}</div>`,
      `<div class="ent-skill-body">${body}</div>`];
    if (boosts.length) {
      const pick = boosts.filter((b) => !b.repeatable).length > 1 ? `${d.charge ? 'Uptier' : 'Boost'} (pilih satu)` : d.charge ? 'Uptier' : 'Boost';
      parts.push(`<details class="ent-fold"><summary>${pick}</summary><ul>${boosts.map((b) => {
        const label = d.charge ? `Tier ${b.tier}` : b.repeatable ? `Per ${b.mp} MP` : `+${b.mp} MP`;
        const text = b.effect_md ? md(b.effect_md).replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1') : md.plain(b.effect);
        return `<li><span class="mp">${label}</span> ${text}</li>`;
      }).join('')}</ul></details>`);
    }
    for (const f of feats) {
      parts.push(`<details class="ent-fold"><summary>Feat${f.level ? ` (buka di level ${f.level})` : ''}</summary>${f.effect_md ? md(f.effect_md) : `<p>${md.plain(f.effect)}</p>`}</details>`);
    }
    parts.push('</section>');
    main.push(parts.join(''));
  }

  main.push(...extraSection(c, md, ctx, toc));

  // Kotak info di samping: stats + bagian lain dari Class Lists (### Senjata, ### Item, …) + karakter class ini.
  const stat = (label, value) => (value == null || value === '' ? '' : `<div><small>${esc(label)}</small><b>${value}</b></div>`);
  const atk = [c.atk_melee != null && `${esc(signed(c.atk_melee))} <i>Melee</i>`, c.atk_ranged != null && `${esc(signed(c.atk_ranged))} <i>Ranged</i>`].filter(Boolean).join(' · ');
  const info = ['<aside class="ent-info"><h3 class="ent-info-h">Stats awal</h3><div class="ent-stats">',
    // Angka pendek berjajar satu baris; sisanya baris "label … nilai" (tidak ada kotak kosong berapa pun stat yang diisi).
    stat('HP', c.hp_max), stat('MP', c.mp_max), stat('AC', c.ac), stat('INIT', esc(signed(c.init) ?? '')), stat('DEF', esc(signed(c.def) ?? '')),
    '</div><div class="ent-stat-rows">',
    stat('ATK', atk), stat('Gerakan', c.move_feet != null ? `${c.move_feet} <i>Feet</i>` : null), stat('Jangkauan', esc(c.reach)),
    '</div>'];
  for (const sec of String(c.more_md || '').split(/^###\s+/m).map((x) => x.trim()).filter(Boolean)) {
    const nl = sec.indexOf('\n');
    const title = nl < 0 ? sec : sec.slice(0, nl);
    const body = nl < 0 ? '' : sec.slice(nl + 1);
    if (isSpoilerHead(title)) continue; // sumbernya database (extraSection), jangan tampil dobel
    info.push(`<div class="ent-rel"><small>${esc(title.replace(/^(senjata|item)(?:\s+awal)?$/i, '$1 awal'))}</small>${md(body)}</div>`);
  }
  const chars = (ctx.chars || []).filter((p) => p.char && p.char.class === c.name);
  if (chars.length) info.push(`<div class="ent-rel"><small>Karakter</small><p>${chars.map((p) => `<a href="#${encodeURIComponent(p.id)}">${esc(p.title)}</a>`).join(' · ')}</p></div>`);
  info.push('</aside>');

  return {
    html: `<div class="ent"><div class="ent-main">${main.join('')}</div>${info.join('')}</div>`,
    toc,
    tags: ['class', slugOf(c.grp || 'lainnya'), ...skills.rolesOf(c).map(slugOf)].filter(Boolean),
    head: { alias: c.alias || '', chips: [...(c.hidden ? [{ text: 'DM saja', cls: 'dm' }] : []), ...(c.grp ? [{ text: c.grp, cls: 'grp' }] : []), ...skills.rolesOf(c).map((r) => ({ text: r, cls: `role role-${slugOf(r)}` }))], crumb: [{ text: 'Class', id: CLASS_INDEX }, ...(c.grp ? [{ text: c.grp, id: `${CLASS_INDEX}/${hid(c.grp)}` }] : [])] },
  };
}

/** Penanda "Upgradable" (tulisan saat disorot = CSS .ex-star::after): Unlockable Skill yang di note punya versi Ex. */
const exStar = (href) => (href
  ? `<a class="ex-star" href="${href}" aria-label="Upgradable: lihat versi upgrade" data-tip="Upgradable">${icon('flare-fill')}</a>`
  : `<span class="ex-star" role="img" aria-label="Upgradable" data-tip="Upgradable">${icon('flare-fill')}</span>`);
/** Alamat skill di halaman class-nya (tanpa /wiki). */
const skillHref = (cls, name) => `#${CLASS_PREFIX}${slugOf(cls)}/${encodeURIComponent(hid(name))}`;

/** Bagian "Unlockable Skill" halaman class + bagian "Upgraded Skill" (versi Ex, urut level). */
function extraSection(c, md, ctx, toc) {
  const list = skills.extrasOf(ctx.worldId, c.name);
  if (!list.length) return [];
  const out = ['<h2 id="h-Unlockable-Skill">Unlockable Skill</h2>'];
  toc.push({ level: 2, text: 'Unlockable Skill', id: 'Unlockable-Skill' });
  if (list.some((x) => x.ex)) out.push(`<p class="ex-legend muted">${exStar()} = Upgradable (klik penandanya untuk melihat versi upgrade di bagian Upgraded Skill)</p>`);
  const put = (x) => {
    toc.push({ level: 3, text: x.name, id: hid(x.name) });
    const cost = costOf(x);
    const body = x.descMd ? md(x.descMd) : x.desc ? `<p>${md.plain(x.desc)}</p>` : '';
    out.push(`<section class="ent-skill ent-extra"><div class="ent-skill-h"><span class="slot">${x.base ? 'UPGRADE' : x.passive ? 'PASIF' : 'UNLOCK'}</span><h3 id="h-${esc(hid(x.name))}">${esc(x.name)}${x.ex ? ` ${exStar(skillHref(c.name, x.ex.name))}` : ''}</h3>`
      + `${x.level ? `<span class="ent-chip">Level ${esc(x.level)}</span>` : ''}${x.base ? `<a class="ent-chip" href="${skillHref(c.name, x.base)}">butuh ${esc(x.base)}</a>` : ''}${cost ? `<span class="cost">${esc(cost)}</span>` : ''}</div>`
      + `<div class="ent-skill-body">${body}</div></section>`);
  };
  list.forEach(put);
  const ups = withUpgrades(list).filter((x) => x.base);
  if (ups.length) {
    out.push('<h2 id="h-Upgraded-Skill">Upgraded Skill</h2>',
      `<p class="ex-legend muted">Versi upgrade dari Unlockable Skill. Hanya bisa diambil kalau skill dasarnya sudah dimiliki dan level cukup · <a href="#${CLASS_INDEX}/Skill-Upgradable">aturannya</a></p>`);
    toc.push({ level: 2, text: 'Upgraded Skill', id: 'Upgraded-Skill' });
    ups.forEach(put);
  }
  return out;
}

// ===== Item, Status, Bestiary: satu halaman per jenis, tiap entri kartu dengan judul sendiri =====

/** Kelompokkan menurut kategori (urut nama kategori; kosong = "Lainnya" paling akhir). */
function byCategory(list) {
  const m = new Map();
  for (const x of list) { const k = String(x.category || '').trim() || 'Lainnya'; if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.entries()].sort((a, b) => (a[0] === 'Lainnya') - (b[0] === 'Lainnya') || a[0].localeCompare(b[0], 'id'));
}
const chip = (text, cls = '') => `<span class="ent-chip ${cls}">${esc(text)}</span>`;
const tagsHtml = (tags) => (tags && tags.length ? `<div class="ent-tags">${tags.map((t) => `<span class="ent-tag">#${esc(t)}</span>`).join('')}</div>` : '');
/** Alamat dashboard DM yang membuka tab Data + form entri ini (dm.js openFromHash). */
const dataEditUrl = (kind, name) => `/dm#data/${kind}${name ? `/${encodeURIComponent(name)}` : ''}`;
const editBtn = (kind, name) => `<a class="ent-edit" href="${dataEditUrl(kind, name)}" target="_blank" rel="noopener" title="Edit di tab Data" aria-label="Edit ${esc(name)} di tab Data">${icon('pencil')}</a>`;
// edit = jenis tab Data (hanya DM): tombol pensil kecil di kanan judul entri.
/** Tombol pensil → dashboard DM. Admin tidak punya dashboard (hanya /admin & editor wiki). */
const canData = (viewer) => viewer.dm && !viewer.admin;
const card = (cls, name, chips, body, edit) => `<section class="ent-skill ent-entry ${cls}"><div class="ent-skill-h"><h3 id="h-${esc(hid(name))}">${esc(name)}</h3>${chips}${edit ? editBtn(edit, name) : ''}</div><div class="ent-skill-body">${body}</div></section>`;
const visBadge = (vis) => (vis === 'dm' ? chip('DM saja', 'dm') : vis === 'terkunci' ? `<span class="ent-chip lock">${icon('lock')} terkunci</span>` : '');

function itemIndex(items, md, viewer) {
  const toc = [];
  const out = ['<div class="ent-index">'];
  if (!items.length) out.push('<p class="muted">Belum ada item.</p>');
  for (const [cat, list] of byCategory(items)) {
    toc.push({ level: 2, text: cat, id: hid(cat) });
    out.push(`<h2 id="h-${esc(hid(cat))}">${esc(cat)}</h2>`);
    for (const it of list) {
      toc.push({ level: 3, text: it.name, id: hid(it.name) });
      const chips = [it.price != null ? chip(`Harga ${it.price}`) : '', it.usable && it.useEffect ? `<span class="cost">${esc(it.useEffect)}</span>` : '',
        chip(`${defs.STACKS[it.stackKind].label}${it.stack > 1 ? ` · ${it.stack} per slot` : ''}`)].join('');
      const body = [it.effect ? `<p>${md.plain(it.effect)}</p>` : '<p class="muted">Belum ada deskripsi.</p>'];
      if (it.loreLocked) body.push('<div class="wiki-locked">??? <span>Lore item ini belum terbuka.</span></div>');
      else if (it.lore) body.push(`<blockquote class="ent-lore">${viewer.dm ? visBadge(it.loreVisibility) : ''}“${esc(it.lore)}”</blockquote>`);
      if (viewer.dm && it.evolvesTo) body.push(`<p class="muted small">${icon('sparkles')} Berevolusi jadi <b>${esc(it.evolvesTo)}</b>${it.evolveNote ? ` — ${esc(it.evolveNote)}` : ''} <span class="ent-chip dm">DM saja</span></p>`);
      body.push(tagsHtml(it.tags));
      out.push(card('ent-item', it.name, chips, body.join(''), canData(viewer) && 'item'));
    }
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['item'], head: { chips: [{ text: `${items.length} item` }] } };
}

function statusIndex(statuses, md, viewer = {}) {
  const all = statuses;
  const toc = [];
  const out = ['<div class="ent-index">'];
  for (const [key, label] of STATUS_GROUPS) {
    const list = all.filter((s) => groupKey(s.category) === key);
    if (!list.length) continue;
    toc.push({ level: 2, text: label, id: hid(label) });
    out.push(`<h2 id="h-${esc(hid(label))}">${esc(label)}</h2>`);
    for (const s of list) {
      toc.push({ level: 3, text: s.name, id: hid(s.name) });
      const full = s.full || {};
      const chips = [s.category ? chip(s.category, s.groupCls) : '', full.maxStack > 1 ? chip(full.maxStack >= defs.NO_LIMIT ? 'Bertumpuk tanpa batas' : `Maks. ${full.maxStack} stack`) : '',
        full.classes && full.classes.length ? chip(`Hanya ${full.classes.join(', ')}`) : '',
        full.turnEffect ? `<span class="cost" title="Efek tiap giliran pemilik status (${full.turnTiming === 'akhir' ? 'akhir' : 'awal'} giliran)">${esc(full.turnEffect)} / turn</span>` : ''].join('');
      out.push(card(`ent-status ${s.groupCls}`, s.name, chips, s.desc ? `<p>${esc(s.desc)}</p>` : '<p class="muted">Belum ada keterangan.</p>', canData(viewer) && 'status'));
    }
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['status'], head: { chips: [{ text: `${all.length} status` }] } };
}

function bestiaryIndex(foes, md, viewer) {
  const toc = [];
  const out = ['<div class="ent-index">'];
  if (viewer.dm) out.push(`<div class="wiki-note-lock dm-only"><strong>${icon('eye')} Pemain hanya melihat entri dengan deskripsi "semua" atau yang sudah dibuka, dan hanya nama, kategori, deskripsi.</strong></div>`);
  if (!foes.length) out.push('<p class="muted">Belum ada entri.</p>');
  for (const [cat, list] of byCategory(foes)) {
    toc.push({ level: 2, text: cat, id: hid(cat) });
    out.push(`<h2 id="h-${esc(hid(cat))}">${esc(cat)}</h2>`);
    for (const b of list) {
      toc.push({ level: 3, text: b.name, id: hid(b.name) });
      const body = [b.desc ? `<p>${md.plain(b.desc)}</p>` : '<p class="muted">Belum ada deskripsi.</p>'];
      let chips = '';
      if (viewer.dm) {
        chips = visBadge(b.descVisibility);
        const st = [`HP ${b.hpMax}`, b.mpMax != null ? `MP ${b.mpMax}` : '', b.ac != null ? `AC ${b.ac}` : '', ...(b.stats || []).map((x) => `${x.short || x.name} ${x.value}`)].filter(Boolean);
        body.push(`<p class="ent-dm-stats"><span class="ent-chip dm">DM saja</span> ${esc(st.join(' · '))}</p>`);
        if (b.skills && b.skills.length) body.push(`<ul class="ent-dm-skills">${b.skills.map((k) => `<li><b>${esc(k.name)}</b>${k.passive ? ' (Pasif)' : costOf(k) ? ` (${esc(costOf(k))})` : ''}${k.desc ? `: ${esc(k.desc)}` : ''}</li>`).join('')}</ul>`);
      }
      body.push(tagsHtml(b.tags));
      out.push(card('ent-foe', b.name, chips, body.join(''), canData(viewer) && 'bestiary'));
    }
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['bestiary'], head: { chips: [{ text: `${foes.length} entri` }] } };
}

// ===== Karakter =====

function charIndex(chars, viewer, classes = []) {
  const logos = images.classLogos(viewer.worldId);
  const toc = [];
  const out = ['<div class="ent-index">'];
  const byCamp = new Map();
  for (const p of chars) { const k = p.char.campaign; if (!byCamp.has(k)) byCamp.set(k, []); byCamp.get(k).push(p); }
  for (const [camp, list] of byCamp) {
    toc.push({ level: 2, text: camp, id: hid(camp) });
    out.push(`<h2 id="h-${esc(hid(camp))}">${esc(camp)}</h2>`, '<div class="ent-cards">');
    for (const p of list) {
      const c = p.char;
      const logo = logos.get(c.class); // susunan kartu sama dengan kartu class: kiri isi, kanan logo class-nya (tanpa logo = huruf depan)
      const about = String(c.descr || '').replace(/\s+/g, ' ').trim();
      out.push(`<a class="ent-card" href="#${encodeURIComponent(p.id)}"><span class="ent-card-main"><strong>${esc(p.title)}</strong>${rolesHtml(classes.find((x) => x.name === c.class))}`
        + `<span class="ent-card-desc${about ? '' : ' none'}">${about ? esc(about) : 'Belum ada deskripsi.'}</span>`
        + `<span class="ent-card-stats"><span>${esc(c.class)}</span><span>Level <b>${c.level}</b></span></span>`
        + `<span class="ent-card-n">${c.dmPlayed ? 'Dimainkan DM' : c.player ? `Pemain: ${esc(c.player)}` : 'Pemain'}</span></span>`
        + `<span class="ent-card-logo${logo ? '' : ' none'}" aria-hidden="true">${logo ? `<img src="${esc(logo.url)}" alt="" loading="lazy">` : esc(String(c.class || c.name).slice(0, 1))}</span></a>`);
    }
    out.push('</div>');
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['karakter'], head: { chips: [{ text: `${chars.length} karakter` }] } };
}

/** Catatan ala Wikipedia, hanya kalau ada karakter lain bernama sama. */
function hatnote(c) {
  if (!c.twins || !c.twins.length) return '';
  const links = c.twins.map((x) => `<a href="#${encodeURIComponent(x.id)}">${esc(x.title)}</a>`).join(' · ');
  return `<p class="ent-hatnote">Halaman ini tentang <b>${esc(c.title)}</b>. Untuk karakter lain bernama ${esc(c.name)}, lihat ${links}.</p>`;
}

function charPage(c, d, md) {
  const toc = [{ level: 2, text: 'Deskripsi', id: 'Deskripsi' }, { level: 2, text: 'Skill', id: 'Skill' }];
  const hasClass = d.classes.some((x) => x.name === c.class);
  // Deskripsi = teks bebas pemain: di-escape (bukan markdown), baris baru tetap.
  const main = ['<h2 id="h-Deskripsi">Deskripsi</h2>',
    c.descr ? `<div class="ent-lead ent-free">${md.plain(c.descr)}</div>` : '<p class="muted"><i>Belum ada deskripsi.</i></p>',
    '<h2 id="h-Skill">Skill</h2>'];
  if (!c.skills.length) main.push('<p class="muted"><i>Belum ada skill.</i></p>');
  // Skill dari Class Lists: pakai teks berformat (markdown) kalau ada; lainnya teks polos.
  const mdOf = new Map(d.skills.map((x) => [x.id, x.descr_md]));
  const skillBody = (s) => (s.source === 'classlist' && mdOf.get(s.id) ? md(mdOf.get(s.id)) : s.desc ? `<p>${md.plain(s.desc)}</p>` : '');
  for (const s of c.skills) {
    toc.push({ level: 3, text: s.name, id: hid(s.name) });
    const cost = costOf(s);
    main.push(`<section class="ent-skill${/^passive$/i.test(s.slot) ? ' pasif' : ''}"><div class="ent-skill-h"><span class="slot">${esc(slotShort(s.slot))}</span>`
      + `<h3 id="h-${esc(hid(s.name))}">${esc(s.name)}${s.exName ? ` ${exStar(skillHref(s.cls, s.exName))}` : ''}</h3>${s.exTaken ? `<a class="ent-chip" href="${skillHref(s.cls, s.exName)}">punya ${esc(s.exName)}</a>` : ''}${cost ? `<span class="cost">${esc(cost)}</span>` : ''}</div>`
      + `<div class="ent-skill-body">${skillBody(s)}</div></section>`);
  }
  const clsLink = hasClass ? `<a href="#${CLASS_PREFIX}${slugOf(c.class)}">${esc(c.class)}</a>` : esc(c.class);
  const roles = rolesHtml(d.classes.find((x) => x.name === c.class)); // mengikuti class-nya
  const row = (label, value) => `<div><small>${label}</small><b>${value}</b></div>`;
  const info = ['<aside class="ent-info"><h3 class="ent-info-h">Profil</h3><div class="ent-stat-rows">',
    row('Class', clsLink), roles ? row('Kategori', roles) : '', row('Level', c.level), c.dmPlayed ? row('Dimainkan', 'DM') : row('Pemain', esc(c.player || '—')), row('Campaign', esc(c.campaign)), '</div></aside>'];
  return {
    html: `${hatnote(c)}<div class="ent"><div class="ent-main">${main.join('')}</div>${info.join('')}</div>`,
    toc,
    tags: ['karakter', slugOf(c.class)].filter(Boolean),
    head: { chips: [{ text: c.class, cls: 'grp' }], crumb: [{ text: 'Karakter', id: 'karakter' }, { text: c.campaign, id: `karakter/${hid(c.campaign)}` }] },
  };
}

/**
 * Tujuan link [[…]] dari data dunia ini yang boleh dilihat penonton ini (lihat wiki.js linkTargets).
 * @returns {{ kind, name, href, tip? }[]} href tanpa "/wiki#"
 */
function targets(viewer, chars = []) {
  const out = [];
  const d = load(viewer.worldId, viewer.dm);
  const statuses = viewer.worldId == null ? [] : defs.statuses(viewer.worldId);
  for (const s of statuses) {
    out.push({ kind: 'status', name: s.name, href: `status/${encodeURIComponent(hid(s.name))}`, cls: `stl ${groupCls(s.category)}`,
      tip: [s.category ? `${s.name} · ${s.category}` : s.name, s.desc].filter(Boolean).join('\n') });
  }
  for (const s of d.skills) out.push({ kind: 'skill', name: s.name, detail: s.cls, href: `${CLASS_PREFIX}${slugOf(s.cls)}/${encodeURIComponent(hid(s.name))}` });
  // Unlockable Skill & versi upgrade-nya.
  for (const c of d.classes) {
    for (const x of skills.extrasOf(viewer.worldId, c.name)) {
      for (const s of [x, x.ex]) if (s) out.push({ kind: 'skill', name: s.name, detail: c.name, href: skillHref(c.name, s.name).slice(1) });
    }
  }
  for (const it of itemsFor(viewer)) out.push({ kind: 'item', name: it.name, href: `item/${encodeURIComponent(hid(it.name))}` });
  for (const c of d.classes) out.push({ kind: 'class', name: c.name, href: `${CLASS_PREFIX}${slugOf(c.name)}` });
  for (const b of bestiaryFor(viewer)) out.push({ kind: 'bestiary', name: b.name, href: `bestiary/${encodeURIComponent(hid(b.name))}` });
  for (const c of chars) out.push({ kind: 'karakter', name: c.title, href: c.id });
  // Nama kembar: [[karakter:Nama]] tanpa kurung tetap jalan (ke yang pertama); catatan di halamannya menunjuk yang lain.
  for (const c of chars) if (c.char && c.char.name !== c.title) out.push({ kind: 'karakter', name: c.char.name, href: c.id });
  return out;
}

module.exports = {
  slugOf, exStar, dataEditUrl, pages, build, targets, linkStatuses, markStatuses, slotShort, hid, listMarkdown, detailMarkdown, CLASS_INDEX, SKILL_INDEX, CHAR_PREFIX };
