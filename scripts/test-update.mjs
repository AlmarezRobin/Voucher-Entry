// End-to-end test of "Update now", against a fake GitHub API on this PC.  Run: npm run test:update
// Installs the current code into a temporary folder (with its own data folder, never the real one),
// then serves three releases: a good signed one, one with a forged signature, and a signed one
// that crashes on start. Needs the signing key from "npm run keygen". Takes about 2 minutes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const REPO_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1'), '..');
const SCR = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-update-test-'));
const rel = require(REPO_DIR + '/scripts/release.js');
const DEST = path.join(SCR, 'inst6', 'Voucher Entry');
const APPDATA = path.join(SCR, 'appdata6');
const EXE = path.join(DEST, 'Voucher Entry.exe');
const out = [];
const log = (k, v) => { out.push([k, v]); console.log(k, JSON.stringify(v)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1) install 1.1.0 into a throwaway folder, pointed at a fake repo
fs.rmSync(path.join(SCR, 'inst6'), { recursive: true, force: true });
fs.rmSync(APPDATA, { recursive: true, force: true });
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', REPO_DIR + '/install.ps1', '-Dest', DEST, '-NoShortcuts'], { stdio: 'inherit' });
const pj = path.join(DEST, 'resources', 'app', 'package.json');
const p = JSON.parse(fs.readFileSync(pj, 'utf8')); p.updates = { repo: 'test/voucher-entry' }; fs.writeFileSync(pj, JSON.stringify(p));

// 2) releases to serve
const key = crypto.createPrivateKey(fs.readFileSync(path.join(os.homedir(), '.voucher-entry', 'update-signing-key.pem')));
const pkg = JSON.parse(fs.readFileSync(REPO_DIR + '/package.json', 'utf8')); pkg.updates = { repo: 'test/voucher-entry' };
function makeBundle(version, mutate) {
  const files = rel.collectFiles(pkg, version);
  mutate?.(files);
  const bundle = zlib.gzipSync(Buffer.from(JSON.stringify({ format: 1, version, files })));
  return { bundle, sig: crypto.sign(null, bundle, key).toString('base64') };
}
const releases = {
  '1.1.1': makeBundle('1.1.1'),
  '1.1.2': (() => { const b = makeBundle('1.1.2'); const other = crypto.generateKeyPairSync('ed25519').privateKey; return { bundle: b.bundle, sig: crypto.sign(null, b.bundle, other).toString('base64') }; })(),
  '1.1.3': makeBundle('1.1.3', f => { f['main.js'] = Buffer.from("throw new Error('broken update for testing')").toString('base64'); }),
};
let latest = '1.1.1';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/repos/test/voucher-entry/releases/latest') {
    const base = `http://127.0.0.1:${server.address().port}`;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ tag_name: 'v' + latest, body: 'Test notes ' + latest, assets: [
      { name: `voucher-entry-${latest}.bundle`, browser_download_url: `${base}/redirect/${latest}/bundle` },
      { name: `voucher-entry-${latest}.bundle.sig`, browser_download_url: `${base}/dl/${latest}/sig` }] }));
  }
  let m = u.pathname.match(/^\/redirect\/([\d.]+)\/bundle$/);
  if (m) { res.writeHead(302, { location: `/dl/${m[1]}/bundle` }); return res.end(); } // like GitHub's CDN redirect
  m = u.pathname.match(/^\/dl\/([\d.]+)\/(bundle|sig)$/);
  if (m && releases[m[1]]) return res.end(m[2] === 'bundle' ? releases[m[1]].bundle : releases[m[1]].sig);
  res.writeHead(404); res.end();
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

// 3) drive the installed app over the DevTools protocol
const PORT = 9333;
function launch() {
  return spawn(EXE, [`--remote-debugging-port=${PORT}`], { env: { ...process.env, VOUCHER_USER_DATA: path.join(APPDATA, 'Voucher Entry'), VOUCHER_UPDATE_API: `http://127.0.0.1:${server.address().port}` }, detached: true, stdio: 'ignore' });
}
async function page(timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const t = list.find(x => x.type === 'page' && x.url.includes('index.html'));
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        let id = 0; const wait = new Map();
        ws.onmessage = e => { const m = JSON.parse(e.data); if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
        const ev = expr => new Promise(r => { const i = ++id; wait.set(i, m => r(m.result?.result?.value)); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
        return { ev, close: () => ws.close() };
      }
    } catch {}
    await sleep(400);
  }
  throw new Error('app window not reachable');
}
const procs = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='Voucher Entry.exe'" | Where-Object { $_.ExecutablePath -eq '${EXE}' } | Measure-Object).Count`]).toString().trim();
const killAll = () => execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='Voucher Entry.exe'" | Where-Object { $_.ExecutablePath -eq '${EXE}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]);
const barText = `(async()=>{for(let i=0;i<60;i++){const t=document.getElementById('updT').textContent;if(t&&!document.getElementById('upd').hidden&&!/Checking/.test(t))return t;await new Promise(r=>setTimeout(r,250))}return 'NO BAR'})()`;

try {
  launch();
  let pg = await page();
  log('1.1.0 version', await pg.ev(`(async()=>{await new Promise(r=>setTimeout(r,500));return document.getElementById('ver').textContent})()`));
  log('offered', await pg.ev(barText));
  log('button', await pg.ev(`(()=>{const b=document.getElementById('updBtn');return [b.hidden,b.textContent]})()`));
  // typing guard
  log('typing guard', await pg.ev(`(async()=>{document.getElementById('payee').value='half typed';document.getElementById('updBtn').click();await new Promise(r=>setTimeout(r,100));const d=document.getElementById('cdlg');const r=[d.open,document.getElementById('cHint').textContent];document.getElementById('cNo').click();document.getElementById('payee').value='';return r})()`));
  await pg.ev(`document.getElementById('updBtn').click()`);
  pg.close();
  await sleep(4000);
  pg = await page(30000);
  await sleep(800);
  log('after update version', await pg.ev(`document.getElementById('ver').textContent`));
  log('updates folder', fs.readdirSync(path.join(DEST, 'updates')).map(d => [d, fs.readdirSync(path.join(DEST, 'updates', d)).filter(f => f.startsWith('.'))]));
  log('running processes', procs());

  // forged signature
  latest = '1.1.2';
  log('check 1.1.2', await pg.ev(`(async()=>{await window.vouchers.checkUpdate();await new Promise(r=>setTimeout(r,300));return document.getElementById('updT').textContent})()`));
  await pg.ev(`document.getElementById('updBtn').click()`);
  log('forged result', await pg.ev(`(async()=>{for(let i=0;i<40;i++){const t=document.getElementById('updT').textContent;if(!/Downloading/.test(t))return [t,document.getElementById('upd').className];await new Promise(r=>setTimeout(r,250))}return 'stuck'})()`));
  log('forged not installed', !fs.existsSync(path.join(DEST, 'updates', '1.1.2')));

  // broken (signed) update -> loader falls back
  latest = '1.1.3';
  log('check 1.1.3', await pg.ev(`(async()=>{await window.vouchers.checkUpdate();await new Promise(r=>setTimeout(r,300));return document.getElementById('updT').textContent})()`));
  await pg.ev(`document.getElementById('updBtn').click()`);
  pg.close();
  await sleep(7000);
  pg = await page(30000);
  await sleep(800);
  log('after broken update version', await pg.ev(`document.getElementById('ver').textContent`));
  log('1.1.3 markers', fs.existsSync(path.join(DEST, 'updates', '1.1.3')) ? fs.readdirSync(path.join(DEST, 'updates', '1.1.3')).filter(f => f.startsWith('.')) : 'gone');
  log('data dir', fs.readdirSync(path.join(APPDATA, 'Voucher Entry')).filter(f => /vouchers|backups/.test(f)));
  pg.close();
} catch (e) { log('ERROR', String(e.stack || e)); }
finally {
  try { killAll(); } catch {}
  server.close();
  const get = k => JSON.stringify(out.find(o => o[0] === k)?.[1]);
  const checks = [
    ['offers the new version', get('offered') === '"Version 1.1.1 is available"'],
    ['asks before discarding a half-typed voucher', /true/.test(get('typing guard'))],
    ['installs and restarts on the new version', get('after update version') === '"Version 1.1.1"'],
    ['refuses a forged signature', /signature does not match/.test(get('forged result')) && get('forged not installed') === 'true'],
    ['falls back when an update cannot start', get('after broken update version') === '"Version 1.1.1"' && /\.failed/.test(get('1.1.3 markers'))],
    ['uses its own data folder', /vouchers\.db/.test(get('data dir'))],
  ];
  console.log('\n' + checks.map(([n, ok]) => (ok ? 'PASS ' : 'FAIL ') + n).join('\n'));
  try { fs.rmSync(SCR, { recursive: true, force: true }); } catch {}
  process.exitCode = checks.every(c => c[1]) && !out.some(o => o[0] === 'ERROR') ? 0 : 1;
}
