// Login wiki (OAuth2): hanya DM & Kontributor. Pemain ditolak. Kode Kontributor = DM-only.
module.exports = async (t) => {
  const { codes, check, BASE, WIKI } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const n1 = p1.states.length;

  // ===== Kelola Kontributor (DM saja) =====
  check('pemain tidak bisa membuat kode wiki', !!(await p1.emit2('wikiUserAdd', { name: 'X' })).error);
  await dm.emit2('wikiUserAdd', { name: 'Rina' });
  const rina = dm.last().wikiUsers.find((u) => u.name === 'Rina');
  check('DM membuat kode Kontributor', !!rina && /^[A-Z0-9]{8}$/.test(rina.code));
  check('nama kembar ditolak', !!(await dm.emit2('wikiUserAdd', { name: 'rina' })).error);
  check('pemain TIDAK menerima daftar/kode wiki', p1.states.length === n1 &&
    p1.states.every((s) => !('wikiUsers' in s) && !JSON.stringify(s).includes(rina.code)));
  check('DM menerima alamat wiki', dm.last().wikiUrl === WIKI.url);

  // ===== Kode Kontributor tidak bisa membuka tracker =====
  const kl = await t.login(rina.code);
  check('Kontributor login tracker → peran Kontributor', kl.status === 200 && kl.body.role === 'Kontributor');
  let sockErr = '';
  try { await t.connect(kl.cookie); } catch (e) { sockErr = e.message; }
  check('socket Kontributor ditolak', sockErr === 'Kode ini khusus wiki.', sockErr);

  // ===== OAuth: halaman authorize =====
  const auth = (q, opt = {}) => fetch(`${BASE}/oauth/authorize?${new URLSearchParams(q)}`, { redirect: 'manual', ...opt });
  const good = { response_type: 'code', client_id: 'dnd-s0-wiki', redirect_uri: WIKI.redirect, state: '<s1>' };
  check('client_id salah ditolak', (await auth({ ...good, client_id: 'lain' })).status === 400);
  check('redirect_uri lain ditolak', (await auth({ ...good, redirect_uri: 'https://jahat.test/cb' })).status === 400);
  const form = await auth(good);
  const html = await form.text();
  check('tanpa login → form kode, state di-escape', form.status === 200 && html.includes('&lt;s1&gt;') && !html.includes('<s1>'));

  const post = (kode) => fetch(`${BASE}/oauth/authorize`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...good, kode }),
  });
  const rp = await post(codes.K1);
  check('kode PEMAIN ditolak untuk wiki', rp.status === 403 && !rp.headers.get('location'));
  check('kode salah ditolak', (await post('SALAH123')).status === 401);

  const rk = await post(rina.code.toLowerCase());
  const loc = new URL(rk.headers.get('location') || 'http://x/');
  const authCode = loc.searchParams.get('code');
  check('kode Kontributor → kembali ke wiki + code + state', rk.status === 302 &&
    loc.href.startsWith(WIKI.redirect) && !!authCode && loc.searchParams.get('state') === '<s1>');

  // ===== OAuth: token & profil =====
  const token = (body, headers = {}) => fetch(`${BASE}/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(body),
  });
  const tb = { grant_type: 'authorization_code', code: authCode, redirect_uri: WIKI.redirect, client_id: 'dnd-s0-wiki' };
  check('secret salah ditolak', (await token({ ...tb, client_secret: 'salah' })).status === 401);
  const tr = await token({ ...tb, client_secret: WIKI.secret });
  const at = (await tr.json()).access_token;
  check('tukar code → token', tr.status === 200 && !!at);
  check('code tidak bisa dipakai dua kali', (await token({ ...tb, client_secret: WIKI.secret })).status === 400);

  const info = (tok) => fetch(`${BASE}/oauth/userinfo`, { headers: { authorization: `Bearer ${tok}` } });
  const prof = await (await info(at)).json();
  check('profil Kontributor (tanpa kode rahasia)', prof.username === 'Rina' && prof.id === `k${rina.id}` &&
    !JSON.stringify(prof).includes(rina.code));
  check('token palsu ditolak', (await info('palsu')).status === 401);

  // DM yang sudah login tracker langsung diteruskan (tanpa isi kode); token lewat Basic auth.
  const dmCookie = (await t.login(codes.DM)).cookie;
  const rd = await auth(good, { headers: { cookie: dmCookie } });
  const dmCode = new URL(rd.headers.get('location')).searchParams.get('code');
  check('DM sudah login → langsung kembali ke wiki', rd.status === 302 && !!dmCode);
  const basic = Buffer.from(`dnd-s0-wiki:${WIKI.secret}`).toString('base64');
  const { grant_type, redirect_uri } = tb;
  const dmTok = (await (await token({ grant_type, redirect_uri, code: dmCode }, { authorization: `Basic ${basic}` })).json()).access_token;
  const dmProf = await (await info(dmTok)).json();
  check('profil DM', dmProf.id === 'dm' && dmProf.username === 'DM');
  check('profil punya field OIDC (sub, email, name)', dmProf.sub === 'dm' && /^dm@/.test(dmProf.email) && dmProf.name === 'DM');

  // Aplikasi kedua (Outline): kode untuk Outline tidak bisa ditukar oleh HedgeDoc, dan sebaliknya.
  const og = { ...good, client_id: 'dnd-s0-outline', redirect_uri: WIKI.outlineRedirect };
  check('redirect HedgeDoc untuk client Outline ditolak', (await auth({ ...og, redirect_uri: WIKI.redirect })).status === 400);
  const ro = await auth(og, { headers: { cookie: dmCookie } });
  const oCode = new URL(ro.headers.get('location')).searchParams.get('code');
  check('Outline: DM langsung kembali ke Outline', ro.status === 302 && ro.headers.get('location').startsWith(WIKI.outlineRedirect));
  check('kode Outline tidak bisa ditukar memakai client HedgeDoc', (await token({ ...tb, code: oCode, client_secret: WIKI.secret })).status === 400);
  const ro2 = await auth(og, { headers: { cookie: dmCookie } });
  const oCode2 = new URL(ro2.headers.get('location')).searchParams.get('code');
  const ot = await token({ grant_type: 'authorization_code', code: oCode2, redirect_uri: WIKI.outlineRedirect, client_id: 'dnd-s0-outline', client_secret: WIKI.outlineSecret });
  check('Outline: tukar kode → token', ot.status === 200 && !!(await ot.json()).access_token);

  // Pemain yang sudah login tracker TIDAK diteruskan.
  const pc = await auth(good, { headers: { cookie: (await t.login(codes.K1)).cookie } });
  check('pemain sudah login → tetap diminta kode', pc.status === 200 && (await pc.text()).includes('Pemain tidak bisa mengedit wiki'));

  // ===== Hapus Kontributor =====
  await dm.emit2('wikiUserRemove', { id: rina.id });
  check('Kontributor dihapus dari daftar', !dm.last().wikiUsers.some((u) => u.id === rina.id));
  check('token lama langsung ditolak', (await info(at)).status === 403);
  check('kode lama tidak bisa login lagi', (await t.login(rina.code)).status === 401);
  check('sesi lama Kontributor hilang', (await fetch(`${BASE}/api/me`, { headers: { cookie: kl.cookie } })).status === 401);
};
