# Voucher Entry: development

This page is for the person who maintains the app. For what the app does, how to install the release and how to use it, see [README.md](README.md).

- Source and releases: https://github.com/AlmarezRobin/Voucher-Entry
- Current version: see `version` in `package.json` (1.1.0 is published).

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) LTS: `winget install OpenJS.NodeJS.LTS`
- Git: `winget install Git.Git`
- GitHub CLI, signed in to the account that owns the repository:
  1. `winget install GitHub.cli`
  2. `gh auth login --web`
- The update signing key, at `%USERPROFILE%\.voucher-entry\update-signing-key.pem`. See [Signing key](#signing-key).

If `git` or `gh` is "not recognized" just after installing, restart VS Code or the terminal.

## Run and install from source

```powershell
git clone https://github.com/AlmarezRobin/Voucher-Entry.git
cd Voucher-Entry
npm install
npm start              # run from source, without installing
npm run install-app    # install for this Windows user, with shortcuts
```

Run `npm run install-app` again after any change; the vouchers are not touched. The app must be closed while it runs.

### Where things are

| What | Location |
|---|---|
| Database | `%APPDATA%\Voucher Entry\vouchers.db` |
| Daily backups (last 30) | `%APPDATA%\Voucher Entry\backups\` |
| Copy made before each database upgrade | `%APPDATA%\Voucher Entry\backups\before-upgrade-*.db` |
| Installed program | `%LOCALAPPDATA%\Programs\Voucher Entry\` |
| Downloaded updates | `%LOCALAPPDATA%\Programs\Voucher Entry\updates\<version>\` |

### Why there is no setup.exe

Windows **Smart App Control** blocks unsigned programs that Windows doesn't recognise. That includes the installer and the app that `electron-builder` (`npm run dist`) produces. It is on for the development PC.

`install-app` and the setup zip avoid this. They install Electron's own program file unchanged, only renamed, which Windows already trusts. A normal setup.exe would need a paid code-signing certificate.

## Making a change

1. Edit the code and try it with `npm start`.
2. Check the layout still fits without scrolling at 1536 × 765 and at 1366 × 680. See CLAUDE.md for the details.
3. If the update code changed, run `npm run test:update`.
4. Commit and push:

   ```powershell
   git add -A
   git commit -m "Describe the change"
   git push
   ```

   VS Code's **Source Control** panel does the same.

## Publishing an update

Installed copies check GitHub Releases at start-up and every 6 hours. They show **Update now** when a newer version is out.

1. Raise `"version"` in `package.json`, for example 1.1.0 → 1.1.1.
2. Commit and push.
3. Run `npm run release -- --notes "What changed"`.
   - This signs an update of about 100 KB.
   - It publishes release `v<version>` with `gh`.
4. Add `--installer` only when a new setup zip is needed:
   - after upgrading Electron;
   - when the download link for first-time installs should point at a newer version.

   The zip is about 150 MB and can take 25 minutes to upload.

If `gh` isn't available, the script prints manual steps:

1. Open the repository's **Releases → Draft a new release**.
2. Set the tag to `v<version>`.
3. Drag in the files from `release\v<version>\`.
4. Click **Publish release**.

Updates replace program code only. If a version needs a database change, the app makes it on start-up and keeps a copy of the old database first.

### Signing key

- Installed apps accept only updates signed with this key.
- Created once with `npm run keygen`. The public half, `update-public-key.pem`, ships in the app.
- The private half stays in `%USERPROFILE%\.voucher-entry\` and is never committed.
- **Keep a backup of it**, for example on a USB drive or in a password manager. If it is lost, installed copies can't be updated: every PC would need a reinstall from a new setup zip.
- `npm run release` refuses to sign if the key doesn't match the public key in the app.

### Safety built in

- An update with a missing, forged or damaged signature is refused, and nothing changes.
- If a new version fails to start, the app goes back to the previous version and skips the broken one.
- Before installing, the app asks for confirmation if a voucher is half-typed.
- Only the installed app installs updates. `npm start` only reports them.

## First-time install on another PC

1. Send the link from README.md: the latest release's `Voucher-Entry-<version>-setup.zip`.
2. On that PC:
   1. Right-click the zip, choose **Properties**, tick **Unblock**, then click **OK**.
   2. Extract the zip.
   3. Double-click **Install Voucher Entry.cmd**.
3. From then on, updates arrive through **Update now**.

The setup zip hasn't been tried on a second PC yet. If Windows blocks it there, connect with Quick Assist (built into Windows) and help remotely.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Run the app from source, without installing |
| `npm run install-app` | Install or update the app for this Windows user |
| `npm run keygen` | Create the update signing key (once; refuses to overwrite) |
| `npm run release` | Build a signed update in `release\v<version>\` and publish it with `gh`. Add `-- --installer` for the setup zip |
| `npm run test:update` | End-to-end test of "Update now" against a fake GitHub on this PC (about 2 minutes) |
| `npm run dist` | Build an NSIS installer. Smart App Control blocks it unless the build is code-signed |

## Built with

- **Electron 45**, with no front-end framework: plain HTML, CSS and JavaScript.
- **SQLite**, through Node's built-in `node:sqlite`, so there are no native modules to compile.
- The **Schibsted Grotesk** font, bundled so the app works offline.

## Files

```
README.md            Public page on GitHub: features, install, use, data
DEVELOPMENT.md       This page
CLAUDE.md            Rules for changing the code (architecture, data rules, layout, updates)
main.js              Electron main process: window, SQLite database, upgrades, backups, file dialogs
loader.js            Start-up file of the installed app: runs the newest working update, or the installed code
updater.js           GitHub Releases check, download, signature check, install, restart
update-public-key.pem  Public half of the signing key (ships in the app)
preload.js           The small API the page may call (window.vouchers)
renderer/index.html  Layout and styles
renderer/app.js      Entry form, numbering rules, register, Companies and Holders windows
renderer/dashboard.js  Dashboard tiles and SVG charts
renderer/fonts/      Bundled font files
install.ps1          Per-user install that keeps Electron's program file unchanged
scripts/             keygen.js, release.js, setup.ps1 (inside the setup zip), test-update.mjs
```
