// Health check publik (/health) + cadangan database otomatis (backup.js).
module.exports = async (t) => {
  const { check } = t;
  const r = await fetch(`${t.BASE}/health`);
  const body = await r.json();
  check('/health tanpa login → 200 & ok', r.status === 200 && body.ok === true, JSON.stringify(body));
  check('/health memeriksa database', body.db && body.db.ok === true);
  check('/health: cadangan otomatis sudah dibuat saat server mulai', body.backup && body.backup.ok && !!body.backup.last);
  const text = JSON.stringify(body);
  check('/health tidak membocorkan pesan galat / kode / nama', !/error|code|kode|DnD S0/i.test(text), text);
};
