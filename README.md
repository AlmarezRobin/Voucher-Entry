# Voucher Entry

A Windows desktop app for recording **journal vouchers (JV)** and **check vouchers (CV)** for one or more companies. It runs on one PC for one user, works offline, and keeps everything in a single database file on that PC.

## What it does

- **Entry form:** company, voucher type, voucher number, payee, purpose, request-for-payment number, voucher date, check number and amount. Optional fields: pickup/deposit date, status (Filed, Hold, Cancelled) and hold by.
- **Automatic numbering**, separate for each company:
  - JV numbers follow the month of the voucher date, `MMYYYY-001`, and start again at 001 each month.
  - CV numbers run in one continuous series, `0001`, `0002` and so on.
  - Request-for-payment and check numbers are suggested from that company's last voucher. You can change any suggested number.
- **Gap protection:**
  - Duplicate voucher numbers are refused.
  - Skipping a number needs a confirmation tick.
  - Missing numbers are listed above the register.
  - Only the latest voucher in a series can be deleted.
- **Register:** filter by company, type and status, search, edit, export to CSV (opens in Excel), and back up.
- **Date added:** recorded automatically when a voucher is saved. It can't be edited.
- **Companies** and **Holders** lists, each managed from a button in the header. Hold by is a dropdown of the Holders list.
- **Dashboard:**
  - summary numbers;
  - amount by month (JV and CV);
  - amount by company, or top payees when one company is selected;
  - vouchers by status;
  - vouchers on hold by person.

  Every chart has a Table button.

## Daily use

1. Open **Voucher Entry** from the desktop or the Start menu.
2. The first time, add your companies with **Companies**, and the people who can hold vouchers with **Holders**.
3. Choose the company and voucher type, fill in the form and click **Save entry**.
4. For a company's first check voucher, type the number your paper series is at. After that, the next number is filled in for you.
5. Use **Dashboard** in the header to see totals and charts. Use **Entry** to go back.

## Where your data is

| What | Location |
|---|---|
| Database (all vouchers, companies, holders) | `%APPDATA%\Voucher Entry\vouchers.db` |
| Automatic daily backups (last 30 kept) | `%APPDATA%\Voucher Entry\backups\` |
| Copy made before each database upgrade | `%APPDATA%\Voucher Entry\backups\before-upgrade-*.db` |
| Installed program | `%LOCALAPPDATA%\Programs\Voucher Entry\` |

**Open data folder** at the bottom of the register opens the data location.

### Backups

- The app saves a copy every day automatically, but on the same PC.
- About once a week, click **Back up** and save the copy to a USB drive or a cloud folder. A copy on the same PC won't help if the hard drive fails.

### Restoring a backup

1. Close the app.
2. Copy the backup file into `%APPDATA%\Voucher Entry\`.
3. Rename it to `vouchers.db`, replacing the existing file.
4. Open the app.

## Installing on a PC

You need [Node.js](https://nodejs.org) (the LTS version). With winget: `winget install OpenJS.NodeJS.LTS`.

In PowerShell, in this folder:

```powershell
npm install
npm run install-app
```

This creates the **Voucher Entry** shortcuts on the desktop and in the Start menu. Run `npm run install-app` again after any change to the app; your vouchers are not touched. The app must be closed while it runs.

### Moving to a new PC

1. Install as above on the new PC.
2. Open the app once and close it, so it creates its data folder.
3. Copy `vouchers.db` from the old PC into `%APPDATA%\Voucher Entry\` on the new PC, replacing the empty file.

### Why there is no setup.exe

This PC has Windows **Smart App Control** turned on. It blocks unsigned programs that Windows doesn't recognise, which includes the installer and app that `electron-builder` (`npm run dist`) produces.

`install-app` avoids this by installing Electron's own program file unchanged, only renamed, which Windows already trusts.

A normal setup.exe would need a paid code-signing certificate.

## Updates (for PCs you can't reach)

Installed copies check GitHub Releases at start-up and every 6 hours. When a newer version is published, a bar appears at the top: **Version x.y.z is available, Update now**.

When the user clicks it, the app:
1. downloads the update (about 100 KB);
2. checks its signature;
3. restarts on the new version.

You can also check by hand: **Help → Check for updates**, or the link at the bottom of the register. Updates replace program code only; vouchers are never touched. If an update needs a database change, the app makes it on start-up and keeps a copy of the old database first.

### One-time setup

1. **Create the signing key.** Run `npm run keygen` once. (This PC already has one.)
   - The private key is saved in `%USERPROFILE%\.voucher-entry\update-signing-key.pem`.
   - **Back it up**, for example to a USB drive or a password manager, and never share it.
   - Without it, installed apps won't accept your updates, and everyone would have to reinstall from a new setup zip.
2. **Create a public repository on GitHub**, for example `voucher-entry`. It must be public so the app can download releases without a password. Only the program is published, never voucher data.
3. **Point the app at it.** In `package.json`, set `"updates": { "repo": "your-github-name/voucher-entry" }`.
4. **Run `npm run install-app`** so your own copy checks that repository too.

### Publishing an update

1. Make your changes, then raise `"version"` in `package.json`, for example 1.1.0 → 1.1.1.
2. Run `npm run release -- --notes "What changed"`.
   - Add `--installer` when you also want a new setup zip for first-time installs.
3. If the GitHub CLI (`gh`) is installed and signed in, the release is published automatically. Otherwise the script prints the steps:
   1. Open github.com/your-name/voucher-entry/releases/new.
   2. Set the tag to `v1.1.1`.
   3. Drag in the files from `release\v1.1.1\`.
   4. Click **Publish release**.

### Installing on another PC (first time)

1. Run `npm run release -- --installer` and upload `Voucher-Entry-<version>-setup.zip` with the release.
2. On the other PC, download the zip, then **right-click it → Properties → tick Unblock → OK**. This stops Windows from blocking the extracted files.
3. Extract it, and double-click **Install Voucher Entry.cmd**.
4. From then on, updates arrive through **Update now**.

I haven't tested the setup zip on a second PC. If Windows still blocks it there, use Quick Assist (built into Windows) to help remotely.

### Safety built in

- Only updates signed with your private key are installed. A forged or damaged update is refused and nothing changes.
- If a new version fails to start, the app goes back to the previous version automatically and skips the broken one.
- Before installing, the app asks for confirmation if a voucher is half-typed.

## For developers

| Command | What it does |
|---|---|
| `npm start` | Run the app from source, without installing |
| `npm run install-app` | Install or update the app for this Windows user |
| `npm run keygen` | Create the update signing key (once) |
| `npm run release` | Build a signed update in `release\v<version>\` and publish it if `gh` is available. Add `-- --installer` for the setup zip |
| `npm run test:update` | End-to-end test of "Update now" against a fake GitHub on this PC (about 2 minutes) |
| `npm run dist` | Build an NSIS installer. Smart App Control blocks it on this PC unless the build is code-signed |

### Built with

- **Electron 45**, with no front-end framework: plain HTML, CSS and JavaScript.
- **SQLite**, through Node's built-in `node:sqlite`, so there are no native modules to compile.
- The **Schibsted Grotesk** font, bundled so the app works offline.

### Files

```
main.js              Electron main process: window, SQLite database, upgrades, backups, file dialogs
loader.js            Start-up file of the installed app: runs the newest working update, or the installed code
updater.js           GitHub Releases check, download, signature check, install, restart
update-public-key.pem  Public half of the signing key (ships in the app)
preload.js           The small API the page may call (window.vouchers)
scripts/             keygen.js, release.js, setup.ps1 (inside the setup zip), test-update.mjs
renderer/index.html  Layout and styles
renderer/app.js      Entry form, numbering rules, register, Companies and Holders windows
renderer/dashboard.js  Dashboard tiles and SVG charts
renderer/fonts/      Bundled font files
install.ps1          Per-user install that keeps Electron's program file unchanged
```
