const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
// Tests point the app at a throwaway data folder. (Changing APPDATA does not work: Windows
// gives Electron the real folder regardless.)
if (process.env.VOUCHER_USER_DATA) app.setPath('userData', process.env.VOUCHER_USER_DATA);
const updater = require('./updater');

let db = null;
let win = null;

const dataDir = () => app.getPath('userData');
const dbFile = () => path.join(dataDir(), 'vouchers.db');
const backupDir = () => path.join(dataDir(), 'backups');
const KEEP_AUTO_BACKUPS = 30;

const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
const sqlStr = s => "'" + String(s).replace(/'/g, "''") + "'";

// ---------- database ----------
function openDb() {
  fs.mkdirSync(dataDir(), { recursive: true });
  db = new DatabaseSync(dbFile());
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS companies (
      id      INTEGER PRIMARY KEY,
      name    TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
      created TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS holders (
      id      INTEGER PRIMARY KEY,
      name    TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
      created TEXT
    );
  `);
  upgradeEntries();
  // Names typed into "Hold by" before the list existed become list entries.
  db.prepare(`INSERT OR IGNORE INTO holders (name, created)
              SELECT DISTINCT trim(hold_by), ? FROM entries WHERE trim(hold_by) <> ''`).run(new Date().toISOString());
  // Make every voucher use the listed spelling ("ana " and "ANA" become "Ana").
  db.exec(`UPDATE entries SET hold_by = (SELECT h.name FROM holders h WHERE h.name = trim(entries.hold_by) COLLATE NOCASE)
           WHERE trim(hold_by) <> '' AND hold_by IS NOT (SELECT h.name FROM holders h WHERE h.name = trim(entries.hold_by) COLLATE NOCASE)`);
}

// Current layout of the vouchers table. "created" is the date added, set by the app when an entry is saved.
const ENTRY_COLS = ['id', 'company', 'type', 'period', 'no', 'payee', 'purpose', 'rfp', 'date', 'check_no', 'amount', 'pickup', 'hold_by', 'status', 'created', 'updated'];
const entriesTable = name => `CREATE TABLE ${name} (
      id       TEXT PRIMARY KEY,
      company  INTEGER NOT NULL REFERENCES companies(id),
      type     TEXT NOT NULL CHECK (type IN ('JV','CV')),
      period   TEXT NOT NULL DEFAULT '',
      no       INTEGER NOT NULL CHECK (no > 0),
      payee    TEXT NOT NULL,
      purpose  TEXT NOT NULL,
      rfp      TEXT NOT NULL DEFAULT '',
      date     TEXT NOT NULL,
      check_no TEXT NOT NULL DEFAULT '',
      amount   REAL NOT NULL CHECK (amount > 0),
      pickup   TEXT NOT NULL DEFAULT '',
      hold_by  TEXT NOT NULL DEFAULT '',
      status   TEXT NOT NULL DEFAULT '' CHECK (status IN ('','Filed','Hold','Cancelled')),
      created  TEXT,
      updated  TEXT,
      UNIQUE (company, type, period, no)
    )`;

// Creates the table, or rebuilds one made by an earlier version (missing columns, or a
// status rule that did not allow a blank status). A copy of the file is kept first.
function upgradeEntries() {
  const cur = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'entries'").get();
  if (!cur) { db.exec(entriesTable('entries')); return; }
  const have = db.prepare('PRAGMA table_info(entries)').all().map(c => c.name);
  const upToDate = ENTRY_COLS.every(c => have.includes(c)) && /status IN \('',/.test(cur.sql);
  if (upToDate) return;

  fs.mkdirSync(backupDir(), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  db.exec('VACUUM INTO ' + sqlStr(path.join(backupDir(), `before-upgrade-${stamp}.db`)));

  const keep = ENTRY_COLS.filter(c => have.includes(c)).join(', ');
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(entriesTable('entries_new'));
    db.exec(`INSERT INTO entries_new (${keep}) SELECT ${keep} FROM entries`);
    db.exec('DROP TABLE entries');
    db.exec('ALTER TABLE entries_new RENAME TO entries');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

const STATUSES = ['', 'Filed', 'Hold', 'Cancelled'];

// One copy per day in the backups folder; the oldest are removed past KEEP_AUTO_BACKUPS.
function autoBackup() {
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
    const target = path.join(backupDir(), `vouchers-${today()}.db`);
    if (!fs.existsSync(target)) db.exec('VACUUM INTO ' + sqlStr(target));
    const old = fs.readdirSync(backupDir()).filter(f => /^vouchers-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_AUTO_BACKUPS))) fs.rmSync(path.join(backupDir(), f));
  } catch (e) {
    console.error('Automatic backup failed:', e);
  }
}

const fromRow = r => ({
  id: r.id, company: r.company, type: r.type, period: r.period, no: r.no, payee: r.payee, purpose: r.purpose,
  rfp: r.rfp, date: r.date, check: r.check_no, amount: r.amount,
  pickup: r.pickup, holdBy: r.hold_by, status: r.status, created: r.created, updated: r.updated,
});

// Checks and normalises an entry coming from the window; the id is always derived here.
function clean(d) {
  if (!d || typeof d !== 'object') throw new Error('Missing entry.');
  const company = Number(d.company);
  if (!Number.isInteger(company) || !db.prepare('SELECT 1 FROM companies WHERE id = ?').get(company)) throw new Error('Pick a company.');
  const type = d.type === 'JV' || d.type === 'CV' ? d.type : null;
  if (!type) throw new Error('Voucher type must be JV or CV.');
  const no = Number(d.no);
  if (!Number.isInteger(no) || no < 1) throw new Error('Voucher number must be a whole number of 1 or more.');
  const period = type === 'JV' ? String(d.period ?? '') : '';
  if (type === 'JV' && !/^\d{6}$/.test(period)) throw new Error('Journal voucher period must be MMYYYY.');
  const s = k => String(d[k] ?? '').trim();
  const amount = Math.round(Number(d.amount) * 100) / 100;
  if (!(amount > 0)) throw new Error('Amount must be greater than zero.');
  if (!s('payee') || !s('purpose')) throw new Error('Payee and purpose are required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s('date'))) throw new Error('Voucher date is invalid.');
  if (s('pickup') && !/^\d{4}-\d{2}-\d{2}$/.test(s('pickup'))) throw new Error('Pickup / deposit date is invalid.');
  let holdBy = s('holdBy');
  if (holdBy) {
    const h = db.prepare('SELECT name FROM holders WHERE name = ? COLLATE NOCASE').get(holdBy);
    if (!h) throw new Error(`"${holdBy}" is not in the Holders list.`);
    holdBy = h.name;
  }
  const status = STATUSES.includes(d.status ?? '') ? (d.status ?? '') : null;
  if (status === null) throw new Error('Status must be blank, Filed, Hold or Cancelled.');
  // Each company has its own JV and CV series, so the company is part of the id.
  const id = `${company}-` + (type === 'JV' ? `JV-${period}-${String(no).padStart(3, '0')}` : `CV-${String(no).padStart(4, '0')}`);
  return {
    id, company, type, period, no, payee: s('payee'), purpose: s('purpose'), rfp: s('rfp'), date: s('date'),
    check_no: s('check'), amount, pickup: s('pickup'), hold_by: holdBy, status, created: s('created') || new Date().toISOString(), updated: s('updated') || null,
  };
}

const INSERT = `INSERT INTO entries (id,company,type,period,no,payee,purpose,rfp,date,check_no,amount,pickup,hold_by,status,created,updated)
                VALUES (:id,:company,:type,:period,:no,:payee,:purpose,:rfp,:date,:check_no,:amount,:pickup,:hold_by,:status,:created,:updated)`;

function result(fn) {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    const msg = String(e?.message || e);
    if (/UNIQUE constraint failed: companies/i.test(msg)) return { ok: false, code: 'nameTaken', message: 'A company with that name already exists.' };
    if (/UNIQUE constraint failed: holders/i.test(msg)) return { ok: false, code: 'nameTaken', message: 'That name is already in the list.' };
    if (/UNIQUE constraint failed/i.test(msg)) return { ok: false, code: 'taken', message: 'That voucher number is already used.' };
    return { ok: false, code: 'error', message: msg };
  }
}

function inTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const v = fn();
    db.exec('COMMIT');
    return v;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---------- IPC ----------
const cleanName = (n, what) => {
  const s = String(n ?? '').trim().replace(/\s+/g, ' ');
  if (!s) throw new Error(`Enter the ${what}.`);
  if (s.length > 200) throw new Error(`The ${what} is too long.`);
  return s;
};
const companyName = n => cleanName(n, 'company name');
const personName = n => cleanName(n, 'name');

ipcMain.handle('companies:list', () =>
  result(() => db.prepare(`SELECT c.id, c.name, COUNT(e.id) AS entries
                           FROM companies c LEFT JOIN entries e ON e.company = c.id
                           GROUP BY c.id ORDER BY c.name COLLATE NOCASE`).all()
    .map(r => ({ id: r.id, name: r.name, entries: Number(r.entries) }))));

ipcMain.handle('companies:add', (_e, name) =>
  result(() => Number(db.prepare('INSERT INTO companies (name, created) VALUES (?, ?)')
    .run(companyName(name), new Date().toISOString()).lastInsertRowid)));

ipcMain.handle('companies:rename', (_e, id, name) =>
  result(() => db.prepare('UPDATE companies SET name = ? WHERE id = ?').run(companyName(name), Number(id)).changes));

ipcMain.handle('companies:remove', (_e, id) =>
  result(() => {
    const n = db.prepare('SELECT COUNT(*) AS n FROM entries WHERE company = ?').get(Number(id)).n;
    if (Number(n) > 0) throw new Error('This company has vouchers, so it cannot be removed.');
    return db.prepare('DELETE FROM companies WHERE id = ?').run(Number(id)).changes;
  }));

ipcMain.handle('holders:list', () =>
  result(() => db.prepare(`SELECT h.id, h.name, (SELECT COUNT(*) FROM entries e WHERE e.hold_by = h.name COLLATE NOCASE) AS entries
                           FROM holders h ORDER BY h.name COLLATE NOCASE`).all()
    .map(r => ({ id: r.id, name: r.name, entries: Number(r.entries) }))));

ipcMain.handle('holders:add', (_e, name) =>
  result(() => Number(db.prepare('INSERT INTO holders (name, created) VALUES (?, ?)')
    .run(personName(name), new Date().toISOString()).lastInsertRowid)));

// Renaming a person also renames them on every voucher they hold.
ipcMain.handle('holders:rename', (_e, id, name) =>
  result(() => inTransaction(() => {
    const old = db.prepare('SELECT name FROM holders WHERE id = ?').get(Number(id));
    if (!old) throw new Error('That person is no longer in the list.');
    const n = personName(name);
    db.prepare('UPDATE holders SET name = ? WHERE id = ?').run(n, Number(id));
    db.prepare('UPDATE entries SET hold_by = ? WHERE hold_by = ? COLLATE NOCASE').run(n, old.name);
    return true;
  })));

ipcMain.handle('holders:remove', (_e, id) =>
  result(() => {
    const h = db.prepare('SELECT name FROM holders WHERE id = ?').get(Number(id));
    if (!h) return 0;
    const n = db.prepare('SELECT COUNT(*) AS n FROM entries WHERE hold_by = ? COLLATE NOCASE').get(h.name).n;
    if (Number(n) > 0) throw new Error(`${h.name} is on vouchers, so they cannot be removed.`);
    return db.prepare('DELETE FROM holders WHERE id = ?').run(Number(id)).changes;
  }));

ipcMain.handle('entries:list', () =>
  result(() => db.prepare('SELECT * FROM entries ORDER BY type, period, no').all().map(fromRow)));

ipcMain.handle('entries:add', (_e, doc) =>
  result(() => {
    const r = clean(doc);
    r.created = new Date().toISOString(); // date added is always the moment of saving
    r.updated = null;
    db.prepare(INSERT).run(r);
    return r.id;
  }));

ipcMain.handle('entries:update', (_e, oldId, doc) =>
  result(() => inTransaction(() => {
    const r = clean(doc);
    const old = db.prepare('SELECT created FROM entries WHERE id = ?').get(String(oldId));
    if (!old) throw new Error('The entry being edited no longer exists.');
    r.created = old.created;
    r.updated = new Date().toISOString();
    db.prepare('DELETE FROM entries WHERE id = ?').run(String(oldId));
    db.prepare(INSERT).run(r);
    return r.id;
  })));

ipcMain.handle('entries:remove', (_e, id) =>
  result(() => db.prepare('DELETE FROM entries WHERE id = ?').run(String(id)).changes));

ipcMain.handle('settings:getStart', () =>
  result(() => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'startCV'").get();
    return row ? Number(row.value) || 1 : 1;
  }));

ipcMain.handle('settings:setStart', (_e, n) =>
  result(() => {
    const c = Number(n);
    if (!Number.isInteger(c) || c < 1) throw new Error('Use a whole number of 1 or more.');
    db.prepare("INSERT INTO settings (key, value) VALUES ('startCV', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(c));
    return c;
  }));

ipcMain.handle('file:exportCsv', async (_e, text) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export vouchers to CSV',
    defaultPath: path.join(app.getPath('documents'), `vouchers-${today()}.csv`),
    filters: [{ name: 'CSV file', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return { ok: true, value: null };
  // The BOM makes Excel read ₱ and accented names correctly.
  return result(() => { fs.writeFileSync(filePath, '\uFEFF' + String(text), 'utf8'); return filePath; });
});

ipcMain.handle('file:backup', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Back up the voucher database',
    defaultPath: path.join(app.getPath('documents'), `vouchers-backup-${today()}.db`),
    filters: [{ name: 'Database backup', extensions: ['db'] }],
  });
  if (canceled || !filePath) return { ok: true, value: null };
  return result(() => {
    if (fs.existsSync(filePath)) fs.rmSync(filePath);
    db.exec('VACUUM INTO ' + sqlStr(filePath));
    return filePath;
  });
});

ipcMain.handle('file:info', () => ({ ok: true, value: { dbPath: dbFile(), backupDir: backupDir() } }));
ipcMain.handle('file:showData', () => { shell.showItemInFolder(dbFile()); return { ok: true, value: true }; });

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 420,
    minHeight: 500,
    show: false,
    backgroundColor: '#ffffff',
    title: 'Voucher Entry',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.once('did-finish-load', () => updater.markStarted());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ role: 'quit', label: 'Exit' }] },
  { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
  { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  { label: 'Help', submenu: [
    { label: 'Check for updates', click: () => updater.check(true) },
    { label: 'About Voucher Entry', click: () => dialog.showMessageBox(win, { type: 'info', title: 'About', message: 'Voucher Entry', detail: `Version ${updater.VERSION}\nData: ${dbFile()}` }) },
  ] },
]));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    try {
      openDb();
    } catch (e) {
      dialog.showErrorBox('Voucher Entry', 'Could not open the voucher database:\n' + (e?.message || e));
      app.quit();
      return;
    }
    autoBackup();
    createWindow();
    updater.start();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { try { db?.close(); } catch {} });
}
