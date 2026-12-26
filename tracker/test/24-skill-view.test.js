// Tahap 3e: urutan skill per karakter, Unlockable Skill "bisa dipelajari".
module.exports = async (t) => {
  const { codes, check, BASE, login } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1); // Warrior
  const D = () => dm.last();
  const names = () => p1.last().rules.skills.map((s) => s.name);

  // Urutan skill
  const before = names();
  const ids = p1.last().rules.skills.map((s) => s.id);
  const rev = [...ids].reverse();
  check('pemain mengatur urutan skill-nya', (await p1.emit2('skillOrder', { charId: 'K1', ids: rev })).ok && names().join() === [...before].reverse().join());
  check('DM melihat urutan yang sama', D().charSkills.K1.skills.map((s) => s.name).join() === names().join());
  check('pemain tidak bisa mengurutkan karakter lain', !!(await p1.emit2('skillOrder', { charId: 'K2', ids: [] })).error);
  check('id asing diabaikan', (await p1.emit2('skillOrder', { charId: 'K1', ids: [999999, ...rev] })).ok && names().join() === [...before].reverse().join());
  await p1.emit2('skillOrder', { charId: 'K1', ids: [] });
  check('urutan bawaan kembali', names().join() === before.join());

  // Extra Skill → wiki
  const ex = D().skillDefs.find((s) => s.source === 'extra');
  const pc = (await login(codes.K1)).cookie;
  const get = async (u) => (await fetch(`${BASE}${u}`, { headers: { cookie: pc } })).json();
  // Sejak "Unlockable Skill (Beli Pakai Point)": DM boleh menandainya; pemain class itu baru melihatnya setelah ditandai.
  check('Extra Skill bisa ditandai "bisa dipelajari"', (await dm.emit2('defSave', { kind: 'skill', id: ex.id, values: { learnable: true } })).ok && D().skillDefs.find((s) => s.id === ex.id).learnable === true);
  await dm.emit2('defSave', { kind: 'skill', id: ex.id, values: { learnable: false } });
  check('halaman lama "Extra Skill terbuka" sudah tidak ada', (await get('/api/wiki/extra-skill-terbuka')).error);
  check('tetap tidak ada di data skill pemain lain (tanpa kepemilikan)', !JSON.stringify(p1.last().rules).includes(ex.name));
};
