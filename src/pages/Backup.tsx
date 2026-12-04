import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArchiveRestore, CalendarClock, CheckCircle2, DatabaseBackup, Download, FolderOpen, HardDriveDownload, Loader2, MonitorUp, RotateCcw, Save, ShieldCheck, Trash2, Upload, Usb } from 'lucide-react';
import { api, getToken, ApiError } from '../lib/api';
import { useAuth, useToast } from '../lib/context';
import { fmtDateTime } from '../lib/format';
import { Button, Card, IconButton, PageHeader, cx, useConfirm } from '../components/ui';

type Backup = { name: string; kind: 'Manual' | 'Automatic' | 'Before Restore'; createdAt: string; size: number; records?: number; documents?: number };
type Restored = { safety: Backup; records: number; documents: number };
type CopyStatus = { folder: string; lastCopyAt?: string; lastCopyName?: string; lastError?: string; lastErrorAt?: string };
type Data = { folder: string; copy?: CopyStatus; backups: Backup[] };
type Drive = { folder: string; label: string; kind: 'Pen drive' | 'OneDrive' | 'Disk' | 'Network'; freeGB: number | null; sameDisk: boolean; recommended: boolean };

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const KIND_TONE: Record<Backup['kind'], string> = {
  Manual: 'bg-blue-100 text-blue-800',
  Automatic: 'bg-emerald-100 text-emerald-800',
  'Before Restore': 'bg-amber-100 text-amber-800',
};

async function saveFile(url: string, name: string) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.error ?? 'Download failed.', res.status);
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export default function BackupPage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [copyFolder, setCopyFolder] = useState('');
  const [drives, setDrives] = useState<Drive[] | null>(null);
  const loadDrives = useCallback(() => {
    setDrives(null);
    api<Drive[]>('/backups/drives').then(setDrives).catch(() => setDrives([]));
  }, []);
  const [busy, setBusy] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    api<Data>('/backups')
      .then((d) => (setData(d), setCopyFolder(d.copy?.folder ?? '')))
      .catch((e) => (toast.error(e), setData({ folder: '', backups: [] })));
  }, [toast]);
  useEffect(() => {
    if (isAdmin) (load(), loadDrives());
  }, [isAdmin, load, loadDrives]);

  if (!isAdmin)
    return (
      <Card className="p-8 text-center text-slate-600">
        <ShieldCheck className="mx-auto mb-2 size-8 text-brand-700" />
        Backup &amp; Restore is available to the Administrator only.
      </Card>
    );

  const create = async (download: boolean) => {
    setBusy(download ? 'download' : 'create');
    try {
      const b = await api<Backup>('/backups', { method: 'POST' });
      if (download) await saveFile(`/api/backups/${encodeURIComponent(b.name)}/download`, b.name);
      toast.success(download ? `${b.name} saved to your Downloads folder.` : `Backup created: ${b.name}`);
      load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };

  /** After a restore the data (including users) has changed, so the app starts afresh. */
  const finishRestore = (r: Restored) => {
    toast.success(`Restored ${r.records} records and ${r.documents} documents. A copy of the previous data was kept as ${r.safety.name}. The app will now reload.`);
    setTimeout(() => window.location.reload(), 2500);
  };

  const askRestore = (what: React.ReactNode) =>
    confirm({
      title: 'Restore backup',
      message: (
        <>
          Replace <b>all current data</b> (quarters, applications, allotments, users, settings and documents) with {what}?
          <br />
          <br />A <b>“Before Restore”</b> backup of the current data is taken automatically first, so this can be undone. Everyone will need to sign in again.
        </>
      ),
      confirmLabel: 'Restore',
      danger: true,
    });

  const restoreSaved = async (b: Backup) => {
    if (!(await askRestore(<>the backup of <b>{fmtDateTime(b.createdAt)}</b></>))) return;
    setBusy(b.name);
    try {
      finishRestore(await api<Restored>(`/backups/${encodeURIComponent(b.name)}/restore`, { method: 'POST' }));
    } catch (e) {
      toast.error(e);
      setBusy('');
    }
  };

  const restoreFile = async (f: File) => {
    if (!(await askRestore(<>the backup file <b>{f.name}</b></>))) return;
    setBusy('file');
    try {
      const res = await fetch('/api/backups/restore-file', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/zip' },
        body: f,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(body?.error ?? 'Restore failed.', res.status);
      finishRestore(body as Restored);
    } catch (e) {
      toast.error(e);
      setBusy('');
    }
  };

  const remove = async (b: Backup) => {
    if (!(await confirm({ title: 'Delete backup', message: <>Delete the backup of <b>{fmtDateTime(b.createdAt)}</b>? This cannot be undone.</>, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api(`/backups/${encodeURIComponent(b.name)}`, { method: 'DELETE' });
      toast.success('Backup deleted.');
      load();
    } catch (e) {
      toast.error(e);
    }
  };

  const saveCopyFolder = async () => {
    setBusy('copy');
    try {
      const c = await api<CopyStatus>('/backups/copy-folder', { method: 'PUT', body: { folder: copyFolder } });
      toast.success(c.folder ? `Second copy folder set. A fresh backup has been saved to ${c.folder}.` : 'Second copy turned off.');
      load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };

  const copy = data?.copy;
  const copyFailed = !!copy?.folder && !!copy.lastError && (!copy.lastCopyAt || (copy.lastErrorAt ?? '') > copy.lastCopyAt);
  const last = data?.backups[0];
  const lastAuto = data?.backups.find((b) => b.kind === 'Automatic');

  return (
    <div className="space-y-4">
      <PageHeader icon={DatabaseBackup} title="Backup & Restore" subtitle="Keep a safe copy of all data and documents, and restore it when needed — works fully offline" />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-brand-700"><HardDriveDownload className="size-5" /> Create Backup</h2>
          <p className="mb-4 text-sm text-slate-600">
            One ZIP file with <b>all data</b> (quarters, applications, allotments, proceedings, users, settings) and <b>all uploaded documents</b>.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={Download} loading={busy === 'download'} disabled={!!busy} onClick={() => create(true)}>Backup &amp; Download</Button>
            <Button icon={DatabaseBackup} loading={busy === 'create'} disabled={!!busy} onClick={() => create(false)}>Backup on this Computer</Button>
          </div>
          <p className="mt-3 text-xs text-slate-500">The ZIP holds everything needed to bring AWAS back on another computer. Keep a copy off this computer (see Second Copy below).</p>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-brand-700"><ArchiveRestore className="size-5" /> Restore from a File</h2>
          <p className="mb-4 text-sm text-slate-600">
            Choose an AWAS backup ZIP (e.g. from a pen drive). The current data is backed up automatically before it is replaced.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) restoreFile(f);
            }}
          />
          <Button icon={busy === 'file' ? Loader2 : Upload} disabled={!!busy} className={cx(busy === 'file' && '[&_svg]:animate-spin')} onClick={() => fileRef.current?.click()}>
            {busy === 'file' ? 'Restoring…' : 'Choose Backup File…'}
          </Button>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className={cx('p-5', copyFailed ? 'border-red-300' : !copy?.folder && 'border-amber-300')}>
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-brand-700"><Usb className="size-5" /> Second Copy – Safe Place</h2>
          <p className="mb-3 text-sm text-slate-600">
            Every backup (daily and manual) is <b>also saved to this folder</b>, so the data survives even if this computer fails.
            Use a <b>pen drive</b>, another disk, or a <b>OneDrive</b> folder.
          </p>
          <div className="mb-2 flex flex-wrap items-end gap-2">
            <div className="min-w-64 flex-1">
              <label htmlFor="copy-drive" className="mb-1 block text-sm font-semibold text-slate-700">Select drive</label>
              <select
                id="copy-drive"
                className="input"
                value={drives?.find((d) => d.folder.toLowerCase() === copyFolder.trim().toLowerCase())?.folder ?? ''}
                onChange={(e) => e.target.value && setCopyFolder(e.target.value)}
                disabled={!drives}
              >
                <option value="">{drives === null ? 'Looking for drives…' : drives.length ? '— Choose a drive / pen drive / OneDrive —' : 'No drives found – type the folder below'}</option>
                {drives?.map((d) => (
                  <option key={d.folder} value={d.folder}>
                    {d.recommended ? '★ ' : ''}{d.label}{d.freeGB != null ? ` · ${d.freeGB} GB free` : ''}
                  </option>
                ))}
              </select>
            </div>
            <Button icon={RotateCcw} disabled={drives === null} onClick={loadDrives} title="Look again, e.g. after plugging in a pen drive">Refresh Drives</Button>
          </div>
          {(() => {
            const d = drives?.find((x) => x.folder.toLowerCase() === copyFolder.trim().toLowerCase());
            if (!d) return null;
            return d.sameDisk ? (
              <p className="mb-2 flex items-start gap-1.5 text-xs text-amber-800"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> This is the same disk the app runs on – if this disk fails, the copy goes with it. Prefer a pen drive or OneDrive.</p>
            ) : d.kind === 'Disk' ? (
              <p className="mb-2 text-xs text-slate-500">Another drive on this computer. Safe if Windows breaks, but if it is the same physical disk, a pen drive or OneDrive is safer.</p>
            ) : (
              <p className="mb-2 flex items-start gap-1.5 text-xs text-green-800"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0" /> {d.kind === 'OneDrive' ? 'Saved in OneDrive, so also kept in the cloud.' : d.kind === 'Pen drive' ? 'Pen drive – keep it plugged in for the daily copy, and store it safely.' : 'Network folder – kept off this computer.'}</p>
            );
          })()}
          <label htmlFor="copy-folder" className="mb-1 block text-sm font-semibold text-slate-700">Folder</label>
          <div className="flex flex-wrap gap-2">
            <input
              id="copy-folder"
              className="input min-w-64 flex-1 font-mono text-sm"
              placeholder={String.raw`e.g. E:\AWAS-Backup  or  D:\AWAS-Backup`}
              aria-label="Second copy folder"
              value={copyFolder}
              onChange={(e) => setCopyFolder(e.target.value)}
            />
            <Button variant="primary" icon={Save} loading={busy === 'copy'} disabled={!!busy || !copyFolder.trim() || copyFolder.trim() === (copy?.folder ?? '')} onClick={saveCopyFolder}>
              Save &amp; Copy Now
            </Button>
            {copy?.folder && (
              <Button icon={Trash2} disabled={!!busy} onClick={async () => {
                if (!(await confirm({ title: 'Turn off second copy', message: <>Stop copying backups to <b>{copy.folder}</b>? Backups already there are kept.</>, confirmLabel: 'Turn Off', danger: true }))) return;
                setCopyFolder('');
                setBusy('copy');
                try {
                  await api('/backups/copy-folder', { method: 'PUT', body: { folder: '' } });
                  toast.success('Second copy turned off.');
                  load();
                } catch (e) {
                  toast.error(e);
                } finally {
                  setBusy('');
                }
              }}>Turn Off</Button>
            )}
          </div>
          <div className="mt-3 text-sm">
            {!copy?.folder ? (
              <p className="flex items-start gap-1.5 text-amber-800"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> Not set: backups are only on this computer. If it fails, they are lost with it.</p>
            ) : copyFailed ? (
              <p className="flex items-start gap-1.5 text-red-700"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> Last copy failed ({fmtDateTime(copy.lastErrorAt!)}): {copy.lastError}</p>
            ) : (
              <p className="flex items-start gap-1.5 text-green-800">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                <span>Copying to <b className="font-mono text-xs">{copy.folder}</b>{copy.lastCopyAt && <> · last copied {fmtDateTime(copy.lastCopyAt)}</>}</span>
              </p>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-brand-700"><MonitorUp className="size-5" /> Moving to a New Computer</h2>
          <p className="mb-2 text-sm text-slate-600">If this computer fails, everything can be brought back on a new one from the latest backup ZIP:</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-800">
            <li>Take the latest <b>AWAS-backup-….zip</b> from the second-copy folder / pen drive (or a downloaded one).</li>
            <li>Install AWAS on the new computer and start it.</li>
            <li>Open it in the browser – a new installation shows <b>Set up AWAS</b>. Choose <b>Restore from Backup</b> and select the ZIP.</li>
            <li><b>All data, documents, settings and the same users</b> come back. Sign in with your usual user ID and password.</li>
            <li>(If AWAS is already in use there: sign in as Administrator → <b>Choose Backup File…</b> → <b>Restore</b>.)</li>
            <li>Set the <b>Second Copy</b> folder again on the new computer.</li>
          </ol>
          <p className="mt-2 text-xs text-slate-500">These steps are also written inside every backup ZIP (README – HOW TO RESTORE.txt).</p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-4">
          <CalendarClock className="size-8 shrink-0 text-emerald-600" />
          <div className="text-sm">
            <div className="font-semibold">Automatic daily backup</div>
            <div className="text-slate-600">{lastAuto ? `Last: ${fmtDateTime(lastAuto.createdAt)}` : 'Taken when the app first runs each day'} · last 30 kept</div>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <ShieldCheck className="size-8 shrink-0 text-blue-600" />
          <div className="text-sm">
            <div className="font-semibold">Latest backup</div>
            <div className="text-slate-600">{last ? `${fmtDateTime(last.createdAt)} · ${size(last.size)}` : 'None yet'}</div>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <FolderOpen className="size-8 shrink-0 text-amber-600" />
          <div className="min-w-0 text-sm">
            <div className="font-semibold">Saved on this computer in</div>
            <div className="truncate font-mono text-xs text-slate-600" title={data?.folder}>{data?.folder || '…'}</div>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between bg-brand-50 px-4 py-2 text-sm font-bold text-brand-800">
          <span>Backups on this Computer ({data?.backups.length ?? 0})</span>
        </div>
        {data === null ? (
          <p className="px-4 py-6 text-sm text-slate-500">Loading…</p>
        ) : !data.backups.length ? (
          <p className="px-4 py-8 text-center text-slate-500">No backups yet. Click <b>Backup on this Computer</b> to make the first one.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-14 text-center">S.No.</th>
                  <th>Date &amp; Time</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>File</th>
                  <th className="w-32 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.backups.map((b, i) => (
                  <tr key={b.name}>
                    <td className="text-center">{i + 1}</td>
                    <td className="font-medium whitespace-nowrap">{fmtDateTime(b.createdAt)}</td>
                    <td><span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', KIND_TONE[b.kind])}>{b.kind}</span></td>
                    <td>{size(b.size)}</td>
                    <td className="font-mono text-xs text-slate-600">{b.name}</td>
                    <td className="text-center whitespace-nowrap">
                      <IconButton icon={Download} label="Download" onClick={() => saveFile(`/api/backups/${encodeURIComponent(b.name)}/download`, b.name).catch(toast.error)} />
                      <IconButton icon={busy === b.name ? Loader2 : RotateCcw} label="Restore this backup" tone="brand" disabled={!!busy} onClick={() => restoreSaved(b)} />
                      <IconButton icon={Trash2} label="Delete backup" tone="red" disabled={!!busy} onClick={() => remove(b)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
