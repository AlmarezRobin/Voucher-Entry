// Entry point of the INSTALLED app (resources\app\loader.js). Not used by `npm start`.
// Starts the newest update in <install dir>\updates\<version> that verified and has not
// failed before, and otherwise the code that came with the install. Updates never change
// the program file, so Smart App Control keeps trusting it.
const path = require('node:path');
const fs = require('node:fs');
const { app } = require('electron');

const base = __dirname;
const updatesDir = path.join(path.dirname(process.execPath), 'updates');
const versionOf = dir => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version; } catch { return null; } };
const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const has = (dir, f) => fs.existsSync(path.join(dir, f));

let target = base;
try {
  const candidates = fs.readdirSync(updatesDir)
    .map(d => path.join(updatesDir, d))
    .filter(d => has(d, '.verified') && !has(d, '.failed') && versionOf(d));
  for (const d of candidates) {
    // Started last time but never finished loading its window: treat it as broken.
    if (has(d, '.attempt') && !has(d, '.ok')) fs.writeFileSync(path.join(d, '.failed'), 'did not finish starting');
  }
  const good = candidates.filter(d => !has(d, '.failed')).sort((a, b) => cmp(versionOf(b), versionOf(a)));
  if (good[0] && cmp(versionOf(good[0]), versionOf(base)) > 0) target = good[0];
} catch { /* no updates folder yet */ }

if (target === base) {
  require(path.join(base, 'main.js'));
} else {
  try {
    if (!has(target, '.ok')) fs.writeFileSync(path.join(target, '.attempt'), new Date().toISOString());
    require(path.join(target, 'main.js'));
  } catch (e) {
    try { fs.writeFileSync(path.join(target, '.failed'), String(e && e.stack || e)); } catch {}
    app.relaunch();
    app.exit(0);
  }
}
