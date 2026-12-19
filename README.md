# Voucher Entry

A Windows desktop app for recording **journal vouchers (JV)** and **check vouchers (CV)** for one or more companies. It works offline and keeps all data in a single database file on your PC.

## Features

- **Entry form:** company, voucher type, voucher number, payee, purpose, request-for-payment number, voucher date, check number and amount. Optional fields: pickup/deposit date, status (Filed, Hold, Cancelled) and hold by.
- **Automatic numbering**, separate for each company:
  - JV numbers follow the month of the voucher date (`MMYYYY-001`) and restart at 001 each month.
  - CV numbers run in one continuous series (`0001`, `0002`, …).
  - Request-for-payment and check numbers are suggested from the company's last voucher. Any suggestion can be changed.
- **No silent gaps:**
  - Duplicate numbers are refused.
  - Skipping a number needs a confirmation tick.
  - Missing numbers are listed above the register.
- **Register:** filter by company, type and status; search; edit; export to CSV for Excel; back up.
- **Date added** is recorded automatically for every voucher.
- **Companies** and **Holders** lists, managed from the header.
- **Dashboard:**
  - summary totals;
  - amount by month;
  - amount by company or top payees;
  - vouchers by status;
  - vouchers on hold by person.

  Each chart also has a table view.
- **In-app updates:** a bar appears when a new version is out. Click **Update now** to install it.

## Install

Requires Windows 10 or 11.

1. Open the [latest release](https://github.com/AlmarezRobin/Voucher-Entry/releases/latest) and download `Voucher-Entry-<version>-setup.zip`.
2. Right-click the zip, then choose **Properties**. Tick **Unblock**, then click **OK**.
3. Extract the zip and double-click **Install Voucher Entry.cmd**.
4. Open **Voucher Entry** from the desktop or the Start menu.

No administrator rights are needed. The app is installed for the current Windows user only.

**If Windows blocks the installer or the app:**

- Make sure you did step 2 *before* extracting. If you didn't, delete the extracted folder, unblock the zip and extract it again.
- On a "Windows protected your PC" message, click **More info → Run anyway**.

**Reinstall or repair:** run **Install Voucher Entry.cmd** again with the app closed. Your vouchers are kept.

**Uninstall:**

1. Close the app.
2. Delete the folder `%LOCALAPPDATA%\Programs\Voucher Entry`.
3. Delete the **Voucher Entry** shortcuts on the desktop and in the Start menu.

Your vouchers stay in `%APPDATA%\Voucher Entry` until you delete that folder too.

## Getting started

1. Add your companies with **Companies**, and the people who can hold vouchers with **Holders**.
2. Choose the company and voucher type, fill in the form and click **Save entry**.
3. For a company's first check voucher, type the number your paper series is at. After that, the next number is filled in for you.
4. Use **Dashboard** to see totals and charts. Use **Entry** to go back to the form.

## Your data

| What | Location |
|---|---|
| Database | `%APPDATA%\Voucher Entry\vouchers.db` |
| Automatic daily backups (last 30 kept) | `%APPDATA%\Voucher Entry\backups\` |

- **Open data folder** at the bottom of the register opens the data location.
- Your data never leaves your PC. Updates replace the program only, never your vouchers.

**Back up regularly.** Use **Back up** to save a copy to a USB drive or a cloud folder, because the automatic backups are on the same PC.

**Restore a backup:**

1. Close the app.
2. Copy the backup file into `%APPDATA%\Voucher Entry\`.
3. Rename it to `vouchers.db`, replacing the existing file.
4. Open the app.

**Move to a new PC:**

1. Install the app on the new PC, open it once, then close it.
2. Copy `vouchers.db` from the old PC into `%APPDATA%\Voucher Entry\` on the new PC.

## Updates

The app checks for new versions at start-up and every few hours. You can also use **Help → Check for updates**.

When a bar says **Version x.y.z is available**, click **Update now**. The app downloads the update (about 100 KB) and restarts on the new version. Save or finish the voucher you are typing first. The app reminds you if you haven't.

Updates need an internet connection. Everything else works offline.

Updates are digitally signed. The app installs only genuine updates. If a new version fails to start, the app goes back to the previous version automatically.

## Built with

- Electron
- SQLite
- Plain HTML, CSS and JavaScript

To build, install from source or publish releases, see [DEVELOPMENT.md](DEVELOPMENT.md).

## Version history

- **1.1.0:** first release: voucher entry, companies, holders, dashboard and in-app updates.
