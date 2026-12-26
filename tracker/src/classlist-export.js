// classlist-export.js — Ekspor Class Lists ke markdown untuk disalin-tempel ke note HackMD (tanpa token API).
//
// Dua bentuk (keputusan pemilik repo 2026-11-29: keduanya):
//   - noteWithoutExtra(teks)  : note Class Lists terakhir yang terbaca, persis, hanya bagian "Extra Skill" yang dibuang
//                               (format, alias, Senjata/Item, <style> tetap utuh).
//   - fromDatabase(worldId)   : markdown baru dari tabel class/skill/boost/feat dunia ini (format yang dibaca classlist.js).
//                               Deskripsi = teks polos (database tidak menyimpan format). Skill buatan DM & Extra Skill TIDAK ikut
//                               (skill buatan DM yang ditempel ke note akan terbaca dua kali: sebagai skill Class Lists dan buatan DM).
// Unlockable Skill (dulu Extra Skill) tidak ikut: sumbernya sendiri (unlockable.js), supaya tidak dobel.
const skills = require('./skills');

const { isSpoilerHead } = require('./spoiler-head');

/** Buang setiap bagian berjudul "Extra Skill" (sampai heading setingkat/lebih tinggi). Isi blok kode tidak dianggap heading. */
function noteWithoutExtra(text) {
  let inFence = false;
  let skip = 0;
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      if (skip && h[1].length <= skip) skip = 0;
      if (!skip && isSpoilerHead(h[2])) skip = h[1].length;
    }
    if (!skip) out.push(line);
  }
  return `${out.join('\n').replace(/\n{4,}/g, '\n\n\n').trimEnd()}\n`;
}

const GROUPS = ['Melee', 'Ranged', 'Extra'];
const signed = (n) => (n >= 0 ? `+${n}` : String(n));
const cell = (v) => String(v).replace(/\|/g, '\\|');
const costText = (s) => (s.slot === 'Passive' ? 'Passive' : [s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`].filter(Boolean).join(' + ') || '0 MP');

/** Class/skill/boost/feat dunia ini (sumber Class Lists, tanpa yang hilang) → markdown format note Class Lists. */
function fromDatabase(worldId) {
  const w = skills.ruleWorld(worldId);
  if (w == null) return '';
  const classes = skills.q.classes.all(w).filter((c) => !c.missing);
  const rows = skills.rowsFor(worldId).filter((s) => s.source === 'classlist' && !s.missing);
  const bySkill = new Map();
  for (const s of rows) {
    const k = skills.lc(s.cls);
    if (!bySkill.has(k)) bySkill.set(k, []);
    bySkill.get(k).push(s);
  }
  const groups = [...GROUPS, ...new Set(classes.map((c) => c.grp).filter((g) => g && !GROUPS.includes(g)))];

  const charge = skills.usesCharge(w); // format Spell Charge: tanpa MP, Uptier per tier
  const title = (s) => (!charge || s.slot === 'Passive' ? ` (${costText(s)})` : skills.tierOf(s.slot) ? '' : ' (Gratis)');
  const out = ['---', 'tags: dnd-s0, rules', '---', '', '# Class Lists', '',
    '> Dibuat dari database tracker (tanpa Unlockable Skill & skill buatan DM). Deskripsi berupa teks polos.', ''];
  for (const g of groups) {
    const list = classes.filter((c) => (c.grp || 'Extra') === g);
    if (!list.length) continue;
    out.push(`# ${g}`, '');
    for (const c of list) {
      out.push(`## ${c.name}`, '', '### Stats', '| Stats | Nilai |', '| - | - |', `| HP | ${c.hp_max}/${c.hp_max} |`);
      if (!charge) out.push(`| MP | ${c.mp_max}/${c.mp_max} |`);
      if (c.ac != null) out.push(`| AC | ${c.ac} |`);
      if (c.init != null) out.push(`| INIT | ${signed(c.init)} |`);
      const atk = [c.atk_melee != null && `${signed(c.atk_melee)} (*Melee*)`, c.atk_ranged != null && `${signed(c.atk_ranged)} (*Ranged*)`].filter(Boolean);
      if (atk.length) out.push(`| ATK | ${atk.join(' / ')} |`);
      if (c.def != null) out.push(`| DEF | ${signed(c.def)} |`);
      if (c.move_feet != null) out.push(`| Gerakan | ${c.move_feet} Feet |`);
      if (c.reach) out.push(`| Jangkauan | ${cell(c.reach)} |`);
      out.push('');
      const sk = bySkill.get(skills.lc(c.name)) || [];
      if (!sk.length) continue;
      out.push('### Skills', '');
      sk.forEach((s, i) => {
        if (i) out.push('---', '');
        const slot = s.slot && s.slot !== 'Passive' ? `${s.slot}: ` : '';
        out.push(`#### ${slot}${s.name}${title(s)}`);
        if (s.descr) out.push(s.descr);
        out.push('');
        const boosts = skills.q.boostsOf.all(s.id);
        if (boosts.length) {
          out.push(`:::spoiler ${charge ? 'Uptier' : 'Boost'} (pilih satu)`, ...boosts.map((b) => (charge ? `* (Tier ${skills.upTierOf(b, skills.tierOf(s.slot))}) ${b.effect}` : `* (${b.repeatable ? 'Per' : '+'}${b.repeatable ? ' ' : ''}${b.mp} MP) ${b.effect}`)), ':::', '');
        }
        for (const f of skills.q.featsOf.all(s.id)) {
          out.push(`:::spoiler Feat${f.level != null ? ` (buka di Level ${f.level})` : ''}`, f.effect, ':::', '');
        }
      });
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}

module.exports = { noteWithoutExtra, fromDatabase };
