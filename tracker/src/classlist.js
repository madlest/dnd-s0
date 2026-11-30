// classlist.js — baca note "Class Lists" (markdown) jadi data aturan: class, skill, boost, feat.
//
// Kontributor cukup menulis angka biasa di note; tracker membacanya dari sini (tanpa penanda {{...}}).
// Format yang dikenali (sesuai Class Lists di HackMD):
//
//   # Melee | # Ranged | # Extra          → grup class
//   ## Warrior // Petarung                  → nama class (sebelum "//")
//   ### Stats  + tabel | HP | 50/50 | ...   → HP Max, MP Max, AC, INIT, ATK, DEF, Gerakan, Jangkauan
//   ### Skills
//   #### Stance (Passive)
//   #### Cantrip 1: Battlecry (10 MP)
//   #### Spell Tier 1: Executioner's Leap (20 MP + 15 HP)
//   paragraf deskripsi
//   :::spoiler Boost (pilih satu)
//   * (+10 MP) efek              → Boost biasa
//   * (Per 10 MP) efek           → Boost yang bisa diulang
//   :::
//   :::spoiler Feat (buka di Level 3)
//   efek feat                     ("To be cooked" dilewati)
//   :::
//   ### Extra Skill               → DILEWATI SELURUHNYA (spoiler, hanya di Sheet)
//
// Baris yang tidak sesuai format menghasilkan peringatan (untuk DM), bukan error.

/** Teks markdown → teks biasa (untuk deskripsi singkat). */
function plain(s) {
  return String(s)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/==/g, '') // tanda sorotan (bisa membungkus tebal/miring, jadi dibuang saja)
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(\*|_)(.+?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const SIGNED = /^([+-]?\d+)/;

/** Baca satu baris tabel Stats ke objek class. Mengembalikan false kalau nilainya tidak terbaca. */
function readStat(cls, key, raw) {
  const v = raw.trim();
  const num = (re) => { const m = re.exec(v); return m ? Number(m[1]) : null; };
  switch (key.toLowerCase()) {
    case 'hp': cls.hpMax = num(/(\d+)\s*$/) ?? num(/(\d+)/); return cls.hpMax != null;
    case 'mp': cls.mpMax = num(/(\d+)\s*$/) ?? num(/(\d+)/); return cls.mpMax != null;
    case 'ac': cls.ac = num(SIGNED); return cls.ac != null;
    case 'init': cls.init = num(SIGNED); return cls.init != null;
    case 'def': cls.def = num(SIGNED); return cls.def != null;
    case 'atk': {
      cls.atkMelee = num(/([+-]?\d+)\s*\(\s*\*?melee/i);
      cls.atkRanged = num(/([+-]?\d+)\s*\(\s*\*?ranged/i);
      return cls.atkMelee != null || cls.atkRanged != null;
    }
    case 'gerakan': cls.moveFeet = num(/(\d+)\s*feet/i); return cls.moveFeet != null;
    case 'jangkauan': cls.reach = plain(v); return !!cls.reach;
    default: return true; // kolom lain dibiarkan
  }
}

/** "20 MP + 15 HP" / "Passive" → { slotPassive, mp, hp } atau null. */
function readCost(s) {
  const t = s.trim();
  if (/^passive$/i.test(t)) return { passive: true, mp: 0, hp: 0 };
  const mp = /(\d+)\s*MP/i.exec(t);
  const hp = /(\d+)\s*HP/i.exec(t);
  if (!mp && !hp) return null;
  if (t.replace(/\d+\s*(MP|HP)/gi, '').replace(/[+\s]/g, '') !== '') return null;
  return { passive: false, mp: mp ? Number(mp[1]) : 0, hp: hp ? Number(hp[1]) : 0 };
}

/**
 * @param {string} markdown isi note Class Lists
 * @returns {{ classes, skills, boosts, feats, warnings: string[] }}
 *   bentuk sama dengan data mentah rules.setRules (classes/skills/boosts/feats)
 */
function parseClassList(markdown) {
  // Komentar HTML <!-- … --> = teks yang sengaja disembunyikan penulis → dibuang (baris kosong tetap, supaya nomor baris peringatan benar).
  const lines = String(markdown).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, '')).split(/\r?\n/);
  const classes = [];
  const skills = [];
  const boosts = [];
  const feats = [];
  const warnings = [];
  const warn = (n, msg) => warnings.push(`baris ${n + 1}: ${msg}`);

  let group = null; // dari "# Melee/Ranged/Extra"
  let cls = null; // class yang sedang dibaca
  let section = null; // 'stats' | 'skills' | 'extra' | 'other'
  let skill = null; // skill yang sedang dibaca
  let spoiler = null; // { kind: 'boost'|'feat'|'other', level, lines: [] }
  let inStyle = false;
  let inFence = false;

  // Markdown asli (untuk halaman wiki; tanda ==…==, tebal, daftar tetap). Baris kosong di awal/akhir dibuang.
  const mdOf = (arr) => arr.join('\n').replace(/^\s*\n+/, '').replace(/\s+$/, '');
  const finishSkill = () => {
    if (skill) skill.desc = plain(skill.descLines.join(' ')).slice(0, 600);
    if (skill && !skill.passiveSkip) skill.descMd = mdOf(skill.mdLines).slice(0, 4000);
    if (skill) { delete skill.descLines; delete skill.mdLines; }
    skill = null;
  };
  const finishClass = () => {
    finishSkill();
    if (!cls) return;
    cls.introMd = mdOf(cls.introLines).slice(0, 4000);
    cls.moreMd = mdOf(cls.moreLines).slice(0, 8000);
    delete cls.introLines;
    delete cls.moreLines;
    finishClassOld();
  };
  const finishClassOld = () => {
    if (cls.hpMax == null || cls.mpMax == null) warn(cls.line, `${cls.name}: tabel Stats tidak lengkap (HP/MP), class dilewati`);
    else { delete cls.line; classes.push(cls); }
    cls = null;
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    if (/^\s*<style[\s>]/i.test(line)) inStyle = true;
    if (inStyle) { if (/<\/style>/i.test(line)) inStyle = false; continue; }

    // Spoiler (:::spoiler ... :::)
    const sp = /^:::\s*spoiler\s*(.*)$/i.exec(line.trim());
    if (sp) {
      const title = sp[1];
      const lvl = /level\s*(\d+)/i.exec(title);
      spoiler = { kind: /^boost/i.test(title) ? 'boost' : /^feat/i.test(title) ? 'feat' : 'other', level: lvl ? Number(lvl[1]) : null, lines: [], start: n, raw: [] };
      if (cls && section === 'other') cls.moreLines.push(line.trimEnd());
      else if (cls && section === null) cls.introLines.push(line.trimEnd());
      else if (section === 'skills' && skill && !skill.passiveSkip && spoiler.kind === 'other') skill.mdLines.push(line.trimEnd());
      continue;
    }
    if (line.trim() === ':::' && spoiler) {
      if (section === 'skills' && skill && !skill.passiveSkip) {
        if (spoiler.kind === 'boost') {
          for (const { text, at } of spoiler.lines) {
            const b = /^[*-]\s*\(\s*(\+|per)\s*(\d+)\s*MP\s*\)\s*(.+)$/i.exec(text);
            if (!b) { if (text) warn(at, `${skill.cls}/${skill.name}: Boost tidak terbaca "${text.slice(0, 60)}"`); continue; }
            boosts.push({ skill: `${skill.cls}/${skill.name}`, mp: Number(b[2]), repeatable: /per/i.test(b[1]), effect: plain(b[3]), effectMd: b[3].trim().slice(0, 1000) });
          }
        } else if (spoiler.kind === 'feat') {
          const text = plain(spoiler.lines.map((l) => l.text).join(' '));
          if (text && !/^to be cooked$/i.test(text)) feats.push({ skill: `${skill.cls}/${skill.name}`, level: spoiler.level, effect: text, effectMd: mdOf(spoiler.raw).slice(0, 2000) });
        } else skill.mdLines.push(':::'); // spoiler lain di deskripsi skill tetap jadi lipatan
      } else if (cls && section === 'other') cls.moreLines.push(':::');
      else if (cls && section === null) cls.introLines.push(':::');
      spoiler = null;
      continue;
    }
    if (spoiler) {
      spoiler.lines.push({ text: line.trim(), at: n });
      spoiler.raw.push(line.trimEnd());
      if (cls && section === 'other') cls.moreLines.push(line.trimEnd());
      else if (cls && section === null) cls.introLines.push(line.trimEnd());
      else if (section === 'skills' && skill && !skill.passiveSkip && spoiler.kind === 'other') skill.mdLines.push(line.trimEnd());
      continue;
    }

    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const level = h[1].length;
      const title = h[2];
      if (level === 1) {
        finishClass();
        const g = /^(melee|ranged|extra)$/i.exec(title.trim());
        group = g ? g[1][0].toUpperCase() + g[1].slice(1).toLowerCase() : null;
        section = null;
      } else if (level === 2) {
        finishClass();
        section = null;
        if (group) {
          const name = title.split('//')[0].trim();
          const alias = title.split('//').slice(1).join('//').trim();
          if (classes.some((c) => c.name === name)) warn(n, `class "${name}" dobel, dilewati`);
          else {
            cls = { name, alias, group, hpMax: null, mpMax: null, ac: null, init: null, atkMelee: null, atkRanged: null, def: null, moveFeet: null, reach: '', line: n,
              introLines: [], moreLines: [] };
          }
        }
      } else if (level === 3 && cls) {
        finishSkill();
        const t = title.trim().toLowerCase();
        section = t === 'stats' ? 'stats' : t === 'skills' ? 'skills' : t.startsWith('extra skill') ? 'extra' : 'other';
        if (section === 'other') cls.moreLines.push('', line.trimEnd()); // mis. ### Senjata, ### Item (judulnya ikut)
      } else if (level === 4 && cls && section === 'skills') {
        finishSkill();
        const m = /^(?:(cantrip\s*\d+|spell\s*tier\s*\d+)\s*:\s*)?(.+?)\s*\(([^()]*)\)\s*$/i.exec(title);
        const cost = m && readCost(m[3]);
        if (!m || !cost) { warn(n, `${cls.name}: judul skill tidak terbaca "${title}"`); skill = { passiveSkip: true, descLines: [] }; continue; }
        const slot = cost.passive ? 'Passive' : m[1].replace(/\s+/g, ' ').replace(/^cantrip/i, 'Cantrip').replace(/^spell tier/i, 'Spell Tier');
        if (!cost.passive && !m[1]) { warn(n, `${cls.name}: skill "${m[2]}" tanpa slot (Cantrip/Spell Tier)`); }
        const name = m[2].trim();
        if (skills.some((s) => s.cls === cls.name && s.name === name)) { warn(n, `${cls.name}/${name} dobel, dilewati`); skill = { passiveSkip: true, descLines: [] }; continue; }
        skill = { cls: cls.name, slot, name, mp: cost.mp, hp: cost.hp, descLines: [], mdLines: [] };
        skills.push(skill);
      } else if (level <= 4) {
        finishSkill();
      } else if (cls && section === 'other') cls.moreLines.push(line.trimEnd());
      else if (section === 'skills' && skill && !skill.passiveSkip) skill.mdLines.push(line.trimEnd());
      continue;
    }

    if (!cls) continue;
    if (section === 'extra') continue; // DM-ONLY: Extra Skill tidak pernah dibaca dari wiki
    if (section === null) { if (!/^-{3,}$/.test(line.trim())) cls.introLines.push(line.trimEnd()); continue; }
    if (section === 'other') { if (!/^-{3,}$/.test(line.trim())) cls.moreLines.push(line.trimEnd()); continue; }
    if (section === 'stats' && /^\s*\|/.test(line)) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.length < 2 || /^-+$/.test(cells[0]) || /^stats$/i.test(cells[0])) continue;
      if (!readStat(cls, cells[0], cells[1])) warn(n, `${cls.name}: nilai ${cells[0]} tidak terbaca "${cells[1]}"`);
      continue;
    }
    if (section === 'skills' && skill && !skill.passiveSkip && !/^-{3,}$/.test(line.trim())) {
      if (line.trim()) skill.descLines.push(line.trim());
      skill.mdLines.push(line.trimEnd());
    }
  }
  finishClass();
  for (const s of skills) delete s.passiveSkip;
  return { classes, skills: skills.filter((s) => s.cls), boosts, feats, warnings };
}

module.exports = { parseClassList, plain };
