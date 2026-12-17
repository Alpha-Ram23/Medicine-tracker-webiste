const { readFileSync } = require('node:fs');
const { sign } = require('node:crypto');
const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');

function pushConfig(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_FILE || !env.FIREBASE_WEB_CONFIG || !env.FIREBASE_VAPID_KEY)
    return null;
  const account = JSON.parse(readFileSync(env.FIREBASE_SERVICE_ACCOUNT_FILE, 'utf8'));
  const raw = JSON.parse(env.FIREBASE_WEB_CONFIG);
  const { apiKey, projectId, messagingSenderId, appId, authDomain } = raw;
  if (!apiKey || !appId || !messagingSenderId || !projectId || projectId !== account.project_id)
    throw Error('Check Firebase settings.');
  const tokenURL = 'https://oauth2.googleapis.com/token';
  let access,
    validUntil = 0;
  async function getAccess() {
    const now = Math.floor(Date.now() / 1000);
    if (access && validUntil > now + 60) return access;
    const payload =
      encode({ alg: 'RS256', typ: 'JWT' }) +
      '.' +
      encode({
        iss: account.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: tokenURL,
        iat: now,
        exp: now + 3600,
      });
    const assertion =
      payload +
      '.' +
      sign('RSA-SHA256', Buffer.from(payload), account.private_key).toString('base64url');
    const r = await fetch(tokenURL, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw Error('FCM authentication failed');
    const reply = await r.json();
    access = reply.access_token;
    validUntil = now + reply.expires_in;
    return access;
  }
  return {
    client: {
      apiKey,
      projectId,
      messagingSenderId,
      appId,
      authDomain,
      vapidKey: env.FIREBASE_VAPID_KEY,
    },
    async send(tokens) {
      if (!tokens.length) return;
      const bearer = await getAccess();
      for (const token of new Set(tokens)) {
        const r = await fetch(
          'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(projectId) + '/messages:send',
          {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: {
                token,
                notification: {
                  title: 'MediFind',
                  body: 'A listing you follow is back in stock. Open Alerts to check availability.',
                },
                webpush: { headers: { TTL: '300' } },
              },
            }),
            signal: AbortSignal.timeout(10000),
          },
        );
        if (!r.ok) console.warn('Push delivery failed', r.status);
      }
    },
  };
}
module.exports = { pushConfig };
