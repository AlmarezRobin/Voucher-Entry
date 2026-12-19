// Creates the update signing key pair. Run once: npm run keygen
// - Private key: %USERPROFILE%\.voucher-entry\update-signing-key.pem (never share or commit it)
// - Public key:  update-public-key.pem in this folder (ships inside the app)
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const keyFile = process.env.VOUCHER_SIGNING_KEY || path.join(os.homedir(), '.voucher-entry', 'update-signing-key.pem');
const pubFile = path.join(__dirname, '..', 'update-public-key.pem');

if (fs.existsSync(keyFile) && !process.argv.includes('--force')) {
  console.error(`A signing key already exists: ${keyFile}
Replacing it means apps already installed elsewhere will refuse your future updates
until they are reinstalled. If you really mean it, run: npm run keygen -- --force`);
  process.exit(1);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(path.dirname(keyFile), { recursive: true });
fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
fs.writeFileSync(pubFile, publicKey.export({ type: 'spki', format: 'pem' }));
console.log(`Private signing key: ${keyFile}
Public key (ships in the app): ${pubFile}

Back up the private key somewhere safe (USB drive, password manager).
Without it you cannot publish updates that installed apps will accept.`);
