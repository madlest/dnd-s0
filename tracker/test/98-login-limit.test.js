// Batas login: hanya kode SALAH yang dihitung; login berhasil tidak me-reset hitungan.
// (Di uji: maks. 5 salah per 1,5 detik — lihat run.js. Di server asli: 30 per 10 menit.)
module.exports = async (t) => {
  const { codes, check } = t;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(1600); // bersihkan sisa percobaan salah dari uji sebelumnya
  for (let i = 0; i < 20; i++) await t.login(codes.K1);
  check('banyak login berhasil tidak memblokir', (await t.login(codes.K1)).status === 200);
  for (let i = 0; i < 4; i++) await t.login('PSALAH');
  check('login berhasil di sela-sela tetap boleh', (await t.login(codes.K2)).status === 200);
  await t.login('PSALAH'); // salah ke-5 (hitungan tidak di-reset oleh login berhasil)
  const blocked = await t.login(codes.K1);
  check('setelah batas salah: diblokir, bahkan kode benar', blocked.status === 429 && /menit lagi/.test(blocked.body.error || ''));
  await wait(1600);
  check('setelah jeda: bisa login lagi', (await t.login(codes.K1)).status === 200);
};
