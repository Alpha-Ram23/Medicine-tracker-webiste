import { build } from 'esbuild';
import { compile } from '@tailwindcss/node';
import { mkdir, cp, copyFile, readFile, writeFile, rm, readdir } from 'node:fs/promises';
const out = 'dist';
await rm(out, { recursive: true, force: true });
await mkdir(out + '/ocr', { recursive: true });
await cp('public', out, { recursive: true });
await copyFile('index.html', out + '/index.html');
const browser = {
  bundle: true,
  platform: 'browser',
  minify: true,
  legalComments: 'eof',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
};
await build({
  ...browser,
  entryPoints: ['script.js'],
  loader: { '.js': 'jsx' },
  jsx: 'automatic',
  format: 'esm',
  splitting: true,
  outdir: out,
});
await build({ ...browser, entryPoints: ['src/firebase-sw.js'], outfile: out + '/firebase-sw.js' });
const compiler = await compile('@import "tailwindcss";', { base: process.cwd(), onDependency() {} });
const files = [
  'script.js',
  ...(await readdir('src')).filter((x) => x.endsWith('jsx')).map((x) => 'src/' + x),
];
const candidates = new Set();
for (const file of files)
  for (const word of (await readFile(file, 'utf8')).match(/[\w:/-]+/g) || []) candidates.add(word);
await writeFile(
  out + '/style.css',
  compiler.build([...candidates]) + '\n' + (await readFile('style.css', 'utf8')),
);
for (const [src, dst] of [
  [
    '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
    'jakarta.woff2',
  ],
  ['@fontsource-variable/plus-jakarta-sans/LICENSE', 'font-license.txt'],
  ['tesseract.js/dist/worker.min.js', 'ocr/worker.min.js'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt', 'ocr/worker.min.js.LICENSE.txt'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'ocr/eng.traineddata.gz'],
  ...['simd-', ''].map((x) => [
    'tesseract.js-core/tesseract-core-' + x + 'lstm.wasm.js',
    'ocr/tesseract-core-' + x + 'lstm.wasm.js',
  ]),
])
  await copyFile('node_modules/' + src, out + '/' + dst);
