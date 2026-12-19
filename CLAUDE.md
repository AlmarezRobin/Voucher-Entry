# CLAUDE.md

Voucher Entry: an Electron desktop app for JV/CV payment vouchers. Each install is **one Windows PC with one user** and works offline; the only network use is the update check against GitHub Releases.

## Docs and repository

- **README.md** is the public page on GitHub, for people who install and use the app. Keep it general: no PC-specific notes, no npm commands, no signing-key details.
- **DEVELOPMENT.md** is for the maintainer: install from source, Smart App Control, signing key, releasing, commands, file map.
- **CLAUDE.md** (this file) holds the rules for changing the code.
- When a feature changes, update README.md (if users see it) and DEVELOPMENT.md (if the file map or steps change).
- Source: https://github.com/AlmarezRobin/Voucher-Entry (public, branch `main`). The same repo hosts the releases the app updates from.
- The folder is a Git repository. Commits use the GitHub noreply address set in the local git config. Never commit the user's real email.
- **Never commit** `node_modules/`, `release/`, `dist/`, or anything from `%USERPROFILE%\.voucher-entry\` (the private signing key). `.gitignore` covers the first three.
- Git and the GitHub CLI are installed at `C:\Program Files\Git\cmd\git.exe` and `C:\Program Files\GitHub CLI\gh.exe`. Terminals opened before they were installed don't have them on PATH: prepend both folders to `$env:Path`, or restart VS Code. `gh` is signed in as AlmarezRobin.
- Publishing a release or pushing is outward-facing: confirm with the user first.

## Architecture

- **main.js** owns the SQLite database (`node:sqlite` `DatabaseSync`, built into Electron 45 / Node 24, so no native modules).
  - Every IPC handler returns `{ok, value}` or `{ok:false, code, message}` through `result()`. Codes: `taken` (voucher number), `nameTaken`, `error`.
  - `clean()` re-validates every entry and **derives the id itself**.
- **preload.js** exposes `window.vouchers.*` through `contextBridge`. The window runs with `contextIsolation`, `sandbox` and no `nodeIntegration`. The page has a strict CSP: no inline scripts and no remote resources.
- **renderer/app.js**:
  - Holds the state (`rows`, `companies`, `holders`). `reload()` re-fetches everything after every write and then fires `vouchers:data`.
  - `renderer/dashboard.js` listens for `vouchers:data` and `vouchers:view`. It only draws while the Dashboard view is visible.
- Data lives in `%APPDATA%\Voucher Entry\vouchers.db`. The folder name comes from `productName`, so never rename it.

## Data rules

These were decided with the user; keep them unless they ask otherwise.

- **Each company has its own JV and CV series.**
  - Entry id: `<companyId>-JV-MMYYYY-001` or `<companyId>-CV-0001`.
  - `UNIQUE(company, type, period, no)`.
  - JV period = the month and year of the voucher date, restarting at 001 each month. CV is one running series.
- **Numbers never skip silently.**
  - An out-of-sequence number needs the "breaks the series" tick.
  - Gaps are listed above the register.
  - Only the latest voucher in a series can be deleted.
- **Check numbers** are numbers only and unique per company for CV. For JV they are free text but required.
- **Pickup/deposit date, status and hold by are optional.** Status is `''`, `Filed`, `Hold` or `Cancelled`, and a new entry starts blank.
- **Date added is `created`, set by main.js on insert.** Never accept it from the page; edits keep the original.
- **Cancelled vouchers are excluded from peso totals** in the register and on the dashboard, but they keep their number.
- **Hold by must be a name in the `holders` table**, matched case-insensitively and stored with the listed spelling.
  - Renaming a holder also renames them on their entries.
  - Companies and holders can only be removed while unused.

## Database upgrades

- `upgradeEntries()` rebuilds the `entries` table whenever columns or CHECK rules change. It copies the shared columns and keeps a `backups/before-upgrade-*.db` copy first.
- When you change the schema, update `ENTRY_COLS` and `entriesTable()`, and change the "up to date" test so old files are detected.
- `openDb()` also seeds `holders` from existing `hold_by` values and normalises their spelling. Keep that idempotent.
- The user's real database may be in **any** earlier format. Test upgrades from each.

## Layout constraint

**The window must not scroll.** The user asked for this explicitly.

- On wide windows (≥1000 × 560), `body` is 100vh with `overflow:hidden`. Only the register table, the form panel (as a fallback) and dashboard cards scroll inside themselves.
- The user's screen gives **1536 × 765** inside the maximised window (1920×1080 at 125%). Also keep **1366 × 680** working.
- The form fits with little spare room. Measure it with the "break series" warning visible before adding any field.
- The wide-screen `@media` block must stay **last** in the stylesheet. An earlier `main{}` rule silently overrode it once.

## Charts

Charts are plain SVG in dashboard.js. Follow the dataviz rules already applied:

- Colour slot 1 `#257de0`/`#338ced` and slot 2 `#f47230`/`#e76624` (light/dark), checked against the app's dark surface `#04140d`.
- One colour per single-series chart.
- Bars at most 24px thick, with a 4px rounded end and square at the baseline.
- A 2px gap between stacked segments.
- Hover and focus tooltips.
- A **Table** view for every chart. The orange is below 3:1 contrast on white, so the table view is required.
- Never a dual axis.

## Installing / Smart App Control

- This PC has Smart App Control **on**. It blocks unsigned executables that Windows doesn't recognise.
- `electron-builder` output (`npm run dist`) fails ("spawn UNKNOWN") and its modified exe would be blocked.
- **Ship changes with `npm run install-app`** on this PC, and with `npm run release` for other PCs. `install.ps1` copies `node_modules/electron/dist` unchanged, renames `electron.exe` and puts the app in `resources/app`. It also accepts `-Dest` and `-NoShortcuts` for tests.
- Updates replace only JavaScript files under `updates\`, which Smart App Control doesn't check. A new Electron version needs a new setup zip.
- Never modify the exe: no custom icon or version resource.
- The app must be closed during install; the script refuses otherwise. Install never touches `%APPDATA%`.

## Updates (GitHub Releases + "Update now")

- **How the installed app starts:** `resources\app\package.json` has `main: loader.js`. **loader.js** runs `<install dir>\updates\<version>\main.js` when that folder has `.verified`, has no `.failed`, and is newer than the installed version. Otherwise it runs the installed `main.js`.
- **Start-up markers:**
  - The loader writes `.attempt` before running an update.
  - `updater.markStarted()` writes `.ok` once the window has loaded.
  - `.attempt` without `.ok` on a later start, or a throw while loading, marks the update `.failed`, and the app relaunches on the previous version.
- **updater.js:**
  - Reads `releases/latest` of `package.json → updates.repo`.
  - Expects the assets `voucher-entry-<v>.bundle` (gzipped JSON `{format:1, version, files:{relpath: base64}}`) and `voucher-entry-<v>.bundle.sig` (base64 Ed25519).
  - Verifies the signature against `update-public-key.pem` **before** unpacking, and checks file paths.
  - Writes the files to `updates\<v>.tmp`, then renames that folder, keeps only the new and the running version, and relaunches.
  - Versions marked `.failed` are skipped.
- **Keep the update format working:**
  - Never change the bundle format, the asset names or the key file without keeping old installs able to update.
  - **Any new file the app needs must be added to `APP_FILES`/`APP_DIRS` in scripts/release.js** and to install.ps1, or updates will ship without it.
- **Keys:**
  - The private key is at `%USERPROFILE%\.voucher-entry\update-signing-key.pem` (or `VOUCHER_SIGNING_KEY`). It is never in the repo.
  - Losing or replacing it strands installed copies; `keygen` refuses to overwrite it without `--force`.
  - `release.js` refuses to sign if the shipped public key doesn't match.
- **Releasing:**
  - Order: raise `version` in package.json, test, commit and push, then `npm run release -- --notes "..."`.
  - `npm run release` builds `release\v<version>\` and publishes with `gh` if it is on PATH. Otherwise it prints the manual steps.
  - `--installer` also builds `Voucher-Entry-<v>-setup.zip`: the unchanged Electron files plus `scripts/setup.ps1` and `Install Voucher Entry.cmd`.
  - The zip is about 150 MB and takes about 25 minutes to upload on the user's connection. Only build it when Electron changes or when a first-time install link needs refreshing. Normal updates are about 100 KB.
  - **Published:** v1.1.0 (bundle, signature and setup zip). The latest release's zip is what README.md's install link points to.
- **Only the installed app can install updates** (`canInstall`). `npm start` only reports them.
- **Environment overrides, for tests only:**
  - `VOUCHER_UPDATE_API` replaces api.github.com.
  - `VOUCHER_USER_DATA` replaces the data folder. Setting `APPDATA` does **not** work: Electron still uses the real folder.

## Testing

- **Update tests: `npm run test:update`.** It installs into a temporary folder with its own data folder, serves a fake GitHub on localhost, and drives the app over DevTools (`--remote-debugging-port`). It checks that:
  - a good update installs and restarts;
  - a forged signature is refused;
  - a crashing update falls back to the previous version;
  - the half-typed-voucher warning appears.
- **Everything else:** see below.

Apart from `test:update`, there is no test suite in the repo. Other changes were verified with throwaway Electron scripts run from the scratchpad. Each script:

- sets `app.setPath('userData', <temp dir>)` **before** `require('<repo>/main.js')`;
- optionally writes an older-format `vouchers.db` into that dir first;
- drives the page with `webContents.executeJavaScript`;
- reads the database with `node:sqlite`;
- saves screenshots with `capturePage()`.

Run a script with `node_modules\electron\dist\electron.exe <script>`.

Things that trip up tests:

- Navigation is blocked (`will-navigate`), so `location.reload()` does nothing.
- Data added straight through `window.vouchers.*` isn't shown until the page's `reload()` runs, for example after a form save.
- Never test against the real `%APPDATA%\Voucher Entry` data.
- Delete test data when done.

## Conventions

- Plain JS, no framework, no build step. Renderer files are wrapped in a `{ … }` block scope. Use `esc()` for any data put into `innerHTML`.
- UTF-8 without a BOM. The UI has ₱ and em dashes, and Windows PowerShell 5.1 `Set-Content` would corrupt them; use `[IO.File]::WriteAllText(..., UTF8Encoding($false))` or the editor tools.
- The amount is a REAL rounded to 2 decimals. The CSV is written with a BOM for Excel, and cells starting with `= + - @` are prefixed with `'`.
