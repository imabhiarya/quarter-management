import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Save, Plus, X, Search, Upload, Eye, Download, FileText, Loader2, Sparkles, Printer } from 'lucide-react';
import { api, openUpload, downloadUpload, type Page, type Row } from '../lib/api';
import { useAuth, useMasters, useToast } from '../lib/context';
import { fmtDate } from '../lib/format';
import { Button, DateInput, IconButton, Label, Modal, Select, cx, Badge } from './ui';
import { RuleChooser, paraRef, type PolicyPara } from './RuleChooser';
import { OfficePicker, officeListFor } from './OfficePicker';

/** The authority a decision is made under: the policy and the rules / paras applied. */
export type PolicyBasis = { policyId: number; policyTitle: string; rules: string[]; short: string };

/** "Rule 8(2) – Period for which allotment subsists …" for each chosen rule. */
function shortOf(rules: string[], all: string[], paras?: PolicyPara[]) {
  return rules
    .map((r) => {
      const i = all.indexOf(r);
      const p = paras && i >= 0 ? paras[i] : undefined;
      return p ? `${paraRef(p)} – ${p.title}` : r.length > 90 ? `${r.slice(0, 90)}…` : r;
    })
    .join('; ');
}

/** Choose a policy (Authority) and tick the rules / paras of it that apply. */
const DETECT_STOP = new Set(['grounds', 'ground', 'other', 'with', 'from', 'that', 'this', 'their', 'have', 'case', 'order', 'extension', 'retention']);
/** Rules of a policy that match the grounds of a case (most matching words first, at most two). */
export function detectRules(text: string, rules: string[]): string[] {
  const words = [...new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])].filter((w) => !DETECT_STOP.has(w));
  return rules
    .map((r) => ({ r, score: words.filter((w) => r.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => x.r);
}

function PolicyBasisInput({ value, onChange, invalid, grounds = '' }: { value: PolicyBasis | null; onChange: (v: PolicyBasis | null, fill?: Values) => void; invalid?: boolean; grounds?: string }) {
  const [policies, setPolicies] = useState<Row[] | null>(null);
  useEffect(() => {
    api<Page>('/c/policies', { query: { pageSize: 'all' } })
      .then((p) => setPolicies(p.rows.filter((x) => x.status === 'Active' || x.id === value?.policyId)))
      .catch(() => setPolicies([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const policy = policies?.find((p) => p.id === value?.policyId);
  const rules: string[] = Array.isArray(policy?.rules) ? policy!.rules : [];
  const paras: PolicyPara[] | undefined = Array.isArray(policy?.paras) && policy!.paras.length === rules.length ? policy!.paras : undefined;
  const chosen = value?.rules ?? [];
  const emit = (p: Row | undefined, list: string[]) => {
    if (!p) return onChange(null, { policyTitle: '', policyRuleShort: '' });
    const pr: string[] = Array.isArray(p.rules) ? p.rules : [];
    const pp: PolicyPara[] | undefined = Array.isArray(p.paras) && p.paras.length === pr.length ? p.paras : undefined;
    const ordered = pr.filter((r) => list.includes(r));
    const next: PolicyBasis = { policyId: p.id, policyTitle: p.title, rules: ordered, short: shortOf(ordered, pr, pp) };
    onChange(next, { policyTitle: next.policyTitle, policyRuleShort: next.short });
  };
  // Detect the rule(s) from the grounds of the case, in the policy in force, while none is chosen.
  useEffect(() => {
    if (!policies || chosen.length || !grounds.trim()) return;
    const pol = policy ?? policies.find((p) => p.status === 'Active' && Array.isArray(p.rules) && p.rules.length);
    if (!pol) return;
    const hit = detectRules(grounds, Array.isArray(pol.rules) ? pol.rules : []);
    if (hit.length) emit(pol, hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policies, grounds]);
  return (
    <div className={cx('rounded-lg border p-3', invalid ? 'border-red-400' : 'border-slate-200')}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="min-w-60 flex-1">
          <Select
            id="policy-basis"
            value={value?.policyId ? String(value.policyId) : ''}
            onChange={(v) => emit(policies?.find((p) => String(p.id) === v), [])}
            options={(policies ?? []).map((p) => ({ value: String(p.id), label: p.title }))}
            placeholder={policies === null ? 'Loading…' : policies.length ? 'Select Authority (Policy / SRO)' : 'No policy uploaded (Application Scrutiny → Authority)'}
          />
        </div>
        {chosen.length > 0 && <span className="rounded-full bg-brand-700 px-2 text-xs font-semibold text-white">{chosen.length} rule(s) selected</span>}
      </div>
      {value?.short && <p className="mb-2 text-sm text-slate-700"><b>Under:</b> {value.short}</p>}
      {policy ? (
        <RuleChooser rules={rules} paras={paras} chosen={chosen} onToggle={(r) => emit(policy, chosen.includes(r) ? chosen.filter((x) => x !== r) : [...chosen, r])} />
      ) : (
        <p className="text-sm text-slate-500">Select the authority to see its rules / paras.</p>
      )}
    </div>
  );
}

type Opt = string | { value: string; label: string };
type Values = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type FieldDef = {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'select' | 'textarea' | 'lookup' | 'list' | 'picker' | 'file' | 'documents' | 'policyBasis' | 'paraReplies' | 'officePicker';
  /** Fixed options, or the key of a master list. */
  options?: Opt[] | string;
  required?: boolean;
  span?: 1 | 2;
  placeholder?: string;
  hint?: string;
  uppercase?: boolean;
  lockedOnEdit?: boolean;
  /** On edit, locked unless this Settings key is 'yes' (e.g. quarterStatusEditable). */
  unlockedByConfig?: string;
  /** Hidden on create; useful for status fields set by the workflow. */
  editOnly?: boolean;
  /** Shown on create only (hidden when editing). */
  addOnly?: boolean;
  /** Shown only while this returns true for the form's current values. */
  showWhen?: (values: Values) => boolean;
  /** Required only while this returns true for the form's current values. */
  requiredWhen?: (values: Values) => boolean;
  lookup?: {
    collection: string;
    query?: Record<string, string>;
    value: string;
    label: (r: Row) => string;
    fill?: (r: Row) => Values;
    /** For `picker`: the copy of the record stored in the array. */
    snapshot?: (r: Row) => Values;
    /** For `picker`: a short note typed against each chosen item (e.g. board remarks). */
    itemNote?: { key: string; placeholder: string };
    /** Offer a button that adds every listed record (or every search match) at once. */
    selectAll?: boolean;
    /** For a single pick: type to narrow the list. */
    searchable?: boolean;
    /** Offer "Type manually": the value can be typed instead of picked from the list. */
    allowManual?: boolean;
  };
  /** For `list`: the label of the add button. */
  addLabel?: string;
  /** For `textarea`: word limit, shown with a live counter. */
  maxWords?: number;
  /** For `file`: restrict to images (JPG / PNG) only. */
  imagesOnly?: boolean;
  /** Wider file types (PDF, Word, Excel, text, JPG / PNG): the file is read on the server, and the type is checked there. */
  readable?: boolean;
  /** For `textarea`: visible rows. */
  rows?: number;
};

export function useOptions(options: FieldDef['options']): Opt[] {
  const { masters } = useMasters();
  if (!options) return [];
  return typeof options === 'string' ? (masters[options] ?? []) : options;
}

/** Single pick from a lookup, typed to search: the list narrows as you type (e.g. "101" finds QTR-101). */
function SearchableLookupInput({ field, value, onChange, invalid, disabled }: { field: FieldDef; value: string; onChange: (v: string, rec?: Row) => void; invalid?: boolean; disabled?: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const lk = field.lookup!;
  useEffect(() => {
    api<Page>(`/c/${lk.collection}`, { query: { ...lk.query, pageSize: 'all' } }).then((r) => setRows(r.rows)).catch(() => setRows([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lk.collection, JSON.stringify(lk.query)]);
  const selected = rows.find((r) => String(r[lk.value]) === value);
  const needle = q.trim().toLowerCase();
  const matches = rows.filter((r) => !needle || `${String(r[lk.value])} ${lk.label(r)}`.toLowerCase().includes(needle)).slice(0, 50);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
      <input
        id={field.name}
        className={cx('input pl-9', invalid && 'invalid')}
        disabled={disabled}
        placeholder={field.placeholder ?? `Search ${field.label}…`}
        value={open ? q : selected ? lk.label(selected) : value}
        onChange={(e) => (setQ(e.target.value), setOpen(true))}
        onFocus={() => (setQ(''), setOpen(true))}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          // Enter picks the first match (so the search works from the keyboard); it never submits the form.
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (open && matches[0]) {
            onChange(String(matches[0][lk.value]), matches[0]);
            setQ('');
            setOpen(false);
          }
        }}
      />
      {open && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matches.</li>}
          {matches.map((r) => (
            <li key={r.id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onMouseDown={(e) => e.preventDefault()} onClick={() => (onChange(String(r[lk.value]), r), setQ(''), setOpen(false))}>
                {lk.label(r)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type LookupProps = { field: FieldDef; value: string; onChange: (v: string, rec?: Row) => void; invalid?: boolean; disabled?: boolean };

/** A lookup that can also be typed by hand, for a record that is not in the list. */
function LookupInput(props: LookupProps) {
  const { field, value, onChange, invalid, disabled } = props;
  const [manual, setManual] = useState(false);
  if (!field.lookup?.allowManual) return <LookupPicker {...props} />;
  return (
    <div>
      {manual ? (
        <input
          id={field.name}
          className={cx('input', invalid && 'invalid')}
          disabled={disabled}
          placeholder={field.placeholder ?? `Type ${field.label}`}
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
        />
      ) : (
        <LookupPicker {...props} />
      )}
      <button type="button" className="mt-1 text-xs font-semibold text-brand-700 hover:underline" onClick={() => setManual((m) => !m)}>
        {manual ? 'Pick from the list instead' : 'Type manually instead'}
      </button>
    </div>
  );
}

function LookupPicker({ field, value, onChange, invalid, disabled }: LookupProps) {
  const [rows, setRows] = useState<Row[]>([]);
  const lk = field.lookup!;
  useEffect(() => {
    api<Page>(`/c/${lk.collection}`, { query: { ...lk.query, pageSize: 'all' } })
      .then((r) => setRows(r.rows))
      .catch(() => setRows([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lk.collection, JSON.stringify(lk.query)]);
  if (lk.searchable) return <SearchableLookupInput field={field} value={value} onChange={onChange} invalid={invalid} disabled={disabled} />;
  const opts = rows.map((r) => ({ value: String(r[lk.value]), label: lk.label(r) }));
  if (value && !opts.some((o) => o.value === value)) opts.unshift({ value, label: value });
  return (
    <Select
      id={field.name}
      value={value}
      invalid={invalid}
      disabled={disabled}
      placeholder={`Select ${field.label}`}
      options={opts}
      onChange={(v) => onChange(v, rows.find((r) => String(r[lk.value]) === v))}
    />
  );
}

type FileRef = { fileId: string; fileName: string };

/** A stored file with View and Download buttons. */
export function FileLink({ file }: { file?: FileRef | null }) {
  const toast = useToast();
  if (!file?.fileId) return <span className="text-slate-400">No document</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <FileText className="size-4 shrink-0 text-slate-500" />
      <span className="max-w-56 truncate" title={file.fileName}>{file.fileName}</span>
      <IconButton icon={Eye} label="View" onClick={() => openUpload(file.fileId).catch(toast.error)} />
      <IconButton icon={Download} label="Download" tone="brand" onClick={() => downloadUpload(file.fileId, file.fileName).catch(toast.error)} />
    </span>
  );
}

/** Uploads one PDF / JPG / PNG (max 5 MB) and stores a reference to it. */
function FileInput({ field, value, onChange, invalid }: { field: FieldDef; value: FileRef | null; onChange: (v: FileRef | null) => void; invalid?: boolean }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <div className={cx('flex flex-wrap items-center gap-2 rounded-md border px-3 py-2', invalid ? 'border-red-500' : 'border-slate-300')}>
      {value?.fileId ? <FileLink file={value} /> : <span className="text-sm text-slate-500">No file chosen</span>}
      <label className="btn btn-outline btn-sm ml-auto cursor-pointer">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
        {value?.fileId ? 'Replace' : 'Upload'}
        <input
          id={field.name}
          type="file"
          accept={field.readable ? '.pdf,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png' : field.imagesOnly ? '.jpg,.jpeg,.png' : '.pdf,.jpg,.jpeg,.png'}
          className="sr-only"
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const allowed = field.imagesOnly ? ['image/jpeg', 'image/png'] : ['application/pdf', 'image/jpeg', 'image/png'];
            if (!field.readable && !allowed.includes(f.type)) return toast.error(field.imagesOnly ? 'Only JPG or PNG images are accepted.' : 'Only PDF, JPG or PNG files are accepted.');
            if (f.size > (field.readable ? 20 : 5) * 1024 * 1024) return toast.error(`File exceeds the ${field.readable ? 20 : 5} MB limit.`);
            setBusy(true);
            try {
              const fd = new FormData();
              fd.append('file', f);
              if (field.readable) fd.append('purpose', 'form');
              const r = await api<{ id: string; name: string }>('/uploads', { method: 'POST', body: fd });
              onChange({ fileId: r.id, fileName: r.name });
            } catch (err) {
              toast.error(err);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {value?.fileId && (
        <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => onChange(null)}>Remove</button>
      )}
    </div>
  );
}

export type DocRow = { description: string; mandatory?: string; fileId?: string; fileName?: string };

/** One para of an audit observation / RTI query / grievance, with its reply. */
export type ParaReply = { observation: string; reply: string; remarks?: string };

/** Para-wise observations / queries, each with a reply box. `replyOnly` locks the observations (reply window). */
/** Writes a draft reply to a para from the system's policy, allotment procedure and records. */
function DraftReplyButton({ observation, hasReply, onDraft }: { observation: string; hasReply: boolean; onDraft: (text: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (hasReply && !window.confirm('Replace the reply already written for this para with a draft?')) return;
    setBusy(true);
    try {
      const d = await api<{ reply: string; basis: string[] }>('/audits/draft-reply', { method: 'POST', body: { observation } });
      onDraft(d.reply);
      toast.success(`Draft written from: ${d.basis.join('; ')}. Check and edit before printing.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      disabled={!observation?.trim() || busy}
      onClick={run}
      title={observation?.trim() ? 'Draft a reply from the uploaded policy, allotment procedure and records' : 'Type the observation first'}
      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[14px] font-bold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-slate-400"
    >
      <Sparkles className="size-3.5" /> {busy ? 'Drafting…' : 'Draft reply'}
    </button>
  );
}

export function ParaRepliesInput({ value, onChange, replyOnly }: { value: ParaReply[]; onChange: (v: ParaReply[]) => void; replyOnly?: boolean }) {
  const rows = value.length || replyOnly ? value : [{ observation: '', reply: '' }];
  const set = (i: number, patch: Partial<ParaReply>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {!rows.length && <p className="rounded-lg border border-dashed border-slate-300 px-3 py-3 text-sm text-slate-500">No paras / points recorded. Edit the case to add the observations.</p>}
      {rows.map((r, i) => (
        <div key={i} className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="rounded bg-brand-700 px-2 py-0.5 text-xs font-bold text-white">Para {i + 1}</span>
            {!replyOnly && (
              <button type="button" aria-label={`Remove para ${i + 1}`} className="rounded p-1 text-red-600 hover:bg-red-50" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                <X className="size-4" />
              </button>
            )}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <label className="block">
              <span className="mb-0.5 block text-xs font-semibold text-slate-600">Observation / Query / Grievance</span>
              {replyOnly ? (
                <span className="block min-h-16 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm whitespace-pre-line">{r.observation || '—'}</span>
              ) : (
                <textarea className="input text-sm" rows={3} value={r.observation} placeholder="Para / point as received" onChange={(e) => set(i, { observation: e.target.value })} />
              )}
            </label>
            <label className="block">
              <span className="mb-0.5 flex items-center justify-between text-xs font-semibold text-slate-600">Reply <DraftReplyButton observation={r.observation} hasReply={!!r.reply?.trim()} onDraft={(t) => set(i, { reply: t })} /></span>
              <textarea className={cx('input text-sm', !r.reply && 'border-amber-300')} rows={3} value={r.reply} placeholder="Reply to this para" onChange={(e) => set(i, { reply: e.target.value })} />
            </label>
          </div>
          <label className="mt-2 block">
            <span className="mb-0.5 block text-xs font-semibold text-slate-600">Remarks</span>
            <input className="input h-9 text-sm" value={r.remarks ?? ''} placeholder="e.g. Settled / Under process / Documents enclosed" onChange={(e) => set(i, { remarks: e.target.value })} />
          </label>
        </div>
      ))}
      {!replyOnly && (
        <button type="button" className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" onClick={() => onChange([...rows, { observation: '', reply: '' }])}>
          <Plus className="size-4" /> Add Para
        </button>
      )}
    </div>
  );
}

/** Any number of supporting documents, each a description plus an uploaded PDF / JPG / PNG. */
export function DocumentsInput({ field, value, onChange }: { field: FieldDef; value: DocRow[]; onChange: (v: DocRow[]) => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const toast = useToast();
  const set = (i: number, patch: Partial<DocRow>) => onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const upload = async (i: number, f: File) => {
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(f.type)) return toast.error('Only PDF, JPG or PNG files are accepted.');
    if (f.size > 5 * 1024 * 1024) return toast.error('File exceeds the 5 MB limit.');
    setBusy(i);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const r = await api<{ id: string; name: string }>('/uploads', { method: 'POST', body: fd });
      set(i, { fileId: r.id, fileName: r.name, description: value[i].description || r.name.replace(/\.[^.]+$/, '') });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="rounded-lg border border-slate-200">
      {value.length === 0 && <p className="px-3 py-3 text-sm text-slate-500">No documents attached.</p>}
      {value.map((d, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2 last:border-b-0">
          <span className="w-6 text-right text-sm font-semibold text-slate-500">{i + 1}.</span>
          <input
            id={i === 0 ? field.name : undefined}
            className="input h-9 min-w-48 flex-1"
            placeholder="Description, e.g. Medical certificate / Posting order"
            value={d.description}
            onChange={(e) => set(i, { description: e.target.value })}
          />
          {d.fileId ? (
            <FileLink file={{ fileId: d.fileId, fileName: d.fileName ?? 'document' }} />
          ) : (
            <label className="btn btn-outline btn-sm cursor-pointer">
              {busy === i ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              Choose File
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="sr-only"
                disabled={busy !== null}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) upload(i, f);
                }}
              />
            </label>
          )}
          <button type="button" aria-label="Remove document" title="Remove" className="rounded p-1.5 text-red-600 hover:bg-red-50" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X className="size-4" />
          </button>
        </div>
      ))}
      <div className="px-3 py-2">
        <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" onClick={() => onChange([...value, { description: '', mandatory: 'No' }])}>
          <Plus className="size-4" /> {field.addLabel ?? 'Add Document'}
        </button>
        <span className="ml-3 text-xs text-slate-500">PDF / JPG / PNG, max 5 MB each</span>
      </div>
    </div>
  );
}

/** An editable list of short text values (e.g. member names). */
function ListInput({ field, value, onChange, invalid }: { field: FieldDef; value: string[]; onChange: (v: string[]) => void; invalid?: boolean }) {
  const items = value.length ? value : [''];
  const set = (i: number, v: string) => onChange(items.map((x, j) => (j === i ? v : x)));
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-6 text-right text-sm font-semibold text-slate-500">{i + 1}.</span>
          <input
            id={i === 0 ? field.name : undefined}
            className={cx('input', invalid && !item && 'invalid')}
            placeholder={field.placeholder}
            value={item}
            onChange={(e) => set(i, e.target.value)}
          />
          <button type="button" aria-label="Remove" title="Remove" className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30" disabled={items.length === 1 && !item} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <X className="size-4" />
          </button>
        </div>
      ))}
      <button type="button" className="ml-8 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" onClick={() => onChange([...items, ''])}>
        <Plus className="size-4" /> {field.addLabel ?? 'Add'}
      </button>
    </div>
  );
}

/** Searchable multi-select that stores a snapshot of each chosen record. */
function PickerInput({ field, value, onChange, invalid }: { field: FieldDef; value: Values[]; onChange: (v: Values[]) => void; invalid?: boolean }) {
  const lk = field.lookup!;
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api<Page>(`/c/${lk.collection}`, { query: { ...lk.query, pageSize: 'all' } }).then((r) => setRows(r.rows)).catch(() => setRows([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lk.collection, JSON.stringify(lk.query)]);
  const chosen = new Set(value.map((v) => String(v[lk.value])));
  const needle = q.trim().toLowerCase();
  const allMatches = rows.filter((r) => !chosen.has(String(r[lk.value])) && (!needle || lk.label(r).toLowerCase().includes(needle)));
  const matches = allMatches.slice(0, 40);
  const snap = lk.snapshot ?? ((r: Row) => r);
  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {value.map((v) => (
            <li key={String(v[lk.value])} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-60 flex-1">{lk.label(v as Row)}</span>
              {lk.itemNote && (
                <input
                  className="input h-8 min-w-48 flex-1 text-sm"
                  aria-label={lk.itemNote.placeholder}
                  placeholder={lk.itemNote.placeholder}
                  value={String(v[lk.itemNote.key] ?? '')}
                  onChange={(e) => onChange(value.map((x) => (x[lk.value] === v[lk.value] ? { ...x, [lk.itemNote!.key]: e.target.value } : x)))}
                />
              )}
              <button type="button" aria-label="Remove" className="rounded p-1 text-red-600 hover:bg-red-50" onClick={() => onChange(value.filter((x) => x[lk.value] !== v[lk.value]))}>
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {lk.selectAll && (allMatches.length > 0 || value.length > 0) && (
        <div className="mb-1.5 flex flex-wrap gap-3 text-sm">
          {allMatches.length > 0 && (
            <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => (onChange([...value, ...allMatches.map(snap)]), setQ(''))}>
              + Add all{needle ? ' matching' : ''} ({allMatches.length})
            </button>
          )}
          {value.length > 0 && (
            <button type="button" className="font-semibold text-red-700 hover:underline" onClick={() => onChange([])}>
              Remove all ({value.length})
            </button>
          )}
        </div>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input
          id={field.name}
          className={cx('input pl-9', invalid && 'invalid')}
          placeholder={field.placeholder ?? 'Type to search…'}
          value={q}
          onChange={(e) => (setQ(e.target.value), setOpen(true))}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
        {open && (
          <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
            {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matches.</li>}
            {matches.map((r) => (
              <li key={r.id}>
                <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onMouseDown={(e) => e.preventDefault()} onClick={() => (onChange([...value, snap(r)]), setQ(''))}>
                  {lk.label(r)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

export function FieldInput({ field, value, onChange, invalid, disabled, values }: { field: FieldDef; value: unknown; onChange: (v: unknown, fill?: Values) => void; invalid?: boolean; disabled?: boolean; values?: Values }) {
  const options = useOptions(field.options);
  const v = value === undefined || value === null ? '' : String(value);
  const common = { id: field.name, disabled, className: cx('input', invalid && 'invalid'), placeholder: field.placeholder };
  switch (field.type) {
    case 'select':
      // Keep a saved value visible even if it has since been removed from the list.
      return (
        <Select
          id={field.name}
          value={v}
          disabled={disabled}
          invalid={invalid}
          onChange={onChange}
          options={v && !options.some((o) => (typeof o === 'string' ? o : o.value) === v) ? [v, ...options] : options}
          placeholder={`Select ${field.label}`}
        />
      );
    case 'documents':
      return <DocumentsInput field={field} value={Array.isArray(value) ? (value as DocRow[]) : []} onChange={onChange} />;
    case 'file':
      return <FileInput field={field} value={(value as FileRef) ?? null} invalid={invalid} onChange={onChange} />;
    case 'list':
      return <ListInput field={field} value={Array.isArray(value) ? (value as string[]) : []} invalid={invalid} onChange={onChange} />;
    case 'paraReplies':
      return <ParaRepliesInput value={Array.isArray(value) ? (value as ParaReply[]) : []} onChange={(v) => onChange(v)} />;
    case 'officePicker':
      return <OfficePicker id={field.name} listKey={officeListFor(values?.source)} value={v} invalid={invalid} disabled={disabled} onChange={(x) => onChange(x)} />;
    case 'policyBasis':
      return <PolicyBasisInput value={(value as PolicyBasis) ?? null} invalid={invalid} grounds={String((values?.reason === 'Other' ? values?.reasonOther : values?.reason) ?? '')} onChange={(v, fill) => onChange(v, fill)} />;
    case 'picker':
      return <PickerInput field={field} value={Array.isArray(value) ? (value as Values[]) : []} invalid={invalid} onChange={onChange} />;
    case 'lookup':
      return <LookupInput field={field} value={v} invalid={invalid} disabled={disabled} onChange={(val, rec) => onChange(val, rec && field.lookup!.fill?.(rec))} />;
    case 'textarea':
      if (field.maxWords) {
        const words = countWords(v);
        return (
          <div>
            <textarea {...common} rows={field.rows ?? 8} className={cx('input resize-y', (invalid || words > field.maxWords) && 'invalid')} value={v} onChange={(e) => onChange(e.target.value)} />
            <div className={cx('mt-1 text-right text-xs', words > field.maxWords ? 'font-semibold text-red-700' : 'text-slate-500')}>
              {words.toLocaleString('en-IN')} / {field.maxWords.toLocaleString('en-IN')} words
            </div>
          </div>
        );
      }
      return <textarea {...common} rows={field.rows ?? 3} value={v} onChange={(e) => onChange(e.target.value)} />;
    case 'date':
      return <DateInput id={field.name} value={v} disabled={disabled} invalid={invalid} onChange={(iso) => onChange(iso)} />;
    case 'number':
      return <input {...common} type="number" inputMode="decimal" value={v} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
    default:
      return (
        <input
          {...common}
          type={field.type ?? 'text'}
          value={v}
          onChange={(e) => onChange(field.uppercase ? e.target.value.toUpperCase() : e.target.value)}
        />
      );
  }
}

// A new record keeps what was typed until it is saved or Cancel is clicked. Closing the form (X, Escape, or a click
// outside it) or moving to another page does not lose it.
export const formDraftKey = (username: string | undefined, key: string) => `awas.formDraft.${username ?? 'anon'}.${key}`;
export function readFormDraft(key: string): Values | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null');
    return d && typeof d === 'object' && !Array.isArray(d) ? (d as Values) : null;
  } catch {
    return null;
  }
}
function writeFormDraft(key: string, v: Values) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch { /* storage full or blocked: the form still works, just without a draft */ }
}
export function clearFormDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch { /* ignore */ }
}

export function FormModal({
  title, fields, initial, isEdit, onClose, onSubmit, intro, draftKey, preview,
}: {
  title: string;
  fields: FieldDef[];
  initial: Values;
  isEdit: boolean;
  onClose: () => void;
  onSubmit: (v: Values) => Promise<void>;
  intro?: ReactNode;
  /** Set for new records only: the unsaved entries are kept under this name. */
  draftKey?: string;
  /** Extra footer button that opens a view of the entries as they stand (nothing is saved). */
  preview?: { label: string; render: (values: Values, close: () => void) => ReactNode };
}) {
  const [previewing, setPreviewing] = useState(false);
  const { user } = useAuth();
  const storeKey = draftKey && !isEdit ? formDraftKey(user?.username, draftKey) : null;
  const [restored] = useState(() => !!storeKey && !!readFormDraft(storeKey));
  const [values, setValues] = useState<Values>(() => ({ ...initial, ...(storeKey ? readFormDraft(storeKey) ?? {} : {}) }));
  const typed = useRef(false);
  // Written only after the user types, so an untouched form does not count as a draft.
  useEffect(() => {
    if (storeKey && typed.current) writeFormDraft(storeKey, values);
  }, [values, storeKey]);
  // Cancel, the X and a click outside keep the unsaved entries; only Save or Discard removes them.
  const cancel = () => onClose();
  const discard = () => {
    if (storeKey) clearFormDraft(storeKey);
    onClose();
  };
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsConfig = fields.some((f) => f.unlockedByConfig);
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    if (needsConfig) api<Record<string, unknown>>('/config').then(setConfig).catch(() => setConfig({}));
  }, [needsConfig]);
  const isLocked = (f: FieldDef) => isEdit && (!!f.lockedOnEdit || (!!f.unlockedByConfig && config?.[f.unlockedByConfig] !== 'yes'));
  const visible = fields.filter((f) => (isEdit ? !f.addOnly : !f.editOnly) && (!f.showWhen || f.showWhen(values)));
  const isRequired = (f: FieldDef) => !!f.required || !!f.requiredWhen?.(values);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const empty = (v: unknown) =>
      v === undefined || v === null || v === '' || (Array.isArray(v) && v.every((x) => x === '' || x === undefined)) || (typeof v === 'object' && !Array.isArray(v) && !(v as FileRef).fileId);
    const missing = visible.filter((f) => isRequired(f) && empty(values[f.name]));
    setErrors(Object.fromEntries(missing.map((f) => [f.name, true])));
    if (missing.length) return setError(`Please fill in: ${missing.map((f) => f.label).join(', ')}`);
    const tooLong = visible.find((f) => f.maxWords && countWords(String(values[f.name] ?? '')) > f.maxWords);
    if (tooLong) {
      setErrors({ [tooLong.name]: true });
      return setError(`${tooLong.label} can be at most ${tooLong.maxWords!.toLocaleString('en-IN')} words.`);
    }
    setBusy(true);
    setError('');
    try {
      const cleaned = { ...values };
      for (const f of visible) if (f.type === 'list' && Array.isArray(cleaned[f.name])) cleaned[f.name] = (cleaned[f.name] as string[]).map((s) => s.trim()).filter(Boolean);
      for (const f of visible) {
        if (f.type !== 'documents' || !Array.isArray(cleaned[f.name])) continue;
        const docs = (cleaned[f.name] as DocRow[]).filter((d) => d.fileId || d.description.trim());
        const noFile = docs.find((d) => !d.fileId);
        if (noFile) throw new Error(`Upload a file for “${noFile.description.trim()}” or remove that row.`);
        cleaned[f.name] = docs.map((d) => ({ ...d, description: d.description.trim() || d.fileName || 'Document' }));
      }
      await onSubmit(cleaned);
      if (storeKey) clearFormDraft(storeKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <Modal
      title={title}
      onClose={onClose}
      wide={visible.length > 8}
      footer={
        <>
          {preview && <Button type="button" icon={Printer} onClick={() => setPreviewing(true)}>{preview.label}</Button>}
          <Button type="button" onClick={cancel}>Cancel</Button>
          {storeKey && <Button type="button" variant="danger" onClick={discard}>Discard entries</Button>}
          <Button type="submit" form="crud-form" variant="primary" icon={Save} loading={busy}>
            {isEdit ? 'Save Changes' : 'Save'}
          </Button>
        </>
      }
    >
      {intro}
      {restored && (
        <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Your unsaved entries have been restored. They stay on this computer until you click <b>Save</b>. Use <b>Discard entries</b> to remove them.
        </p>
      )}
      <form id="crud-form" onSubmit={submit} noValidate className={cx('grid gap-x-4 gap-y-3', visible.length > 8 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {visible.map((f) => (
          <div key={f.name} className={cx(f.span === 2 && 'sm:col-span-full')}>
            <Label htmlFor={f.name} required={isRequired(f)}>{f.label}</Label>
            <FieldInput
              field={f}
              values={values}
              value={values[f.name]}
              invalid={errors[f.name]}
              disabled={isLocked(f)}
              onChange={(v, fill) => {
                typed.current = true;
                setValues((cur) => ({ ...cur, ...(fill ?? {}), [f.name]: v }));
                setErrors((cur) => ({ ...cur, [f.name]: false }));
              }}
            />
            {f.hint && <p className="mt-1 text-xs text-slate-500">{f.hint}</p>}
          </div>
        ))}
      </form>
      {error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </Modal>
      {previewing && preview?.render(values, () => setPreviewing(false))}
    </>
  );
}

export type ViewItem = { label: string; value: ReactNode; wide?: boolean };

export function viewItemsFor(fields: FieldDef[], row: Row): ViewItem[] {
  return fields.map((f) => {
    const raw = row[f.name];
    let value: ReactNode = raw === undefined || raw === null || raw === '' ? '—' : String(raw);
    if (f.type === 'date') value = fmtDate(raw);
    if (f.name === 'status') value = <Badge status={raw} />;
    if (f.type === 'textarea' && raw) value = <span className="whitespace-pre-line">{raw}</span>;
    if (f.type === 'list') value = Array.isArray(raw) && raw.length ? <ol className="list-decimal pl-5">{raw.map((x: string, i: number) => <li key={i}>{x}</li>)}</ol> : '—';
    if (f.type === 'file') value = <FileLink file={raw} />;
    if (f.type === 'documents')
      value =
        Array.isArray(raw) && raw.length ? (
          <ul className="space-y-1">
            {raw.map((d: DocRow, i: number) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{i + 1}. {d.description}</span>
                {d.fileId && <FileLink file={{ fileId: d.fileId, fileName: d.fileName ?? 'document' }} />}
              </li>
            ))}
          </ul>
        ) : (
          '—'
        );
    if (f.type === 'picker')
      value = Array.isArray(raw) && raw.length ? <ul className="list-disc space-y-0.5 pl-5">{raw.map((x: Row, i: number) => <li key={i}>{f.lookup!.label(x)}{f.lookup!.itemNote && x[f.lookup!.itemNote.key] ? <span className="text-slate-600"> — {x[f.lookup!.itemNote.key]}</span> : null}{x.status && x.status !== 'Allotted' ? <span className="ml-1 font-semibold text-red-700">({x.status})</span> : null}</li>)}</ul> : '—';
    if (f.type === 'paraReplies')
      value =
        Array.isArray(raw) && raw.length ? (
          <table className="w-full border-collapse text-sm">
            <thead><tr className="bg-brand-50 text-left"><th className="w-14 border border-slate-200 px-2 py-1">Para</th><th className="border border-slate-200 px-2 py-1">Observation / Query</th><th className="border border-slate-200 px-2 py-1">Reply</th><th className="border border-slate-200 px-2 py-1">Remarks</th></tr></thead>
            <tbody>
              {raw.map((p: ParaReply, i: number) => (
                <tr key={i} className="align-top">
                  <td className="border border-slate-200 px-2 py-1 text-center font-semibold">{i + 1}</td>
                  <td className="border border-slate-200 px-2 py-1 whitespace-pre-line">{p.observation || '—'}</td>
                  <td className={cx('border border-slate-200 px-2 py-1 whitespace-pre-line', !p.reply && 'text-amber-700')}>{p.reply || 'Reply pending'}</td>
                  <td className="border border-slate-200 px-2 py-1">{p.remarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          '—'
        );
    if (f.type === 'policyBasis') {
      const b = raw as PolicyBasis | null | undefined;
      value = b?.policyTitle ? <span><b>{b.policyTitle}</b>{b.short ? <> — Under {b.short}</> : ''}</span> : '—';
    }
    return { label: f.label, value, wide: f.type === 'list' || f.type === 'picker' || f.type === 'documents' || f.type === 'policyBasis' || f.type === 'paraReplies' || f.span === 2 };
  });
}

export function ViewModal({ title, items, onClose, footer }: { title: string; items: ViewItem[]; onClose: () => void; footer?: ReactNode }) {
  return (
    <Modal title={title} onClose={onClose} wide={items.length > 12} footer={footer ?? <Button onClick={onClose}>Close</Button>}>
      <dl className={cx('grid gap-x-6 gap-y-3', items.length > 12 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {items.map((it) => (
          <div key={it.label} className={cx('border-b border-slate-100 pb-2', it.wide && 'sm:col-span-full')}>
            <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{it.label}</dt>
            <dd className="mt-0.5 text-[19px] text-slate-900">{it.value}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
