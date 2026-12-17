const crypto = require('node:crypto');
const { fail, present } = require('./inventory');

// Invalidation cursors only belong to this process. A restart or an old cursor
// requires a full snapshot. The journal never includes customer or billing IDs.
function journal(clock) {
  const epoch = crypto.randomUUID();
  let number = 0;
  const log = [];
  function record(id, change) {
    log.unshift({ id, number: ++number, at: clock(), ...change });
    if (log.length > 256) log.pop();
  }
  function read(cursor) {
    const [origin, position] = String(cursor || '').split('/');
    const n = Number(position);
    const valid = origin === epoch && Number.isSafeInteger(n) && n >= number - log.length && n <= number;
    const changed = valid ? log.filter((e) => e.number > n) : [];
    const ids = valid && changed.every((e) => e.id) ? [...new Set(changed.map((e) => e.id))] : null;
    const activity = log
      .filter((e) => e.id && Number.isFinite(e.before) && e.before !== e.after)
      .slice(0, 12)
      .map((e) => ({
        id: e.id,
        at: e.at,
        number: e.number,
        before: e.before,
        after: e.after,
        simulated: e.reason === 'simulation',
      }));
    return { cursor: epoch + '/' + number, ids, activity };
  }
  return { record, read };
}

// One opt-in demo per local server, never created for MongoDB.
function simulator({ db, stock, clock, broadcast, interval = 5000 }) {
  let current = null;
  function stop() {
    if (!current) return;
    clearInterval(current.timer);
    current = null;
    broadcast();
  }
  async function step(job) {
    if (job !== current || job.busy) return;
    if (job.index >= 12 || clock() >= job.end) return stop();
    job.busy = true;
    try {
      const i = job.index++;
      const m = await db.get(job.ids[i % job.ids.length]);
      if (job !== current || !m) return;
      const delivery = m.quantity <= 1 || (i % 3 === 1 && m.quantity < 80);
      const units = delivery ? 6 + (i % 5) : 1;
      await stock.movement(
        String(m._id),
        {
          kind: delivery ? 'delivery' : 'sale',
          units,
          eventId: 'demo-' + crypto.randomUUID(),
        },
        (row) => row.version === m.version && !row.holds?.some((h) => h.state === 'held'),
        true,
      );
    } catch (e) {
      if (![403, 409].includes(e.status)) {
        stop();
        console.warn('Stock simulation stopped.');
      }
    } finally {
      job.busy = false;
    }
  }
  async function start(candidates) {
    if (current) return;
    if (
      !Array.isArray(candidates) ||
      candidates.length > 40 ||
      candidates.some((id) => typeof id !== 'string' || id.length > 64)
    )
      fail(400, 'Invalid sample listings.');
    const all = await db.list(candidates);
    const eligible = new Set(
      all
        .filter(
          (m) =>
            /^(?:[1-9][0-9]?$|sample-)/.test(m._id) &&
            !present(m, clock()).expired &&
            !m.holds?.some((h) => h.state === 'held'),
        )
        .map((m) => m._id),
    );
    const ids = [...new Set(candidates)].filter((id) => eligible.has(id));
    if (!ids.length) fail(409, 'Choose sample listings with no pending pickups.');
    if (current) return;
    const job = { ids, index: 0, end: clock() + 12 * interval, busy: false };
    current = job;
    job.timer = setInterval(() => step(job), interval);
    job.timer.unref();
    await step(job);
    broadcast();
  }
  return { start, stop, until: () => current?.end || null };
}
module.exports = { journal, simulator };
