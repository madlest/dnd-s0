// skill-edit.js — tab "Data" bagian Skill (tahap 3b): skill buatan DM + kolom milik tracker.
//
// Skill dari Class Lists (HackMD) & Extra Skill (Sheet): isinya HANYA DIBACA di sini (ubah di sumbernya);
// yang bisa diubah DM hanya kolom milik tracker: syarat level, bisa dipelajari, class pelajar, harga poin, tag.
// Skill buatan DM (source 'manual'): semua kolom bisa diubah, termasuk Boost & Feat.
const { db } = require('./db');
const skills = require('./skills');
const { DefError, check } = require('./defs');

const { txt, int, bool, cleanTags, pickCols, splitList } = check;
const { q, lc } = skills;

const SLOTS = ['Passive', 'Cantrip 1', 'Cantrip 2', 'Spell Tier 1', 'Spell Tier 2', 'Spell Tier 3', 'Lainnya'];

const SKILL_HEADERS = ['Class', 'Slot', 'Nama', 'Biaya MP', 'Biaya HP', 'Deskripsi', 'Boost', 'Feat',
  'Syarat Level', 'Bisa Dipelajari', 'Class Pelajar', 'Harga Poin', 'Tag', 'Sumber'];
const SOURCE_LABEL = { classlist: 'Class Lists', manual: 'Buatan DM', extra: 'Extra Skill' };

const COLS = {
  cls: ['cls', 'Class'], slot: ['slot', 'Slot'], name: ['name', 'Nama'], mp: ['mp', 'Biaya MP'], hp: ['hp', 'Biaya HP'],
  desc: ['desc', 'Deskripsi'], boosts: ['boosts', 'Boost'], feats: ['feats', 'Feat'],
  levelReq: ['levelReq', 'Syarat Level'], learnable: ['learnable', 'Bisa Dipelajari'], learnClasses: ['learnClasses', 'Class Pelajar'],
  learnCost: ['learnCost', 'Harga Poin'], tags: ['tags', 'Tag'], wikiPublic: ['wikiPublic', 'Tampil di Wiki'],
};

// ===== Boost & Feat sebagai teks (satu per baris, format seperti note Class Lists) =====

const boostLine = (b) => (b.tier ? `(Tier ${b.tier}) ${b.effect}` : `(${b.repeatable ? 'Per' : '+'}${b.repeatable ? ' ' : ''}${b.mp} MP) ${b.effect}`);
const featLine = (f) => `${f.level ? `Level ${f.level}: ` : ''}${f.effect}`;

/** "(+10 MP) Stun" / "+10 MP Stun" / "(Per 10 MP) +1 hit" → boost. */
function parseBoosts(text) {
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/^[*-]\s*/, '').trim();
    if (!line) continue;
    const u = /^\(?\s*tier\s*([1-3])\s*\)?\s*[:-]?\s*(.+)$/i.exec(line); // Uptier (Spell Charge)
    if (u) { out.push({ mp: 0, repeatable: 0, tier: Number(u[1]), effect: txt(u[2], 300, 'Efek Uptier', true) }); continue; }
    const m = /^\(?\s*(\+|per)\s*(\d+)\s*MP\s*\)?\s*[:-]?\s*(.+)$/i.exec(line);
    if (!m) throw new DefError(`Boost tidak terbaca: "${line.slice(0, 60)}". Contoh: (Tier 2) Target Stun · (+10 MP) Target Stun · (Per 10 MP) +1 pukulan`);
    const mp = Number(m[2]);
    if (mp < 1 || mp > 999) throw new DefError('Biaya Boost harus 1–999 MP.');
    out.push({ mp, repeatable: /per/i.test(m[1]) ? 1 : 0, effect: txt(m[3], 300, 'Efek Boost', true) });
  }
  if (out.length > 20) throw new DefError('Boost terlalu banyak (maks. 20).');
  return out;
}

/** "Level 3: efek" / "efek" → feat. */
function parseFeats(text) {
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/^[*-]\s*/, '').trim();
    if (!line) continue;
    const m = /^(?:level|lv)\s*(\d+)\s*[:-]\s*(.+)$/i.exec(line);
    const level = m ? Number(m[1]) : null;
    if (level != null && (level < 1 || level > 99)) throw new DefError('Level Feat harus 1–99.');
    out.push({ level, effect: txt(m ? m[2] : line, 300, 'Efek Feat', true) });
  }
  if (out.length > 20) throw new DefError('Feat terlalu banyak (maks. 20).');
  return out;
}

// ===== Bentuk untuk tab Data (DM-ONLY: termasuk Extra Skill & skill yang hilang) =====

function dataOut(r) {
  return {
    id: r.id, source: r.source, sourceLabel: SOURCE_LABEL[r.source], cls: r.cls, slot: r.slot, name: r.name, mp: r.mp, hp: r.hp,
    desc: r.descr, level: r.level, missing: !!r.missing, rawTier: r.tier, hpPct: r.hp_pct, hpMin: r.hp_min, ex: skills.exOf(r),
    boosts: q.boostsOf.all(r.id).map(boostLine).join('\n'),
    feats: q.featsOf.all(r.id).map(featLine).join('\n'),
    levelReq: r.level_req, learnable: !!r.learnable, learnClasses: splitList(r.learn_classes), learnCost: r.learn_cost,
    wikiPublic: !!r.wiki_public, tags: splitList(r.tags),
  };
}

/** Semua skill dunia ini untuk tab Data. */
function list(worldId) {
  const charge = skills.usesCharge(worldId); // Spell Charge: biaya = tier dari slot (Extra Skill: 1)
  return skills.rowsFor(worldId).map(dataOut).map((s) => (charge ? { ...s, tier: s.rawTier ?? skills.tierOf(s.slot) } : s));
}

// ===== Simpan =====

const KNOWN_CLASSES = (worldId) => Object.keys(skills.bundle(worldId).classes);

function classNameIn(worldId, v, what) {
  const s = String(v ?? '').trim();
  if (!s || /^umum$/i.test(s)) return '';
  const hit = KNOWN_CLASSES(worldId).find((c) => lc(c) === lc(s));
  if (!hit) throw new DefError(`${what} tidak dikenal: ${s}.`);
  return hit;
}

/** Kolom milik tracker (boleh untuk semua sumber). */
function trackerCols(worldId, v, cur) {
  const has = (k) => k in v;
  let learnClasses = cur?.learn_classes ?? '';
  if (has('learnClasses')) {
    const listIn = Array.isArray(v.learnClasses) ? v.learnClasses : splitList(txt(v.learnClasses, 300, 'Class pelajar'));
    learnClasses = [...new Set(listIn.map((c) => classNameIn(worldId, c, 'Class pelajar')).filter(Boolean))].join(', ');
  }
  return {
    level_req: has('levelReq') ? int(v.levelReq, 1, 99, 'Syarat level', null) : cur?.level_req ?? null,
    // Extra/Unlockable Skill boleh juga (note: "Beli Pakai Point"); namanya baru terlihat pemain class itu setelah DM mencentangnya.
    learnable: (has('learnable') ? bool(v.learnable, 'Bisa dipelajari', false) : !!cur?.learnable) ? 1 : 0,
    learn_classes: learnClasses,
    learn_cost: has('learnCost') ? int(v.learnCost, 0, 99, 'Harga poin', 1) : cur?.learn_cost ?? 1,
    tags: has('tags') ? cleanTags(Array.isArray(v.tags) ? v.tags.join(', ') : v.tags) : cur?.tags ?? '',
    // Hanya Extra Skill: tampil di wiki tracker untuk semua pemain (keputusan DM).
    wiki_public: (cur?.source === 'extra' && has('wikiPublic') ? bool(v.wikiPublic, 'Tampil di wiki', false) : !!cur?.wiki_public) ? 1 : 0,
  };
}

const setTracker = db.prepare(`UPDATE skill_defs SET level_req = @level_req, learnable = @learnable, learn_classes = @learn_classes,
  learn_cost = @learn_cost, tags = @tags, wiki_public = @wiki_public WHERE id = @id`);
const setManual = db.prepare(`UPDATE skill_defs SET cls = @cls, slot = @slot, name = @name, mp = @mp, hp = @hp, descr = @descr,
  descr_md = CASE WHEN descr = @descr THEN descr_md ELSE '' END WHERE id = @id`); // deskripsi diubah di form (teks polos) → format lama tidak dipakai lagi
const manualByKey = db.prepare("SELECT * FROM skill_defs WHERE world_id = ? AND source = 'manual' AND cls = ? COLLATE NOCASE AND name = ? COLLATE NOCASE");
const maxOrd = db.prepare("SELECT IFNULL(MAX(ord), 0) AS n FROM skill_defs WHERE world_id = ? AND source = 'manual'");
const delSkill = db.prepare('DELETE FROM skill_defs WHERE id = ?');

/** Skill milik dunia ini (boleh diubah dari campaign di dunia ini), atau error. */
function rowIn(worldId, id) {
  const r = q.skill.get(Number(id));
  if (!skills.skillInWorld(r, worldId)) throw new DefError('Skill tidak ditemukan.');
  return r;
}

/**
 * Simpan satu skill. id kosong = skill buatan DM baru.
 * Skill Class Lists / Extra Skill: hanya kolom milik tracker; kolom isi yang dikirim diabaikan.
 * @returns {{ id, created, name }}
 */
function save(worldId, values, id) {
  const v = pickCols(values || {}, COLS);
  const cur = id != null && id !== '' ? rowIn(worldId, id) : null;
  const own = worldId ?? skills.ruleWorld(worldId);
  return db.transaction(() => {
    const tracker = trackerCols(worldId, v, cur);
    if (cur && cur.source !== 'manual') {
      setTracker.run({ ...tracker, id: cur.id });
      skills.clearCache();
      return { id: cur.id, created: false, name: cur.name };
    }
    const has = (k) => k in v;
    const content = {
      cls: has('cls') ? classNameIn(worldId, v.cls, 'Class') : cur?.cls ?? '',
      slot: has('slot') ? slotIn(v.slot) : cur?.slot ?? 'Cantrip 1',
      name: has('name') || !cur ? txt(v.name, 60, 'Nama skill', true) : cur.name,
      mp: has('mp') ? int(v.mp, 0, 999, 'Biaya MP', 0) : cur?.mp ?? 0,
      hp: has('hp') ? int(v.hp, 0, 999, 'Biaya HP', 0) : cur?.hp ?? 0,
      descr: has('desc') ? txt(v.desc, 2000, 'Deskripsi') : cur?.descr ?? '',
    };
    const dup = manualByKey.get(own, content.cls, content.name);
    if (dup && dup.id !== cur?.id) throw new DefError(`Skill buatan DM "${content.cls ? `${content.cls}/` : ''}${content.name}" sudah ada.`);
    const boosts = has('boosts') ? parseBoosts(v.boosts) : null;
    const feats = has('feats') ? parseFeats(v.feats) : null;
    let sid = cur?.id;
    if (cur) setManual.run({ ...content, id: cur.id });
    else sid = q.skillInsert.run({ world_id: own, source: 'manual', ...content, level: null, ord: maxOrd.get(own).n + 1, descr_md: '' }).lastInsertRowid;
    setTracker.run({ ...tracker, id: sid });
    if (boosts) { q.boostClear.run(sid); boosts.forEach((b, i) => q.boostInsert.run(sid, i, b.mp, b.repeatable, b.effect, b.effect_md || '', b.tier ?? null)); }
    if (feats) { q.featClear.run(sid); feats.forEach((f, i) => q.featInsert.run(sid, i, f.level, f.effect, f.effect_md || '')); }
    skills.clearCache();
    return { id: Number(sid), created: !cur, name: content.name };
  })();
}

function slotIn(v) {
  const s = String(v ?? '').trim();
  const hit = SLOTS.find((x) => lc(x) === lc(s) || lc(x.replace('Spell ', '')) === lc(s));
  if (!hit) throw new DefError(`Slot harus salah satu: ${SLOTS.join(', ')}.`);
  return hit;
}

/** Hapus skill: hanya skill buatan DM, atau skill yang sudah hilang dari sumbernya. */
function remove(worldId, id) {
  const r = rowIn(worldId, id);
  if (r.source !== 'manual' && !r.missing) {
    throw new DefError(`Skill dari ${SOURCE_LABEL[r.source]} tidak bisa dihapus di sini; hapus di ${r.source === 'extra' ? 'note Class Lists (Unlockable Skill) / tab ExtraSkill Sheet' : 'note Class Lists (HackMD)'}.`);
  }
  delSkill.run(r.id); // boost & feat ikut terhapus (ON DELETE CASCADE)
  skills.clearCache();
  return r.name;
}

/** Penghubung yang ikut dipindah saat "Sambungkan" (skill karakter dll., ditambah tahap 3c). */
const relinkHooks = [];

/**
 * Skill yang HILANG dari sumber → sambungkan ke skill lain (mis. ganti nama di HackMD):
 * kolom milik tracker & pemilikan karakter pindah ke skill tujuan, lalu skill lama dihapus.
 */
function link(worldId, fromId, toId) {
  const from = rowIn(worldId, fromId);
  const to = rowIn(worldId, toId);
  if (!from.missing) throw new DefError('Hanya skill yang hilang dari sumbernya yang bisa disambungkan.');
  if (to.missing || to.id === from.id) throw new DefError('Pilih skill tujuan yang masih ada.');
  if (to.source !== from.source) throw new DefError('Skill tujuan harus dari sumber yang sama.');
  db.transaction(() => {
    setTracker.run({ id: to.id, level_req: from.level_req, learnable: from.learnable, learn_classes: from.learn_classes, learn_cost: from.learn_cost, tags: from.tags, wiki_public: from.wiki_public });
    for (const fn of relinkHooks) fn(from.id, to.id);
    delSkill.run(from.id);
  })();
  skills.clearCache();
  return { from: `${from.cls ? `${from.cls}/` : ''}${from.name}`, to: `${to.cls ? `${to.cls}/` : ''}${to.name}` };
}

/** Salin skill (sumber apa pun) jadi skill buatan DM yang bisa diedit bebas. */
function copy(worldId, id) {
  const r = rowIn(worldId, id);
  const own = worldId ?? skills.ruleWorld(worldId);
  // Salinan selalu "umum" (tanpa class) supaya tidak langsung muncul dobel di kartu class itu; class asal → Class pelajar.
  let name = r.source === 'manual' ? `${r.name} (salinan)` : r.name;
  for (let n = 2; manualByKey.get(own, '', name); n++) name = `${r.name} (salinan ${n})`;
  if (name.length > 60) throw new DefError('Nama salinan terlalu panjang; ganti nama skill aslinya dulu.');
  const boosts = q.boostsOf.all(r.id);
  const feats = q.featsOf.all(r.id);
  return db.transaction(() => {
    const sid = q.skillInsert.run({
      world_id: own, source: 'manual', cls: '', slot: r.source === 'extra' ? 'Lainnya' : r.slot, name, mp: r.mp, hp: r.hp, descr: r.descr,
      level: null, ord: maxOrd.get(own).n + 1, descr_md: r.descr_md || '',
    }).lastInsertRowid;
    setTracker.run({ id: sid, level_req: r.level_req ?? r.level, learnable: 0, learn_classes: r.cls || r.learn_classes, learn_cost: r.learn_cost, tags: r.tags, wiki_public: 0 });
    boosts.forEach((b, i) => q.boostInsert.run(sid, i, b.mp, b.repeatable, b.effect, b.effect_md || '', b.tier ?? null));
    feats.forEach((f, i) => q.featInsert.run(sid, i, f.level, f.effect, f.effect_md || ''));
    skills.clearCache();
    return { id: Number(sid), name };
  })();
}

/**
 * Impor CSV. Baris dicocokkan dengan Class + Nama: skill buatan DM → diperbarui; skill Class Lists/Extra Skill →
 * hanya kolom milik tracker; tidak ada → skill buatan DM baru. Sel kosong = tidak diubah (untuk yang sudah ada).
 */
function importRows(worldId, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new DefError('Tidak ada baris untuk diimpor.');
  if (rows.length > 2000) throw new DefError('Terlalu banyak baris (maks. 2000 sekali impor).');
  const res = { added: 0, updated: 0, errors: [] };
  const seen = new Set();
  db.transaction(() => {
    rows.forEach((values, i) => {
      try {
        const v = pickCols(values, COLS);
        const name = String(v.name ?? '').trim();
        if (!name) throw new DefError('Nama kosong.');
        const cls = classNameIn(worldId, v.cls, 'Class');
        const key = `${lc(cls)}/${lc(name)}`;
        if (seen.has(key)) throw new DefError(`"${name}" dobel di file.`);
        seen.add(key);
        const all = skills.rowsFor(worldId).filter((r) => !r.missing && lc(r.cls) === lc(cls) && lc(r.name) === lc(name));
        const cur = all.find((r) => r.source === 'manual') || all[0];
        const vals = cur ? Object.fromEntries(Object.entries(values).filter(([, x]) => String(x ?? '').trim() !== '')) : values;
        const r = save(worldId, vals, cur ? cur.id : null);
        if (r.created) res.added += 1; else res.updated += 1;
      } catch (err) {
        if (!(err instanceof DefError)) throw err;
        res.errors.push(`baris ${i + 2}: ${err.message}`);
      }
    });
  })();
  return res;
}

module.exports = { list, save, remove, link, copy, importRows, relinkHooks, parseBoosts, parseFeats, SLOTS, SKILL_HEADERS };
