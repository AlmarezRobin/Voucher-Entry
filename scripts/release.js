// Builds a signed update for GitHub Releases.
//   npm run release                      -> update files only (small; enough for installed apps)
//   npm run release -- --installer       -> also the full setup zip for first-time installs
//   npm run release -- --notes "Fixed …" -> text shown as "What's new"
// Output goes to release\v<version>\. If the GitHub CLI (gh) is installed and signed in,
// the release is created and the files uploaded; otherwise the steps to upload by hand are printed.
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
// The app's own files: copied by install.ps1, packed into every update.
const APP_FILES = ['main.js', 'preload.js', 'updater.js', 'update-public-key.pem'];
const APP_DIRS = ['renderer'];

const readPkg = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const appPackageJson = (pkg, version, main) =>
  JSON.stringify({ name: pkg.name, productName: pkg.productName, version, main, updates: pkg.updates }, null, 2);

function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

// files: { 'renderer/app.js': base64, ... } plus package.json for the given version
function collectFiles(pkg, version) {
  const files = {};
  for (const f of APP_FILES) files[f] = fs.readFileSync(path.join(ROOT, f)).toString('base64');
  for (const d of APP_DIRS) for (const rel of walk(path.join(ROOT, d))) files[d + '/' + rel] = fs.readFileSync(path.join(ROOT, d, rel)).toString('base64');
  files['package.json'] = Buffer.from(appPackageJson(pkg, version, 'main.js')).toString('base64');
  return files;
}

function loadKeys() {
  const keyFile = process.env.VOUCHER_SIGNING_KEY || path.join(os.homedir(), '.voucher-entry', 'update-signing-key.pem');
  if (!fs.existsSync(keyFile)) throw new Error(`No signing key at ${keyFile}. Run "npm run keygen" first.`);
  const privateKey = crypto.createPrivateKey(fs.readFileSync(keyFile));
  const shipped = fs.readFileSync(path.join(ROOT, 'update-public-key.pem'), 'utf8').trim();
  const derived = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).trim();
  if (shipped !== derived) throw new Error('update-public-key.pem does not match your signing key. Installed apps would reject this update.');
  return privateKey;
}

function buildBundle(version, privateKey) {
  const pkg = readPkg();
  const bundle = zlib.gzipSync(Buffer.from(JSON.stringify({ format: 1, version, files: collectFiles(pkg, version) })), { level: 9 });
  const sig = crypto.sign(null, bundle, privateKey).toString('base64');
  return { bundle, sig };
}

// Full install folder: Electron's program files unchanged (exe only renamed) + the app in resources\app.
function buildInstallerZip(version, outDir) {
  const pkg = readPkg();
  const stage = path.join(outDir, 'stage');
  const appDir = path.join(stage, 'Voucher Entry');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'node_modules', 'electron', 'dist'), appDir, { recursive: true });
  fs.renameSync(path.join(appDir, 'electron.exe'), path.join(appDir, 'Voucher Entry.exe'));
  fs.rmSync(path.join(appDir, 'resources', 'default_app.asar'), { force: true });
  const res = path.join(appDir, 'resources', 'app');
  for (const [rel, b64] of Object.entries(collectFiles(pkg, version))) {
    const out = path.join(res, ...rel.split('/'));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  }
  fs.copyFileSync(path.join(ROOT, 'loader.js'), path.join(res, 'loader.js'));
  fs.writeFileSync(path.join(res, 'package.json'), appPackageJson(pkg, version, 'loader.js'));
  fs.copyFileSync(path.join(ROOT, 'scripts', 'setup.ps1'), path.join(stage, 'setup.ps1'));
  fs.writeFileSync(path.join(stage, 'Install Voucher Entry.cmd'),
    '@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"\r\npause\r\n');
  const zip = path.join(outDir, `Voucher-Entry-${version}-setup.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('tar', ['-a', '-c', '-f', zip, '-C', stage, 'Voucher Entry', 'setup.ps1', 'Install Voucher Entry.cmd'], { stdio: 'inherit' });
  fs.rmSync(stage, { recursive: true, force: true });
  return zip;
}

function main() {
  const args = process.argv.slice(2);
  const pkg = readPkg();
  const version = pkg.version;
  const repo = String(pkg.updates?.repo || '').trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`package.json version "${version}" must look like 1.2.3`);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Set "updates": { "repo": "your-github-name/voucher-entry" } in package.json first.');
  const notesAt = args.indexOf('--notes');
  const notes = notesAt >= 0 ? String(args[notesAt + 1] || '') : `Voucher Entry ${version}`;

  const privateKey = loadKeys();
  const outDir = path.join(ROOT, 'release', 'v' + version);
  fs.mkdirSync(outDir, { recursive: true });
  const { bundle, sig } = buildBundle(version, privateKey);
  const files = [path.join(outDir, `voucher-entry-${version}.bundle`), path.join(outDir, `voucher-entry-${version}.bundle.sig`)];
  fs.writeFileSync(files[0], bundle);
  fs.writeFileSync(files[1], sig);
  console.log(`Update for ${version}: ${(bundle.length / 1024).toFixed(0)} KB, signed.`);
  if (args.includes('--installer')) { files.push(buildInstallerZip(version, outDir)); console.log('Setup zip built.'); }

  const gh = spawnSync('gh', ['--version'], { stdio: 'ignore', shell: false });
  if (gh.status === 0) {
    execFileSync('gh', ['release', 'create', 'v' + version, ...files, '--repo', repo, '--title', `Voucher Entry ${version}`, '--notes', notes], { stdio: 'inherit' });
    console.log(`Published v${version}. Installed apps will offer it within 6 hours, or at their next start.`);
  } else {
    console.log(`
To publish (GitHub website):
  1. Open https://github.com/${repo}/releases/new
  2. Tag: v${version}    Title: Voucher Entry ${version}
  3. Describe the changes (shown in the app as "What's new").
  4. Drag in these files from ${outDir}:
${files.map(f => '       ' + path.basename(f)).join('\n')}
  5. Click "Publish release" (not "pre-release" or draft).`);
  }
}

module.exports = { buildBundle, buildInstallerZip, collectFiles, APP_FILES };
if (require.main === module) {
  try { main(); } catch (e) { console.error('Release failed: ' + e.message); process.exit(1); }
}
