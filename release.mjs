// Make a self-contained local demo, plus notices for redistributed dependencies.
import { build } from 'esbuild';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
await build({
  entryPoints: ['demo-entry.cjs'],
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'demo.cjs',
  bundle: true,
  minify: true,
  legalComments: 'eof',
  external: ['mongoose', 'bufferutil', 'utf-8-validate'],
});
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
const notices = [
  `MediFind | Hyderabad pharmacy directory
© OpenStreetMap contributors. https://www.openstreetmap.org/copyright
Adapted database distributed under the Open Database License 1.0.
https://opendatacommons.org/licenses/odbl/1-0/
The full adapted data, Geofabrik source and changes are in hyderabad-pharmacies.json.`,
  'MediFind demo | Third-party software\nThe following notices cover packages and build dependencies in this distribution.\n',
];
for (const [dir, meta] of Object.entries(lock.packages)) {
  if (!dir) continue;
  try {
    const files = await readdir(dir);
    const licenses = files.filter((f) => /^(licen[cs]e|notice|copyright|copying)(\.|$)/i.test(f));
    notices.push(
      dir.split('node_modules/').at(-1) +
        ' ' +
        meta.version +
        ' · ' +
        (meta.license || 'See package') +
        '\n' +
        meta.resolved,
    );
    for (const l of licenses) notices.push(await readFile(join(dir, l), 'utf8'));
  } catch {
    /* Skip packages for other platforms. */
  }
}
await writeFile('THIRD-PARTY-NOTICES.txt', notices.join('\n\n'));
