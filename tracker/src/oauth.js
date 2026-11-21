// oauth.js — login wiki (HedgeDoc) memakai kode tracker, lewat OAuth2.
//
// Alurnya: tombol "Sign in" di wiki → halaman /oauth/authorize di tracker (isi kode)
// → kembali ke wiki → wiki menukar "kode sekali pakai" dengan token (/oauth/token)
// → wiki membaca profil (/oauth/userinfo).
//
// Yang BOLEH login ke wiki hanya DM dan Kontributor. Pemain DITOLAK (dicek di server).
const crypto = require('crypto');
const express = require('express');
const { stmt, login, whoIs, findAccess } = require('./db');

const CLIENT_ID = process.env.WIKI_OAUTH_CLIENT_ID || 'dnd-s0-wiki';
const CLIENT_SECRET = process.env.WIKI_OAUTH_SECRET || '';
const REDIRECT_URI = process.env.WIKI_OAUTH_REDIRECT || '';
const WIKI_URL = process.env.WIKI_URL || '';
const WIKI_ROLES = new Set(['DM', 'Kontributor']);

const authCodes = new Map(); // kode sekali pakai -> { accessCode, expires }
const tokens = new Map(); // token -> { accessCode, expires }
const CODE_TTL = 60 * 1000;
const TOKEN_TTL = 5 * 60 * 1000;

function sweep(map) {
  const now = Date.now();
  for (const [k, v] of map) if (v.expires < now) map.delete(k);
}

function issue(map, accessCode, ttl) {
  sweep(map);
  const key = crypto.randomBytes(24).toString('hex');
  map.set(key, { accessCode, expires: Date.now() + ttl });
  return key;
}

/** Ambil (dan hapus kalau sekali pakai) entri yang masih berlaku. */
function take(map, key, once) {
  const v = map.get(String(key || ''));
  if (!v) return null;
  if (once) map.delete(key);
  if (v.expires < Date.now()) { map.delete(key); return null; }
  return v;
}

function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Profil yang dikirim ke wiki. ID tetap (bukan kode), jadi ganti kode tidak membuat akun wiki baru. */
function profileOf(acc) {
  if (acc.role === 'DM') return { id: 'dm', username: 'DM', name: 'DM', roles: ['wiki'] };
  return { id: `k${acc.id}`, username: acc.name, name: acc.name, roles: ['wiki'] };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(res, status, { state, message, error }) {
  res.status(status).type('html').setHeader('Cache-Control', 'no-store');
  res.send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Login Wiki — DnD S0</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
  <link rel="stylesheet" href="/app.css">
</head>
<body>
  <form class="login" method="post" action="/oauth/authorize">
    <h1>Login Wiki</h1>
    <p class="muted">${esc(message || 'Masukkan kode DM atau kode Kontributor wiki.')}</p>
    <input type="hidden" name="response_type" value="code">
    <input type="hidden" name="client_id" value="${esc(CLIENT_ID)}">
    <input type="hidden" name="redirect_uri" value="${esc(REDIRECT_URI)}">
    <input type="hidden" name="state" value="${esc(state)}">
    <input name="kode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" required autofocus>
    <button class="primary" type="submit">Masuk ke wiki</button>
    <p class="err">${esc(error)}</p>
  </form>
</body>
</html>`);
}

/** Cek permintaan dari wiki (client_id & alamat kembali harus persis sama). */
function badRequest(q) {
  if (q.response_type !== 'code') return 'response_type harus "code".';
  if (q.client_id !== CLIENT_ID) return 'client_id tidak dikenal.';
  if (q.redirect_uri && q.redirect_uri !== REDIRECT_URI) return 'redirect_uri tidak cocok.';
  return null;
}

function backToWiki(res, accessCode, state) {
  const url = new URL(REDIRECT_URI);
  url.searchParams.set('code', issue(authCodes, accessCode, CODE_TTL));
  if (state) url.searchParams.set('state', state);
  res.redirect(302, url.toString());
}

/**
 * Pasang route OAuth ke app. Kalau WIKI_OAUTH_SECRET / WIKI_OAUTH_REDIRECT kosong, fitur mati.
 * helpers: { readCookie, cookieName, setSessionCookie, tooManyAttempts, clearAttempts }
 */
function mount(app, h) {
  const enabled = CLIENT_SECRET.length >= 16 && REDIRECT_URI;
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  app.use('/oauth', (req, res, next) => {
    if (!enabled) return res.status(404).type('text').send('Login wiki belum diaktifkan.');
    next();
  });

  app.get('/oauth/authorize', (req, res) => {
    const q = req.query;
    const bad = badRequest(q);
    if (bad) return res.status(400).type('text').send(bad);
    const state = String(q.state || '');
    const user = whoIs(h.readCookie(req.headers.cookie, h.cookieName));
    if (user && WIKI_ROLES.has(user.role)) return backToWiki(res, user.code, state);
    const message = user ? 'Kamu sedang login sebagai pemain. Pemain tidak bisa mengedit wiki; masukkan kode DM atau kode Kontributor.' : null;
    page(res, 200, { state, message });
  });

  app.post('/oauth/authorize', form, (req, res) => {
    const q = req.body || {};
    const bad = badRequest(q);
    if (bad) return res.status(400).type('text').send(bad);
    const state = String(q.state || '');
    if (h.tooManyAttempts(req.ip)) return page(res, 429, { state, error: 'Terlalu banyak percobaan. Coba lagi 10 menit lagi.' });
    const acc = findAccess(q.kode);
    if (!acc) return page(res, 401, { state, error: 'Kode salah.' });
    if (!WIKI_ROLES.has(acc.role)) return page(res, 403, { state, error: 'Kode pemain tidak bisa dipakai untuk mengedit wiki.' });
    h.clearAttempts(req.ip);
    // Simpan sesi juga, supaya login wiki berikutnya tidak perlu isi kode lagi.
    h.setSessionCookie(res, login(acc.code).token);
    backToWiki(res, acc.code, state);
  });

  // Dipanggil server wiki (bukan browser): tukar kode sekali pakai → token.
  app.post('/oauth/token', form, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const b = req.body || {};
    let id = b.client_id;
    let secret = b.client_secret;
    const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization || '');
    if (basic) [id, secret] = Buffer.from(basic[1], 'base64').toString().split(':').map(decodeURIComponent);
    if (id !== CLIENT_ID || !sameSecret(secret, CLIENT_SECRET)) return res.status(401).json({ error: 'invalid_client' });
    if (b.grant_type !== 'authorization_code') return res.status(400).json({ error: 'unsupported_grant_type' });
    if (b.redirect_uri && b.redirect_uri !== REDIRECT_URI) return res.status(400).json({ error: 'invalid_grant' });
    const c = take(authCodes, b.code, true);
    if (!c) return res.status(400).json({ error: 'invalid_grant' });
    res.json({ access_token: issue(tokens, c.accessCode, TOKEN_TTL), token_type: 'Bearer', expires_in: TOKEN_TTL / 1000 });
  });

  // Profil untuk wiki. Akses dibaca ulang: kode yang sudah dihapus DM langsung ditolak.
  app.get('/oauth/userinfo', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
    const t = m && take(tokens, m[1], false);
    if (!t) return res.status(401).json({ error: 'invalid_token' });
    const acc = stmt.getAccess.get(t.accessCode);
    if (!acc || !WIKI_ROLES.has(acc.role)) return res.status(403).json({ error: 'access_denied' });
    res.json(profileOf(acc));
  });
}

module.exports = { mount, WIKI_URL };
