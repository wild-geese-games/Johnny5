// Starts Humanoit's Companion for the Johnny 5 Studio and stops it when the
// app goes away. Run by the app with its own executable in Node mode:
//   <app> companion-run.mjs <humanoitDir>
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error('usage: companion-run.mjs <humanoitDir>');
  process.exit(2);
}
process.chdir(dir);
const { startCompanion } = await import(pathToFileURL(join(dir, 'companion', 'main.mjs')).href);
await startCompanion();
if (process.env.JOHNNY5_WATCH_STDIN === '1') {
  const stop = () => {
    process.emit('SIGTERM');
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.stdin.on('end', stop).on('close', stop).on('error', stop).resume();
}
