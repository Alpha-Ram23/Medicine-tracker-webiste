const express = require('express');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Server } = require('socket.io');
const { inventory, openStorage, stockFields, clean, fail, present, today } = require('./inventory');
const { pushConfig } = require('./push');
const { journal, simulator } = require('./live');

function sameKey(a, b) {
  return !!b && a.length === Buffer.byteLength(b) && crypto.timingSafeEqual(a, Buffer.from(b));
}
function scope(m, role) {
  return role && (role.admin || (role.name === m.pharmacyName && role.location === m.pharmacyLocation));
}
async function createServer(env = process.env, clock = Date.now) {
  const demo = !env.MONGODB_URI;
  const host = env.HOST || '127.0.0.1';
  const holdMinutes = Number(env.HOLD_MINUTES || 30);
  if (!Number.isInteger(holdMinutes) || holdMinutes < 1 || holdMinutes > 1440)
    throw Error('Invalid HOLD_MINUTES');
  if (demo && !['localhost', '127.0.0.1', '::1'].includes(host))
    throw Error('Demo requires a local host.');
  const keys = JSON.parse(env.PHARMACY_KEYS || '[]');
  if (!demo) {
    const secrets = [env.ADMIN_KEY, ...keys.map((k) => k.key)];
    if (
      secrets.some((s) => typeof s !== 'string' || s.length < 24) ||
      new Set(secrets).size !== secrets.length ||
      keys.some((k) => !k.name || !k.location)
    )
      throw Error('Set unique ADMIN_KEY and PHARMACY_KEYS values. See .env.example.');
  }
  const push = pushConfig(env);
  const db = await openStorage({
    uri: env.MONGODB_URI,
    dir: env.DATA_DIR || path.join(__dirname, 'data'),
  });
  const app = express(),
    server = http.createServer(app);
  const io = new Server(server, {
    serveClient: false,
    maxHttpBufferSize: 4096,
    perMessageDeflate: false,
    allowRequest(req, callback) {
      const origin = req.headers.origin;
      callback(null, !origin || origin === (env.PUBLIC_ORIGIN || 'http://' + req.headers.host));
    },
  });
  const changes = journal(clock);
  const notify = (id, restocked, change) => {
    changes.record(id, change);
    io.emit('inventory', { id, restocked });
    if (restocked && push)
      db.tokens(id)
        .then((tokens) => push.send(tokens))
        .catch(() => console.warn('Could not send restock push.'));
  };
  const stock = inventory(db, notify, holdMinutes, clock);
  const simulation = demo
    ? simulator({ db, stock, clock, broadcast: () => io.emit('simulation') })
    : null;
  await stock.sweep();
  let busy = false,
    previousDate = today(clock());
  const sweepTimer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await stock.sweep();
      if (today(clock()) !== previousDate) {
        previousDate = today(clock());
        notify(null, false);
      }
    } catch {
      console.warn('Could not refresh pickup expiry. Retrying.');
    } finally {
      busy = false;
    }
  }, 5000);
  sweepTimer.unref();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use((req, res, next) => {
    if (demo && !['127.0.0.1', 'localhost', '[::1]'].includes(req.hostname))
      return res.status(403).end();
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' blob: ws: wss: https://*.googleapis.com https://*.firebaseio.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    next();
  });
  app.get('/push-worker.js', (req, res) => {
    res
      .set('Cache-Control', 'no-cache')
      .type('application/javascript')
      .send(
        'self.MEDI_CONFIG=' +
          JSON.stringify(push?.client || null) +
          ';importScripts("/firebase-sw.js");',
      );
  });
  app.use(express.static(path.join(__dirname, 'dist'), { index: 'index.html', dotfiles: 'deny' }));
  app.use(express.json({ limit: '16kb' }));
  const limits = new Map();
  const cleanup = setInterval(() => limits.clear(), 60000);
  cleanup.unref();
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (
        !req.is('application/json') ||
        (req.get('origin') &&
          req.get('origin') !== (env.PUBLIC_ORIGIN || req.protocol + '://' + req.get('host')))
      )
        fail(403, 'Send a same-origin JSON request.');
      const count = (limits.get(req.ip) || 0) + 1;
      limits.set(req.ip, count);
      if (count > 100) fail(429, 'Too many changes. Try again in a minute.');
      req.body = req.body || {};
    }
    let cookie = req.get('cookie')?.match(/(?:^|; *)mf_owner=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (!cookie) {
      cookie = crypto.randomBytes(32).toString('hex');
      res.cookie('mf_owner', cookie, {
        httpOnly: true,
        sameSite: 'strict',
        secure: env.SECURE_COOKIES === 'true',
        maxAge: 30 * 86400000,
      });
    }
    req.owner = crypto.createHash('sha256').update(cookie).digest('hex');
    const key = Buffer.from((req.get('authorization') || '').replace(/^Bearer /, ''));
    if (key.length) {
      if (demo) {
        if (key.toString() === 'demo-admin') req.role = { admin: true };
        if (key.toString() === 'demo-pharmacy')
          req.role = { name: 'Ram Medical Store', location: 'Kukatpally' };
      } else if (sameKey(key, env.ADMIN_KEY)) req.role = { admin: true };
      else {
        const found = keys.find((k) => sameKey(key, k.key));
        if (found) req.role = { name: found.name, location: found.location };
      }
      if (!req.role) fail(401, 'Incorrect staff key.');
    }
    next();
  });
  // The original endpoint still supports partial, case-insensitive name search.
  app.get('/search', async (req, res) => {
    const q = String(req.query.medicineName || '')
      .trim()
      .toLowerCase();
    const rows = q ? (await db.list()).filter((m) => m.medicineName?.toLowerCase().includes(q)) : [];
    res.json(rows.map((m) => ({ ...present(m, clock()), _id: String(m._id) })));
  });
  app.get('/api/state', async (req, res) => {
    const { cursor, ids, activity } = changes.read(req.query.since);
    const all = await db.list(ids),
      pickups = [],
      queue = [];
    for (const m of all)
      for (const h of m.holds || []) {
        const { owner, code, ...info } = h;
        const pickup = { ...info, itemId: String(m._id) };
        if (owner === req.owner) pickups.push({ ...pickup, code });
        if (scope(m, req.role) && h.state === 'held') queue.push(pickup);
      }
    res.json({
      demo,
      cursor,
      partial: ids !== null,
      activity,
      simulationUntil: simulation?.until() || null,
      holdMinutes,
      role: req.role || null,
      items: all.map((m) => present(m, clock())),
      pickups,
      queue,
      push: push?.client || null,
    });
  });
  if (simulation)
    app.post('/api/demo/run', async (req, res) => {
      if (req.body.enabled === true) await simulation.start(req.body.ids);
      else if (req.body.enabled === false) simulation.stop();
      else fail(400, 'Choose start or stop.');
      res.json({ until: simulation.until() });
    });
  app.post('/api/items/:id/movements', async (req, res) => {
    if (!req.role) fail(403, 'Staff access required.');
    const receipt = await stock.movement(req.params.id, req.body, (m) => scope(m, req.role));
    res.json(receipt);
  });
  app.post('/api/watches', async (req, res) => {
    if (!push) fail(400, 'Push is not configured.');
    const { ids, token } = req.body;
    if (
      !Array.isArray(ids) ||
      ids.length > 100 ||
      ids.some((s) => typeof s !== 'string' || s.length > 64) ||
      typeof token !== 'string' ||
      token.length > 4096
    )
      fail(400, 'Invalid subscription.');
    await db.watch(req.owner, ids, token);
    res.json({ ok: true });
  });
  app.post('/api/items/:id/reserve', async (req, res) => {
    const { units, version } = req.body;
    res.status(201).json(await stock.reserve(req.params.id, req.owner, units, version));
  });
  app.post('/api/items/:id/pickups/:hold', async (req, res) => {
    const m = await db.get(req.params.id);
    if (!m) fail(404, 'Unknown listing.');
    await stock.transition(
      req.params.id,
      req.params.hold,
      req.body.action,
      req.owner,
      scope(m, req.role),
      req.body.code,
    );
    res.json({ ok: true });
  });
  app.post('/api/items', async (req, res) => {
    if (!req.role) fail(403, 'Staff access required.');
    const b = req.body;
    const item = {
      medicineName: clean(b.medicineName),
      dosage: clean(b.dosage, 60),
      pharmacyName: clean(b.pharmacyName),
      pharmacyLocation: clean(b.pharmacyLocation),
      contactNumber: !demo && b.contactNumber ? clean(b.contactNumber, 25) : '',
      ...stockFields(b),
      updatedAt: clock(),
      holds: [],
      version: 0,
    };
    if (!scope(item, req.role)) fail(403, 'Choose your own pharmacy.');
    if (!demo && !item.expiry) fail(400, 'Enter a verified expiry date.');
    if (b.latitude !== undefined || b.longitude !== undefined) {
      if (
        !Number.isFinite(b.latitude) ||
        !Number.isFinite(b.longitude) ||
        Math.abs(b.latitude) > 90 ||
        Math.abs(b.longitude) > 180
      )
        fail(400, 'Check the coordinates.');
      item.latitude = b.latitude;
      item.longitude = b.longitude;
    }
    await db.insert(item);
    notify(null, false);
    res.status(201).json({ ok: true });
  });
  app.patch('/api/items/:id', async (req, res) => {
    if (!req.role) fail(403, 'Staff access required.');
    const patch = stockFields(req.body);
    await stock.change(req.params.id, (m, now) => {
      if (!scope(m, req.role)) fail(403, 'This listing belongs to another branch.');
      if ((m.version || 0) !== req.body.version)
        fail(409, 'Stock changed. Close and reopen this listing.');
      if (!demo && !patch.expiry) fail(400, 'Enter a verified expiry date.');
      if (patch.expiry !== (m.expiry || '') && m.holds.some((h) => h.state === 'held'))
        fail(409, 'Resolve active pickups before changing the batch expiry.');
      Object.assign(m, patch);
    });
    res.json({ ok: true });
  });
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    res.status(status).json({
      error:
        status >= 500
          ? 'Unable to reach inventory. Try again.'
          : err.type
            ? 'Invalid request.'
            : err.message,
    });
  });
  async function close() {
    simulation?.stop();
    clearInterval(sweepTimer);
    clearInterval(cleanup);
    await new Promise((r) => io.close(r));
    await db.close();
  }
  return { server, host, close, stock };
}
if (require.main === module) {
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  createServer()
    .then(({ server, host, close }) => {
      const port = Number(process.env.PORT || 3000);
      server.listen(port, host, () => console.log('MediFind running at http://' + host + ':' + port));
      for (const signal of ['SIGTERM', 'SIGINT'])
        process.once(signal, async () => {
          await close();
          process.exit(0);
        });
    })
    .catch((e) => {
      console.error('Startup failed. Check database access and .env settings.', e.name);
      process.exitCode = 1;
    });
}
module.exports = { createServer };
