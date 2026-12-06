import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ListOrdered, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { api, type Row } from '../lib/api';
import { useAuth, useMasters, useToast } from '../lib/context';
import { cleanRule, ruleKey, ruleLabel, ruleProblem, type PriorityRule } from '../lib/priority';
import { Button, Select, cx } from './ui';

export type { PriorityRule };
export { ruleLabel };

const TYPE_OPTIONS = [
  { value: 'Change of Accn', label: 'Change of Accn' },
  { value: 'Fresh', label: 'Fresh' },
];

const EVENT = 'awas-priority-rules';

/**
 * Priority rules are saved on the server, so the Seniority List, Quarter Allotment
 * and every computer use the same order. `version` changes whenever they are saved.
 */
export function usePriorityRules() {
  const [rules, setRules] = useState<PriorityRule[] | null>(null);
  const [version, setVersion] = useState(0);
  const load = useCallback(() => {
    api<{ priorityRules?: PriorityRule[] }>('/config')
      .then((c) => setRules(Array.isArray(c.priorityRules) ? c.priorityRules.map(cleanRule) : []))
      .catch(() => setRules([]));
  }, []);
  useEffect(() => {
    load();
    const h = () => (load(), setVersion((v) => v + 1));
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, [load]);
  const save = async (next: PriorityRule[]) => {
    await api('/priority-rules', { method: 'PUT', body: { rules: next } });
    window.dispatchEvent(new Event(EVENT));
  };
  return { rules, version, save };
}

/** One-line description of the order in force, for page notes and printouts. */
export const priorityText = (rules: PriorityRule[] | null) =>
  rules?.length ? `${rules.map((r, i) => `P${i + 1} ${ruleLabel(r)}`).join(' → ')} → P${rules.length + 1} Others` : 'Seniority only (date of enrolment)';

/** Small label over a field when a priority row wraps (narrow screens); the column header replaces it on wide ones. */
function F({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block min-w-0', className)}><span className="mb-0.5 block text-[14px] font-semibold text-slate-600 xl:hidden">{label}</span>{children}</label>
  );
}

export function PriorityControls({ rules, onSave, className }: { rules: PriorityRule[] | null; onSave: (r: PriorityRule[]) => Promise<void>; className?: string }) {
  // Only the Administrator sets the allotment priority; everyone else sees it read-only.
  const { isAdmin: canEdit } = useAuth();
  const { masters } = useMasters();
  const toast = useToast();
  const [draft, setDraft] = useState<PriorityRule[]>([]);
  const [offices, setOffices] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // Collapsed by default so the list pages keep their space; the arrow opens the priority table.
  const [open, setOpen] = useState(false);
  useEffect(() => setDraft(rules ?? []), [rules]);
  useEffect(() => {
    // Offices as entered on applications (Applicant Register / New Application), so the match is exact.
    api<string[]>('/offices').then(setOffices).catch(() => setOffices([]));
  }, []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(rules ?? []);
  const setRow = (i: number, patch: Partial<PriorityRule>) => setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const moveTo = (from: number, to: number) =>
    setDraft((d) => {
      const n = [...d];
      const [r] = n.splice(from, 1);
      n.splice(to, 0, r);
      return n;
    });
  const dupes = new Set(draft.map((r, i) => (draft.findIndex((x) => ruleKey(x) === ruleKey(r)) < i ? i : -1)).filter((i) => i >= 0));
  const problems = draft.map((r) => ruleProblem(r));
  const bad = problems.some(Boolean);

  const save = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      toast.success(draft.length ? 'Priority order saved. Seniority List and Quarter Allotment now use it.' : 'Priority cleared: seniority only.');
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  const officeOpts = [...new Set([...offices, ...draft.map((r) => r.office).filter(Boolean)])].sort();
  const groundOpts = [...new Set([...(masters.applicationGrounds ?? ['Regular', 'Medical', 'Special Sanction']), ...draft.map((r) => r.ground ?? '').filter(Boolean)])];
  const COLS = 'xl:grid-cols-[120px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_150px_150px_36px]';

  return (
    <div className={cx('rounded-xl border border-violet-200 bg-gradient-to-r from-violet-50 via-white to-amber-50 px-4 py-3', className)}>
      <div className={cx('flex flex-wrap items-center justify-between gap-2', open && 'mb-2')}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-left font-bold text-violet-800 hover:bg-violet-100/60"
        >
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          <ListOrdered className="size-4" /> Priority Order for Allotment
          <span className="text-xs font-medium text-slate-500">
            {open ? '(same on Seniority List and Quarter Allotment)' : rules ? `(${rules.length} set · click to view)` : '(click to view)'}
          </span>
        </button>
        {open && canEdit && (
          <div className="flex gap-2">
            <Button size="sm" icon={Plus} onClick={() => setDraft((d) => [...d, cleanRule({})])} disabled={draft.length >= 20}>Add Priority</Button>
            {dirty && <Button size="sm" icon={Undo2} onClick={() => setDraft(rules ?? [])}>Undo</Button>}
            <Button size="sm" variant="primary" icon={Save} loading={saving} disabled={!dirty || dupes.size > 0 || bad} onClick={save}>Save Priority</Button>
          </div>
        )}
      </div>

      {open && (<>
      {rules === null ? (
        <div className="h-9 animate-pulse rounded bg-slate-100" />
      ) : !draft.length ? (
        <p className="text-sm text-slate-600">
          No priority set: applicants are ranked by <b>seniority only</b> (date of enrolment in service).
          {canEdit && <> Click <b>Add Priority</b> to put e.g. your own office's Change of Accn first.</>}
        </p>
      ) : (
        <div className="space-y-2">
          <div className={cx('hidden gap-2 px-1 text-xs font-semibold text-slate-600 xl:grid', COLS)}>
            <span>Priority</span><span>Office</span><span>Type of Application</span><span>Ground of Application</span><span>Date of Enrolment – From</span><span>Date of Enrolment – To</span><span />
          </div>
          {draft.map((r, i) => (
            <div key={i} className={cx('grid items-end gap-2 rounded-lg border border-violet-100 bg-white/60 p-2 sm:grid-cols-3 xl:items-center xl:border-0 xl:bg-transparent xl:p-0', COLS, (dupes.has(i) || problems[i]) && 'ring-2 ring-red-300')}>
              <F label="Priority"><Select
                id={`prio-${i}`}
                value={String(i)}
                disabled={!canEdit}
                onChange={(v) => moveTo(i, Number(v))}
                options={draft.map((_, j) => ({ value: String(j), label: `Priority ${j + 1}` }))}
              /></F>
              <F label="Office"><Select id={`prio-office-${i}`} value={r.office} disabled={!canEdit} onChange={(v) => setRow(i, { office: v })} options={officeOpts} placeholder="Any office" /></F>
              <F label="Type of Application"><Select id={`prio-type-${i}`} value={r.type} disabled={!canEdit} onChange={(v) => setRow(i, { type: v })} options={TYPE_OPTIONS} placeholder="Any type (Change & Fresh)" /></F>
              <F label="Ground of Application"><Select id={`prio-ground-${i}`} value={r.ground ?? ''} disabled={!canEdit} onChange={(v) => setRow(i, { ground: v })} options={groundOpts} placeholder="Any ground" /></F>
              <F label="Date of Enrolment – From"><input id={`prio-from-${i}`} type="date" aria-label={`Priority ${i + 1}: date of enrolment from`} title="Enrolled on or after (leave blank for any)" className="input" disabled={!canEdit} value={r.enrolFrom ?? ''} onChange={(e) => setRow(i, { enrolFrom: e.target.value })} /></F>
              <F label="Date of Enrolment – To"><input id={`prio-to-${i}`} type="date" aria-label={`Priority ${i + 1}: date of enrolment to`} title="Enrolled on or before (leave blank for any)" className="input" disabled={!canEdit} value={r.enrolTo ?? ''} onChange={(e) => setRow(i, { enrolTo: e.target.value })} /></F>
              {canEdit ? (
                <button type="button" className="grid size-9 place-items-center justify-self-end sm:col-span-3 xl:col-span-1 rounded-lg text-red-600 hover:bg-red-50" aria-label={`Remove priority ${i + 1}`} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" />
                </button>
              ) : <span />}
            </div>
          ))}
          <div className="grid items-center gap-2 sm:grid-cols-[140px_1fr]">
            <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-600">Priority {draft.length + 1}</span>
            <span className="text-sm text-slate-600">All other applicants</span>
          </div>
          {dupes.size > 0 && <p className="text-sm font-semibold text-red-600">A highlighted priority repeats an earlier one. Change or remove it.</p>}
          {problems.map((m, i) => m && <p key={i} className="text-sm font-semibold text-red-600">Priority {i + 1}: {m}</p>)}
        </div>
      )}
      <p className="mt-2 text-xs text-slate-600">
        {!canEdit && <b>Set by the Administrator (Settings → Allotment Priority). </b>}
        Each applicant goes into the first priority they match on <b>office</b>, <b>type of application</b>, <b>ground</b> and <b>date of enrolment</b> (blank = any). Within each priority, seniority is by <b>date of enrolment in service</b> (earliest first), then date of application.
        {dirty && <b className="text-amber-700"> Unsaved changes — click Save Priority to apply.</b>}
      </p>
      </>)}
    </div>
  );
}

export function PriorityChip({ row }: { row: Row }) {
  if (!row.priorityLabel) return null;
  const tones = ['bg-emerald-100 text-emerald-800', 'bg-sky-100 text-sky-800', 'bg-amber-100 text-amber-800', 'bg-violet-100 text-violet-800', 'bg-pink-100 text-pink-800'];
  const tone = String(row.priorityLabel).endsWith('Others') ? 'bg-slate-200 text-slate-700' : tones[(Number(row.priorityGroup) - 1) % tones.length];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${tone}`}>{row.priorityLabel}</span>;
}

/** The shared priority panel for a list page: saving it (here or on another page) reloads that page's list. */
export function PriorityPanel({ onChanged, className }: { onChanged: () => void; className?: string }) {
  const prio = usePriorityRules();
  useEffect(() => {
    if (prio.version) onChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prio.version]);
  return <PriorityControls rules={prio.rules} onSave={prio.save} className={className} />;
}
