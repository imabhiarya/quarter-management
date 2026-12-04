/**
 * Backup & Restore.
 * A backup is one ZIP file: the whole database (gmaams.db) plus every uploaded document (uploads/…),
 * with backup-info.json describing it. Backups are kept in DATA_DIR/backups and can be downloaded
 * (e.g. to a pen drive) and restored later, fully offline.
 */
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { db, DATA_DIR, UPLOAD_DIR } from './db.ts';
import { buildZip, type ZipEntry } from './zip.ts';

export const BACKUP_DIR = join(DATA_DIR, 'backups');
mkdirSync(BACKUP_DIR, { recursive: true });

export type BackupKind = 'Manual' | 'Automatic' | 'Before Restore';
export type BackupInfo = { name: string; kind: BackupKind; createdAt: string; size: number; records?: number; documents?: number };

const KEEP_AUTOMATIC = 30;
const NAME_RE = /^AWAS-backup-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-(manual|automatic|before-restore)\.zip$/;
const UPLOAD_NAME_RE = /^[0-9a-f-]{36}$/;
const kindSlug: Record<BackupKind, string> = { Manual: 'manual', Automatic: 'automatic', 'Before Restore': 'before-restore' };
const slugKind = Object.fromEntries(Object.entries(kindSlug).map(([k, v]) => [v, k])) as Record<string, BackupKind>;

export const isBackupName = (name: string) => NAME_RE.test(name);

/* ------------------------------------------------------------------ */
/* Second copy: every backup is also copied to a folder outside this   */
/* computer's data folder (pen drive, external disk, OneDrive …), so   */
/* the data survives if this computer fails.                           */
/* ------------------------------------------------------------------ */

// Kept on this computer only (not inside backups): a pen drive's letter differs from PC to PC.
const COPY_SETTINGS = join(DATA_DIR, 'backup-copy.json');
export type CopyStatus = { folder: string; lastCopyAt?: string; lastCopyName?: string; lastError?: string; lastErrorAt?: string };

function readCopy(): CopyStatus {
  try {
    const s = JSON.parse(readFileSync(COPY_SETTINGS, 'utf8'));
    return { folder: String(s.folder ?? ''), lastCopyAt: s.lastCopyAt, lastCopyName: s.lastCopyName, lastError: s.lastError, lastErrorAt: s.lastErrorAt };
  } catch {
    return { folder: '' };
  }
}
const writeCopy = (s: CopyStatus) => writeFileSync(COPY_SETTINGS, JSON.stringify(s, null, 2));
export const copyStatus = () => readCopy();

/** Checks a folder can be written to (creating it if needed). Throws a readable message if not. */
function checkFolder(folder: string) {
  try {
    mkdirSync(folder, { recursive: true });
    const probe = join(folder, `.awas-write-test-${process.pid}`);
    writeFileSync(probe, 'ok');
    unlinkSync(probe);
  } catch {
    throw new Error(`Cannot write to ${folder}. Check that the pen drive / disk is connected and the folder is not read-only.`);
  }
}

export type Drive = { folder: string; label: string; kind: 'Pen drive' | 'OneDrive' | 'Disk' | 'Network'; freeGB: number | null; sameDisk: boolean; recommended: boolean };

/**
 * Places on this computer a second copy can go: each drive (pen drives first) and the OneDrive folder,
 * each with a suggested "AWAS-Backup" folder. Windows only; elsewhere the folder is typed in.
 */
export function listDrives(): Drive[] {
  if (process.platform !== 'win32') return [];
  const dataDrive = resolve(DATA_DIR).slice(0, 2).toUpperCase();
  type Disk = { DeviceID: string; DriveType: number; VolumeName: string | null; FreeSpace: number | null };
  let disks: Disk[] = [];
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,DriveType,VolumeName,FreeSpace | ConvertTo-Json -Compress'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    const parsed = JSON.parse(out || '[]');
    disks = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    // Fall back to the drive letters that exist.
    for (const l of 'CDEFGHIJKLMNOPQRSTUVWXYZ') if (existsSync(`${l}:/`)) disks.push({ DeviceID: `${l}:`, DriveType: 3, VolumeName: null, FreeSpace: null });
  }
  const gb = (n: number | null) => (n == null ? null : Math.round((n / 1073741824) * 10) / 10);
  const drives: Drive[] = disks
    .filter((d) => [2, 3, 4].includes(d.DriveType) && existsSync(`${d.DeviceID}/`))
    .map((d) => {
      const kind = d.DriveType === 2 ? 'Pen drive' : d.DriveType === 4 ? 'Network' : 'Disk';
      const sameDisk = d.DeviceID.toUpperCase() === dataDrive;
      return {
        folder: join(`${d.DeviceID}/`, 'AWAS-Backup'),
        label: `${d.DeviceID} ${d.VolumeName ? `(${d.VolumeName}) ` : ''}– ${kind}${sameDisk ? ', same disk as the app' : ''}`,
        kind,
        freeGB: gb(d.FreeSpace),
        sameDisk,
        recommended: kind === 'Pen drive' || kind === 'Network',
      };
    });
  const od = process.env.OneDrive || process.env.OneDriveConsumer || process.env.OneDriveCommercial;
  if (od && existsSync(od)) drives.push({ folder: join(od, 'AWAS-Backup'), label: `OneDrive (${od}) – copied to the cloud`, kind: 'OneDrive', freeGB: null, sameDisk: false, recommended: true });
  const order = { 'Pen drive': 0, OneDrive: 1, Network: 2, Disk: 3 } as const;
  return drives.sort((a, b) => order[a.kind] - order[b.kind] || Number(a.sameDisk) - Number(b.sameDisk) || a.folder.localeCompare(b.folder));
}

/** Sets (or clears, with '') the second-copy folder; when set, the latest backup is copied there straight away. */
export function setCopyFolder(input: string): CopyStatus {
  const folder = input.trim();
  if (!folder) {
    writeCopy({ folder: '' });
    return readCopy();
  }
  if (!isAbsolute(folder)) throw new Error('Enter the full folder path, e.g. E:\\AWAS-Backup or D:\\OneDrive\\AWAS-Backup.');
  const full = resolve(folder);
  if (full.toLowerCase().startsWith(resolve(DATA_DIR).toLowerCase())) throw new Error("Choose a folder outside the app's own data folder (ideally a pen drive, another disk or OneDrive).");
  checkFolder(full);
  writeCopy({ ...readCopy(), folder: full, lastError: undefined, lastErrorAt: undefined });
  createBackup('Manual'); // gives the new folder a fresh, complete copy at once
  return readCopy();
}

function copyOut(name: string) {
  const s = readCopy();
  if (!s.folder) return;
  try {
    checkFolder(s.folder);
    copyFileSync(join(BACKUP_DIR, name), join(s.folder, name));
    // Keep the same number of automatic backups there as here.
    readdirSync(s.folder)
      .filter((f) => isBackupName(f) && f.endsWith('-automatic.zip'))
      .sort()
      .reverse()
      .slice(KEEP_AUTOMATIC)
      .forEach((f) => unlinkSync(join(s.folder, f)));
    writeCopy({ ...s, lastCopyAt: new Date().toISOString(), lastCopyName: name, lastError: undefined, lastErrorAt: undefined });
  } catch (e) {
    writeCopy({ ...s, lastError: e instanceof Error ? e.message : String(e), lastErrorAt: new Date().toISOString() });
  }
}

/** Printed inside every backup ZIP, so whoever holds the file knows how to restore it. */
const README = `AWAS – Govt Married Accommodation Management System: BACKUP FILE
-----------------------------------------------------------------

This ZIP holds ALL the data: quarters, applications, allotments, proceedings,
users and passwords, settings, policies (SRO 308) and every uploaded document.
Keep it safe (pen drive / another computer / OneDrive). Do not unzip or edit it.

RESTORING ON A NEW COMPUTER
 1. Install Node.js (version 22.13 or later) and copy the AWAS software folder.
 2. In that folder run:  npm install   then   npm run build   then   npm start
    (or ask whoever installs it to start AWAS as usual).
 3. Open the app in the browser. A new installation shows the "Set up AWAS" screen.
 4. Choose  "Restore from Backup"  and select THIS ZIP file.
 5. All data, documents, settings AND the same users come back.
    Sign in with your usual user ID and password (the same as before).
 6. In Backup & Restore, set the "Second copy folder" again for this computer.
 (If AWAS is already in use on that computer: sign in as Administrator ->
  Backup & Restore -> Choose Backup File... -> select this ZIP -> Restore.)

नए कम्प्यूटर पर वापस लाना (Restore):
 AWAS इंस्टॉल करें -> ब्राउज़र में खोलें -> "Set up AWAS" स्क्रीन पर
 "Restore from Backup" -> यह ZIP फ़ाइल चुनें। पूरा डेटा और वही यूज़र वापस आ जाएँगे,
 पहले वाले यूज़र ID / पासवर्ड से लॉगिन करें।
`;

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/** A consistent copy of the live database, taken while the app keeps running. */
function snapshotDb(): Buffer {
  const tmp = join(BACKUP_DIR, `.snapshot-${process.pid}-${Date.now()}.db`);
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    return readFileSync(tmp);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}

export function createBackup(kind: BackupKind): BackupInfo {
  const createdAt = new Date().toISOString();
  const entries: ZipEntry[] = [{ name: 'gmaams.db', data: snapshotDb() }];
  const files = existsSync(UPLOAD_DIR) ? readdirSync(UPLOAD_DIR).filter((f) => UPLOAD_NAME_RE.test(f)) : [];
  for (const f of files) entries.push({ name: `uploads/${f}`, data: readFileSync(join(UPLOAD_DIR, f)) });
  const records = Number((db.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number }).n);
  const info = { app: 'AWAS', format: 1, kind, createdAt, records, documents: files.length };
  entries.push({ name: 'backup-info.json', data: Buffer.from(JSON.stringify(info, null, 2)) });
  entries.push({ name: 'README – HOW TO RESTORE.txt', data: Buffer.from(README.replace(/\n/g, '\r\n'), 'utf8') });

  // Two backups in the same second get distinct names.
  let d = new Date();
  let name = `AWAS-backup-${stamp(d)}-${kindSlug[kind]}.zip`;
  while (existsSync(join(BACKUP_DIR, name))) {
    d = new Date(d.getTime() + 1000);
    name = `AWAS-backup-${stamp(d)}-${kindSlug[kind]}.zip`;
  }
  const zip = buildZip(entries);
  writeFileSync(join(BACKUP_DIR, name), zip);
  if (kind === 'Automatic') pruneAutomatic();
  if (kind !== 'Before Restore') copyOut(name);
  return { name, kind, createdAt, size: zip.length, records, documents: files.length };
}

export function listBackups(): BackupInfo[] {
  return readdirSync(BACKUP_DIR)
    .filter(isBackupName)
    .map((name) => {
      const st = statSync(join(BACKUP_DIR, name));
      const slug = name.replace(/^.*-(manual|automatic|before-restore)\.zip$/, '$1');
      return { name, kind: slugKind[slug] ?? 'Manual', createdAt: st.mtime.toISOString(), size: st.size };
    })
    .sort((a, b) => b.name.slice(12, 31).localeCompare(a.name.slice(12, 31)));
}

export const backupPath = (name: string) => join(BACKUP_DIR, name);

export function deleteBackup(name: string) {
  unlinkSync(join(BACKUP_DIR, name));
}

function pruneAutomatic() {
  for (const b of listBackups().filter((x) => x.kind === 'Automatic').slice(KEEP_AUTOMATIC)) deleteBackup(b.name);
}

/** One automatic backup per day, taken the first time the app runs that day (checked hourly). */
export function startAutomaticBackups() {
  const run = () => {
    try {
      const today = stamp().slice(0, 10);
      if (!listBackups().some((b) => b.kind === 'Automatic' && b.name.slice(12, 22) === today)) createBackup('Automatic');
    } catch (e) {
      console.error('Automatic backup failed:', e);
    }
  };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}

/* ------------------------------------------------------------------ */
/* Reading a backup ZIP                                                */
/* ------------------------------------------------------------------ */

function readZip(buf: Buffer): Map<string, Buffer> {
  // End of central directory: search backwards for its signature.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('This file is not a valid ZIP backup.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The backup file is damaged.');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) out.set(name, Buffer.from(raw));
    else if (method === 8) out.set(name, inflateRawSync(raw));
    else throw new Error(`Unsupported compression in backup entry ${name}.`);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Checks a backup before anything is changed; returns what it holds. */
function inspect(buf: Buffer) {
  const files = readZip(buf);
  const dbBuf = files.get('gmaams.db');
  let info: Record<string, unknown> = {};
  try {
    info = JSON.parse(files.get('backup-info.json')?.toString('utf8') ?? '{}');
  } catch {
    /* checked below */
  }
  if (!dbBuf || info.app !== 'AWAS') throw new Error('This is not an AWAS backup file.');
  const tmp = join(BACKUP_DIR, `.restore-${process.pid}-${Date.now()}.db`);
  writeFileSync(tmp, dbBuf);
  try {
    const check = new DatabaseSync(tmp, { readOnly: true });
    try {
      const ok = check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('records','uploads')").all().length === 2;
      if (!ok) throw new Error('The database inside this backup is incomplete.');
      const admins = (check.prepare("SELECT data FROM records WHERE collection='users'").all() as { data: string }[])
        .map((r) => JSON.parse(r.data))
        .filter((u) => u.role === 'Administrator' && u.status === 'Active').length;
      if (!admins) throw new Error('This backup has no active Administrator, so nobody could sign in after restoring it.');
      const records = Number((check.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number }).n);
      return { tmp, files, records };
    } finally {
      check.close();
    }
  } catch (e) {
    unlinkSync(tmp);
    throw e;
  }
}

/**
 * Restores a backup over the live data. A "Before Restore" backup of the current data is taken first,
 * so a restore can always be undone.
 */
export function restoreBackup(buf: Buffer): { safety: BackupInfo; records: number; documents: number } {
  const { tmp, files, records } = inspect(buf);
  try {
    const safety = createBackup('Before Restore');
    db.exec(`ATTACH DATABASE '${tmp.replace(/'/g, "''")}' AS bk`);
    try {
      db.exec('BEGIN');
      try {
        db.exec('DELETE FROM records');
        db.exec('INSERT INTO records (id, collection, data, created_at, updated_at) SELECT id, collection, data, created_at, updated_at FROM bk.records');
        db.exec('DELETE FROM uploads');
        db.exec('INSERT INTO uploads (id, name, mime, size, created_at) SELECT id, name, mime, size, created_at FROM bk.uploads');
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    } finally {
      db.exec('DETACH DATABASE bk');
    }
    let documents = 0;
    for (const [name, data] of files) {
      const m = /^uploads\/([0-9a-f-]{36})$/.exec(name);
      if (!m) continue;
      writeFileSync(join(UPLOAD_DIR, m[1]), data);
      documents++;
    }
    return { safety, records, documents };
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}
