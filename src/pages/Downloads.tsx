import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Download, FileSpreadsheet, FileText, FolderDown, FolderOpen, Image as ImageIcon, Inbox, Loader2, Plus, Printer, Trash2, Upload } from 'lucide-react';
import { api, downloadUpload, getToken, ApiError, type Page, type Row } from '../lib/api';
import { useAuth, useMasters, useToast } from '../lib/context';

import { printBlankApplication, printUndertaking } from '../lib/printApplication';
import { Badge, Button, Card, Label, Select, cx, useConfirm } from '../components/ui';

type DlFile = { fileId: string; name: string };
type DlItem = { id: number; folder: string; label: string; detail: string; status: string; officeName: string; files: DlFile[] };
type Kind = 'applications' | 'policies' | 'retentions' | 'proceedings' | 'forms';

const KINDS: { key: Kind; label: string }[] = [
  { key: 'applications', label: 'Applicant Documents' },
  { key: 'policies', label: 'Policy Documents' },
  { key: 'retentions', label: 'Retention / Extension Documents' },
  { key: 'proceedings', label: 'Board Proceedings' },
  { key: 'forms', label: 'Blank Forms' },
];
const STATUS_GROUPS: Record<string, string[]> = {
  'Pending scrutiny': ['Pending', 'Scrutiny'],
  'Accepted (Eligible / Recommended)': ['Eligible', 'Recommended'],
  Rejected: ['Rejected'],
  Allotted: ['Allotted'],
};

// The File System Access API (Chrome / Edge) lets us create real folders on this computer.
type DirHandle = {
  getDirectoryHandle: (name: string, o: { create: boolean }) => Promise<DirHandle>;
  getFileHandle: (name: string, o: { create: boolean }) => Promise<{ createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> }>;
};
const pickDirectory = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirHandle> }).showDirectoryPicker;

async function fetchFile(fileId: string): Promise<Blob> {
  const res = await fetch(`/api/uploads/${fileId}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError('A document could not be downloaded.', res.status);
  return res.blob();
}

export default function Downloads() {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('applications');
  const [data, setData] = useState<{ root: string; items: DlItem[] } | null>(null);
  const [status, setStatus] = useState('');
  const [office, setOffice] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<'' | 'zip' | 'folder'>('');
  const [progress, setProgress] = useState('');

  useEffect(() => {
    setData(null);
    setStatus('');
    setOffice('');
    setQ('');
    if (kind === 'forms') return;
    api<{ root: string; items: DlItem[] }>(`/downloads/${kind}`).then(setData).catch((e) => (toast.error(e), setData({ root: '', items: [] })));
  }, [kind, toast]);

  const offices = useMemo(() => [...new Set((data?.items ?? []).map((i) => i.officeName).filter(Boolean))].sort(), [data]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (i) =>
        (!status || STATUS_GROUPS[status].includes(i.status)) &&
        (!office || i.officeName === office) &&
        (!needle || `${i.label} ${i.detail}`.toLowerCase().includes(needle)),
    );
  }, [data, status, office, q]);
  useEffect(() => setPicked(new Set(list.map((i) => i.id))), [list]);

  const chosen = list.filter((i) => picked.has(i.id));
  const fileCount = chosen.reduce((n, i) => n + i.files.length, 0);
  const rootName = `${data?.root ?? 'Documents'} ${new Date().toISOString().slice(0, 10)}`;

  const downloadZip = async () => {
    setBusy('zip');
    try {
      const res = await fetch(`/api/downloads/${kind}/zip`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: chosen.map((i) => i.id) }),
      });
      if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.error ?? 'Download failed.', res.status);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${rootName}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(`${rootName}.zip saved to your Downloads folder (${chosen.length} folder(s), ${fileCount} file(s)).`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };

  const saveToFolder = async () => {
    if (!pickDirectory) return;
    let dir: DirHandle;
    try {
      dir = await pickDirectory({ mode: 'readwrite', startIn: 'downloads' });
    } catch {
      return; // cancelled
    }
    setBusy('folder');
    try {
      const root = await dir.getDirectoryHandle(rootName, { create: true });
      let done = 0;
      for (const item of chosen) {
        const sub = await root.getDirectoryHandle(item.folder, { create: true });
        for (const f of item.files) {
          setProgress(`${++done} / ${fileCount}`);
          const blob = await fetchFile(f.fileId);
          const w = await (await sub.getFileHandle(f.name, { create: true })).createWritable();
          await w.write(blob);
          await w.close();
        }
      }
      toast.success(`Saved ${fileCount} file(s) into "${rootName}", one folder per ${kind === 'policies' ? 'policy' : kind === 'proceedings' ? 'board' : 'person'}.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
      setProgress('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist">
        {KINDS.map((k) => (
          <button
            key={k.key}
            role="tab"
            aria-selected={kind === k.key}
            onClick={() => setKind(k.key)}
            className={cx('rounded-full border px-4 py-1.5 text-sm font-semibold', kind === k.key ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-brand-50')}
          >
            {k.key === 'forms' && <FolderOpen className="mr-1.5 -mt-0.5 inline size-4" />}
            {k.label}
          </button>
        ))}
      </div>

      {kind === 'forms' ? (
        <BlankFormsTab />
      ) : (
      <>
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          {kind === 'applications' && (
            <>
              <div className="w-64">
                <Label htmlFor="dl-status">Applications</Label>
                <Select id="dl-status" value={status} onChange={setStatus} options={Object.keys(STATUS_GROUPS)} placeholder="All applications" />
              </div>
              <div className="w-56">
                <Label htmlFor="dl-office">Office</Label>
                <Select id="dl-office" value={office} onChange={setOffice} options={offices} placeholder="All offices" />
              </div>
            </>
          )}
          <div className="min-w-56 flex-1">
            <Label htmlFor="dl-q">Search</Label>
            <input id="dl-q" className="input" placeholder={kind === 'policies' ? 'Policy name' : 'Name, service no. or application no.'} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={Archive} loading={busy === 'zip'} disabled={!fileCount || !!busy} onClick={downloadZip}>
              Download ZIP ({fileCount} files)
            </Button>
            {pickDirectory && (
              <Button icon={busy === 'folder' ? Loader2 : FolderDown} disabled={!fileCount || !!busy} onClick={saveToFolder} className={cx(busy === 'folder' && '[&_svg]:animate-spin')}>
                {busy === 'folder' ? `Saving ${progress}` : 'Save into a Folder…'}
              </Button>
            )}
          </div>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          <b>Download ZIP</b> saves one file, <i>{rootName}.zip</i>, to your Downloads folder; open it to find one folder per {kind === 'policies' ? 'policy' : kind === 'proceedings' ? 'board' : 'person'} with their documents.
          {pickDirectory ? (
            <> <b>Save into a Folder</b> asks you to pick a folder (e.g. Downloads) and creates the folders there directly, without a ZIP.</>
          ) : (
            <> (Saving straight into folders without a ZIP needs Chrome or Edge.)</>
          )}
        </p>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between bg-brand-50 px-4 py-2 text-sm">
          <span className="font-bold text-brand-800">
            {chosen.length} of {list.length} selected · {fileCount} file(s)
          </span>
          <span className="flex gap-3">
            <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setPicked(new Set(list.map((i) => i.id)))}>Select all</button>
            <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setPicked(new Set())}>Clear</button>
          </span>
        </div>
        {data === null ? (
          <p className="px-4 py-6 text-sm text-slate-500">Loading…</p>
        ) : !list.length ? (
          <p className="px-4 py-10 text-center text-slate-500">
            <Inbox className="mx-auto mb-2 size-8 opacity-50" />
            {data.items.length ? 'Nothing matches these filters.' : 'No documents have been uploaded here yet.'}
          </p>
        ) : (
          <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
            {list.map((i) => (
              <li key={i.id}>
                <label className="flex cursor-pointer items-start gap-3 px-4 py-2.5 hover:bg-brand-50">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 accent-brand-700"
                    checked={picked.has(i.id)}
                    onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{i.label}</span>
                      <Badge status={i.status} />
                      {i.officeName && <span className="text-sm text-slate-500">{i.officeName}</span>}
                    </div>
                    <div className="text-xs text-slate-500">{i.detail}</div>
                    <div className="mt-1 flex items-start gap-1.5 text-xs text-slate-600">
                      <FolderOpen className="mt-px size-3.5 shrink-0 text-amber-600" />
                      <span><b>{i.folder}</b> / {i.files.map((f) => f.name).join(' · ')}</span>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-700">{i.files.length} file(s)</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </>
      )}
    </div>
  );
}

/** Opens a saved format to print: PDFs and images in a new tab (print from there); other files download. */
async function openFormat(doc: { fileId: string; fileName: string; mime?: string }) {
  const res = await fetch(`/api/uploads/${doc.fileId}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.error ?? 'The file could not be opened.', res.status);
  const blob = await res.blob();
  const type = blob.type || doc.mime || '';
  const url = URL.createObjectURL(blob);
  if (type === 'application/pdf' || type.startsWith('image/') || type === 'text/plain') {
    const win = window.open(url, '_blank');
    if (!win) window.location.assign(url);
  } else {
    // Word / Excel etc. cannot be shown by the browser: save it, then open and print it in Word / Excel.
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName || 'format';
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const browserPrintable = (mime?: string) => !!mime && (mime === 'application/pdf' || mime.startsWith('image/') || mime === 'text/plain');
const fileIcon = (mime?: string) => (mime?.startsWith('image/') ? ImageIcon : mime && /sheet|excel/.test(mime) ? FileSpreadsheet : FileText);

/** Formats kept by the office (any file), added and removed here, to print whenever needed. */
function SavedFormats() {
  const toast = useToast();
  const confirm = useConfirm();
  const { canEdit } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    api<Page>('/c/forms', { query: { pageSize: 'all' } }).then((p) => setRows(p.rows)).catch((e) => (toast.error(e), setRows([])));
  }, [toast]);
  useEffect(load, [load]);

  const reset = () => (setAdding(false), setTitle(''), setDescription(''), setFile(null), setError(''));

  const save = async () => {
    if (!title.trim()) return setError('Give the format a name.');
    if (!file) return setError('Choose the file of the format.');
    if (file.size > 20 * 1024 * 1024) return setError('The file is larger than 20 MB.');
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('purpose', 'form');
      fd.append('file', file);
      const up = await api<{ id: string; name: string; mime: string }>('/uploads', { method: 'POST', body: fd });
      await api('/c/forms', { method: 'POST', body: { title: title.trim(), description: description.trim(), document: { fileId: up.id, fileName: up.name, mime: up.mime } } });
      toast.success(`Format “${title.trim()}” added.`);
      reset();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (f: Row) => {
    if (!(await confirm({ title: 'Remove format', message: <>Remove the format <b>{f.title}</b>? It will no longer be listed here.</>, confirmLabel: 'Remove', danger: true }))) return;
    try {
      await api(`/c/forms/${f.id}`, { method: 'DELETE' });
      toast.success(`Format “${f.title}” removed.`);
      load();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <Card className="mt-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-brand-50 px-4 py-2">
        <span className="flex items-center gap-2 text-sm font-bold text-brand-800"><FolderOpen className="size-4 text-amber-600" /> Saved Formats {rows && <span className="rounded-full bg-brand-700 px-2 text-xs text-white">{rows.length}</span>}</span>
        {canEdit && !adding && <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add Format</Button>}
      </div>

      {adding && (
        <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label htmlFor="fmt-title" required>Format Name</Label>
              <input id="fmt-title" className="input" value={title} placeholder="e.g. Vacation Certificate, NOC, Handing / Taking Over" onChange={(e) => (setTitle(e.target.value), setError(''))} />
            </div>
            <div>
              <Label htmlFor="fmt-desc">Note (optional)</Label>
              <input id="fmt-desc" className="input" value={description} placeholder="What it is used for" onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <Label required>File</Label>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.odt,.ods,.ppt,.pptx,.txt"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  setFile(f);
                  setError('');
                  if (f && !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
                }}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button icon={Upload} onClick={() => fileRef.current?.click()}>Choose File</Button>
                <span className="text-sm text-slate-700">{file ? `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)` : <span className="text-slate-500">No file chosen</span>}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">PDF, JPG / PNG, Word, Excel, PowerPoint, OpenDocument or text – up to 20 MB. PDFs and images open ready to print; Word / Excel files download to print from Word / Excel.</p>
            </div>
          </div>
          {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="mt-3 flex gap-2">
            <Button variant="primary" icon={busy ? Loader2 : Plus} disabled={busy} className={cx(busy && '[&_svg]:animate-spin')} onClick={save}>{busy ? 'Adding…' : 'Add Format'}</Button>
            <Button onClick={reset} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}

      {rows === null ? (
        <p className="px-4 py-4 text-sm text-slate-500">Loading…</p>
      ) : !rows.length ? (
        <p className="px-4 py-5 text-sm text-slate-500">No formats saved yet.{canEdit && <> Click <b>Add Format</b> to keep any format here (PDF, Word, Excel, image…) and print it whenever needed.</>}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((f) => {
            const Icon = fileIcon(f.document?.mime);
            const printable = browserPrintable(f.document?.mime);
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-4 px-4 py-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-md">
                  <Icon className="size-5" />
                </span>
                <div className="min-w-60 flex-1">
                  <div className="font-semibold text-slate-900">{f.title}</div>
                  <div className="text-sm text-slate-600">{f.description ? `${f.description} · ` : ''}<span className="text-slate-500">{f.document?.fileName}</span></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {f.document?.fileId && (
                    <>
                      <Button variant="primary" icon={printable ? Printer : Download} onClick={() => openFormat(f.document).catch(toast.error)} title={printable ? 'Opens the format; print it from there' : 'Downloads the file; open it in Word / Excel to print'}>
                        {printable ? 'Print / Open' : 'Open to Print'}
                      </Button>
                      {printable && <Button icon={Download} onClick={() => downloadUpload(f.document.fileId, f.document.fileName).catch(toast.error)}>Download</Button>}
                    </>
                  )}
                  {canEdit && <Button icon={Trash2} className="border-red-600 text-red-700 hover:bg-red-50" onClick={() => remove(f)}>Remove</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Blank formats that can be printed and handed to an individual to fill in and apply. */
function BlankForms() {
  const toast = useToast();
  const { masters } = useMasters();
  const forms = [
    {
      title: 'New Application Form',
      detail: 'Application for Government Married Accommodation — fresh allotment or change of accommodation. One A4 page, with tick boxes and space to fill in by hand.',
      print: () => printBlankApplication(masters),
    },
    {
      title: 'Undertaking Certificate',
      detail: 'To vacate on demand — for an allottee given a quarter above entitlement, or an allottee from another office (to vacate when an own-office applicant needs it, even if entitled). Signed by two witnesses and countersigned by the Officer Commanding.',
      print: printUndertaking,
    },
  ];
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 bg-brand-50 px-4 py-2 text-sm font-bold text-brand-800">
        <FolderOpen className="size-4 text-amber-600" /> Blank Forms
      </div>
      <ul className="divide-y divide-slate-100">
        {forms.map((f) => (
          <li key={f.title} className="flex flex-wrap items-center gap-4 px-4 py-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md">
              <FileText className="size-5" />
            </span>
            <div className="min-w-60 flex-1">
              <div className="font-semibold text-slate-900">{f.title}</div>
              <div className="text-sm text-slate-600">{f.detail}</div>
            </div>
            <Button variant="primary" icon={Printer} onClick={() => f.print().catch(toast.error)}>Print Blank Form</Button>
          </li>
        ))}
      </ul>
      <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
        Tip: in the print window choose <b>Save as PDF</b> to keep a copy you can email or share.
      </p>
    </Card>
  );
}

function BlankFormsTab() {
  return (
    <>
      <BlankForms />
      <SavedFormats />
    </>
  );
}
