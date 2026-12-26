// actions.js — aksi yang mengubah data karakter (Cast, ubah HP/MP).
// Semua aturan game untuk aksi ada di sini, supaya mudah diubah.
const rules = require('./rules');
const defs = require('./defs');
const { db, stmt, newUniqueCode, nextCharId, ensureDefaultEncounter, worldOf } = require('./db');
const skills = require('./skills');
const skillEdit = require('./skill-edit');
const charSkills = require('./char-skills');
const charUpgrades = require('./char-upgrades');
const sheet = require('./char-sheet');
const bestiary = require('./bestiary');
const wikiDb = require('./wiki-db');
const turnFx = require('./turn-effects');
const invSlots = require('./inv-slots');
const starterKit = require('./starter-kit');

class ActionError extends Error {}

// ===== Campaign: setiap aksi hanya menyentuh data campaign milik kode login =====

/** ID campaign user (DM/Pemain). Admin tidak terikat campaign. */
function cid(user) {
  if (user.campaign_id == null) throw new ActionError('Kode ini tidak terikat campaign.');
  return user.campaign_id;
}

/** Karakter di campaign user, atau error (karakter campaign lain dianggap tidak ada). */
function charIn(user, id) {
  const ch = stmt.getChar.get(String(id ?? ''));
  if (!ch || ch.campaign_id !== cid(user)) throw new ActionError('Karakter tidak ditemukan.');
  return ch;
}

/** Musuh di campaign user, atau error. */
function enemyIn(user, id) {
  const e = stmt.enemyGet.get(Number(id));
  if (!e || e.campaign_id !== cid(user)) throw new ActionError('Musuh tidak ditemukan.');
  return e;
}

/** Dunia campaign user (data master: item, status). */
const wid = (user) => defs.worldOfCampaign(cid(user));

/** Dunia pemilik target status (karakter/musuh), dari campaign target itu sendiri. */
function worldOfTarget(type, key) {
  const t = type === 'char' ? stmt.getChar.get(String(key)) : stmt.enemyGet.get(Number(key));
  return t ? defs.worldOfCampaign(t.campaign_id) : null;
}

/** Peserta encounter di campaign user, atau error. */
function partIn(user, id) {
  const pt = stmt.partGet.get(Number(id));
  const enc = pt && stmt.encGet.get(pt.encounter_id);
  if (!enc || enc.campaign_id !== cid(user)) throw new ActionError('Peserta tidak ditemukan.');
  return pt;
}

/** Boleh tidak user ini mengubah karakter tsb? DM: semua. Pemain: hanya miliknya. */
function canEdit(user, charId) {
  return user.role === 'DM' || user.char_id === charId;
}

/**
 * Hitung biaya cast. SATU-SATUNYA tempat aturan biaya.
 * Spell Charge (skill.tier terisi): 1 Charge dari tier skill; dengan Uptier 1 Charge dari tier Uptier SAJA. Cantrip gratis.
 * TODO(rules): menunggu Vnan — apakah Uptier juga memakai Charge tier asal. MP = Class Lists format lama.
 */
function castCost(skill, boost, times, ch) {
  // Biaya % HP maksimum (Unlockable Skill): tanpa Charge. TODO(rules): dibulatkan ke atas.
  if (skill.hpPct) return { mp: 0, tier: 0, hp: Math.max(skill.hpMin || 0, Math.ceil((ch.hp_max * skill.hpPct) / 100)), keepAlive: true };
  if (skill.tier != null) return { mp: 0, hp: skill.hp || 0, tier: boost ? skills.upTierOf(boost, skill.tier) : skill.tier };
  let mp = skill.mp || 0;
  if (boost) mp += boost.mp * (boost.repeatable ? times : 1);
  return { mp, hp: skill.hp || 0 };
}

/**
 * Kurangi sumber daya karakter. Melempar error kalau tidak cukup.
 * TODO(rules): bila HP habis karena biaya HP, apa yang terjadi? Untuk sekarang ditolak kalau HP kurang.
 */
function payCost(ch, cost) {
  if (cost.tier && ch[`charge${cost.tier}`] < 1) throw new ActionError(`Charge Tier ${cost.tier} habis.`);
  if (ch.mp < cost.mp) throw new ActionError(`MP tidak cukup (butuh ${cost.mp}, sisa ${ch.mp}).`);
  if (ch.hp < cost.hp) throw new ActionError(`HP tidak cukup untuk biaya HP (butuh ${cost.hp}, sisa ${ch.hp}).`);
  if (cost.keepAlive && ch.hp <= cost.hp) throw new ActionError('Tidak bisa dipakai: HP akan menjadi 0.');
  return { hp: ch.hp - cost.hp, mp: ch.mp - cost.mp };
}

/**
 * Cast skill. Maksimal satu Boost per cast.
 * @param {object} p { charId, skillId, boostId?, times? }
 */
function cast(user, p) {
  const ch = charIn(user, p.charId);
  if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');

  // Hanya skill MILIK karakter ini (class-nya + yang diberikan DM / dipelajari) yang tidak terkunci.
  const skill = charSkills.ownedSkill(ch, p.skillId);
  if (!skill) throw new ActionError('Skill tidak valid untuk karakter ini.');
  if (skill.locked) throw new ActionError(skill.lockBy === 'level' ? `Skill ini terbuka di Level ${skill.levelReq}.` : 'Skill ini dikunci DM.');
  // Versi upgrade (Ex) yang sudah diambil: biaya & namanya sendiri; skill dasarnya boleh Pasif.
  const ex = p.boostId === 'ex' ? skill.ex : null;
  if (p.boostId === 'ex' && !(ex && ex.active)) throw new ActionError(ex && ex.taken ? `${ex.name} butuh Level ${ex.level}.` : 'Versi upgrade skill ini belum diambil.');
  if (ex ? ex.passive : skill.slot === 'Passive') throw new ActionError('Skill Passive tidak perlu di-cast.');

  let boost = null;
  let times = 1;
  if (p.boostId && !ex) {
    boost = skills.getBoost(p.boostId);
    if (!boost || boost.skill !== skill.id) throw new ActionError('Boost tidak valid untuk skill ini.');
    if (boost.repeatable && skill.tier == null) {
      times = Number.parseInt(p.times, 10);
      if (!Number.isInteger(times) || times < 1 || times > 20) throw new ActionError('Jumlah Boost tidak valid.');
    }
  }

  const cost = castCost(ex ? { ...skill, hp: 0, tier: ex.tier, hpPct: ex.hpPct, hpMin: ex.hpMin } : skill, boost, times, ch);

  return db.transaction(() => {
    const fresh = stmt.getChar.get(ch.id); // baca ulang di dalam transaksi
    const next = payCost(fresh, cost);
    stmt.setHpMp.run({ id: ch.id, ...next });
    const left = cost.tier ? fresh[`charge${cost.tier}`] - 1 : null;
    if (cost.tier) setCharges(fresh, { [cost.tier]: left });

    let action = `Cast ${ex ? ex.name : skill.name}`;
    if (boost) action += skill.tier != null ? ` + Uptier Tier ${cost.tier} (${boost.effect})` : ` + Boost (${boost.effect})${boost.repeatable ? ` x${times}` : ''}`;
    const change = [cost.tier && `-1 Charge T${cost.tier} (${left + 1} → ${left})`, cost.mp && `-${cost.mp} MP`, cost.hp && `-${cost.hp} HP`].filter(Boolean).join(', ');
    stmt.insertLog.run(cid(user), ch.id, actorName(user), action, change);
    return ch.id;
  })();
}

/** Simpan sisa Charge karakter. next = { tier: sisa }; dibatasi 0..maks. Mengembalikan sisa ketiga tier. */
function setCharges(ch, next) {
  const row = { id: ch.id };
  for (const t of [1, 2, 3]) row[`charge${t}`] = Math.max(0, Math.min(ch[`charge${t}_max`], next[t] ?? ch[`charge${t}`]));
  stmt.setCharges.run(row);
  return row;
}

/** Rest biasa: pilih SATU, HP atau Charge SATU tier (T1, T2, atau T3). Keputusan pemilik repo 2026-12-26; angkanya hanya di sini. */
const REST = { hp: 10, charge: { 1: 2, 2: 1, 3: 1 } };

/**
 * Tambah/kurangi HP karakter. SATU-SATUNYA jalan untuk damage: Temp HP habis dulu, baru HP (keputusan pemilik repo 2026-12-26).
 * Heal hanya mengisi HP (0..maks). Mengembalikan teks perubahan untuk log.
 * TODO(rules): biaya HP saat Cast memotong HP langsung (payCost), tidak lewat sini.
 */
function changeHp(id, delta) {
  const c = stmt.getChar.get(id);
  const eaten = delta < 0 ? Math.min(c.temp_hp, -delta) : 0;
  if (eaten) stmt.setTempHp.run(c.temp_hp - eaten, id);
  const hp = Math.max(0, Math.min(c.hp_max, c.hp + delta + eaten));
  if (hp !== c.hp) stmt.setHpMp.run({ id, hp, mp: c.mp });
  const diff = hp - c.hp;
  const parts = [eaten && `-${eaten} Temp HP (${c.temp_hp} → ${c.temp_hp - eaten})`,
    (diff || !eaten) && `${diff > 0 || (!diff && delta > 0) ? '+' : ''}${diff} HP (${c.hp} → ${hp})`].filter(Boolean);
  return { text: parts.join(', '), changed: !!(eaten || diff) };
}

/** Temp HP: bertumpuk (ditambahkan), tidak pernah di bawah 0. TODO(rules): belum ada batas atas. */
function addTempHp(id, amount) {
  const c = stmt.getChar.get(id);
  const after = Math.max(0, Math.min(9999, c.temp_hp + amount));
  stmt.setTempHp.run(after, id);
  return `${after - c.temp_hp >= 0 ? '+' : ''}${after - c.temp_hp} Temp HP (${c.temp_hp} → ${after})`;
}

/** Saturation: tanpa batas atas (9999 hanya pengaman). */
function addSaturation(id, amount) {
  const c = stmt.getChar.get(id);
  const after = Math.max(0, Math.min(9999, c.saturation + amount));
  stmt.setSaturation.run(after, id);
  return `${after - c.saturation >= 0 ? '+' : ''}${after - c.saturation} Saturation (${c.saturation} → ${after})`;
}

/** Encounter selesai → Temp HP semua karakter pesertanya hilang (keputusan pemilik repo). */
function clearTempHp(user, encId) {
  for (const part of orderOf(encId)) {
    if (part.kind !== 'char') continue;
    const c = stmt.getChar.get(part.ref_id);
    if (!c || !c.temp_hp) continue;
    stmt.setTempHp.run(0, c.id);
    stmt.insertLog.run(c.campaign_id, c.id, actorName(user), 'Encounter selesai', `Temp HP hilang (${c.temp_hp} → 0)`);
  }
}

/**
 * Istirahat (Spell Charge). p = { charId, kind: 'long' } = semua Charge penuh; { charId, kind: 'rest', give: 'hp' } atau { …, give: 'charge', tier: 1|2|3 } = REST.
 * Harga dalam Saturation milik campaign (rest_cost / long_rest_cost; 0 = gratis). TODO(rules): Long Rest belum memulihkan HP.
 */
function rest(user, p) {
  const ch = charIn(user, p.charId);
  if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');
  if (!skills.usesCharge(wid(user))) throw new ActionError('Campaign ini belum memakai Spell Charge.');
  const long = p.kind === 'long';
  if (!long && p.kind !== 'rest') throw new ActionError('Jenis istirahat tidak valid.');
  if (!long && !['hp', 'charge'].includes(p.give)) throw new ActionError('Pilih pulihkan HP atau Spell Charge.');
  if (!long && p.give === 'charge' && ![1, 2, 3].includes(p.tier)) throw new ActionError('Pilih tier Spell Charge: T1, T2, atau T3.');
  return db.transaction(() => {
    const c = stmt.getChar.get(ch.id);
    const parts = [];
    const camp = stmt.campGet.get(cid(user));
    const price = long ? camp.long_rest_cost : camp.rest_cost;
    if (c.saturation < price) throw new ActionError(`Saturation kurang: ${long ? 'Long Rest' : 'Rest'} butuh ${price}, sekarang ${c.saturation}.`);
    if (!long && p.give === 'hp') {
      const hp = Math.min(c.hp_max, c.hp + REST.hp);
      if (hp <= c.hp) throw new ActionError('HP sudah penuh.');
      stmt.setHpMp.run({ id: c.id, hp, mp: c.mp });
      parts.push(`+${hp - c.hp} HP (${c.hp} → ${hp})`);
    } else {
      const tiers = long ? [1, 2, 3] : [p.tier];
      const after = setCharges(c, Object.fromEntries(tiers.map((t) => [t, long ? c[`charge${t}_max`] : c[`charge${t}`] + REST.charge[t]])));
      parts.push(...tiers.filter((t) => after[`charge${t}`] !== c[`charge${t}`]).map((t) => `Charge T${t} ${c[`charge${t}`]} → ${after[`charge${t}`]}`));
      if ((!long || price) && !parts.length) throw new ActionError(long ? 'Spell Charge sudah penuh.' : `Charge T${p.tier} sudah penuh.`);
    }
    if (price) parts.push(addSaturation(c.id, -price));
    stmt.insertLog.run(cid(user), ch.id, actorName(user), long ? 'Long Rest' : 'Rest', parts.join(', ') || 'Charge sudah penuh');
    return ch.id;
  })();
}

/**
 * Ubah HP/MP: mode 'delta' (tambah/kurang) atau 'set' (nilai pasti).
 * Dibatasi 0..max (TODO(rules): overheal). HP dikurangi (delta) = damage → Temp HP dulu; "Set" mengubah HP langsung.
 * Juga: temp (Temp HP; pemain & DM), saturation & invExtra (slot tambahan; DM saja), charge1..3.
 */
function adjust(user, p) {
  const ch = charIn(user, p.charId);
  if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');
  if (Object.hasOwn(FREE_STATS, p.stat)) return adjustFree(user, ch, p);
  const tier = /^charge([1-3])$/.exec(p.stat)?.[1];
  if (p.stat !== 'hp' && p.stat !== 'mp' && !tier) throw new ActionError('Stat tidak valid.');
  const value = Number.parseInt(p.value, 10);
  if (!Number.isInteger(value) || Math.abs(value) > 9999) throw new ActionError('Angka tidak valid.');

  return db.transaction(() => {
    if (p.stat === 'hp' && p.mode !== 'set' && value < 0) {
      const hit = changeHp(ch.id, value);
      if (hit.changed) stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Ubah HP', hit.text);
      return ch.id;
    }
    const fresh = stmt.getChar.get(ch.id);
    const max = fresh[`${p.stat}_max`];
    const before = fresh[p.stat];
    let after = p.mode === 'set' ? value : before + value;
    after = Math.max(0, Math.min(max, after));
    if (after === before) return ch.id;

    if (tier) setCharges(fresh, { [tier]: after });
    else stmt.setHpMp.run({ id: ch.id, hp: fresh.hp, mp: fresh.mp, [p.stat]: after });
    const diff = after - before;
    const label = tier ? `Charge T${tier}` : p.stat.toUpperCase();
    stmt.insertLog.run(cid(user), ch.id, actorName(user), `Ubah ${label}`, `${diff > 0 ? '+' : ''}${diff} ${label} (${before} → ${after})`);
    return ch.id;
  })();
}

// Angka tanpa nilai maksimum di karakter. dm = hanya DM yang boleh mengubah langsung.
const FREE_STATS = {
  temp: { col: 'temp_hp', label: 'Temp HP', set: stmt.setTempHp, max: 9999 },
  saturation: { col: 'saturation', label: 'Saturation', set: stmt.setSaturation, max: 9999, dm: true },
  invExtra: { col: 'inv_extra', label: 'Slot tambahan', set: stmt.setInvExtra, max: 200, dm: true },
};
function adjustFree(user, ch, p) {
  const f = FREE_STATS[p.stat];
  if (f.dm) requireDM(user);
  const value = parseIntIn(p.value, -9999, 9999, 'Angka');
  return db.transaction(() => {
    const before = stmt.getChar.get(ch.id)[f.col];
    const after = Math.max(0, Math.min(f.max, p.mode === 'set' ? value : before + value));
    if (after === before) return ch.id;
    f.set.run(after, ch.id);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), `Ubah ${f.label}`, `${after > before ? '+' : ''}${after - before} ${f.label} (${before} → ${after})`);
    return ch.id;
  })();
}

/** Tolak kalau perubahan inventori membutuhkan slot lebih banyak dari kapasitas (inv-slots.js). */
function requireSlots(ch, changes) {
  const over = invSlots.overflow(stmt.getChar.get(ch.id), changes);
  if (over) throw new ActionError(`Inventory ${charLabel(ch)} penuh: butuh ${over.used} slot, kapasitas ${over.cap}.`);
}

/** Nama pelaku di log: "DM" atau nama karakter pemain (cadangan: "Pemain K1"). */
function actorName(user) {
  if (user.role === 'DM' || user.role === 'Admin') return user.role;
  const c = stmt.getChar.get(user.char_id);
  return (c && c.char_name) || `Pemain ${user.char_id}`;
}

function requireDM(user) {
  if (user.role !== 'DM') throw new ActionError('Hanya DM yang boleh melakukan ini.');
}

function parseIntIn(v, min, max, what) {
  const n = Number.parseInt(v, 10);
  if (!Number.isInteger(n) || n < min || n > max) throw new ActionError(`${what} tidak valid.`);
  return n;
}

function cleanText(v, maxLen, what) {
  const s = String(v ?? '').trim();
  if (!s || s.length > maxLen) throw new ActionError(`${what} tidak valid.`);
  return s;
}

// Penanda: perubahan hanya perlu dikirim ke DM (mis. data musuh).
const DM_ONLY = Symbol('dm-only');
// Penanda: kirim ulang ke semua orang (mis. urutan giliran berubah).
const ALL = Symbol('all');

// ===== Inventory =====

/**
 * Pakai 1 item. Pemain (miliknya) atau DM. "Efek Pakai" item langsung diterapkan ke pemakai:
 * ±HP / ±MP (dibatasi 0..maks), pasang/lepas status. Item "Habis Dipakai" = Tidak (mis. alat) tidak berkurang.
 * Kalau satu efek gagal (mis. status khusus class lain), pemakaian dibatalkan seluruhnya.
 * TODO(rules): overheal belum ada aturannya.
 */
function useItem(user, p) {
  const ch = charIn(user, p.charId);
  if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');
  const name = cleanText(p.item, 60, 'Item');
  const def = defs.getItem(wid(user), name);
  if (def && def.notUsable) throw new ActionError(`${name} tidak bisa dipakai.`);
  const consume = !def || def.consumable;

  return db.transaction(() => {
    const row = stmt.invGet.get(ch.id, name);
    if (!row || row.qty < 1) throw new ActionError(`${name} habis.`);
    if (consume && row.qty === 1) stmt.invDelete.run(ch.id, name);
    else if (consume) stmt.invSet.run(ch.id, name, row.qty - 1);

    const parts = [consume ? `${name} -1` : `${name} (tidak habis)`];
    for (const e of (def && def.effects) || []) {
      if (e.type === 'temp') parts.push(addTempHp(ch.id, e.amount));
      else if (e.type === 'sat') parts.push(addSaturation(ch.id, e.amount));
      else if (e.type === 'hp') parts.push(changeHp(ch.id, e.amount).text);
      else if (e.type === 'mp') {
        const fresh = stmt.getChar.get(ch.id);
        const before = fresh[e.type];
        const after = Math.max(0, Math.min(fresh[`${e.type}_max`], before + e.amount));
        stmt.setHpMp.run({ id: ch.id, hp: fresh.hp, mp: fresh.mp, [e.type]: after });
        const label = e.type.toUpperCase();
        parts.push(`${after - before >= 0 ? '+' : ''}${after - before} ${label} (${before} → ${after})`);
      } else if (e.type === 'charge') {
        const fresh = stmt.getChar.get(ch.id);
        const k = `charge${e.tier}`;
        const after = setCharges(fresh, { [e.tier]: fresh[k] + e.amount })[k];
        parts.push(`${after - fresh[k] >= 0 ? '+' : ''}${after - fresh[k]} Charge T${e.tier} (${fresh[k]} → ${after})`);
      } else if (e.type === 'money') {
        const fresh = stmt.getChar.get(ch.id);
        sheet.q.setWallet.run(fresh.wallet + e.amount, ch.id);
        parts.push(`${e.amount > 0 ? '+' : ''}${e.amount} ${moneyShort(user)} (${fresh.wallet} → ${fresh.wallet + e.amount})`);
      } else if (e.type === 'status+') {
        statusAdd(user, { target: 'char', id: ch.id, status: e.status, turns: e.turns });
        parts.push(`+${e.status}${e.turns ? ` ${e.turns}t` : ''}`);
      } else if (e.type === 'status-') {
        const st = stmt.statusFor.all('char', ch.id).filter((x) => x.status === e.status); // DoT yang sama bisa lebih dari satu
        if (st.length) { st.slice(1).forEach((x) => stmt.statusDelete.run(x.id)); stmt.statusDelete.run(st[0].id); parts.push(`−${e.status}${st.length > 1 ? ` ×${st.length}` : ''}`); }
      }
    }
    stmt.insertLog.run(cid(user), ch.id, actorName(user), `Pakai ${name}`, parts.join(', '));
    return ch.id;
  })();
}

/** DM: atur jumlah item (0 = hapus). Nama bebas, boleh item khusus di luar daftar. */
function setItemQty(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const name = cleanText(p.item, 60, 'Nama item');
  const qty = parseIntIn(p.qty, 0, 9999, 'Jumlah');

  return db.transaction(() => {
    const before = (stmt.invGet.get(ch.id, name) || { qty: 0 }).qty;
    if (before === qty) return ch.id;
    if (qty > before) requireSlots(ch, { [name]: qty });
    if (qty === 0) stmt.invDelete.run(ch.id, name);
    else stmt.invSet.run(ch.id, name, qty);
    const diff = qty - before;
    stmt.insertLog.run(cid(user), ch.id, 'DM', `Inventory ${name}`, `${diff > 0 ? '+' : ''}${diff} (${before} → ${qty})`);
    return ch.id;
  })();
}

// ===== Musuh (DM-only) =====

/** Tambah musuh. count > 1 → "Goblin 1", "Goblin 2", ... */
function enemyAdd(user, p) {
  requireDM(user);
  // Tanpa encounter = masuk "Penjelajahan" (tiap orang tetap punya giliran).
  const enc = getEncounter(user, p.encounterId == null || p.encounterId === '' ? ensureDefaultEncounter(cid(user)) : p.encounterId);
  // Dari bestiary (defId): isian kosong = nilai bestiary; stat & catatan DM disalin, asalnya diingat (skill/deskripsi).
  const def = p.defId == null || p.defId === '' ? null : bestiary.get(wid(user), p.defId);
  if (p.defId != null && p.defId !== '' && !def) throw new ActionError('Musuh bestiary tidak ditemukan.');
  const blank = (v) => v == null || v === '';
  const name = cleanText(blank(p.name) && def ? def.name : p.name, 40, 'Nama musuh');
  const hpMax = parseIntIn(blank(p.hpMax) && def ? def.hpMax : p.hpMax, 1, 99999, 'HP');
  const mpMax = optionalInt(p.mpMax === undefined && def ? def.mpMax : p.mpMax, 0, 99999, 'MP');
  const ac = optionalInt(p.ac === undefined && def ? def.ac : p.ac, 0, 99, 'AC');
  const count = parseIntIn(p.count ?? 1, 1, 20, 'Jumlah');
  db.transaction(() => {
    for (let i = 1; i <= count; i++) {
      const info = stmt.enemyInsert.run(enc.campaign_id, count > 1 ? `${name} ${i}` : name, hpMax, hpMax, mpMax, mpMax, ac, enc.id);
      if (def) bestiary.linkEnemy(info.lastInsertRowid, def);
      // Musuh baru otomatis ikut giliran encounter-nya.
      if (enc) stmt.partAdd.run(enc.id, 'enemy', String(info.lastInsertRowid), null);
    }
  })();
  // Pemain hanya perlu tahu kalau urutan giliran yang SEDANG berjalan berubah.
  return enc.state === 'berjalan' ? ALL : DM_ONLY;
}

/** Angka opsional: kosong/null → null. */
function optionalInt(v, min, max, what) {
  return v === '' || v == null ? null : parseIntIn(v, min, max, what);
}

/** Ubah HP/MP musuh: 'delta' atau 'set', dibatasi 0..max. */
function enemyAdjust(user, p) {
  requireDM(user);
  const e = enemyIn(user, p.id);
  const value = parseIntIn(p.value, -99999, 99999, 'Angka');
  if (p.stat === 'ac') { // AC: klik chip AC di kartu musuh (− [jumlah] + Set), 0..99
    stmt.enemySetInfo.run({ id: e.id, name: e.name, hpMax: e.hp_max, mpMax: e.mp_max, notes: e.notes,
      ac: Math.max(0, Math.min(99, p.mode === 'set' ? value : (e.ac ?? 0) + value)) });
    return DM_ONLY;
  }
  const stat = p.stat === 'mp' ? 'mp' : 'hp';
  if (stat === 'mp' && e.mp_max == null) throw new ActionError('Musuh ini tidak punya MP.');
  const max = e[`${stat}_max`];
  const next = Math.max(0, Math.min(max, p.mode === 'set' ? value : e[stat] + value));
  (stat === 'mp' ? stmt.enemySetMp : stmt.enemySetHp).run(next, e.id);
  return DM_ONLY;
}

/** Ubah nama / HP max / MP max / AC / catatan musuh. mpMax kosong = musuh tanpa MP. */
function enemyEdit(user, p) {
  requireDM(user);
  const e = enemyIn(user, p.id);
  stmt.enemySetInfo.run({
    id: e.id,
    name: p.name == null ? e.name : cleanText(p.name, 40, 'Nama musuh'),
    hpMax: p.hpMax == null ? e.hp_max : parseIntIn(p.hpMax, 1, 99999, 'HP max'),
    mpMax: p.mpMax === undefined ? e.mp_max : optionalInt(p.mpMax, 0, 99999, 'MP max'),
    ac: p.ac === undefined ? e.ac : optionalInt(p.ac, 0, 99, 'AC'),
    notes: p.notes == null ? e.notes : String(p.notes).slice(0, 2000),
  });
  return DM_ONLY;
}

/**
 * Sembunyikan / tampilkan musuh untuk pemain (mis. penyergap). Tetap bergiliran; pemain tidak melihatnya sama sekali:
 * tidak ada di urutan giliran, daftar musuh, maupun target laporan (giliran musuh itu dilewati diam-diam). p = { id, hidden }
 */
function enemyHide(user, p) {
  requireDM(user);
  const e = enemyIn(user, p.id);
  const hidden = p.hidden === true;
  db.prepare('UPDATE enemies SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, e.id);
  stmt.insertLog.run(cid(user), null, 'DM', hidden ? 'Musuh disembunyikan' : 'Musuh ditampilkan', e.name);
  return ALL;
}

function enemyRemove(user, p) {
  requireDM(user);
  db.transaction(() => {
    if (p.all === true) {
      // encounterId diisi = hanya musuh encounter itu (null = musuh tanpa encounter); tidak diisi = semua.
      const only = 'encounterId' in p ? (p.encounterId == null || p.encounterId === '' ? null : Number(p.encounterId)) : undefined;
      for (const e of stmt.enemyAll.all(cid(user))) if (only === undefined || (e.encounter_id ?? null) === only) removeEnemy(e.id);
    } else {
      removeEnemy(enemyIn(user, p.id).id);
    }
  })();
  return ALL; // bisa mengubah urutan giliran yang dilihat pemain
}

/** Hapus satu musuh beserta statusnya dan tempatnya di urutan giliran. */
function removeEnemy(id) {
  for (const part of db.prepare("SELECT * FROM encounter_participants WHERE kind = 'enemy' AND ref_id = ?").all(String(id))) {
    removeParticipantRow(part);
  }
  stmt.enemyDelete.run(id);
  stmt.statusDeleteTarget.run('enemy', String(id));
  bestiary.enemyRemoved(id);
}

/** DM mengubah stat musuh (salinan dari bestiary, atau stat baru). p = { id, statId, value, mode: 'delta'|'set' } */
function enemyStatSet(user, p) {
  requireDM(user);
  const e = enemyIn(user, p.id);
  viaDefs(() => bestiary.setEnemyStat(e, wid(user), p.statId, p.value, p.mode));
  return DM_ONLY;
}

/**
 * DM memakai skill musuh (dari bestiary): MP (dan HP) musuh dikurangi; kurang = ditolak. Passive tidak dipakai.
 * TODO(rules): biaya skill musuh mengikuti aturan cast pemain (castCost/payCost) — belum ada Boost untuk musuh.
 * p = { id, skillId }
 */
function enemySkillUse(user, p) {
  requireDM(user);
  const e = enemyIn(user, p.id);
  const def = bestiary.enemyDef(e, wid(user));
  const s = def && def.skills.find((x) => x.id === Number(p.skillId));
  if (!s) throw new ActionError('Skill musuh tidak ditemukan (mungkin baru diubah di bestiary).');
  if (s.passive) throw new ActionError('Skill Passive tidak perlu dipakai.');
  if (s.mp > 0 && e.mp_max == null) throw new ActionError(`${e.name} tidak punya MP (skill ini butuh ${s.mp} MP).`);
  const after = payCost({ hp: e.hp, mp: e.mp ?? 0 }, { mp: s.mp, hp: s.hp });
  db.transaction(() => {
    if (s.mp) stmt.enemySetMp.run(after.mp, e.id);
    if (s.hp) stmt.enemySetHp.run(after.hp, e.id);
    const cost = bestiary.costText(s);
    stmt.insertLog.run(cid(user), null, actorName(user), 'Cast musuh', `${e.name} · ${s.name}${cost ? ` (−${cost.replace(' + ', ', −')})` : ''}`);
  })();
  return { broadcast: DM_ONLY, message: `${e.name}: ${s.name}${s.mp ? ` · MP ${e.mp} → ${after.mp}` : ''}${s.hp ? ` · HP ${e.hp} → ${after.hp}` : ''}` };
}

/**
 * Buka / kunci lagi deskripsi musuh bestiary (visibilitas "terkunci") untuk satu karakter atau seluruh campaign.
 * p = { defId, charId? (kosong = semua), unlock: true|false }
 */
function enemyDescUnlock(user, p) {
  requireDM(user);
  const def = bestiary.get(wid(user), p.defId);
  if (!def) throw new ActionError('Musuh bestiary tidak ditemukan.');
  if (!def.desc) throw new ActionError(`${def.name} belum punya deskripsi.`);
  if (def.descVisibility !== 'terkunci') throw new ActionError(`Deskripsi ${def.name} tidak terkunci (visibilitas: ${def.descVisibility === 'dm' ? 'DM saja' : 'semua'}).`);
  const ch = p.charId ? charIn(user, p.charId) : null;
  const on = p.unlock !== false;
  db.transaction(() => {
    bestiary.setDescUnlocked(cid(user), ch ? ch.id : null, def.id, on);
    const what = `${on ? 'Info musuh terbuka' : 'Info musuh dikunci lagi'}: ${def.name}`;
    if (ch) stmt.insertLog.run(cid(user), ch.id, actorName(user), what, '');
    else for (const c of stmt.activeChars.all(cid(user))) stmt.insertLog.run(cid(user), c.id, actorName(user), what, 'untuk semua');
  })();
  return { broadcast: ALL, message: `${on ? 'Deskripsi dibuka' : 'Deskripsi dikunci lagi'}: ${def.name}${ch ? ` (${charLabel(ch)})` : ' (semua pemain)'}.` };
}

// ===== Wiki: bagian / lore / note terkunci yang dibuka DM (TODO 6) =====

const WIKI_SCOPES = new Set(['char', 'campaign', 'world']);

/**
 * Buka / kunci lagi bagian wiki. p = { lock: nama blok/lore | page: id note terkunci, scope: 'char'|'campaign'|'world',
 * charId (scope char), unlock: true|false }. "world" = semua campaign di dunia ini (pengetahuan umum).
 */
function wikiUnlock(user, p) {
  requireDM(user);
  const w = wid(user);
  let key;
  let label;
  if (p.page != null && p.page !== '') {
    const pg = wikiDb.list(w).find((x) => x.noteId === String(p.page) && (x.campaignId == null || x.campaignId === cid(user)));
    if (!pg) throw new ActionError('Note wiki tidak ditemukan.');
    if (pg.visibility !== 'terkunci') throw new ActionError(`Note "${pg.title}" tidak terkunci.`);
    key = wikiDb.noteKey(pg.noteId);
    label = `Catatan wiki: ${pg.title}`;
  } else {
    const name = String(p.lock ?? '').trim().replace(/\s+/g, ' ');
    if (!name || name.length > 60) throw new ActionError('Nama bagian terkunci tidak valid.');
    key = wikiDb.lockKey(name);
    label = `Lore wiki: ${(wikiDb.loreByName(w, name) || { name }).name}`;
  }
  const scope = WIKI_SCOPES.has(p.scope) ? p.scope : 'campaign';
  const ch = scope === 'char' ? charIn(user, p.charId) : null;
  const on = p.unlock !== false;
  db.transaction(() => {
    wikiDb.setUnlocked(w, key, scope, cid(user), ch && ch.id, on);
    const what = `${on ? 'Terbuka' : 'Dikunci lagi'} · ${label}`;
    if (ch) stmt.insertLog.run(cid(user), ch.id, actorName(user), what, '');
    else {
      const camps = scope === 'world' ? stmt.campOfWorld.all(w).filter((c) => !c.archived) : [{ id: cid(user) }];
      for (const c of camps) for (const x of stmt.activeChars.all(c.id)) stmt.insertLog.run(c.id, x.id, actorName(user), what, scope === 'world' ? 'untuk seluruh dunia' : 'untuk semua');
    }
  })();
  const who = ch ? charLabel(ch) : scope === 'world' ? 'seluruh dunia' : 'semua pemain campaign ini';
  return { broadcast: ALL, ...(scope === 'world' ? { world: w } : {}), message: `${on ? 'Dibuka' : 'Dikunci lagi'}: ${label.replace(/^[^:]+: /, '')} (${who}).` };
}

// ===== Status aktif =====

/**
 * Cek target status & izin. Karakter: pemain (miliknya) atau DM. Musuh: DM saja.
 * Mengembalikan nilai untuk broadcast: id karakter, atau DM_ONLY untuk musuh.
 */
function statusTarget(user, type, id) {
  if (type === 'char') {
    const ch = charIn(user, id);
    if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');
    return { key: ch.id, broadcast: ch.id, label: ch.id };
  }
  if (type === 'enemy') {
    requireDM(user);
    const e = enemyIn(user, id);
    return { key: String(e.id), broadcast: DM_ONLY, label: null };
  }
  throw new ActionError('Target status tidak valid.');
}

/**
 * Status khusus class (mis. Tenet = Paladin) hanya boleh dipasang ke karakter class itu.
 * Data dari kolom "Class" di tab Status. Musuh tidak bisa mendapatkannya.
 */
function statusClassProblem(name, targetType, targetKey) {
  const classes = defs.getStatus(worldOfTarget(targetType, targetKey), name)?.classes || [];
  if (!classes.length) return null;
  const ch = targetType === 'char' ? stmt.getChar.get(String(targetKey)) : null;
  if (ch && classes.includes(ch.class)) return null;
  return `${name} hanya untuk class ${classes.join(', ')}.`;
}

function checkStatusClass(name, targetType, targetKey) {
  const problem = statusClassProblem(name, targetType, targetKey);
  if (problem) throw new ActionError(problem);
}

/** Batas stack: dari data status; status yang tidak dikenal/tidak bertumpuk = 1. */
function maxStackOf(worldId, name) {
  const def = defs.getStatus(worldId, name);
  return (def && def.maxStack) || 1;
}

function statusLog(user, t, action, change = '') {
  if (t.label) stmt.insertLog.run(cid(user), t.label, actorName(user), action, change); // status musuh tidak masuk log pemain
}

/**
 * Pasang status. Kalau status yang bisa bertumpuk sudah ada → stack +1 (sampai batas).
 * DoT tidak bertumpuk: DoT yang sama = entri baru dengan turn sendiri, paling banyak DOT_MAX per target; yang berikutnya
 * menggantikan DoT dengan sisa turn terkecil (tanpa batas = terbesar; sama → yang paling bawah / terbaru).
 * turns kosong = tanpa batas waktu.
 */
function statusAdd(user, p) {
  const t = statusTarget(user, p.target, p.id);
  const name = cleanText(p.status, 40, 'Nama status');
  checkStatusClass(name, p.target, t.key);
  const turns = optionalInt(p.turns, 1, 99, 'Jumlah turn');
  const max = maxStackOf(wid(user), name);

  const isDot = (st) => { const d = defs.getStatus(wid(user), st); return !!d && defs.statusGroup(d.category) === 'dot'; };

  return db.transaction(() => {
    if (isDot(name)) {
      const dots = stmt.statusFor.all(p.target, t.key).filter((r) => isDot(r.status));
      let out = null;
      if (dots.length >= defs.DOT_MAX) {
        [out] = dots.sort((a, b) => (a.turns ?? Infinity) - (b.turns ?? Infinity) || b.id - a.id);
        stmt.statusDelete.run(out.id);
      }
      stmt.statusInsert.run(p.target, t.key, name, 1, turns);
      const swap = out ? `menggantikan ${out.status}${out.turns != null ? ` (${out.turns} turn)` : ''}` : '';
      statusLog(user, t, `Status +${name}`, [turns ? `${turns} turn` : 'tanpa batas', swap].filter(Boolean).join(', '));
      return out ? { broadcast: t.broadcast, message: `DoT sudah ${defs.DOT_MAX}: ${name} ${swap}.` } : t.broadcast;
    }
    const row = stmt.statusFind.get(p.target, t.key, name);
    if (row) {
      if (max <= 1) throw new ActionError(`${name} sudah aktif. Ubah turn-nya di daftar status.`);
      if (row.stack >= max) throw new ActionError(`${name} sudah maksimal (${max} stack).`);
      stmt.statusSet.run(row.stack + 1, turns ?? row.turns, row.id);
      statusLog(user, t, `Status ${name}`, `stack ${row.stack} → ${row.stack + 1}`);
    } else {
      stmt.statusInsert.run(p.target, t.key, name, 1, turns);
      statusLog(user, t, `Status +${name}`, turns ? `${turns} turn` : 'tanpa batas');
    }
    return t.broadcast;
  })();
}

/** Ubah stack/turn. Stack jadi 0 atau turn habis → status dilepas. */
function statusUpdate(user, p) {
  const row = stmt.statusGet.get(p.statusId);
  if (!row) throw new ActionError('Status tidak ditemukan.');
  const t = statusTarget(user, row.target_type, row.target_type === 'enemy' ? Number(row.target_id) : row.target_id);

  return db.transaction(() => {
    let { stack, turns } = row;
    if (p.stackDelta != null) stack += parseIntIn(p.stackDelta, -99, 99, 'Stack');
    if (p.turnsDelta != null && turns != null) turns = Math.min(99, turns + parseIntIn(p.turnsDelta, -99, 99, 'Turn'));
    stack = Math.min(stack, maxStackOf(wid(user), row.status));

    if (stack <= 0 || (turns != null && turns <= 0)) {
      stmt.statusDelete.run(row.id);
      statusLog(user, t, `Status −${row.status}`, turns != null && turns <= 0 ? 'durasi habis' : 'stack habis');
    } else {
      stmt.statusSet.run(stack, turns, row.id);
      const parts = [];
      if (stack !== row.stack) parts.push(`stack ${row.stack} → ${stack}`);
      if (turns !== row.turns) parts.push(`turn ${row.turns} → ${turns}`);
      if (parts.length) statusLog(user, t, `Status ${row.status}`, parts.join(', '));
    }
    return t.broadcast;
  })();
}

function statusRemove(user, p) {
  const row = stmt.statusGet.get(p.statusId);
  if (!row) throw new ActionError('Status tidak ditemukan.');
  const t = statusTarget(user, row.target_type, row.target_type === 'enemy' ? Number(row.target_id) : row.target_id);
  stmt.statusDelete.run(row.id);
  statusLog(user, t, `Status −${row.status}`, 'dilepas');
  return t.broadcast;
}

/**
 * Status massal (DM): satu perubahan status untuk banyak peserta encounter sekaligus — efek AoE atau event.
 * p = { id: encounter, targets: [id peserta], op, status?, turns?, delta? }
 *   op 'add'    → pasang `status` (turns kosong = tanpa batas; status bertumpuk → +1 stack)
 *   op 'remove' → lepas `status`; status kosong = semua status (kecuali mekanik class)
 *   op 'turns'  → sisa turn ±delta; status kosong = semua status yang punya durasi
 *   op 'stack'  → stack ±delta (0 = lepas)
 * Target yang tidak cocok (mis. status khusus class, tidak punya status itu) dilewati, bukan menggagalkan semuanya.
 * Mengembalikan { broadcast, message } (ringkasan untuk DM).
 */
function statusBulk(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  const ids = [...new Set((Array.isArray(p.targets) ? p.targets : []).map(Number))];
  if (!ids.length) throw new ActionError('Pilih minimal satu target.');
  if (ids.length > 200) throw new ActionError('Target terlalu banyak.');
  const parts = ids.map((pid) => {
    const pt = stmt.partGet.get(pid);
    if (!pt || pt.encounter_id !== enc.id) throw new ActionError('Ada target yang tidak ada di encounter ini.');
    return pt;
  });
  const op = String(p.op || '');
  if (!['add', 'remove', 'turns', 'stack'].includes(op)) throw new ActionError('Jenis perubahan status tidak valid.');
  const name = String(p.status ?? '').trim();
  if (name.length > 40) throw new ActionError('Nama status tidak valid.');
  if ((op === 'add' || op === 'stack') && !name) throw new ActionError('Pilih status.');
  const delta = op === 'turns' || op === 'stack' ? parseIntIn(p.delta, -99, 99, 'Jumlah') : 0;
  if ((op === 'turns' || op === 'stack') && !delta) throw new ActionError('Jumlah tidak boleh 0.');
  if (op === 'add') optionalInt(p.turns, 1, 99, 'Jumlah turn'); // cek sekali di depan

  const lower = name.toLowerCase();
  const isClassMech = (st) => (defs.getStatus(wid(user), st)?.classes || []).length > 0;
  const done = [];
  const skipped = [];
  db.transaction(() => {
    for (const pt of parts) {
      const who = partName(pt);
      try {
        if (op === 'add') {
          statusAdd(user, { target: pt.kind, id: pt.ref_id, status: name, turns: p.turns });
          done.push(who);
          continue;
        }
        const rows = stmt.statusFor.all(pt.kind, String(pt.ref_id))
          .filter((r) => (name ? r.status.toLowerCase() === lower : !isClassMech(r.status)))
          .filter((r) => op !== 'turns' || r.turns != null);
        if (!rows.length) { skipped.push(`${who} (tidak punya ${name || (op === 'turns' ? 'status berdurasi' : 'status')})`); continue; }
        for (const r of rows) {
          if (op === 'remove') statusRemove(user, { statusId: r.id });
          else if (op === 'turns') statusUpdate(user, { statusId: r.id, turnsDelta: delta });
          else statusUpdate(user, { statusId: r.id, stackDelta: delta });
        }
        done.push(who);
      } catch (err) {
        if (!(err instanceof ActionError)) throw err;
        skipped.push(`${who} (${err.message.replace(/\.$/, '')})`);
      }
    }
    if (!done.length) throw new ActionError(`Tidak ada yang berubah: ${skipped.join('; ')}.`);
    const sign = delta > 0 ? `+${delta}` : String(delta);
    const what = {
      add: `+${name}${optionalInt(p.turns, 1, 99, 'Jumlah turn') ? ` ${p.turns} turn` : ''}`,
      remove: `−${name || 'semua status'}`,
      turns: `${name || 'semua status'} ${sign} turn`,
      stack: `${name} ${sign} stack`,
    }[op];
    // Ringkasan di log DM saja (tanpa ID karakter); tiap karakter tetap dapat lognya sendiri dari statusAdd/Update/Remove.
    stmt.insertLog.run(cid(user), null, actorName(user), 'Status massal', `${what} → ${done.join(', ')}`);
  })();
  return { broadcast: ALL, message: `Status diubah untuk ${done.length} target.${skipped.length ? ` Dilewati: ${skipped.join('; ')}.` : ''}` };
}

// ===== Log (DM) =====

/**
 * Hapus log di tracker: satu entri ({ id }) atau semua ({ all: true }).
 * Tab Log di Google Sheet TIDAK ikut terhapus (tetap jadi arsip).
 */
function logRemove(user, p) {
  requireDM(user);
  if (p.all === true) stmt.logClear.run(cid(user));
  else stmt.logDelete.run(parseIntIn(p.id, 1, Number.MAX_SAFE_INTEGER, 'ID log'), cid(user));
  return ALL; // riwayat pemain ikut berubah
}

// ===== Pemain baru (DM) =====

/** Class yang boleh dipakai karakter: ada, dan bukan "DM saja" (belum terbit untuk pemain). */
function openClass(name, world) {
  const cls = rules.getClass(String(name || ''), world);
  if (!cls) throw new ActionError('Class tidak dikenal.');
  if (skills.hiddenClasses(world).has(cls.name)) throw new ActionError(`Class ${cls.name} masih "DM saja". Ubah "Tampil untuk" di editor class-nya dulu.`);
  return cls;
}

/** DM menambah karakter pemain + kode login. HP/MP awal dari class. Ikut tersinkron ke Sheet. */
function charAdd(user, p) {
  requireDM(user);
  const charName = cleanText(p.charName, 60, 'Nama karakter');
  const playerName = String(p.playerName ?? '').trim().slice(0, 60);
  const cls = openClass(p.cls, worldOf(cid(user)));
  const level = parseIntIn(p.level ?? 1, 1, 99, 'Level');
  const dmPlayed = p.dmPlayed === true;
  const kit = p.kit === false ? { items: [], money: 0 } : starterKit.kitOf(worldOf(cid(user)), cls.name);
  return db.transaction(() => {
    const id = nextCharId();
    stmt.insertChar.run({ id, campaign_id: cid(user), player_name: playerName, char_name: charName, class: cls.name, level, hp: cls.hpMax, hp_max: cls.hpMax, mp: cls.mpMax, mp_max: cls.mpMax, dm_played: dmPlayed ? 1 : 0 });
    if (!dmPlayed) stmt.insertAccess.run(newUniqueCode('Pemain'), 'Pemain', cid(user), id); // karakter DM tidak punya kode login
    stmt.partAdd.run(ensureDefaultEncounter(cid(user)), 'char', id, null); // ikut giliran "Penjelajahan"
    stmt.insertLog.run(cid(user), id, 'DM', 'Karakter baru', `${charName} (${cls.name} Lv ${level})${dmPlayed ? ' · dimainkan DM' : ''}`);
    // Senjata & item awal class (starter-kit.js). Yang tidak muat di item box dilewati dan disebutkan, karakternya tetap jadi.
    const given = []; const full = [];
    for (const it of kit.items) {
      if (invSlots.overflow(stmt.getChar.get(id), { [it.name]: it.qty })) { full.push(it.name); continue; }
      stmt.invSet.run(id, it.name, it.qty);
      given.push(it.qty > 1 ? `${it.name} ×${it.qty}` : it.name);
    }
    if (kit.money) { sheet.q.setWallet.run(kit.money, id); given.push(`${kit.money} ${moneyShort(user)}`); }
    if (given.length) stmt.insertLog.run(cid(user), id, 'DM', 'Senjata & item awal', given.join(', '));
    return full.length ? { broadcast: ALL, message: `Item box penuh, belum diberikan: ${full.join(', ')}.` } : ALL;
  })();
}

/** Isi senjata & item awal sebuah class, untuk ditunjukkan sebelum menambah karakter (hanya baca). */
function kitPlan(user, p) {
  requireDM(user);
  const kit = starterKit.kitOf(worldOf(cid(user)), String(p.cls || ''));
  return { ...kit, currency: moneyShort(user), slots: invSlots.usedOf(worldOf(cid(user)), kit.items.map((i) => ({ item: i.name, qty: i.qty }))) };
}

const charLabel = (c) => c.char_name || c.id;

/**
 * Arsipkan / pulihkan karakter (dipakai dashboard DM & kolom "Arsip" di Sheet).
 * Arsip: keluar dari semua urutan giliran, laporan yang menunggu ditolak, kode loginnya tidak bisa dipakai
 * (dicek di db.js). Data lain (HP, item, status, kode) tetap, jadi bisa dipulihkan.
 * Pulihkan: ikut giliran "Penjelajahan" lagi.
 */
function applyArchive(ch, on, actor = 'DM') {
  if (!!ch.archived === on) return false;
  stmt.setArchived.run(on ? 1 : 0, ch.id);
  if (on) {
    for (const part of db.prepare("SELECT * FROM encounter_participants WHERE kind = 'char' AND ref_id = ?").all(ch.id)) removeParticipantRow(part);
    db.prepare("UPDATE action_reports SET state = 'ditolak' WHERE char_id = ? AND state = 'menunggu'").run(ch.id);
    stmt.insertLog.run(ch.campaign_id, null, actor, 'Karakter diarsipkan', charLabel(ch));
  } else {
    stmt.partAdd.run(ensureDefaultEncounter(ch.campaign_id), 'char', ch.id, null);
    stmt.insertLog.run(ch.campaign_id, ch.id, actor, 'Karakter dipulihkan', charLabel(ch));
  }
  return true;
}

function charArchive(user, p) {
  requireDM(user);
  const ch = charIn(user, p.id);
  db.transaction(() => applyArchive(ch, p.archived !== false))();
  return ALL;
}

/**
 * Hapus karakter PERMANEN: hanya dari arsip (harus diarsipkan dulu).
 * Ikut terhapus: kode login (+ sesinya), inventori, status, laporan aksi, tempat di giliran.
 * Log lama tetap ada (arsip); baris di Google Sheet ikut dihapus oleh sinkron.
 */
function charDelete(user, p) {
  requireDM(user);
  const ch = charIn(user, p.id);
  if (!ch.archived) throw new ActionError('Arsipkan karakter dulu sebelum menghapus permanen.');
  db.transaction(() => {
    for (const part of db.prepare("SELECT * FROM encounter_participants WHERE kind = 'char' AND ref_id = ?").all(ch.id)) removeParticipantRow(part);
    db.prepare('DELETE FROM sessions WHERE code IN (SELECT code FROM access WHERE char_id = ?)').run(ch.id);
    db.prepare('DELETE FROM access WHERE char_id = ?').run(ch.id);
    db.prepare('DELETE FROM inventory WHERE char_id = ?').run(ch.id);
    db.prepare('DELETE FROM action_reports WHERE char_id = ?').run(ch.id);
    wikiDb.q.unlockDelChar.run(ch.id);
    // Wiki: catatan pribadi & favoritnya ikut terhapus; komentar umum tetap (nama penulis tersimpan).
    require('./wiki-notes').forgetChar(ch.id);
    require('./notes').charDeleted(ch.id, ch.campaign_id); // kotak Catatan pribadinya
    stmt.statusDeleteTarget.run('char', ch.id);
    db.prepare('DELETE FROM characters WHERE id = ?').run(ch.id);
    stmt.insertLog.run(cid(user), null, 'DM', 'Karakter dihapus permanen', `${charLabel(ch)} (${ch.class})`);
  })();
  return ALL;
}

/**
 * Tandai karakter dimainkan DM (anggota party tanpa pemain) atau dimainkan pemain.
 * Selama dimainkan DM, kode login pemainnya tidak bisa dipakai (dicek di db.js) tapi tidak dihapus.
 * Kembali ke pemain: kode lama berlaku lagi; kalau belum punya kode, dibuatkan.
 */
function charSetDmPlayed(user, p) {
  requireDM(user);
  const ch = charIn(user, p.id);
  const on = p.dmPlayed === true;
  db.transaction(() => {
    stmt.setDmPlayed.run(on ? 1 : 0, ch.id);
    if (!on && !db.prepare("SELECT 1 FROM access WHERE role = 'Pemain' AND char_id = ?").get(ch.id)) {
      stmt.insertAccess.run(newUniqueCode('Pemain'), 'Pemain', ch.campaign_id, ch.id);
    }
    stmt.insertLog.run(cid(user), ch.id, 'DM', on ? 'Dimainkan DM' : 'Dimainkan pemain', charLabel(ch));
  })();
  return ALL;
}

/**
 * DM: ganti kode login pemain karakter ini (mis. kode bocor). Kode lama langsung tidak berlaku: semua sesinya
 * dihapus dan perangkat yang masih tersambung diputus (server.js, `kick`). Kode baru tampil di kartu.
 */
function charCodeRenew(user, p) {
  requireDM(user);
  const ch = charIn(user, p.id);
  if (ch.dm_played) throw new ActionError('Karakter ini dimainkan DM: tidak punya kode login pemain.');
  if (ch.archived) throw new ActionError('Karakter diarsipkan. Pulihkan dulu.');
  const code = newUniqueCode('Pemain');
  db.transaction(() => {
    const old = db.prepare("SELECT code FROM access WHERE role = 'Pemain' AND char_id = ?").all(ch.id);
    for (const o of old) stmt.deleteSessionsOfCode.run(o.code);
    db.prepare("DELETE FROM access WHERE role = 'Pemain' AND char_id = ?").run(ch.id);
    stmt.insertAccess.run(code, 'Pemain', ch.campaign_id, ch.id);
    stmt.insertLog.run(cid(user), ch.id, 'DM', 'Kode login diganti', `${charLabel(ch)}: kode lama tidak berlaku lagi`);
  })();
  return { broadcast: DM_ONLY, kick: true, message: `Kode login baru ${charLabel(ch)}: ${code}` };
}

// ===== Encounter & giliran (turn) =====

function getEncounter(user, id) {
  const enc = stmt.encGet.get(Number(id));
  if (!enc || enc.campaign_id !== cid(user)) throw new ActionError('Encounter tidak ditemukan.');
  return enc;
}

/** Peserta encounter yang masih ada (karakter/musuhnya belum dihapus), dalam urutan giliran. */
function orderOf(encId) {
  return stmt.partOf.all(encId).filter((pt) => (pt.kind === 'char' ? stmt.getChar.get(pt.ref_id) : stmt.enemyGet.get(Number(pt.ref_id))));
}

/** Hapus peserta; kalau dia sedang giliran, giliran pindah ke peserta berikutnya. */
function removeParticipantRow(part) {
  const enc = stmt.encGet.get(part.encounter_id);
  if (enc && enc.current_participant === part.id) {
    const order = orderOf(enc.id);
    const i = order.findIndex((x) => x.id === part.id);
    const next = order.length > 1 ? order[(i + 1) % order.length] : null;
    stmt.encSetTurn.run({ id: enc.id, state: enc.state, round: enc.round, current: next && next.id !== part.id ? next.id : null });
  }
  stmt.partDelete.run(part.id);
}

/** Buat encounter baru. Semua karakter pemain langsung ikut (bisa dikeluarkan). */
function encCreate(user, p) {
  requireDM(user);
  const name = cleanText(p.name, 60, 'Nama encounter');
  db.transaction(() => {
    const id = stmt.encInsert.run(cid(user), name).lastInsertRowid;
    if (p.allPlayers !== false) for (const c of stmt.activeChars.all(cid(user))) stmt.partAdd.run(id, 'char', c.id, null);
  })();
  return DM_ONLY;
}

/** Ubah nama / catatan encounter (catatan = DM-ONLY). */
function encEdit(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  const name = p.name === undefined ? enc.name : cleanText(p.name, 60, 'Nama encounter');
  const notes = p.notes === undefined ? enc.notes : String(p.notes).slice(0, 20000);
  stmt.encSetInfo.run({ id: enc.id, name, notes });
  return enc.state === 'berjalan' && name !== enc.name ? ALL : DM_ONLY;
}

/** Hapus encounter beserta musuh-musuhnya (dan status musuh itu). */
function encDelete(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  if (enc.is_default) throw new ActionError('"Penjelajahan" tidak bisa dihapus.');
  db.transaction(() => {
    if (enc.state === 'berjalan') clearTempHp(user, enc.id); // dihapus saat berjalan = selesai juga
    for (const { id } of stmt.enemiesOf.all(enc.id)) removeEnemy(id);
    stmt.encDelete.run(enc.id);
  })();
  return ALL;
}

/**
 * Pindahkan musuh ke encounter (otomatis ikut urutan giliran encounter itu).
 * p: { encounterId, id } untuk satu musuh, atau { encounterId, loose: true } untuk semua musuh tanpa encounter.
 * encounterId 'new' + newName = buat encounter baru dulu.
 */
function enemyMove(user, p) {
  requireDM(user);
  return db.transaction(() => {
    let encId;
    if (p.encounterId === 'new') {
      encId = stmt.encInsert.run(cid(user), cleanText(p.newName || 'Encounter baru', 60, 'Nama encounter')).lastInsertRowid;
      for (const c of stmt.activeChars.all(cid(user))) stmt.partAdd.run(encId, 'char', c.id, null);
    } else {
      encId = getEncounter(user, p.encounterId).id;
    }
    const ids = p.loose === true ? stmt.enemiesLoose.all(cid(user)).map((e) => e.id) : [Number(p.id)];
    if (!ids.length) throw new ActionError('Tidak ada musuh untuk dipindahkan.');
    for (const id of ids) {
      enemyIn(user, id);
      // Keluar dari giliran encounter lama, masuk giliran encounter baru.
      for (const part of db.prepare("SELECT * FROM encounter_participants WHERE kind = 'enemy' AND ref_id = ?").all(String(id))) {
        if (part.encounter_id !== encId) removeParticipantRow(part);
      }
      stmt.enemySetEnc.run(encId, id);
      stmt.partAdd.run(encId, 'enemy', String(id), null);
    }
    return ALL;
  })();
}

/** Tambah karakter pemain ke encounter. */
function encAddChar(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  const ch = charIn(user, p.charId);
  if (ch.archived) throw new ActionError('Karakter ini diarsipkan. Pulihkan dulu.');
  stmt.partAdd.run(enc.id, 'char', ch.id, null);
  return ALL;
}

/** Masukkan lagi musuh milik encounter ini yang tadinya dikeluarkan dari urutan giliran. */
function encAddEnemy(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  const e = enemyIn(user, p.enemyId);
  if (e.encounter_id !== enc.id) throw new ActionError('Musuh ini milik encounter lain. Pindahkan dulu lewat tab Musuh.');
  stmt.partAdd.run(enc.id, 'enemy', String(e.id), null);
  return ALL;
}

/** Keluarkan peserta dari urutan giliran (musuhnya tidak dihapus). */
function encRemovePart(user, p) {
  requireDM(user);
  const part = partIn(user, p.partId);
  db.transaction(() => removeParticipantRow(part))();
  return ALL;
}

/** Isi nilai inisiatif (kosong = belum diisi, ditaruh paling belakang). */
function encSetInitiative(user, p) {
  requireDM(user);
  const part = partIn(user, p.partId);
  stmt.partSetInit.run(optionalInt(p.initiative, -99, 999, 'Inisiatif'), part.id);
  return ALL;
}

/** Mulai encounter: ronde 1, giliran peserta pertama. Encounter lain yang berjalan dihentikan dulu. */
function encStart(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  const order = orderOf(enc.id);
  if (!order.length) throw new ActionError('Belum ada peserta.');
  db.transaction(() => {
    const running = stmt.encRunning.get(enc.campaign_id);
    if (running && running.id !== enc.id) {
      // "Penjelajahan" hanya dijeda (posisi giliran disimpan); combat lain diselesaikan.
      if (running.is_default) stmt.encSetTurn.run({ id: running.id, state: 'persiapan', round: running.round, current: running.current_participant });
      else { clearTempHp(user, running.id); stmt.encSetTurn.run({ id: running.id, state: 'selesai', round: running.round, current: null }); }
    }
    // "Penjelajahan" yang dijeda dilanjutkan dari posisi terakhir; encounter lain mulai dari ronde 1.
    if (enc.is_default && enc.round > 0 && order.some((x) => x.id === enc.current_participant)) {
      stmt.encSetTurn.run({ id: enc.id, state: 'berjalan', round: enc.round, current: enc.current_participant });
    } else {
      stmt.encSetTurn.run({ id: enc.id, state: 'berjalan', round: 1, current: order[0].id });
      turnFx.queue(enc, order[0], 'awal', 1); // efek status "awal giliran" peserta pertama
    }
  })();
  return ALL;
}

/**
 * Giliran selesai → status peserta itu berkurang 1 turn.
 * TODO(rules): aturan Sisa Turn masih "To be cooked" di HackMD. Untuk sementara (diputuskan
 * pemilik repo 2026-11-21): Sisa Turn −1 setiap GILIRAN PEMILIK STATUS SELESAI; 0 = status lepas.
 * Status tanpa batas turn tidak berubah. Ganti di fungsi ini saja kalau aturannya berubah.
 */
function endOfTurnStatuses(user, part) {
  const target = { type: part.kind, key: String(part.ref_id), label: part.kind === 'char' ? part.ref_id : null };
  for (const st of stmt.statusFor.all(part.kind, String(part.ref_id))) {
    if (st.turns == null) continue;
    const left = st.turns - 1;
    if (left <= 0) {
      stmt.statusDelete.run(st.id);
      statusLog(user, target, `Status ${st.status} habis`, 'akhir giliran');
    } else {
      stmt.statusSet.run(st.stack, left, st.id);
    }
  }
}

/** Giliran berikutnya (akhir urutan → ronde baru). */
function encNext(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  if (enc.state !== 'berjalan') throw new ActionError('Encounter belum dimulai.');
  db.transaction(() => {
    const order = orderOf(enc.id);
    if (!order.length) throw new ActionError('Belum ada peserta.');
    const i = order.findIndex((x) => x.id === enc.current_participant);
    // Efek status "akhir giliran" dicatat SEBELUM sisa turn berkurang (status yang habis di giliran ini tetap memberi efeknya).
    if (i >= 0) { turnFx.queue(enc, order[i], 'akhir', enc.round); endOfTurnStatuses(user, order[i]); }
    const nextIndex = i + 1;
    const wrap = nextIndex >= order.length;
    const round = wrap ? enc.round + 1 : enc.round;
    const next = order[wrap ? 0 : nextIndex];
    stmt.encSetTurn.run({ id: enc.id, state: 'berjalan', round, current: next.id });
    turnFx.queue(enc, next, 'awal', round);
  })();
  return ALL;
}

/** Kembali ke giliran sebelumnya (status yang sudah berkurang TIDAK dikembalikan). */
function encPrev(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  if (enc.state !== 'berjalan') throw new ActionError('Encounter belum dimulai.');
  const order = orderOf(enc.id);
  const i = order.findIndex((x) => x.id === enc.current_participant);
  if (i <= 0 && enc.round <= 1) throw new ActionError('Sudah di giliran pertama.');
  const back = i <= 0;
  stmt.encSetTurn.run({ id: enc.id, state: 'berjalan', round: back ? enc.round - 1 : enc.round, current: order[back ? order.length - 1 : i - 1].id });
  return ALL;
}

/**
 * DM: terapkan / lewati efek status per turn yang menunggu (turn-effects.js).
 * p = { id, apply: bool, rolls: [hasil dadu per bagian berdadu, urut] } atau { all: true, apply: false } = lewati semua.
 * HP/MP dibatasi 0..maks (TODO(rules): overheal). Log: karakter = log pemain, musuh = log DM.
 */
function turnEffectResolve(user, p) {
  requireDM(user);
  const camp = cid(user);
  if (p.all) {
    if (p.apply) throw new ActionError('Terapkan satu per satu.');
    const n = turnFx.q.list.all(camp).length;
    turnFx.q.delAll.run(camp);
    return { broadcast: DM_ONLY, message: `${n} efek dilewati.` };
  }
  const row = turnFx.q.one.get(Number(p.id), camp);
  if (!row) throw new ActionError('Efek ini sudah diterapkan / dilewati.');
  if (!p.apply) { turnFx.q.del.run(row.id); return DM_ONLY; }
  const t = turnFx.targetOf(row);
  if (!t) { turnFx.q.del.run(row.id); throw new ActionError('Target efek ini sudah tidak ada.'); }
  const parts = defs.parseTurnEffect(row.effect).filter((x) => !x.bad);
  const rolls = Array.isArray(p.rolls) ? p.rolls : [];
  let ri = 0;
  const delta = { hp: 0, mp: 0 };
  for (const part of parts) {
    let n = part.amount;
    if (part.dice) {
      const { n: count, d, mod } = part.dice;
      const v = Number.parseInt(rolls[ri++], 10);
      const lo = count + mod;
      const hi = count * d + mod;
      if (!Number.isInteger(v) || v < Math.min(0, lo) || v > hi) throw new ActionError(`Isi hasil dadu ${count}d${d}${mod ? (mod > 0 ? `+${mod}` : mod) : ''} (${Math.max(0, lo)}–${hi}).`);
      n = v;
    }
    delta[part.stat] += part.sign * n;
  }
  const what = `${row.status} (${row.timing} giliran)`;
  db.transaction(() => {
    const changes = [];
    if (t.char) {
      const c = stmt.getChar.get(t.char.id);
      if (delta.hp) changes.push(changeHp(c.id, delta.hp).text);
      if (delta.mp) {
        const mp = Math.max(0, Math.min(c.mp_max, c.mp + delta.mp));
        stmt.setHpMp.run({ id: c.id, hp: stmt.getChar.get(c.id).hp, mp });
        changes.push(`${mp - c.mp >= 0 ? '+' : ''}${mp - c.mp} MP (${c.mp} → ${mp})`);
      }
      stmt.insertLog.run(camp, c.id, actorName(user), `Efek ${row.status}`, changes.join(', ') || 'tidak ada perubahan');
    } else {
      const e = turnFx.q.enemy.get(t.enemy.id);
      if (delta.hp) { const v = Math.max(0, Math.min(e.hp_max, e.hp + delta.hp)); stmt.enemySetHp.run(v, e.id); changes.push(`${v - e.hp >= 0 ? '+' : ''}${v - e.hp} HP (${e.hp} → ${v})`); }
      if (delta.mp && e.mp_max != null) { const v = Math.max(0, Math.min(e.mp_max, (e.mp ?? 0) + delta.mp)); stmt.enemySetMp.run(v, e.id); changes.push(`${v - (e.mp ?? 0) >= 0 ? '+' : ''}${v - (e.mp ?? 0)} MP (${e.mp ?? 0} → ${v})`); }
      stmt.insertLog.run(camp, null, actorName(user), `Efek ${row.status} → ${e.name}`, changes.join(', ') || 'tidak ada perubahan');
    }
    turnFx.q.del.run(row.id);
  })();
  return { broadcast: t.char ? ALL : DM_ONLY, message: `${t.name}: ${what} diterapkan.` };
}

/** Nama peserta untuk log ("Goblin 1", "Aldric"). */
function partName(pt) {
  if (pt.kind === 'char') { const c = stmt.getChar.get(pt.ref_id); return c ? c.char_name || c.id : '?'; }
  const e = stmt.enemyGet.get(Number(pt.ref_id));
  return e ? e.name : '?';
}

/**
 * Aksi cepat DM di encounter: pelaku → target, damage/heal (angka dari meja) + status opsional.
 * Hanya mengubah HP sesuai angka yang diisi DM; hitungan serangan/dadu tetap di meja.
 * TODO(rules): overheal / Temporary HP / resistensi belum ada aturannya (HP dibatasi 0..max).
 * @param {object} p { id, actorPartId?, targetPartId, kind: 'damage'|'heal', amount, status?, turns? }
 */
function encAction(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  const target = stmt.partGet.get(Number(p.targetPartId));
  if (!target || target.encounter_id !== enc.id) throw new ActionError('Target tidak ada di encounter ini.');
  const actor = p.actorPartId ? stmt.partGet.get(Number(p.actorPartId)) : null;
  if (p.actorPartId && (!actor || actor.encounter_id !== enc.id)) throw new ActionError('Pelaku tidak ada di encounter ini.');
  // Interaksi (karakter dimainkan DM): langsung tercatat — TANPA damage/heal, status opsional (seperti laporan interaksi yang diterima).
  if (p.kind === 'interaksi') {
    const note = String(p.note ?? '').trim().slice(0, 300);
    if (!note) throw new ActionError('Tulis apa yang dilakukan.');
    const roll = optionalInt(p.roll, -99, 999, 'Angka dadu');
    const statusName = String(p.status ?? '').trim();
    const text = reportSummary({ kind: 'interaksi', note, roll }, partName(target));
    db.transaction(() => {
      const who = actor ? partName(actor) : 'DM';
      const actorChar = actor && actor.kind === 'char' ? actor.ref_id : null;
      stmt.insertLog.run(cid(user), actorChar, who, 'Interaksi', text);
      if (target.kind === 'char' && target.ref_id !== actorChar) stmt.insertLog.run(cid(user), target.ref_id, who, 'Interaksi', text);
      if (statusName) statusAdd(user, { target: target.kind, id: target.ref_id, status: statusName, turns: p.turns });
    })();
    return ALL;
  }
  const amount = p.amount === '' || p.amount == null ? 0 : parseIntIn(p.amount, 0, 9999, 'Jumlah');
  applyAction(user, { actor, target, kind: p.kind, amount, status: p.status, turns: p.turns });
  return ALL;
}

/**
 * Terapkan damage/heal + status dari pelaku ke target (dipakai Aksi cepat & laporan pemain).
 * Semua pengecekan (batas HP, status khusus class, stack) ada di sini / di statusAdd.
 */
function applyAction(user, { actor, target, kind, amount, status, turns }) {
  if (kind !== 'damage' && kind !== 'heal') throw new ActionError('Jenis aksi tidak valid.');
  const statusName = String(status ?? '').trim();
  if (!amount && !statusName) throw new ActionError('Isi jumlah damage/heal atau pilih status.');
  const p = { kind, status: statusName, turns };

  const who = actor ? partName(actor) : 'DM';
  const label = p.kind === 'damage' ? 'Damage' : 'Heal';
  db.transaction(() => {
    if (amount) {
      const delta = p.kind === 'damage' ? -amount : amount;
      if (target.kind === 'char') {
        const ch = stmt.getChar.get(target.ref_id);
        if (!ch) throw new ActionError('Karakter tidak ditemukan.');
        stmt.insertLog.run(cid(user), ch.id, who, label, changeHp(ch.id, delta).text);
      } else {
        const e = stmt.enemyGet.get(Number(target.ref_id));
        if (!e) throw new ActionError('Musuh tidak ditemukan.');
        const after = Math.max(0, Math.min(e.hp_max, e.hp + delta));
        stmt.enemySetHp.run(after, e.id);
        // Log tanpa ID karakter = hanya terlihat DM (data musuh).
        stmt.insertLog.run(cid(user), null, who, `${label} → ${e.name}`, `${after - e.hp} HP (${e.hp} → ${after})`);
      }
    }
    if (statusName) {
      statusAdd(user, { target: target.kind, id: target.ref_id, status: statusName, turns: p.turns });
    }
  })();
}

// ===== Laporan aksi pemain (setelah Cast / Serang) → disetujui DM =====

/** Ringkasan laporan untuk log. */
function reportSummary(r, targetName) {
  const dice = r.roll != null ? ` (dadu ${r.roll})` : '';
  if (r.kind === 'interaksi') return `Interaksi → ${targetName}${dice}: ${r.note}`;
  if (!r.hit) return `${r.skill} → ${targetName}: meleset${dice}`;
  const parts = [r.amount ? `${r.kind === 'heal' ? 'heal' : 'damage'} ${r.amount}` : '', r.status ? `${r.status}${r.turns ? ` ${r.turns}t` : ''}` : ''].filter(Boolean);
  return `${r.skill} → ${targetName}: kena${parts.length ? `, ${parts.join(', ')}` : ''}${dice}`;
}

/**
 * Pemain melaporkan hasil aksinya (angka dari meja). TIDAK langsung mengubah data:
 * masuk antrean DM (data musuh tetap hanya diubah DM).
 * kind 'interaksi' = berinteraksi dengan target (bukan menyerang): catatan WAJIB, tanpa damage/heal;
 * DM yang memutuskan hasilnya (boleh memasang status saat menerima).
 * @param {object} p { skill, targetPartId, hit, kind, amount, status?, turns?, note?, roll? }
 */
function actionReport(user, p) {
  if (user.role !== 'Pemain') throw new ActionError('Hanya pemain yang mengirim laporan (DM memakai Aksi cepat).');
  const enc = stmt.encRunning.get(cid(user));
  if (!enc) throw new ActionError('Tidak ada encounter yang sedang berjalan.');
  const me = stmt.partOf.all(enc.id).find((x) => x.kind === 'char' && x.ref_id === user.char_id);
  if (!me) throw new ActionError('Karaktermu tidak ikut encounter ini.');
  const target = stmt.partGet.get(Number(p.targetPartId));
  if (!target || target.encounter_id !== enc.id) throw new ActionError('Target tidak ada di encounter ini.');
  // Musuh tersembunyi tidak boleh ketahuan lewat target laporan.
  if (target.kind === 'enemy' && (stmt.enemyGet.get(Number(target.ref_id)) || {}).hidden) throw new ActionError('Target tidak ada di encounter ini.');
  if (!['damage', 'heal', 'interaksi'].includes(p.kind)) throw new ActionError('Jenis aksi tidak valid.');
  const roll = optionalInt(p.roll, -99, 999, 'Angka dadu');
  const note = String(p.note ?? '').trim().slice(0, 300);
  if (p.kind === 'interaksi') {
    if (!note) throw new ActionError('Tulis apa yang kamu lakukan.');
    const ri = {
      encounter_id: enc.id, char_id: user.char_id, skill: 'Interaksi', target_part: target.id, hit: 1, kind: 'interaksi',
      amount: 0, status: '', turns: null, note, roll,
    };
    db.transaction(() => {
      stmt.repInsert.run(ri);
      stmt.insertLog.run(cid(user), user.char_id, actorName(user), 'Interaksi', reportSummary(ri, partName(target)));
    })();
    return ALL;
  }
  const hit = p.hit !== false && p.hit !== 'false' && p.hit !== 0;
  const amount = p.amount === '' || p.amount == null ? 0 : parseIntIn(p.amount, 0, 9999, 'Jumlah');
  const status = String(p.status ?? '').trim().slice(0, 40);
  const turns = optionalInt(p.turns, 1, 99, 'Jumlah turn');
  if (hit && !amount && !status) throw new ActionError('Isi jumlah damage/heal atau status (atau pilih Meleset).');
  if (hit && status) {
    const problem = statusClassProblem(status, target.kind, target.ref_id);
    if (problem) throw new ActionError(problem);
  }
  const r = {
    encounter_id: enc.id, char_id: user.char_id, skill: cleanText(p.skill || 'Serangan', 60, 'Nama aksi'),
    target_part: target.id, hit: hit ? 1 : 0, kind: p.kind, amount, status, turns: turns ?? null,
    note: note.slice(0, 200), roll,
  };
  db.transaction(() => {
    stmt.repInsert.run(r);
    stmt.insertLog.run(cid(user), user.char_id, actorName(user), 'Lapor aksi', reportSummary(r, partName(target)));
  })();
  return ALL;
}

/** DM menyetujui (boleh mengubah angka/status dulu) atau menolak laporan. */
function reportResolve(user, p) {
  requireDM(user);
  const r = stmt.repGet.get(Number(p.id));
  const rEnc = r && stmt.encGet.get(r.encounter_id);
  if (!r || r.state !== 'menunggu' || !rEnc || rEnc.campaign_id !== cid(user)) throw new ActionError('Laporan tidak ditemukan atau sudah diproses.');
  const target = stmt.partGet.get(r.target_part);
  if (!p.apply) {
    db.transaction(() => {
      stmt.repSetState.run('ditolak', r.id);
      stmt.insertLog.run(cid(user), r.char_id, 'DM', 'Laporan ditolak', reportSummary(r, target ? partName(target) : '?'));
    })();
    return ALL;
  }
  if (!target) throw new ActionError('Target sudah tidak ada di encounter. Tolak laporan ini.');
  const actor = stmt.partOf.all(target.encounter_id).find((x) => x.kind === 'char' && x.ref_id === r.char_id) || null;
  if (r.kind === 'interaksi') {
    // DM menerima interaksi. Interaksi TIDAK memberi damage/heal; hanya status opsional (mis. Takut setelah diancam).
    const iStatus = String(p.status ?? '').trim();
    db.transaction(() => {
      if (iStatus) statusAdd(user, { target: target.kind, id: target.ref_id, status: iStatus, turns: p.turns });
      stmt.repSetState.run('diterapkan', r.id);
      stmt.insertLog.run(cid(user), r.char_id, 'DM', 'Interaksi diterima', reportSummary(r, partName(target)));
    })();
    return ALL;
  }
  const amount = p.amount === undefined ? r.amount : p.amount === '' ? 0 : parseIntIn(p.amount, 0, 9999, 'Jumlah');
  const status = p.status === undefined ? r.status : String(p.status).trim();
  const turns = p.turns === undefined ? r.turns : p.turns;
  db.transaction(() => {
    if (r.hit) applyAction(user, { actor, target, kind: r.kind, amount, status, turns });
    stmt.repSetState.run('diterapkan', r.id);
  })();
  return ALL;
}

/** Selesaikan encounter (urutan giliran tidak tampil lagi ke pemain). */
function encEnd(user, p) {
  requireDM(user);
  const enc = getEncounter(user, p.id);
  db.transaction(() => {
    if (enc.is_default) {
      stmt.encSetTurn.run({ id: enc.id, state: 'persiapan', round: enc.round, current: enc.current_participant }); // dijeda
      return;
    }
    if (enc.state === 'berjalan') clearTempHp(user, enc.id);
    stmt.encSetTurn.run({ id: enc.id, state: 'selesai', round: enc.round, current: null });
    // Combat selesai → giliran "Penjelajahan" otomatis lanjut.
    const def = stmt.encDefault.get(enc.campaign_id);
    if (def && !stmt.encRunning.get(enc.campaign_id)) {
      const order = orderOf(def.id);
      if (order.length) {
        const cur = order.some((x) => x.id === def.current_participant) ? def.current_participant : order[0].id;
        stmt.encSetTurn.run({ id: def.id, state: 'berjalan', round: Math.max(1, def.round), current: cur });
      }
    }
  })();
  return ALL;
}

// ===== Data master milik dunia (tab "Data" DM): item & status =====
// DM campaign mana pun di dunia itu boleh mengubah; perubahan berlaku untuk SEMUA campaign di dunia itu.

/** Jalankan fungsi defs.js; DefError → ActionError (pesan untuk DM). */
function viaDefs(fn) {
  try { return fn(); } catch (err) {
    if (err instanceof defs.DefError) throw new ActionError(err.message);
    throw err;
  }
}

const KIND_LABEL = { item: 'Item', status: 'Status', skill: 'Skill', stat: 'Stat', bestiary: 'Bestiary', wiki: 'Note wiki', lore: 'Lore' };
const DEF_SAVE = {
  skill: (w, v, id) => skillEdit.save(w, v, id), stat: (w, v, id) => sheet.saveStat(w, v, id), bestiary: (w, v, id) => bestiary.save(w, v, id),
  wiki: (w, v, id) => wikiDb.save(w, v, id), lore: (w, v, id) => wikiDb.saveLore(w, v, id),
};
const DEF_REMOVE = {
  skill: (w, id) => skillEdit.remove(w, id), stat: (w, id) => sheet.removeStat(w, id), bestiary: (w, id) => bestiary.remove(w, id),
  wiki: (w, id) => { const title = wikiDb.remove(w, id, 'DM'); for (const x of ['', ':draf']) require('./collab').close(`${wikiDb.pageDoc(Number(id))}${x}`, 'Halaman ini baru saja dihapus.'); return title; }, lore: (w, id) => wikiDb.removeLore(w, id),
};
const DEF_IMPORT = {
  skill: (w, rows) => skillEdit.importRows(w, rows), stat: (w, rows) => sheet.importStats(w, rows), bestiary: (w, rows) => bestiary.importRows(w, rows),
  wiki: (w, rows) => wikiDb.importRows(w, rows), lore: (w, rows) => wikiDb.importLore(w, rows),
};

/** Tambah / ubah satu item, status, atau skill. p = { kind: 'item'|'status'|'skill', id?, values } */
function defSave(user, p) {
  requireDM(user);
  const w = wid(user);
  const r = viaDefs(() => (DEF_SAVE[p.kind] ? DEF_SAVE[p.kind](w, p.values || {}, p.id) : defs.save(p.kind, w, p.values || {}, p.id)));
  stmt.insertLog.run(cid(user), null, actorName(user), `Data ${KIND_LABEL[p.kind]} ${r.created ? 'ditambah' : 'diubah'}`, r.name);
  return { broadcast: ALL, world: w, message: `${KIND_LABEL[p.kind]} "${r.name}" ${r.created ? 'ditambahkan' : 'disimpan'}.`, data: { id: r.id } };
}

// Kolom yang boleh diubah massal (selain tag). Isi seperti nama/deskripsi sengaja tidak: harus satu per satu.
const BULK_COLS = {
  item: { table: 'item_defs', tags: true, cols: ['category', 'usable', 'consumable', 'price', 'loreVisibility', 'stackType'] },
  status: { cols: ['category', 'classes'] },
  skill: { table: 'skill_defs', tags: true, cols: ['learnable', 'learnCost', 'levelReq', 'learnClasses'] },
  bestiary: { table: 'enemy_defs', tags: true, cols: ['category', 'descVisibility'] },
};
const BULK_MAX = 500;

/**
 * Ubah satu kolom di banyak data sekaligus. Satu gagal = semua batal.
 * p = { kind, ids: number[], values: { kolom: nilai } } atau { kind, ids, tags: 'a, b', tagMode: 'add'|'remove' }
 */
function defBulk(user, p) {
  requireDM(user);
  const w = wid(user);
  const spec = Object.hasOwn(BULK_COLS, p.kind) ? BULK_COLS[p.kind] : null;
  if (!spec) throw new ActionError('Jenis data ini tidak bisa diubah massal.');
  const ids = [...new Set((Array.isArray(p.ids) ? p.ids : []).map(Number).filter(Number.isInteger))];
  if (!ids.length) throw new ActionError('Belum ada yang dipilih.');
  if (ids.length > BULK_MAX) throw new ActionError(`Terlalu banyak (maks. ${BULK_MAX} sekaligus).`);
  const splitTags = (t) => String(t ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  let valuesOf;
  let what;
  if (p.tagMode) {
    const tags = splitTags(p.tags);
    if (!spec.tags || !['add', 'remove'].includes(p.tagMode)) throw new ActionError('Tag tidak bisa diubah massal di sini.');
    if (!tags.length) throw new ActionError('Tulis tag-nya dulu.');
    const cur = db.prepare(`SELECT tags FROM ${spec.table} WHERE id = ?`);
    const low = new Set(tags.map((t) => t.toLowerCase()));
    valuesOf = (id) => {
      const rest = splitTags(cur.get(id)?.tags).filter((t) => !low.has(t.toLowerCase()));
      return { tags: (p.tagMode === 'add' ? [...rest, ...tags] : rest).join(', ') };
    };
    what = `tag ${p.tagMode === 'add' ? '+' : '−'} ${tags.join(', ')}`;
  } else {
    const values = Object.fromEntries(spec.cols.filter((c) => p.values && Object.hasOwn(p.values, c)).map((c) => [c, p.values[c]]));
    if (!Object.keys(values).length) throw new ActionError('Pilih kolom yang mau diubah.');
    valuesOf = () => values;
    what = Object.entries(values).map(([k, v]) => `${k} = ${v === true ? 'Ya' : v === false ? 'Tidak' : String(v ?? '').slice(0, 60) || '(kosong)'}`).join(', ');
  }
  const names = db.transaction(() => ids.map((id) => viaDefs(() => (DEF_SAVE[p.kind] ? DEF_SAVE[p.kind](w, valuesOf(id), id) : defs.save(p.kind, w, valuesOf(id), id))).name))();
  stmt.insertLog.run(cid(user), null, actorName(user), `Data ${KIND_LABEL[p.kind]} diubah massal`, `${names.length} data, ${what}: ${names.slice(0, 10).join(', ')}${names.length > 10 ? ', …' : ''}`);
  return { broadcast: ALL, world: w, message: `${names.length} ${KIND_LABEL[p.kind].toLowerCase()} diubah.` };
}

/** Hapus satu item atau status dari daftar dunia (isi inventori/status aktif tetap ada). */
function defDelete(user, p) {
  requireDM(user);
  const w = wid(user);
  const name = viaDefs(() => (DEF_REMOVE[p.kind] ? DEF_REMOVE[p.kind](w, p.id) : defs.remove(p.kind, w, p.id)));
  stmt.insertLog.run(cid(user), null, actorName(user), `Data ${KIND_LABEL[p.kind]} dihapus`, name);
  return { broadcast: ALL, world: w, message: `${KIND_LABEL[p.kind]} "${name}" dihapus dari daftar.` };
}

/** Impor banyak baris (dari CSV, sudah diurai di browser). p = { kind, rows: [{ Nama, Efek, … }] } */
function defImport(user, p) {
  requireDM(user);
  const w = wid(user);
  const r = viaDefs(() => (DEF_IMPORT[p.kind] ? DEF_IMPORT[p.kind](w, p.rows) : defs.importRows(p.kind, w, p.rows)));
  if (!r.added && !r.updated) throw new ActionError(`Tidak ada yang masuk. ${r.errors.slice(0, 5).join('; ')}`);
  stmt.insertLog.run(cid(user), null, actorName(user), `Impor ${KIND_LABEL[p.kind]}`, `${r.added} baru, ${r.updated} diperbarui${r.errors.length ? `, ${r.errors.length} dilewati` : ''}`);
  const more = r.errors.length ? ` Dilewati ${r.errors.length}: ${r.errors.slice(0, 5).join('; ')}${r.errors.length > 5 ? '; …' : ''}` : '';
  return { broadcast: ALL, world: w, message: `Impor selesai: ${r.added} baru, ${r.updated} diperbarui.${more}`, data: r };
}

// ===== Skill milik karakter & level (DM, tahap 3c) =====

const skillLabel = (s) => `${s.name}${s.source === 'extra' ? ' (Unlockable Skill)' : ''}`;

/** DM memberi skill ke karakter. Unlockable Skill hanya kalau level karakter sudah cukup. p = { charId, skillId } */
function skillGrant(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const s = charSkills.worldSkill(ch, p.skillId);
  if (!s) throw new ActionError('Skill tidak ditemukan.');
  if (charSkills.ownedSkill(ch, s.id)) throw new ActionError(`${ch.char_name || ch.id} sudah punya ${s.name}.`);
  if (s.source === 'extra' && s.levelReq != null && ch.level < s.levelReq) {
    throw new ActionError(`${s.name} butuh Level ${s.levelReq} (sekarang Level ${ch.level}).`);
  }
  charSkills.q.grant.run(ch.id, s.id, 'dm', 0);
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Skill baru', skillLabel(s));
  return ch.id;
}

/** DM mencabut skill yang DIBERIKAN DM (skill yang dipelajari: lewat respec). p = { charId, skillId } */
function skillRevoke(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const row = charSkills.q.ownedOne.get(ch.id, Number(p.skillId));
  if (!row) throw new ActionError('Skill ini bukan pemberian DM (skill class tidak bisa dicabut; kunci saja).');
  if (row.origin !== 'dm') throw new ActionError('Skill yang dipelajari dicabut lewat Respec (skill point kembali).');
  const s = charSkills.worldSkill(ch, row.skill_id);
  charSkills.q.revoke.run(ch.id, row.skill_id);
  charSkills.q.lockDel.run(ch.id, row.skill_id);
  charUpgrades.q.delEx.run(ch.id, row.skill_id);
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Skill dicabut', s ? skillLabel(s) : `#${row.skill_id}`);
  return ch.id;
}

/** DM mengunci / membuka satu skill untuk satu karakter. state: 'locked' | 'open' | null (ikut syarat level). */
function skillLock(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const s = charSkills.ownedSkill(ch, p.skillId);
  if (!s) throw new ActionError('Karakter ini tidak punya skill itu.');
  const state = p.state === 'locked' || p.state === 'open' ? p.state : null;
  if (state) charSkills.q.lockSet.run(ch.id, s.id, state); else charSkills.q.lockDel.run(ch.id, s.id);
  const text = { locked: 'Skill dikunci', open: 'Skill dibuka', null: 'Skill ikut syarat level' }[String(state)];
  stmt.insertLog.run(cid(user), ch.id, actorName(user), text, s.name);
  return ch.id;
}

/**
 * Upgrade skill satu karakter (char-upgrades.js). p = { charId, skillId, featKey: 'A'|'B'|null } · { charId, skillId, text } = tambah
 * upgrade bebas · { charId, skillId, removeId } = hapus upgrade bebas · { charId, skillId, ex: true|false } = ambil / lepas versi upgrade (Ex).
 * Ex hanya bisa diambil kalau skill dasarnya sudah dimiliki (dan tidak terkunci) dan level cukup. TODO(rules): harga skill point-nya (menunggu Vnan).
 */
function skillUpgrade(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const s = charSkills.ownedSkill(ch, p.skillId);
  if (!s && p.ex) {
    const base = charSkills.worldSkill(ch, p.skillId);
    if (base && base.ex) throw new ActionError(`${ch.char_name || ch.id} belum punya ${base.name}. Ambil itu dulu sebelum upgrade ke ${base.ex.name}.`);
  }
  if (!s) throw new ActionError('Karakter ini tidak punya skill itu.');
  let action; let text;
  return db.transaction(() => {
    if (p.removeId != null) {
      const r = charUpgrades.q.one.get(Number(p.removeId), ch.id);
      if (!r || r.kind !== 'custom' || r.skill_id !== s.id) throw new ActionError('Upgrade tidak ditemukan.');
      charUpgrades.q.del.run(r.id);
      action = 'Upgrade dilepas'; text = r.text;
    } else if (p.ex !== undefined) {
      if (!s.ex) throw new ActionError(`${s.name} tidak punya versi upgrade.`);
      if (!!p.ex === s.ex.taken) return ch.id;
      if (p.ex && s.locked) throw new ActionError(`${s.name} masih terkunci untuk karakter ini.`);
      if (p.ex && !s.ex.levelOk) throw new ActionError(`${s.ex.name} butuh Level ${s.ex.level} (sekarang Level ${ch.level}).`);
      charUpgrades.q.delEx.run(ch.id, s.id);
      if (p.ex) charUpgrades.q.add.run(ch.id, s.id, 'ex', '', '');
      action = p.ex ? 'Upgrade skill' : 'Upgrade dilepas'; text = s.ex.name;
    } else if (p.text !== undefined) {
      text = cleanText(p.text, 300, 'Isi upgrade');
      if (charUpgrades.q.count.get(ch.id, s.id).n >= 10) throw new ActionError('Maksimal 10 upgrade per skill.');
      charUpgrades.q.add.run(ch.id, s.id, 'custom', '', text);
      action = 'Upgrade skill';
    } else {
      const key = p.featKey || null;
      if (key === s.featKey) return ch.id;
      const keys = charSkills.viewFor(ch).feats.filter((f) => f.skill === s.id).flatMap((f) => f.keys);
      const hit = key && keys.find((k) => k.key === key);
      if (key && !hit) throw new ActionError('Feat Key itu tidak ada di skill ini.');
      charUpgrades.q.delFeat.run(ch.id, s.id);
      if (key) charUpgrades.q.add.run(ch.id, s.id, 'feat', key, '');
      action = key ? 'Feat aktif' : 'Feat dilepas'; text = key ? `Key ${key} ${hit.text}`.slice(0, 200) : `Key ${s.featKey}`;
    }
    stmt.insertLog.run(cid(user), ch.id, actorName(user), action, `${s.name}: ${text}`);
    return ch.id;
  })();
}

/**
 * DM mengubah level karakter. TODO(rules): HP/MP max tidak berubah otomatis (aturan naik level belum ada).
 * p = { charId, level } atau { charId, delta }
 */
function charLevel(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const level = p.delta != null ? ch.level + parseIntIn(p.delta, -98, 98, 'Perubahan level') : parseIntIn(p.level, 1, 99, 'Level');
  if (level < 1 || level > 99) throw new ActionError('Level harus 1–99.');
  if (level === ch.level) return ch.id;
  charSkills.q.setLevel.run(level, ch.id);
  stmt.insertLog.run(cid(user), ch.id, actorName(user), level > ch.level ? 'Naik level' : 'Turun level', `Level ${ch.level} → ${level}`);
  return ch.id;
}

// ===== Skill point & "Pelajari skill" (tahap 3d) =====

/** DM mengubah skill point karakter. p = { charId, value, mode: 'delta'|'set' } */
function skillPoints(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const v = parseIntIn(p.value, -999, 999, 'Skill point');
  const after = p.mode === 'set' ? v : ch.skill_points + v;
  if (after < 0 || after > 999) throw new ActionError('Skill point harus 0–999.');
  if (after === ch.skill_points) return ch.id;
  charSkills.q.setPoints.run(after, ch.id);
  const d = after - ch.skill_points;
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Skill point', `${d > 0 ? '+' : ''}${d} poin (${ch.skill_points} → ${after})`);
  return ch.id;
}

/** Urutan skill di kartu (pemain untuk karakternya sendiri, atau DM). p = { charId, ids: [skill id, ...] } (kosong = bawaan) */
function skillOrder(user, p) {
  const ch = charIn(user, p.charId);
  if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');
  if (!Array.isArray(p.ids) || p.ids.length > 300) throw new ActionError('Urutan tidak valid.');
  const owned = new Set(charSkills.viewFor(ch).skills.map((s) => s.id));
  const ids = [...new Set(p.ids.map(Number))].filter((id) => owned.has(id));
  charSkills.q.setOrder.run(ids.length ? JSON.stringify(ids) : '', ch.id);
  return ch.id;
}

/** Periksa daftar skill yang mau dipelajari; mengembalikan { list, cost }. */
function checkLearn(ch, ids) {
  if (!Array.isArray(ids) || !ids.length) throw new ActionError('Pilih minimal satu skill.');
  if (ids.length > 20) throw new ActionError('Terlalu banyak skill sekaligus.');
  const avail = new Map(charSkills.learnableFor(ch).map((s) => [s.id, s]));
  const list = [...new Set(ids.map(Number))].map((id) => {
    const s = avail.get(id);
    if (!s) throw new ActionError('Ada skill yang tidak bisa dipelajari (sudah dimiliki atau tidak tersedia).');
    if (!s.levelOk) throw new ActionError(`${s.name} butuh Level ${s.levelReq}.`);
    return s;
  });
  const cost = list.reduce((a, s) => a + s.cost, 0);
  if (cost > ch.skill_points) throw new ActionError(`Skill point tidak cukup (butuh ${cost}, punya ${ch.skill_points}).`);
  return { list, cost };
}

/** Pemain meminta mempelajari skill (menunggu DM). Satu permintaan menunggu per karakter. p = { skillIds, note? } */
function skillRequest(user, p) {
  if (user.role !== 'Pemain') throw new ActionError('Hanya pemain yang mengirim permintaan (DM memakai "Beri skill" di kartu).');
  const ch = charIn(user, user.char_id);
  if (charSkills.q.reqPendingOf.get(ch.id)) throw new ActionError('Masih ada permintaan yang menunggu DM. Batalkan dulu kalau mau mengganti.');
  const { list, cost } = checkLearn(ch, p.skillIds);
  const note = String(p.note ?? '').trim().slice(0, 300);
  const names = list.map((s) => s.name).join(', ');
  charSkills.q.reqInsert.run(cid(user), ch.id, JSON.stringify(list.map((s) => s.id)), names, cost, note);
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Minta pelajari skill', `${names} (${cost} poin)`);
  return { broadcast: ch.id, message: 'Permintaan dikirim ke DM.' };
}

/** Pemain membatalkan permintaannya yang masih menunggu. */
function skillRequestCancel(user, p) {
  const r = charSkills.q.reqGet.get(Number(p.id));
  if (!r || r.campaign_id !== cid(user) || r.state !== 'pending') throw new ActionError('Permintaan tidak ditemukan.');
  if (user.role === 'Pemain' && r.char_id !== user.char_id) throw new ActionError('Bukan permintaanmu.');
  charSkills.q.reqResolve.run('cancelled', '', r.id);
  stmt.insertLog.run(cid(user), r.char_id, actorName(user), 'Permintaan skill dibatalkan', r.names);
  return r.char_id;
}

/** DM menyetujui / menolak permintaan skill. Disetujui: poin dikurangi, skill menempel (asal "dipelajari"). p = { id, approve, note? } */
function skillRequestResolve(user, p) {
  requireDM(user);
  const r = charSkills.q.reqGet.get(Number(p.id));
  if (!r || r.campaign_id !== cid(user) || r.state !== 'pending') throw new ActionError('Permintaan tidak ditemukan atau sudah diputuskan.');
  const ch = charIn(user, r.char_id);
  const dmNote = String(p.note ?? '').trim().slice(0, 300);
  if (!p.approve) {
    charSkills.q.reqResolve.run('rejected', dmNote, r.id);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Permintaan skill ditolak', `${r.names}${dmNote ? ` — ${dmNote}` : ''}`);
    return ch.id;
  }
  const { list, cost } = checkLearn(ch, JSON.parse(r.skill_ids)); // diperiksa ulang (level / poin / skill bisa berubah)
  db.transaction(() => {
    for (const s of list) charSkills.q.grant.run(ch.id, s.id, 'learn', s.cost);
    charSkills.q.setPoints.run(ch.skill_points - cost, ch.id);
    charSkills.q.reqResolve.run('approved', dmNote, r.id);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Mempelajari skill', `${list.map((s) => s.name).join(', ')} (−${cost} poin, sisa ${ch.skill_points - cost})`);
  })();
  return ch.id;
}

/** Respec oleh DM: cabut skill yang DIPELAJARI, skill point dikembalikan. p = { charId, skillId } */
function skillRespec(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const row = charSkills.q.ownedOne.get(ch.id, Number(p.skillId));
  if (!row || row.origin !== 'learn') throw new ActionError('Respec hanya untuk skill yang dipelajari dengan skill point.');
  const s = charSkills.worldSkill(ch, row.skill_id);
  db.transaction(() => {
    charSkills.q.revoke.run(ch.id, row.skill_id);
    charSkills.q.lockDel.run(ch.id, row.skill_id);
    charUpgrades.q.delEx.run(ch.id, row.skill_id);
    charSkills.q.setPoints.run(ch.skill_points + row.cost_paid, ch.id);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Respec skill', `${s ? s.name : `#${row.skill_id}`} (+${row.cost_paid} poin, jadi ${ch.skill_points + row.cost_paid})`);
  })();
  return ch.id;
}

/** Skill yang hilang dari Class Lists/Sheet → sambungkan ke skill lain (ganti nama). p = { fromId, toId } */
function skillLink(user, p) {
  requireDM(user);
  const w = wid(user);
  const r = viaDefs(() => skillEdit.link(w, p.fromId, p.toId));
  stmt.insertLog.run(cid(user), null, actorName(user), 'Skill disambungkan', `${r.from} → ${r.to}`);
  return { broadcast: ALL, world: w, message: `"${r.from}" disambungkan ke "${r.to}".` };
}

/** Salin skill jadi skill buatan DM (bisa diedit bebas). p = { id } */
function skillCopy(user, p) {
  requireDM(user);
  const w = wid(user);
  const r = viaDefs(() => skillEdit.copy(w, p.id));
  stmt.insertLog.run(cid(user), null, actorName(user), 'Data Skill ditambah', `${r.name} (salinan)`);
  return { broadcast: ALL, world: w, message: `Salinan "${r.name}" dibuat (skill buatan DM).`, data: { id: r.id } };
}

// ===== Lore terkunci & item berevolusi (DM) =====

/**
 * Buka / kunci lagi lore item yang "terkunci" (setelah trigger/event).
 * p = { itemId, charId? (kosong = seluruh campaign), unlock: true|false }
 */
function loreUnlock(user, p) {
  requireDM(user);
  const def = defs.items(wid(user)).find((i) => i.id === Number(p.itemId));
  if (!def) throw new ActionError('Item tidak ditemukan.');
  if (!def.lore) throw new ActionError(`${def.name} tidak punya lore.`);
  const ch = p.charId ? charIn(user, p.charId) : null;
  const on = p.unlock !== false;
  db.transaction(() => {
    defs.setLoreUnlocked(cid(user), ch ? ch.id : null, def.id, on);
    const what = `${on ? 'Lore terbuka' : 'Lore dikunci lagi'}: ${def.name}`;
    if (ch) stmt.insertLog.run(cid(user), ch.id, actorName(user), what, '');
    else for (const c of stmt.activeChars.all(cid(user))) stmt.insertLog.run(cid(user), c.id, actorName(user), what, 'untuk semua');
  })();
  return { broadcast: ALL, message: `${on ? 'Lore dibuka' : 'Lore dikunci lagi'}: ${def.name}${ch ? ` (${charLabel(ch)})` : ' (semua pemain)'}.` };
}

/**
 * Item berevolusi (DM memicu setelah syaratnya terpenuhi): semua jumlah item itu di inventori karakter
 * berganti jadi item "Berevolusi Jadi". Lore item baru otomatis terbuka untuk karakter itu.
 * p = { charId, item }
 */
function itemEvolve(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const w = wid(user);
  const from = defs.getItem(w, cleanText(p.item, 60, 'Item'));
  if (!from || !from.evolvesTo) throw new ActionError('Item ini tidak punya bentuk evolusi.');
  const to = defs.getItem(w, from.evolvesTo);
  if (!to) throw new ActionError(`Item "${from.evolvesTo}" belum ada di daftar item. Tambahkan dulu di tab Data.`);
  db.transaction(() => {
    const row = stmt.invGet.get(ch.id, from.name);
    if (!row || row.qty < 1) throw new ActionError(`${charLabel(ch)} tidak punya ${from.name}.`);
    const have = stmt.invGet.get(ch.id, to.name)?.qty || 0;
    requireSlots(ch, { [from.name]: 0, [to.name]: have + row.qty });
    stmt.invDelete.run(ch.id, from.name);
    stmt.invSet.run(ch.id, to.name, have + row.qty);
    if (to.lore && to.loreVisibility === 'terkunci') defs.setLoreUnlocked(cid(user), ch.id, to.id, true);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), `Evolusi: ${from.name} → ${to.name}`, `×${row.qty}`);
  })();
  return { broadcast: ch.id, message: `${from.name} berevolusi jadi ${to.name}.` };
}

// ===== Campaign =====
// Setiap DM boleh membuat campaign baru (dapat kode DM baru untuk campaign itu). Admin mengelola semua campaign.

// ===== Lembar karakter (tahap 4): stat, deskripsi, catatan DM, dompet =====

/** Singkatan mata uang campaign user (mis. "G"). */
function moneyShort(user) {
  const c = stmt.campGet.get(cid(user));
  return (c && (c.currency_short || c.currency_name)) || 'G';
}

/** Salin daftar stat dari dunia lain (yang namanya belum ada). p = { fromWorld } */
function statCopyWorld(user, p) {
  requireDM(user);
  const w = wid(user);
  const from = stmt.worldGet.get(Number(p.fromWorld));
  const r = viaDefs(() => sheet.copyStatsFrom(w, from ? from.id : -1));
  stmt.insertLog.run(cid(user), null, actorName(user), 'Impor Stat', `dari dunia ${from.name}: ${r.added} baru${r.skipped ? `, ${r.skipped} sudah ada` : ''}`);
  return { broadcast: ALL, world: w, message: `Dari "${from.name}": ${r.added} stat ditambahkan${r.skipped ? `, ${r.skipped} sudah ada (tidak diubah)` : ''}.` };
}

/** DM mengubah nilai stat karakter. p = { charId, statId, value, mode: 'delta'|'set' } */
function statSet(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const r = viaDefs(() => sheet.setStat(ch, p.statId, p.value, p.mode));
  if (r.after === r.before) return ch.id;
  const d = r.after - r.before;
  stmt.insertLog.run(cid(user), ch.id, actorName(user), `Ubah ${r.stat.short || r.stat.name}`, `${d > 0 ? '+' : ''}${d} (${r.before} → ${r.after})`);
  return ch.id;
}

/**
 * Teks karakter. field 'descr' = deskripsi (pemain untuk karakternya sendiri, atau DM; terlihat party),
 * 'dmNotes' = catatan DM (DM saja; tidak pernah dikirim ke pemain). p = { charId, field, text }
 */
function charText(user, p) {
  const ch = charIn(user, p.charId);
  const text = String(p.text ?? '').replace(/\r\n?/g, '\n').trim();
  if (text.length > 2000) throw new ActionError('Teks terlalu panjang (maks. 2000 karakter).');
  if (p.field === 'dmNotes') {
    requireDM(user);
    sheet.q.setDmNotes.run(text, ch.id);
    return DM_ONLY;
  }
  if (p.field !== 'descr') throw new ActionError('Bagian tidak dikenal.');
  if (!canEdit(user, ch.id)) throw new ActionError('Tidak boleh mengubah karakter ini.');
  if (text === ch.descr) return ch.id;
  sheet.q.setDescr.run(text, ch.id);
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Deskripsi diubah', charLabel(ch));
  return ALL; // terlihat di tab Party pemain lain
}

/** DM mengganti nama karakter & nama pemain. Data lain terhubung lewat ID, jadi tidak ikut berubah. p = { charId, charName, playerName } */
function charRename(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const charName = cleanText(p.charName, 60, 'Nama karakter');
  const playerName = String(p.playerName ?? ch.player_name).trim().slice(0, 60);
  const changes = [];
  if (charName !== ch.char_name) changes.push(`${charLabel(ch)} → ${charName}`);
  if (playerName !== ch.player_name) changes.push(`pemain: ${ch.player_name || '—'} → ${playerName || '—'}`);
  if (!changes.length) return DM_ONLY;
  db.transaction(() => {
    stmt.setNames.run(charName, playerName, ch.id);
    stmt.insertLog.run(cid(user), ch.id, 'DM', 'Nama diubah', changes.join(' · '));
  })();
  return ALL;
}

/**
 * Rencana ganti class (belum mengubah apa pun). TODO(rules): belum ada aturan resmi; keputusan sementara pemilik repo 2026-11-30:
 * HP/MP max = angka class baru (nilai sekarang hanya diturunkan kalau melebihi), skill bawaan ikut class baru,
 * status khusus class lama dilepas, skill dipelajari dilepas + poin kembali (kecuali keepLearned), pemberian DM tetap.
 */
function classPlan(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const world = worldOf(cid(user));
  const cls = openClass(p.cls, world);
  if (cls.name === ch.class) throw new ActionError(`Class-nya sudah ${cls.name}.`);
  const keepLearned = p.keepLearned === true;
  const learned = keepLearned ? [] : charSkills.q.owned.all(ch.id).filter((r) => r.origin === 'learn');
  const releasedIds = new Set(learned.map((r) => r.skill_id));
  const before = charSkills.viewFor(ch).skills;
  const after = charSkills.viewFor({ ...ch, class: cls.name }).skills.filter((s) => !releasedIds.has(s.id));
  const nameIn = (list, other) => { const ids = new Set(other.map((s) => s.id)); return list.filter((s) => !ids.has(s.id)).map((s) => s.name); };
  const statuses = stmt.statusFor.all('char', ch.id).filter((r) => {
    const only = defs.getStatus(world, r.status)?.classes || [];
    return only.length && !only.includes(cls.name);
  });
  const points = Math.min(999, ch.skill_points + learned.reduce((a, r) => a + r.cost_paid, 0));
  return {
    ch, cls, learned, statuses,
    summary: {
      from: ch.class, to: cls.name,
      hp: Math.min(ch.hp, cls.hpMax), hpMax: cls.hpMax, // Spell Charge: MP lama dibiarkan (tidak tampil), Charge tidak berubah.
      ...(skills.usesCharge(world) ? { charge: true, mp: ch.mp, mpMax: ch.mp_max } : { mp: Math.min(ch.mp, cls.mpMax), mpMax: cls.mpMax }),
      old: { hp: ch.hp, hpMax: ch.hp_max, mp: ch.mp, mpMax: ch.mp_max },
      lost: nameIn(before, after), gained: nameIn(after, before),
      statuses: statuses.map((r) => r.status),
      refund: points - ch.skill_points, points,
      pendingRequest: !!charSkills.q.reqPendingOf.get(ch.id),
    },
  };
}

/** DM mengganti class karakter. p = { charId, cls, keepLearned } */
function charClass(user, p) {
  const { ch, cls, learned, statuses, summary } = classPlan(user, p);
  db.transaction(() => {
    stmt.setClass.run({ id: ch.id, cls: cls.name, hp: summary.hp, hpMax: summary.hpMax, mp: summary.mp, mpMax: summary.mpMax });
    for (const r of learned) { charSkills.q.revoke.run(ch.id, r.skill_id); charSkills.q.lockDel.run(ch.id, r.skill_id); charUpgrades.q.delEx.run(ch.id, r.skill_id); }
    if (summary.refund) charSkills.q.setPoints.run(summary.points, ch.id);
    for (const r of statuses) stmt.statusDelete.run(r.id);
    const pending = charSkills.q.reqPendingOf.get(ch.id);
    if (pending) charSkills.q.reqResolve.run('rejected', 'Class diganti. Ajukan lagi kalau masih mau.', pending.id);
    const parts = [`${summary.from} → ${summary.to}`, `HP max ${summary.hpMax}`, ...(summary.charge ? [] : [`MP max ${summary.mpMax}`])];
    if (summary.refund) parts.push(`+${summary.refund} skill point kembali`);
    if (statuses.length) parts.push(`status dilepas: ${summary.statuses.join(', ')}`);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Ganti class', parts.join(' · '));
  })();
  return ALL;
}

/** DM menampilkan / menyembunyikan halaman karakter di wiki dunia. p = { charId, hidden } */
function charWikiHidden(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const hidden = p.hidden === true;
  sheet.q.setWikiHidden.run(hidden ? 1 : 0, ch.id);
  stmt.insertLog.run(cid(user), null, actorName(user), hidden ? 'Disembunyikan dari wiki' : 'Ditampilkan di wiki', charLabel(ch));
  return DM_ONLY;
}

/** DM mengubah isi dompet (boleh minus = utang). p = { charId, value, mode: 'delta'|'set' } */
function walletAdjust(user, p) {
  requireDM(user);
  const ch = charIn(user, p.charId);
  const v = parseIntIn(p.value, -9999999, 9999999, 'Jumlah');
  const after = p.mode === 'set' ? v : ch.wallet + v;
  if (Math.abs(after) > 99999999) throw new ActionError('Jumlah terlalu besar.');
  if (after === ch.wallet) return ch.id;
  sheet.q.setWallet.run(after, ch.id);
  const d = after - ch.wallet;
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Dompet', `${d > 0 ? '+' : ''}${d} ${moneyShort(user)} (${ch.wallet} → ${after})`);
  return ch.id;
}

const MAX_WALLET_PENDING = 5;

/**
 * Pemain mengajukan pemakaian uang → menunggu DM. kind 'bayar' (mis. beli di toko) atau 'kirim' (ke karakter lain).
 * Boleh membuat saldo minus (utang) — DM yang memutuskan. p = { kind, amount, toChar?, note? }
 */
function walletRequest(user, p) {
  if (user.role !== 'Pemain') throw new ActionError('Hanya pemain yang mengajukan (DM mengubah dompet langsung di kartu).');
  const ch = charIn(user, user.char_id);
  if (p.kind !== 'bayar' && p.kind !== 'kirim') throw new ActionError('Jenis tidak dikenal.');
  const amount = parseIntIn(p.amount, 1, 9999999, 'Jumlah');
  const note = String(p.note ?? '').trim().slice(0, 300);
  let to = null;
  if (p.kind === 'kirim') {
    to = charIn(user, p.toChar);
    if (to.id === ch.id) throw new ActionError('Pilih karakter lain.');
    if (to.archived) throw new ActionError('Karakter itu diarsipkan.');
  } else if (!note) throw new ActionError('Tulis untuk apa uangnya dipakai.');
  if (sheet.q.reqPendingOf.all(ch.id).length >= MAX_WALLET_PENDING) throw new ActionError(`Masih ada ${MAX_WALLET_PENDING} pengajuan menunggu DM.`);
  sheet.q.reqInsert.run(cid(user), ch.id, p.kind, to ? to.id : null, amount, note);
  const what = to ? `Kirim ${amount} ${moneyShort(user)} ke ${charLabel(to)}` : `Bayar ${amount} ${moneyShort(user)}`;
  stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Ajukan pemakaian uang', `${what}${note ? ` — ${note}` : ''}`);
  return { broadcast: ch.id, message: 'Pengajuan dikirim ke DM.' };
}

/** Pemain membatalkan pengajuannya (atau DM). p = { id } */
function walletRequestCancel(user, p) {
  const r = sheet.q.reqGet.get(Number(p.id));
  if (!r || r.campaign_id !== cid(user) || r.state !== 'pending') throw new ActionError('Pengajuan tidak ditemukan.');
  if (user.role === 'Pemain' && r.char_id !== user.char_id) throw new ActionError('Bukan pengajuanmu.');
  sheet.q.reqResolve.run('cancelled', '', r.id);
  return r.char_id;
}

/** DM menyetujui / menolak pengajuan uang. Disetujui: dompet berkurang (boleh minus); kirim → penerima bertambah. p = { id, approve, note? } */
function walletRequestResolve(user, p) {
  requireDM(user);
  const r = sheet.q.reqGet.get(Number(p.id));
  if (!r || r.campaign_id !== cid(user) || r.state !== 'pending') throw new ActionError('Pengajuan tidak ditemukan atau sudah diputuskan.');
  const ch = charIn(user, r.char_id);
  const dmNote = String(p.note ?? '').trim().slice(0, 300);
  const cur = moneyShort(user);
  const out = sheet.walletReqOut(r);
  const what = r.kind === 'kirim' ? `Kirim ${r.amount} ${cur} ke ${out.toName}` : `Bayar ${r.amount} ${cur}${r.note ? ` (${r.note})` : ''}`;
  if (!p.approve) {
    sheet.q.reqResolve.run('rejected', dmNote, r.id);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Pengajuan uang ditolak', `${what}${dmNote ? ` — ${dmNote}` : ''}`);
    return ch.id;
  }
  let to = null;
  if (r.kind === 'kirim') {
    to = stmt.getChar.get(r.to_char);
    if (!to || to.campaign_id !== ch.campaign_id || to.archived) throw new ActionError('Penerima sudah tidak ada / diarsipkan. Tolak pengajuan ini.');
  }
  db.transaction(() => {
    sheet.q.setWallet.run(ch.wallet - r.amount, ch.id);
    sheet.q.reqResolve.run('approved', dmNote, r.id);
    stmt.insertLog.run(cid(user), ch.id, actorName(user), 'Uang keluar', `${what}: −${r.amount} ${cur} (${ch.wallet} → ${ch.wallet - r.amount})${dmNote ? ` — ${dmNote}` : ''}`);
    if (to) {
      sheet.q.setWallet.run(to.wallet + r.amount, to.id);
      stmt.insertLog.run(cid(user), to.id, actorName(user), 'Uang masuk', `dari ${charLabel(ch)}: +${r.amount} ${cur} (${to.wallet} → ${to.wallet + r.amount})${r.note ? ` — ${r.note}` : ''}`);
    }
  })();
  return to ? ALL : ch.id;
}

// Penanda: perubahan hanya perlu dikirim ke halaman Admin.
const ADMIN = Symbol('admin');

function requireAdmin(user) {
  if (user.role !== 'Admin') throw new ActionError('Hanya Admin yang boleh melakukan ini.');
}

/** Buat campaign baru + kode DM-nya. Hasil: { data: { id, code } } (kode tampil sekali di layar pembuat). */
function campaignCreate(user, p) {
  if (user.role !== 'DM' && user.role !== 'Admin') throw new ActionError('Hanya DM atau Admin yang boleh membuat campaign.');
  const name = cleanText(p.name, 60, 'Nama campaign');
  return db.transaction(() => {
    // Dunia: "new" = dunia baru (nama dari worldName, bawaan = nama campaign); id dunia; kosong = dunia campaign DM ini.
    let worldId;
    if (p.world === 'new') worldId = stmt.worldInsert.run(cleanText(p.worldName || name, 60, 'Nama dunia')).lastInsertRowid;
    else if (p.world != null && p.world !== '') {
      const w = stmt.worldGet.get(Number(p.world));
      // DM hanya boleh memilih dunianya sendiri (atau dunia baru); Admin boleh dunia mana pun.
      if (!w || (user.role !== 'Admin' && w.id !== wid(user))) throw new ActionError('Dunia tidak ditemukan.');
      worldId = w.id;
    } else if (user.role === 'Admin') throw new ActionError('Pilih dunia untuk campaign ini.');
    else worldId = wid(user);
    const id = stmt.campInsert.run(name, worldId).lastInsertRowid;
    const code = newUniqueCode('DM');
    stmt.insertAccess.run(code, 'DM', id, null);
    ensureDefaultEncounter(id);
    stmt.insertLog.run(id, null, actorName(user), 'Campaign dibuat', name);
    if (user.campaign_id != null) stmt.insertLog.run(user.campaign_id, null, actorName(user), 'Campaign baru dibuat', name);
    return { broadcast: user.role === 'Admin' ? ADMIN : DM_ONLY, message: `Campaign "${name}" dibuat.`, data: { id, code } };
  })();
}

/**
 * Ubah campaign: nama & mata uang (DM campaign itu atau Admin), arsip (Admin saja).
 * Campaign diarsipkan → semua kode login campaign itu tidak bisa dipakai (dicek di db.js).
 */
/**
 * Admin: nyalakan / matikan wiki tamu satu dunia. slug kosong = mati; selain itu huruf kecil, angka, tanda minus (3–40).
 * Wiki tamu = hanya baca, tanpa login (server.js wikiViewer → guest).
 */
function worldGuest(user, p) {
  if (user.role !== 'Admin') throw new ActionError('Hanya Admin.');
  const id = Number(p.id);
  const w = stmt.worldAll.all().find((x) => x.id === id);
  if (!w) throw new ActionError('Dunia tidak ditemukan.');
  const slug = String(p.slug ?? '').trim().toLowerCase();
  if (slug && !/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) throw new ActionError('Alamat tamu: 3–40 huruf kecil, angka, atau tanda minus (tidak di awal/akhir).');
  const other = slug ? stmt.worldByGuest.get(slug) : null;
  if (other && other.id !== id) throw new ActionError(`Alamat "${slug}" sudah dipakai dunia ${other.name}.`);
  stmt.worldSetGuest.run(slug || null, id);
  return { broadcast: ADMIN, message: slug ? `Wiki tamu dunia ${w.name} menyala: /tamu/${slug}` : `Wiki tamu dunia ${w.name} dimatikan.` };
}

/** Kategori campaign: pilihan tetap (huruf besar/kecil disamakan) atau teks sendiri maks. 20 huruf; '' = kosong. */
const CAMP_CATEGORIES = ['Homebrew', 'Official', 'One-shot'];
function cleanCategory(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (s.length > 20) throw new ActionError('Kategori maks. 20 huruf.');
  return CAMP_CATEGORIES.find((x) => x.toLowerCase() === s.toLowerCase()) || s;
}

function campaignEdit(user, p) {
  let id;
  if (user.role === 'Admin') id = Number(p.id);
  else { requireDM(user); id = cid(user); }
  const c = stmt.campGet.get(id);
  if (!c) throw new ActionError('Campaign tidak ditemukan.');
  const next = {
    id: c.id,
    name: p.name === undefined ? c.name : cleanText(p.name, 60, 'Nama campaign'),
    currency_name: p.currencyName === undefined ? c.currency_name : cleanText(p.currencyName, 20, 'Nama mata uang'),
    currency_short: p.currencyShort === undefined ? c.currency_short : cleanText(p.currencyShort, 5, 'Singkatan mata uang'),
    category: p.category === undefined ? c.category : cleanCategory(p.category),
    archived: c.archived,
    // Item box & harga istirahat (Saturation); kosong / tidak dikirim = tetap.
    inv_slots: p.invSlots == null || p.invSlots === '' ? c.inv_slots : parseIntIn(p.invSlots, 0, 200, 'Slot inventory'),
    rest_cost: p.restCost == null || p.restCost === '' ? c.rest_cost : parseIntIn(p.restCost, 0, 999, 'Harga Rest'),
    long_rest_cost: p.longRestCost == null || p.longRestCost === '' ? c.long_rest_cost : parseIntIn(p.longRestCost, 0, 999, 'Harga Long Rest'),
  };
  if (p.archived !== undefined) {
    requireAdmin(user);
    next.archived = p.archived === true ? 1 : 0;
  }
  stmt.campSet.run(next);
  return { broadcast: ALL, campaign: c.id };
}

/** Admin: kode DM tambahan untuk campaign (mis. DM lupa kodenya, atau co-DM). */
function dmCodeAdd(user, p) {
  requireAdmin(user);
  const c = stmt.campGet.get(Number(p.id));
  if (!c) throw new ActionError('Campaign tidak ditemukan.');
  const code = newUniqueCode('DM');
  stmt.insertAccess.run(code, 'DM', c.id, null);
  return { broadcast: ADMIN, message: `Kode DM baru untuk "${c.name}": ${code}`, data: { code } };
}

/** Admin: nama orang di balik kode DM (tampil di riwayat wiki & komentar; kosong = "DM"). */
function dmCodeName(user, p) {
  requireAdmin(user);
  const acc = stmt.getAccess.get(String(p.code || '').toUpperCase());
  if (!acc || acc.role !== 'DM') throw new ActionError('Kode DM tidak ditemukan.');
  const name = String(p.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length > 40) throw new ActionError('Nama maksimal 40 huruf.');
  db.prepare('UPDATE access SET name = ? WHERE id = ?').run(name, acc.id);
  return { broadcast: ADMIN, message: name ? `Nama kode DM disimpan: ${name}` : 'Nama kode DM dikosongkan.' };
}

/** Admin: cabut satu kode DM (minimal satu kode DM harus tetap ada). */
function dmCodeRemove(user, p) {
  requireAdmin(user);
  const acc = stmt.getAccess.get(String(p.code || '').toUpperCase());
  if (!acc || acc.role !== 'DM') throw new ActionError('Kode DM tidak ditemukan.');
  if (stmt.dmCodes.all(acc.campaign_id).length <= 1) throw new ActionError('Campaign harus punya minimal satu kode DM.');
  db.transaction(() => {
    db.prepare('DELETE FROM access WHERE id = ?').run(acc.id);
    stmt.deleteOrphanSessions.run();
  })();
  return ADMIN;
}

module.exports = {
  charAdd, kitPlan, charArchive, charDelete, charSetDmPlayed, charCodeRenew, applyArchive,
  logRemove,
  encCreate, encEdit, encDelete, encAddChar, encAddEnemy, enemyMove, encRemovePart, encSetInitiative, encStart, encNext, encPrev, encEnd, encAction,
  turnEffectResolve,
  actionReport, reportResolve,
  cast, adjust, rest, skillUpgrade, useItem, setItemQty,
  enemyAdd, enemyAdjust, enemyEdit, enemyHide, enemyRemove, enemyStatSet, enemySkillUse, enemyDescUnlock, wikiUnlock,
  statusAdd, statusUpdate, statusRemove, statusBulk,
  campaignCreate, campaignEdit, dmCodeAdd, dmCodeName, dmCodeRemove, worldGuest,
  defSave, defBulk, defDelete, defImport, skillLink, skillCopy, skillGrant, skillRevoke, skillLock, charLevel,
  skillOrder, skillPoints, skillRequest, skillRequestCancel, skillRequestResolve, skillRespec, loreUnlock, itemEvolve,
  statCopyWorld, statSet, charText, charRename, charClass, classPlan, charWikiHidden, walletAdjust, walletRequest, walletRequestCancel, walletRequestResolve,
  canEdit, statusClassProblem, ActionError, DM_ONLY, ALL, ADMIN,
};
