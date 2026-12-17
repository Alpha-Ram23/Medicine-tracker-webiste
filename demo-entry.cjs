// Built into the standalone demo by release.mjs. This entry never loads .env or connects to Atlas.
const { createServer } = require('./server');
const { execFile } = require('node:child_process');

async function start() {
  const app = await createServer({ HOST: '127.0.0.1' });
  app.server.on('error', (e) => {
    console.error(
      e.code === 'EADDRINUSE'
        ? 'Port 3000 is already in use. Close the other demo or use npm start with a different PORT.'
        : 'Could not listen on localhost.',
    );
    process.exitCode = 1;
  });
  app.server.listen(3000, app.host, () => {
    console.log(
      'MediFind demo running at http://127.0.0.1:3000\nLeave this window open while using the app. Press Ctrl+C to stop.',
    );
    if (process.platform === 'win32' && process.argv.includes('--open')) {
      execFile('cmd.exe', ['/d', '/c', 'start', '', 'http://127.0.0.1:3000'], (err) => {
        if (err) console.log('Open the link above in your browser.');
      });
    }
  });
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, async () => {
      await app.close();
      process.exit(0);
    });
}
start().catch(() => {
  console.error('Could not open the demo. Extract the full ZIP into a writable folder.');
  process.exitCode = 1;
});
