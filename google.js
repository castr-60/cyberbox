'use strict';

const { createHash, createHmac, randomBytes } = require('node:crypto');

function createGoogleAuth(config, request = globalThis.fetch) {
  const clientId = config.GOOGLE_CLIENT_ID?.trim();
  const secret = config.GOOGLE_CLIENT_SECRET?.trim();
  const origin = config.CYBERBOX_ORIGIN?.trim();
  if (!clientId || !secret || !origin) return null;
  const base = URL.parse(origin);
  if (!base || base.origin !== origin || (base.protocol !== 'https:' &&
    !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname)))) return null;
  const redirect = origin + '/api/google/callback';
  const secureCookie = base.protocol === 'https:';
  const name = secureCookie ? '__Host-cb_google' : 'cb_google';
  const attributes = '; Path=/; HttpOnly; SameSite=Lax' + (secureCookie ? '; Secure' : '');
  const sign = value => createHmac('sha256', secret).update(value).digest('base64url');
  const expires = name + '=; Max-Age=0' + attributes;

  function start() {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const payload = [state, verifier, Date.now() + 600_000].join('.');
    const params = new URLSearchParams({
      client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile',
      state, code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256', prompt: 'select_account',
    });
    return {
      cookie: name + '=' + payload + '.' + sign(payload) + '; Max-Age=600' + attributes,
      location: 'https://accounts.google.com/o/oauth2/v2/auth?' + params,
    };
  }

  async function profile(params, cookies = '') {
    const cookie = cookies.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='));
    const [state, verifier, deadline, signature] = cookie?.slice(name.length + 1).split('.') || [];
    if (!state || !verifier || !deadline || !signature || Number(deadline) < Date.now() ||
      signature !== sign([state, verifier, deadline].join('.')) || params.get('state') !== state) {
      throw new Error('Google state validation failed');
    }
    const code = params.get('code');
    if (!code || code.length > 2048) throw new Error('Google authorization code missing');
    const token = await request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: clientId, client_secret: secret, redirect_uri: redirect,
        grant_type: 'authorization_code', code_verifier: verifier,
      }),
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!token.ok) throw new Error('Google token request failed');
    const { access_token: accessToken } = await token.json();
    if (typeof accessToken !== 'string' || !accessToken) throw new Error('Google access token missing');
    const response = await request('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Google profile request failed');
    return response.json();
  }

  return { start, profile, expires };
}

module.exports = { createGoogleAuth };
