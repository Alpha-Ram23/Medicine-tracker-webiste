// Original IDs stay fixed for existing pickup codes and alert subscriptions.
const { entries } = require('./catalogue.json');
const original = require('./dataset.json');
const locations = [...new Set(original.map((m) => m.pharmacyLocation))];
const branches = locations.map((location) => [
  ...new Set(original.filter((m) => m.pharmacyLocation === location).map((m) => m.pharmacyName)),
]);

// Stable demo data is identical across restarts. No product strength is inferred.
function expand(base, now, today) {
  const byName = new Map();
  for (const row of base) {
    if (!byName.has(row.medicineName)) byName.set(row.medicineName, []);
    byName.get(row.medicineName).push(row);
  }
  const extra = [];
  const groups = [
    ...Array.from(byName, ([name, rows], i) => [name, rows, 'original' + i, i + 500]),
    ...entries.map(([number, name]) => [name, [], 'nlem' + number, number]),
  ];
  for (const [name, rows, key, seed] of groups) {
    const taken = new Set(rows.map((m) => m.pharmacyLocation));
    const low = rows[0]?.price || 8 + ((seed * 19) % 193);
    let cursor = seed * 7;
    for (let j = rows.length; j < 4; j++) {
      while (taken.has(locations[cursor % locations.length])) cursor++;
      const zone = cursor % locations.length;
      taken.add(locations[zone]);
      cursor += 4;
      const mix = (seed * 37 + j * 17) % 127;
      const quantity = mix % 7 === 0 ? 0 : 1 + (mix % 47);
      const days = mix % 53 === 0 ? -5 : mix % 11 === 0 ? 15 : 80 + ((seed * 7 + j * 13) % 510);
      extra.push({
        _id: 'sample-' + key + '-' + j,
        medicineName: name,
        pharmacyName: branches[zone][(seed + j) % branches[zone].length],
        pharmacyLocation: locations[zone],
        quantity,
        available: quantity > 0,
        price: low + j * (1 + (seed % 4)),
        expiry: today(now + 86400000 * days),
        holds: [],
        version: 0,
        updatedAt: now - (mix + 1) * 60000,
      });
    }
  }
  return [...base, ...extra];
}
module.exports = { expand };
