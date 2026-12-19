// Checks GitHub Releases for a newer version and installs it when the user clicks "Update now".
// A release carries two files: voucher-entry-<version>.bundle (the app's code, gzipped JSON)
// and voucher-entry-<version>.bundle.sig (an Ed25519 signature made by scripts/release.js).
// Nothing is installed unless the signature matches update-public-key.pem shipped with the app.
const { app, net, ipcMain, BrowserWindow } = require('electron');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const path = require('node:path');
const fs = require('node:fs');

const HERE = __dirname;
const pkg = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const REPO = String(pkg.updates?.repo || '').trim();
const API = process.env.VOUCHER_UPDATE_API || 'https://api.github.com'; // override only for testing
const CHECK_EVERY = 6 * 60 * 60 * 1000;
const MAX_BUNDLE = 20 * 1024 * 1024;

let publicKey = null;
try { publicKey = crypto.createPublicKey(fs.readFileSync(path.join(HERE, 'update-public-key.pem'))); } catch {}

// Only the installed app (renamed exe + loader) can update itself; `npm start` only reports.
const canInstall = app.isPackaged && fs.existsSync(path.join(path.dirname(process.execPath), 'resources', 'app', 'loader.js'));
const updatesDir = path.join(path.dirname(process.execPath), 'updates');

let state = { status: 'idle', current: VERSION };
let release = null;
let busy = false;

const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const isVersion = v => /^\d+\.\d+\.\d+$/.test(v);
function set(s) {
  state = { current: VERSION, canInstall, ...s };
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:status', state);
}

async function getJson(url) {
  const r = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VoucherEntry-Updater' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return r.json();
}
async function getBytes(url, max) {
  const r = await net.fetch(url, { headers: { 'User-Agent': 'VoucherEntry-Updater' } });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > max) throw new Error('Update file is too large');
  return b;
}

let checking = null;
// A manual check during an automatic one waits for it and then reports its result.
async function check(manual) {
  if (checking) { await checking; if (manual && state.status === 'none') set({ ...state, checkedManually: true }); return state; }
  if (busy) return state;
  checking = doCheck(manual);
  try { return await checking; } finally { checking = null; }
}
async function doCheck(manual) {
  if (!REPO || !publicKey) { if (!manual) { set({ status: 'idle' }); return state; } set({ status: 'disabled', message: !REPO ? 'Updates are not set up (no GitHub repository in package.json).' : 'Updates are not set up (update-public-key.pem is missing).' }); return state; }
  busy = true;
  if (manual) set({ status: 'checking' });
  try {
    const rel = await getJson(`${API}/repos/${REPO}/releases/latest`);
    const version = String(rel?.tag_name || '').replace(/^v/i, '');
    // A version that was installed here but failed to start is skipped until a newer one is published.
    const failedHere = isVersion(version) && fs.existsSync(path.join(updatesDir, version, '.failed'));
    if (!rel || !isVersion(version) || cmp(version, VERSION) <= 0 || failedHere) { release = null; set({ status: 'none', checkedManually: !!manual }); return state; }
    const asset = n => rel.assets?.find(a => a.name === n)?.browser_download_url;
    const bundleUrl = asset(`voucher-entry-${version}.bundle`), sigUrl = asset(`voucher-entry-${version}.bundle.sig`);
    if (!bundleUrl || !sigUrl) { set({ status: manual ? 'error' : 'none', message: `Version ${version} is on GitHub but its update files are missing.` }); return state; }
    release = { version, bundleUrl, sigUrl, notes: String(rel.body || '').slice(0, 1500) };
    set({ status: 'available', version, notes: release.notes });
  } catch (e) {
    // Offline is normal; only a manual check reports it.
    set(manual ? { status: 'error', message: 'Could not check for updates: ' + (e?.message || e) } : { status: 'idle' });
  } finally { busy = false; }
  return state;
}

function safeRel(p) {
  return typeof p === 'string' && /^[A-Za-z0-9._\-/ ]+$/.test(p) && !p.split('/').some(s => s === '..' || s === '') && !p.startsWith('/');
}

async function install() {
  if (checking) await checking;
  if (!release) await check(true);
  if (busy || !release) return state;
  if (!canInstall) { set({ status: 'error', message: 'Updates can only be installed in the installed app, not when run from source.' }); return state; }
  busy = true;
  const { version } = release;
  try {
    set({ status: 'downloading', version });
    const bundle = await getBytes(release.bundleUrl, MAX_BUNDLE);
    const sig = Buffer.from((await getBytes(release.sigUrl, 4096)).toString('utf8').trim(), 'base64');
    if (!crypto.verify(null, bundle, publicKey, sig)) throw new Error('The update’s signature does not match. It was not installed.');
    const payload = JSON.parse(zlib.gunzipSync(bundle).toString('utf8'));
    if (payload.format !== 1 || payload.version !== version) throw new Error('The update file is not for version ' + version + '.');

    const dir = path.join(updatesDir, version), tmp = dir + '.tmp';
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const [rel, b64] of Object.entries(payload.files || {})) {
      if (!safeRel(rel)) throw new Error('The update contains an invalid file name.');
      const out = path.join(tmp, ...rel.split('/'));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(b64, 'base64'));
    }
    for (const need of ['main.js', 'preload.js', 'package.json', 'renderer/index.html'])
      if (!fs.existsSync(path.join(tmp, ...need.split('/')))) throw new Error('The update is incomplete (' + need + ' missing).');
    fs.writeFileSync(path.join(tmp, '.verified'), new Date().toISOString());
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(tmp, dir);

    // Keep the new version and the one running now; remove older update folders.
    for (const d of fs.readdirSync(updatesDir)) {
      const full = path.join(updatesDir, d);
      if (full !== dir && path.resolve(full) !== path.resolve(HERE)) fs.rmSync(full, { recursive: true, force: true });
    }
    set({ status: 'restarting', version });
    setTimeout(() => { app.relaunch(); app.quit(); }, 600);
  } catch (e) {
    set({ status: 'error', version, message: String(e?.message || e) });
  } finally { busy = false; }
  return state;
}

function start() {
  ipcMain.handle('update:state', () => state);
  ipcMain.handle('update:check', () => check(true));
  ipcMain.handle('update:install', () => install());
  setTimeout(() => check(false), 4000);
  setInterval(() => check(false), CHECK_EVERY);
}

// Called once the window has loaded: marks an update as working, so the loader keeps using it.
function markStarted() {
  if (fs.existsSync(path.join(HERE, '.attempt'))) { try { fs.writeFileSync(path.join(HERE, '.ok'), new Date().toISOString()); } catch {} }
}

module.exports = { start, check, markStarted, VERSION };
