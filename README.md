# AWAS — Govt Married Accommodation Management System

A lightweight web application for managing government married accommodation: the quarter register, applications, the waiting list, allotments, vacations, the allotment committee, and reports.

## Stack

| Layer    | Technology |
|----------|------------|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide icons |
| Backend  | Hono on Node.js, the built-in `node:sqlite` database (no native build step) |
| Auth     | JWT (HS256) with scrypt-hashed passwords and role-based access |

There is no Docker setup. You only need **Node.js 22.13 or later** (Node 24 recommended).

## Installing on a computer (office use)

**Windows installer (recommended): `AWAS-Setup-<version>.exe`.** Nothing else is needed, because Node.js is built in. Run it, then click Next and Install (Windows asks for administrator permission). It adds AWAS to the Start Menu and, optionally, to the desktop. It can also start the server with Windows and open port 3001 for other office computers. The app is installed in `C:\Program Files\AWAS`, and the data is kept in `C:\ProgramData\AWAS\data`. The data stays there through uninstalls and updates. To update, run the newer setup file over the old one. "Stop AWAS Server" in the Start Menu stops the background server.

To build the installer: `npm run installer`. This needs Inno Setup 6 or 7, and downloads Node.js 24 the first time.

**Without the installer** you need **Node.js 24 LTS or later** from https://nodejs.org.

**With the ready-made install package (`AWAS-Install-….zip`, works without internet):**

1. Unzip it to a permanent folder, e.g. `D:\AWAS` (not the Desktop or Downloads).
2. Double-click **Start-AWAS.bat**. The browser opens at http://localhost:3001. Keep the black window open while AWAS is in use.
3. Optional: double-click **Create-Desktop-Shortcut.bat** for an AWAS icon on the desktop.

**The first time, AWAS shows "Set up AWAS".** Choose one:

- **Create Administrator**: starting fresh. Enter your name, user ID, password and a security question. Others then use **Sign Up** on the login page, and the Administrator approves them in Settings → User Management.
- **Restore from Backup**: moving from another computer. Choose the latest `AWAS-backup-….zip`. All data, documents, settings **and the same users** come back, so everyone signs in with their old user ID and password.

**Forgot password:** the login page asks the user's security question (set at sign-up, or later from the user menu → Security question). Otherwise the Administrator resets it in User Management.

**Other computers in the office** can open `http://<this-PC's-IP>:3001` (allow port 3001 in Windows Firewall).

## Backups

Backup & Restore (Administrator) takes a ZIP of everything: data, documents, users and settings. An automatic backup is taken every day, and a second copy can go to another drive or a pen drive. Keep a recent ZIP away from this computer. Data lives in the `data/` folder; never delete it.

`npm run seed` **wipes everything** and loads demo data (logins admin/admin123, bso_accom/clerk123, member1/member123). Never run it on real data.

## Development

```bash
npm install
npm run dev          # API on :3001, web app on http://localhost:5173
npm run build        # type-check and build the front end into dist/
npm start            # serves the API and the built app on http://localhost:3001
```

| Environment variable | Default        | Purpose |
|----------------------|----------------|---------|
| `PORT`               | `3001`         | HTTP port |
| `DATA_DIR`           | `./data`       | Holds the database, uploaded documents and the JWT secret |
| `JWT_SECRET`         | auto-generated | Signing key (otherwise saved to `data/.jwt-secret`) |

To make the install package: `npm run package` (creates `release/AWAS-Install-<date>.zip`).

## Modules

- **Dashboard**: key figures, recent applications, the next committee meeting, the monthly allotment funnel and quick actions.
- **Quarter Register**: the master register, with CSV import and a printable register.
- **Vacation Report**: monthly vacations. Recording a vacation marks the quarter vacant and closes the allotment.
- **New Application / Applicant Register**: the full application form with document uploads (PDF/JPG/PNG, up to 5 MB), editing and status changes.
- **Waiting List**: applicants waiting for a quarter, with waiting days, seniority reordering and the next quarter due.
- **Quarter Allotment / Allotment Orders**: allots a vacant quarter to an eligible applicant, marks the quarter occupied, and prints the order letter. Cancelling an allotment reverses this.
- **Allotment Committee, Meeting Schedule, Meeting Agenda, Proceedings**: committee work, with printable proceedings.
- **Retention / Extension**: approving a case extends the quarter's vacation due date.
- **Reports & Returns**: eight reports, each of which can be exported (CSV that opens in Excel) or printed.
- **Settings**: users (add/edit/delete/reset password), master data lists, and system configuration (letterhead and allotment tenure).

Reference numbers are generated automatically, e.g. `GMAA/APP/2026/0001`, `AO/001/2026`, `ACM/01/2026`, `PROC/01/2026`.

## Project layout

```
server/   index.ts (routes) · logic.ts (validation and workflow rules) · stats.ts · reports.ts · db.ts · auth.ts · seed.ts
src/      App.tsx · modules.tsx (per-screen configuration) · components/ · pages/ · lib/
```

Most register screens are defined declaratively in `src/modules.tsx` (filters, columns, form fields and actions) and rendered by the shared `CrudPage` component. To add a field or filter, you usually only need to edit that file.
