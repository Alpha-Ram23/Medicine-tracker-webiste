const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const original = require('./dataset.json');
const { expand } = require('./expansion');

const day = 86400000;
function today(now = Date.now()) {
  // The original dataset is based in Hyderabad.
  return new Date(now + 19800000).toISOString().slice(0, 10);
}
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function clean(s, max = 80) {
  if (typeof s !== 'string' || !s.trim() || s.trim().length > max) fail(400, 'Check the text fields.');
  return s.trim();
}
function stockFields({ quantity, price, expiry }) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000)
    fail(400, 'Use a whole stock count from 0 to 100,000.');
  if (!Number.isFinite(price) || price < 0 || price > 1000000) fail(400, 'Enter a valid price.');
  if (
    expiry !== '' &&
    (typeof expiry !== 'string' ||
      !/^20\d\d-\d\d-\d\d$/.test(expiry) ||
      !Number.isFinite(Date.parse(expiry)) ||
      new Date(expiry).toISOString().slice(0, 10) !== expiry)
  )
    fail(400, 'Check the expiry date.');
  return { quantity, price: Math.round(price * 100) / 100, expiry, available: quantity > 0 };
}

function demoData(now = Date.now()) {
  // Keep the original catalogue intact on disk. Never surface its fabricated phone or dosage fields.
  const seen = new Map();
  const base = original.map((m, i) => {
    const n = seen.get(m.medicineName) || 0;
    seen.set(m.medicineName, n + 1);
    const quantity = i === 1 || (i > 3 && i % 11 === 0) ? 0 : i === 2 ? 4 : m.quantity;
    return {
      _id: String(i + 1),
      medicineName: m.medicineName === 'Cetrizine' ? 'Cetirizine' : m.medicineName,
      pharmacyName: m.pharmacyName,
      pharmacyLocation: i === 15 ? 'Gachibowli' : m.pharmacyLocation,
      quantity,
      available: quantity > 0,
      price: m.price + [0, 3, -2][n],
      expiry: today(now + day * (i && i % 29 === 0 ? -2 : i % 7 === 3 ? 12 : 140 + i)),
      holds: [],
      version: 0,
      updatedAt: now - ((i * 7 + 2) % 61) * 60000,
    };
  });
  return expand(base, now, today);
}

function present(m, now = Date.now()) {
  const expired = Boolean(m.expiry && m.expiry < today(now));
  const quantity = Math.max(0, Math.trunc(Number(m.quantity) || 0));
  const available = !expired && m.available !== false && quantity > 0;
  return {
    id: String(m._id),
    medicineName: m.medicineName,
    dosage: m.dosage || '',
    purpose: m.purpose || '',
    pharmacyName: m.pharmacyName,
    pharmacyLocation: m.pharmacyLocation,
    contactNumber: m.contactNumber || '',
    latitude: m.latitude ?? null,
    longitude: m.longitude ?? null,
    quantity,
    price: m.price ?? null,
    available,
    expired,
    expiry: m.expiry || '',
    soon: !!m.expiry && !expired && m.expiry <= today(now + 30 * day),
    updatedAt: m.updatedAt ? new Date(m.updatedAt).getTime() : null,
    version: m.version || 0,
  };
}

async function openStorage({ uri, dir }) {
  if (!uri) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'demo.json');
    let data = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, 'utf8'))
      : { items: demoData(), watchers: {} };
    function commit(next) {
      fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
      data = next;
    }
    if (!fs.existsSync(file)) commit({ ...data, catalogueVersion: 2 });
    else if (!data.catalogueVersion) {
      // An older demo may already have user-created rows, holds and changed stock.
      // Add only new sample IDs and keep existing records untouched.
      const ids = new Set(data.items.map((row) => row._id));
      const added = demoData().filter((row) => row._id.startsWith('sample-') && !ids.has(row._id));
      fs.copyFileSync(
        file,
        path.join(dir, 'before-expansion-' + crypto.randomUUID() + '.json'),
        fs.constants.COPYFILE_EXCL,
      );
      commit({ ...data, items: [...data.items, ...added], catalogueVersion: 2 });
    }
    return {
      async withHolds() {
        return structuredClone(data.items.filter((m) => m.holds?.length));
      },
      async list(ids) {
        const wanted = ids && new Set(ids);
        return structuredClone(wanted ? data.items.filter((m) => wanted.has(m._id)) : data.items);
      },
      async get(id) {
        return structuredClone(data.items.find((m) => m._id === id));
      },
      async insert(item) {
        commit({ ...data, items: [...data.items, { ...item, _id: crypto.randomUUID() }] });
      },
      async replace(prev, next) {
        const item = data.items.find((m) => m._id === prev._id);
        if (item.version !== prev.version) return false;
        commit({ ...data, items: data.items.map((m) => (m._id === prev._id ? next : m)) });
        return true;
      },
      async watch(owner, ids, token) {
        commit({ ...data, watchers: { ...data.watchers, [owner]: { ids, token } } });
      },
      async tokens(id) {
        return Object.values(data.watchers)
          .filter((w) => w.ids.includes(id))
          .map((w) => w.token)
          .filter(Boolean);
      },
      async close() {},
    };
  }
  const mongoose = require('mongoose');
  const db = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000 }).asPromise();
  const items = db.collection('medicines'),
    watchers = db.collection('tracker_watches');
  const oid = (id) => (/^[0-9a-f]{24}$/i.test(id) ? new mongoose.Types.ObjectId(id) : id);
  return {
    async withHolds() {
      return items.find({ 'holds.0': { $exists: true } }).toArray();
    },
    async list(ids) {
      return items.find(ids ? { _id: { $in: ids.map(oid) } } : {}).toArray();
    },
    async get(id) {
      return items.findOne({ _id: oid(id) });
    },
    async insert(item) {
      await items.insertOne(item);
    },
    async replace(prev, next) {
      // Only one writer can win against a given version and stock count.
      const { _id, ...fields } = next;
      const result = await items.updateOne(
        {
          _id,
          version: prev.version ?? { $exists: false },
          quantity: prev.quantity ?? null,
          available: prev.available ?? null,
        },
        { $set: fields },
      );
      return result.matchedCount === 1;
    },
    async watch(owner, ids, token) {
      if (!token || !ids.length) return watchers.deleteOne({ _id: owner });
      await watchers.updateOne({ _id: owner }, { $set: { ids, token } }, { upsert: true });
    },
    async tokens(id) {
      return watchers.distinct('token', { ids: id });
    },
    async close() {
      await db.close();
    },
  };
}

function inventory(db, notify, holdMinutes, clock = Date.now) {
  const until = holdMinutes * 60000;
  async function change(id, fn, reason = 'adjustment') {
    for (let n = 0; n < 12; n++) {
      const prev = await db.get(id);
      if (!prev) fail(404, 'Listing no longer exists.');
      const next = { ...prev, holds: structuredClone(prev.holds || []) },
        now = clock();
      const result = fn(next, now);
      if (result === false) return;
      next.version = (prev.version || 0) + 1;
      next.updatedAt = now;
      if (await db.replace(prev, next)) {
        notify(id, !present(prev, now).available && present(next, now).available, {
          reason,
          at: now,
          before: prev.quantity,
          after: next.quantity,
        });
        return result;
      }
    }
    fail(409, 'Stock just changed. Please try again.');
  }
  async function movement(id, { kind, units, eventId }, authorize, simulated = false) {
    if (!['sale', 'delivery'].includes(kind) || !Number.isInteger(units) || units < 1 || units > 10000)
      fail(400, 'Use sale or delivery with a positive whole number of packs.');
    if (typeof eventId !== 'string' || !/^[A-Za-z0-9._:-]{1,96}$/.test(eventId))
      fail(400, 'Provide a unique event ID.');
    let receipt;
    await change(
      id,
      (m, now) => {
        if (!authorize(m)) fail(403, 'This listing belongs to another branch.');
        const recent = m.stockReceipts || [];
        const seen = recent.find((r) => r.eventId === eventId);
        if (seen) {
          if (seen.kind !== kind || seen.units !== units)
            fail(409, 'Event ID has already been used for another change.');
          receipt = { ...seen, duplicate: true };
          return false;
        }
        const current = present(m, now);
        if (current.expired) fail(409, 'This batch is expired. Add a new listing for a new batch.');
        if (!Number.isSafeInteger(m.quantity) || m.quantity < 0)
          fail(409, 'Check the existing pack count first.');
        if (kind === 'sale' && (!current.available || units > m.quantity))
          fail(409, 'Not enough unreserved stock.');
        if (kind === 'delivery' && m.available === false && m.quantity > 0)
          fail(409, 'Review this unavailable listing before adding stock.');
        const after = m.quantity + (kind === 'sale' ? -units : units);
        if (after > 100000) fail(409, 'Pack count exceeds the inventory limit.');
        receipt = { eventId, kind, units, quantity: after, version: (m.version || 0) + 1 };
        m.quantity = after;
        m.available = after > 0;
        m.stockReceipts = [...recent.slice(-127), receipt];
      },
      simulated ? 'simulation' : kind,
    );
    return receipt;
  }
  function reserve(id, owner, units, version) {
    if (!Number.isInteger(units) || units < 1 || units > 10) fail(400, 'Choose 1 to 10 packs.');
    return change(id, (m, now) => {
      if (!present(m, now).available || m.quantity < units)
        fail(409, 'There is no longer enough stock.');
      if (version !== (m.version || 0)) fail(409, 'Stock or price changed. Review the new details.');
      if (m.holds.some((h) => h.owner === owner && h.state === 'held'))
        fail(409, 'You already have a pickup at this listing.');
      const hold = {
        id: crypto.randomUUID(),
        owner,
        code: crypto.randomBytes(4).toString('hex').toUpperCase(),
        units,
        price: m.price ?? null,
        state: 'held',
        createdAt: now,
        until: now + until,
      };
      m.holds.push(hold);
      m.quantity -= units;
      m.available = m.quantity > 0;
      return { id: hold.id, code: hold.code };
    });
  }
  function transition(id, holdId, action, owner, staff, code) {
    return change(id, (m, now) => {
      const h = m.holds.find((h) => h.id === holdId);
      if (!h || (!staff && h.owner !== owner)) fail(404, 'Pickup not found.');
      if (h.state !== 'held' || h.until <= now) fail(409, 'This pickup has ended.');
      if (action === 'collect') {
        if (!staff) fail(403, 'Staff access required.');
        if (present(m, now).expired) fail(409, 'Expired inventory cannot be collected.');
        if (h.code !== String(code).toUpperCase().trim()) fail(400, 'Incorrect pickup code.');
        h.state = 'collected';
      } else if (action === 'cancel') {
        m.quantity += h.units;
        m.available = true;
        h.state = 'cancelled';
      } else fail(400, 'Unknown action.');
    });
  }
  async function sweep() {
    const all = await db.withHolds(),
      now = clock();
    const needsWork = (h, m, t) =>
      h.state === 'held' ? h.until <= t || present(m, t).expired : h.until < t - 7 * day;
    for (const row of all)
      if (row.holds?.some((h) => needsWork(h, row, now))) {
        await change(String(row._id), (m, t) => {
          if (!m.holds.some((h) => needsWork(h, m, t))) return false;
          for (const h of m.holds)
            if (h.state === 'held' && needsWork(h, m, t)) {
              m.quantity += h.units;
              m.available = true;
              h.state = 'expired';
            }
          m.holds = m.holds.filter((h) => h.state === 'held' || h.until >= t - 7 * day);
        });
      }
  }
  return { change, reserve, transition, sweep, movement };
}

module.exports = { today, day, fail, clean, stockFields, present, openStorage, inventory, demoData };
