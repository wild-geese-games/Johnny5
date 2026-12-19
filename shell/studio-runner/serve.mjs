// Serves the built Humanoit editor on loopback for the Johnny 5 Studio window.
// Run by the app with its own executable in Node mode:
//   <app> studio-serve.mjs <humanoitDir> <port>
// It reuses Humanoit's own static server, which only serves the built site.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, portArg = '5850'] = process.argv.slice(2);
if (!dir) {
  console.error('usage: studio-serve.mjs <humanoitDir> [port]');
  process.exit(2);
}
const port = Number(portArg);
process.chdir(dir);
// A local build must not inherit a deployment-specific remote editor grant.
process.env.HUMANOIT_EDITOR_ORIGIN = '';
const load = (rel) => import(pathToFileURL(join(dir, rel)).href);

try {
  const { indexLocalLibrary } = await load('scripts/local-library.mjs');
  await indexLocalLibrary();
} catch (e) {
  console.error('[studio] library index skipped:', e?.message || e);
}

const { webServer } = await load('deploy/web.mjs');
const server = webServer();
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `[studio] port ${port} is in use` : `[studio] ${e.message}`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`[studio] editor at http://127.0.0.1:${port}/editor`));
const stop = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
// The app keeps our stdin open; when it closes, the app is gone.
if (process.env.JOHNNY5_WATCH_STDIN === '1') {
  process.stdin.on('end', stop).on('close', stop).on('error', stop).resume();
}
