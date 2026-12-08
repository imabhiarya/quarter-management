import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { KeyRound, UserCheck, Save, Paperclip, Inbox, CheckCircle2, Printer, Undo2 } from 'lucide-react';
import { api, type Page, type Row } from '../lib/api';
import { PayInfo, payDetail, payText } from './PayInfo';
import { printTable } from '../lib/exporters';
import { useAuth, useMasters, useToast } from '../lib/context';
import { fmtDate, isoDate } from '../lib/format';
import { DateInput, Badge, Button, Card, Label, Modal, Select, cx } from './ui';
import { DocumentsModal, SendBackModal } from './Workflow';
import { SEND_BACK_TO } from '../lib/stages';
import { ApplicationLink } from './ApplicationViewer';
import { PriorityChip, PriorityControls, priorityText, ruleLabel, usePriorityRules } from './PriorityControls';

const ACCEPTED = ['Eligible', 'Recommended'];
/** A suggested quarter from the auto-allotment (server: suggestAllotments). */
type Suggestion = { applicationNo: string; quarterNo: string; note: string };
const byQuarterNo = (x: Row, y: Row) => String(x.quarterNo).localeCompare(String(y.quarterNo), 'en-GB', { numeric: true });
const entitledType = (a: Row) => a.entitlement || a.categoryRequested || '';
const rankName = (r: Row) => `${r.rank && r.rank !== 'Civilian' ? `${r.rank} ` : ''}${r.name}`;

/** Allot one accepted applicant a vacant quarter of the type they are entitled to. */
function AllotModal({ app, vacant, initialQuarter, onClose, onDone }: { app: Row; vacant: Row[]; initialQuarter?: string; onClose: () => void; onDone: () => void }) {
  const type = entitledType(app);
  // Quarters at the applicant's chosen location come first, then their pool, then their station.
  const options = useMemo(
    () =>
      vacant
        .filter((q) => q.category === type)
        .map((q) => ({
          q,
          score: (app.locationRequested && q.location === app.locationRequested ? 4 : 0) + (q.accnPool && q.accnPool === app.accnPool ? 2 : 0) + (app.station && q.station === app.station ? 1 : 0),
        }))
        .sort((a, b) => b.score - a.score || a.q.quarterNo.localeCompare(b.q.quarterNo, 'en-GB', { numeric: true })),
    [vacant, type, app],
  );
  const { masters } = useMasters();
  const prio = usePriorityRules();
  const myGroup = Number(app.priorityGroup) || 0;
  // Only quarters at the location applied for, unless another location (or all) is chosen above the list.
  const applied = String(app.locationRequested ?? '');
  const [loc, setLoc] = useState(applied);
  const shown = options.filter(({ q }) => !loc || (q.location ?? '') === loc);
  const countAt = (l: string) => options.filter(({ q }) => !l || (q.location ?? '') === l).length;
  const locOptions = [
    { value: '', label: `All locations (${countAt('')} vacant)` },
    ...[...new Set([...(masters.locations ?? []), ...options.map(({ q }) => String(q.location ?? '')).filter(Boolean), ...(applied ? [applied] : [])])].map((l) => ({
      value: l,
      label: `${l}${l === applied ? ' (applied for)' : ''} – ${countAt(l)} vacant`,
    })),
  ];
  const [quarterNo, setQuarterNo] = useState(initialQuarter ?? '');
  const [allotmentDate, setAllotmentDate] = useState(isoDate());
  const [fromDate, setFromDate] = useState(isoDate());
  const [toDate, setToDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const submit = async () => {
    if (!quarterNo) return setError('Select a vacant quarter.');
    setBusy(true);
    setError('');
    try {
      const r = await api<Row>('/c/allotments', { method: 'POST', body: { applicationNo: app.applicationNo, quarterNo, allotmentDate, fromDate, toDate, remarks } });
      toast.success(`${r.quarterNo} allotted to ${rankName(app)}. Order ${r.orderNo} generated.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Allot Quarter"
      wide
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Save} loading={busy} disabled={!shown.length} onClick={submit}>Allot Quarter</Button>
        </>
      }
    >
      <div className="mb-4 grid gap-x-6 gap-y-1 rounded-lg bg-slate-50 px-4 py-3 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2 text-base font-semibold text-slate-900">{rankName(app)} <span className="font-normal text-slate-600">({app.serviceNo})</span></div>
        <div>Application: <b>{app.applicationNo}</b></div>
        <div className="sm:col-span-2">Priority: {app.priorityLabel ? <PriorityChip row={app} /> : <b>Seniority only</b>}{app.seniorityNo ? <span className="text-slate-600"> · Seniority {app.seniorityNo} in {type || 'type'}</span> : null}</div>
        <details className="sm:col-span-2 text-sm">
          <summary className="cursor-pointer font-semibold text-brand-700">Priority list for allotment (click to view)</summary>
          <ol className="mt-1 list-decimal pl-5 text-slate-700">
            {(prio.rules ?? []).map((r, i) => (
              <li key={i} className={i + 1 === myGroup ? 'font-bold text-brand-800' : undefined}>P{i + 1} · {ruleLabel(r)}{i + 1 === myGroup ? '  ← this applicant' : ''}</li>
            ))}
            <li className={!(prio.rules ?? []).length || myGroup > (prio.rules ?? []).length ? 'font-bold text-brand-800' : undefined}>P{(prio.rules ?? []).length + 1} · Others{myGroup > (prio.rules ?? []).length ? '  ← this applicant' : ''}</li>
          </ol>
        </details>
        <div>Pay Level: <b>{app.payLevel}</b>{payDetail(app) && <span className="text-slate-600"> · {payDetail(app)}</span>}</div>
        <div>Entitlement: <b className="text-brand-700">{type || '—'}</b></div>
        <div>Requested: <b>{app.categoryRequested}</b></div>
        <div>Pool / Location: <b>{app.accnPool || '—'} / {app.locationRequested || '—'}</b></div>
        <div>Ground: <b>{app.applicationGround || 'Regular'}</b> · {app.applicationType}</div>
      </div>

      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <Label required>Vacant {type} quarters{loc ? ` at ${loc}` : ' (all locations)'}</Label>
        <div className="w-full sm:w-80">
          <Label htmlFor="al-loc">Location <span className="font-normal text-slate-500">(optional – to allot elsewhere)</span></Label>
          <Select id="al-loc" value={loc} onChange={(v) => (setLoc(v), setQuarterNo(''), setError(''))} options={locOptions} />
        </div>
      </div>
      {shown.length === 0 ? (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {options.length === 0 ? (
            <>No {type} quarter is vacant at present. Record a vacation, or mark a repaired quarter vacant, to allot one.</>
          ) : (
            <>
              <b>Not vacant:</b> no {type} quarter is vacant at <b>{loc}</b>{loc === applied ? ' (the location applied for)' : ''}.
              {' '}{options.length} {type} quarter{options.length === 1 ? ' is' : 's are'} vacant elsewhere – choose another location above to allot one there.
            </>
          )}
        </p>
      ) : (
        <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200" role="radiogroup">
          {shown.map(({ q, score }) => (
            <label key={q.id} className={cx('flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-sm last:border-0 hover:bg-brand-50', quarterNo === q.quarterNo && 'bg-brand-100/70')}>
              <input type="radio" name="quarter" className="size-4 accent-brand-700" checked={quarterNo === q.quarterNo} onChange={() => (setQuarterNo(q.quarterNo), setError(''))} />
              <span className="w-24 font-bold">{q.quarterNo}</span>
              <span className="flex-1 text-slate-700">{q.station} / {q.subDivision}{q.location ? ` · ${q.location}` : ''}{q.block ? ` · ${q.block}` : ''} · {q.accnPool || 'no pool'}</span>
              {q.quarterNo === initialQuarter && <span className="flex items-center gap-1 text-xs font-semibold text-brand-700"><CheckCircle2 className="size-3.5" /> Suggested</span>}
              {score >= 4 && <span className="flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="size-3.5" /> Chosen location</span>}
              {score % 4 >= 2 && <span className="flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="size-3.5" /> Requested pool</span>}
            </label>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div><Label htmlFor="al-date" required>Allotment Date</Label><DateInput id="al-date" value={allotmentDate} onChange={(v) => setAllotmentDate(v)} /></div>
        <div><Label htmlFor="al-from" required>From Date</Label><DateInput id="al-from" value={fromDate} onChange={(v) => setFromDate(v)} /></div>
        <div>
          <Label htmlFor="al-to">To Date / Retention Upto</Label>
          <DateInput id="al-to" value={toDate} onChange={(v) => setToDate(v)} />
          <p className="mt-1 text-xs text-slate-500">Blank = standard tenure</p>
        </div>
        <div className="sm:col-span-3"><Label htmlFor="al-rem">Remarks</Label><textarea id="al-rem" rows={2} className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
      </div>
      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </Modal>
  );
}

/** Priority P1, P2, … first; within a priority, earlier date of enrolment, then application date and number. */
const allotSequence = (x: Row, y: Row) => {
  const s = (v: unknown) => String(v ?? '');
  return (Number(x.priorityGroup) || 0) - (Number(y.priorityGroup) || 0) ||
    (s(x.dateOfEnrolment) || '9999').localeCompare(s(y.dateOfEnrolment) || '9999') ||
    s(x.applicationDate).localeCompare(s(y.applicationDate)) ||
    s(x.applicationNo).localeCompare(s(y.applicationNo), 'en-GB', { numeric: true });
};

/** Applicants accepted in scrutiny and waiting for a quarter, in priority sequence (P1, P2, …), then seniority. */
export function AllotPanel({ onAllotted, version }: { onAllotted: () => void; version: number }) {
  const [apps, setApps] = useState<Row[] | null>(null);
  const [vacant, setVacant] = useState<Row[]>([]);
  const [type, setType] = useState('');
  const [prioFilter, setPrioFilter] = useState('');
  const [locFilter, setLocFilter] = useState('');
  const [prioOptions, setPrioOptions] = useState<{ value: string; label: string }[]>([]);
  const [modal, setModal] = useState<React.ReactNode>(null);
  const [refresh, setRefresh] = useState(0);
  const [sug, setSug] = useState<Map<string, Suggestion>>(new Map());
  /** Quarter the officer picked instead of the suggestion, by application no. */
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const chosenOf = (a: Row) => overrides[a.applicationNo] ?? sug.get(a.applicationNo)?.quarterNo ?? '';
  const [params, setParams] = useSearchParams();
  const { masters } = useMasters();
  const { canEdit } = useAuth();
  const toast = useToast();
  const prio = usePriorityRules();
  const showPrio = !!prio.rules?.length;

  useEffect(() => {
    Promise.all([api<Row[]>('/seniority'), api<Page>('/c/quarters', { query: { status: 'Vacant', pageSize: 'all' } }), api<Suggestion[]>('/auto-allot/suggestions')])
      .then(([s, q, g]) => {
        setApps(s.filter((a) => ACCEPTED.includes(a.status)).sort(allotSequence));
        setVacant(q.rows);
        setSug(new Map(g.map((x) => [x.applicationNo, x])));
      })
      .catch(toast.error);
  }, [version, refresh, toast, prio.version]);
  useEffect(() => {
    api<{ value: string; label: string }[]>('/priority-options')
      .then((o) => {
        setPrioOptions(o);
        setPrioFilter((f) => (o.some((x) => x.value === f) ? f : ''));
      })
      .catch(() => setPrioOptions([]));
  }, [prio.version]);

  const vacantByType = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of vacant) m.set(q.category, (m.get(q.category) ?? 0) + 1);
    return m;
  }, [vacant]);

  const close = () => setModal(null);
  const openAllot = (a: Row) =>
    setModal(<AllotModal app={a} vacant={vacant} initialQuarter={chosenOf(a)} onClose={close} onDone={() => (close(), setRefresh((n) => n + 1), onAllotted())} />);

  // Opened from Seniority List / Application Scrutiny with ?allot=<application no.>
  useEffect(() => {
    const no = params.get('allot');
    if (!no || !apps) return;
    setParams({}, { replace: true });
    const a = apps.find((x) => x.applicationNo === no);
    if (!a) return toast.error(`${no} is not an accepted application awaiting allotment.`);
    if (canEdit) openAllot(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apps]);

  const types = masters.categories ?? [];
  const inPrio = (a: Row) => (!prioFilter || String(a.priorityGroup) === prioFilter) && (!locFilter || (a.locationRequested || '') === locFilter);
  /** Vacant quarters of the applicant's type at the location they applied for. */
  const vacantAtLocation = (a: Row) => (a.locationRequested ? vacant.filter((q) => q.category === entitledType(a) && q.location === a.locationRequested).length : 0);
  const list = (apps ?? []).filter((a) => (!type || entitledType(a) === type) && inPrio(a));
  /** Vacant quarters of the applicant's type, the one at the applied location first. */
  const quarterOptions = (a: Row) =>
    vacant
      .filter((q) => q.category === entitledType(a))
      .sort((x, y) => (a.locationRequested && y.location === a.locationRequested ? 1 : 0) - (a.locationRequested && x.location === a.locationRequested ? 1 : 0) || byQuarterNo(x, y))
      .map((q) => ({ value: String(q.quarterNo), label: `${q.quarterNo} · ${q.location || q.station || 'no location'}${sug.get(a.applicationNo)?.quarterNo === q.quarterNo ? ' (suggested)' : ''}` }));
  /** Quarters picked for more than one applicant in the visible list. */
  const dupes = new Set<string>();
  {
    const count = new Map<string, number>();
    for (const a of list) { const v = chosenOf(a); if (v) count.set(v, (count.get(v) ?? 0) + 1); }
    for (const [q, n] of count) if (n > 1) dupes.add(q);
  }
  const chosenNow = list.filter((a) => chosenOf(a));
  /** Allots every visible applicant the quarter shown for them (suggested or changed by the officer). */
  const autoApply = async () => {
    if (!chosenNow.length) return;
    if (dupes.size) return toast.error(`Quarter ${[...dupes][0]} is chosen for more than one applicant. Change one of them first.`);
    if (!window.confirm(`Allot ${chosenNow.length} quarter(s) now? An order number is generated for each.`)) return;
    try {
      const today = isoDate();
      const created = await api<Row[]>('/auto-allot/apply', {
        method: 'POST',
        body: { items: chosenNow.map((a) => ({ applicationNo: a.applicationNo, quarterNo: chosenOf(a), allotmentDate: today, fromDate: today, remarks: 'Allotted from the auto-allotment suggestion' })) },
      });
      toast.success(`${created.length} quarter(s) allotted.`);
      setOverrides({});
      setRefresh((n) => n + 1);
      onAllotted();
    } catch (e) {
      toast.error(e);
    }
  };

  /** Prints the list as shown (current type, location and priority filters), with date of enrolment. */
  const printList = () => {
    const filters = [type || 'All types', locFilter && `Location: ${locFilter}`, prioFilter && prioOptions.find((o) => o.value === prioFilter)?.label].filter(Boolean).join(' · ');
    printTable(
      'Accepted Applicants – Awaiting Allotment',
      `${filters}. Priority order: ${priorityText(prio.rules)}. Within each priority, seniority is by date of enrolment, then date of application.`,
      [
        { label: 'Seniority', value: (a) => String(a.seniorityNo ?? '') },
        { label: 'Application No.', value: (a) => a.applicationNo ?? '' },
        { label: 'Service No.', value: (a) => a.serviceNo ?? '' },
        { label: 'Name', value: (a) => a.name ?? '' },
        { label: 'Rank', value: (a) => a.rank ?? '' },
        { label: 'Trade', value: (a) => a.trade || '—' },
        ...(showPrio ? [{ label: 'Priority', value: (a: Row) => a.priorityLabel ?? '' }] : []),
        { label: 'Application Date', value: (a) => fmtDate(a.applicationDate) },
        { label: 'Office Name', value: (a) => a.officeName ?? '' },
        { label: 'Pay Level / GP / BP', value: payText },
        { label: 'Entitlement', value: (a) => entitledType(a) },
        { label: 'Pool / Location', value: (a) => `${a.accnPool || '—'} / ${a.locationRequested || '—'}` },
        { label: 'Ground', value: (a) => a.applicationGround || 'Regular' },
        { label: 'Date of Enrolment', value: (a) => fmtDate(a.dateOfEnrolment) },
        { label: 'Accepted On', value: (a) => fmtDate(a.scrutinyDate) },
      ],
      list,
    );
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-100 bg-gradient-to-r from-brand-50 to-white px-4 py-3">
        <h2 className="flex items-center gap-2 text-lg font-bold text-brand-700">
          <UserCheck className="size-5" /> Accepted Applicants – Awaiting Allotment
          {apps && <span className="rounded-full bg-brand-700 px-2.5 text-sm text-white">{apps.length}</span>}
        </h2>
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {['', ...types].map((t) => {
            const n = (apps ?? []).filter((a) => (!t || entitledType(a) === t) && inPrio(a)).length;
            return (
              <button
                key={t || 'all'}
                role="tab"
                aria-selected={type === t}
                onClick={() => setType(t)}
                className={cx('rounded-full border px-3 py-1 text-sm font-semibold', type === t ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-brand-50')}
              >
                {t || 'All'} <span className="opacity-75">({n}{t ? ` · ${vacantByType.get(t) ?? 0} vacant` : ''})</span>
              </button>
            );
          })}
        </div>
        <div className="w-full sm:w-56">
          <Select id="allot-loc" value={locFilter} onChange={setLocFilter} options={masters.locations ?? []} placeholder="All Locations (applied for)" />
        </div>
        {prioOptions.length > 0 && (
          <div className="w-full sm:w-72">
            <Select id="allot-prio" value={prioFilter} onChange={setPrioFilter} options={prioOptions} placeholder="All Priorities" />
          </div>
        )}
        {canEdit && (
          <Button variant="primary" className="no-print" onClick={autoApply} disabled={!chosenNow.length || dupes.size > 0} title="Allot the quarter shown against each applicant in this list">
            Auto-allot suggested ({chosenNow.length})
          </Button>
        )}
        <Button icon={Printer} className="no-print" onClick={printList} disabled={!list.length}>Print List</Button>
      </div>
      <PriorityControls rules={prio.rules} onSave={prio.save} className="m-3" />
      <div className="max-h-[42vh] w-full overflow-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-20 text-center">Seniority</th>
              <th>Application No.</th>
              {showPrio && <th>Priority</th>}
              <th>Application Date</th>
              <th>Rank</th>
              <th>Name</th>
              <th>Trade</th>
              <th>Office Name</th>
              <th>Service No.</th>
              <th>Pay Level</th>
              <th>Entitlement</th>
              <th>Pool / Location</th>
              <th>Ground</th>
              <th>Date of Enrolment</th>
              <th>Accepted On</th>
              <th>Status</th>
              <th className="text-center">Vacant of Type</th>
              <th className="no-print min-w-56">Quarter (auto-suggested)</th>
              <th className="no-print text-center">Action</th>
            </tr>
          </thead>
          <tbody>
            {apps === null && (
              <tr><td colSpan={showPrio ? 19 : 18}><div className="h-5 animate-pulse rounded bg-slate-100" /></td></tr>
            )}
            {apps && list.length === 0 && (
              <tr>
                <td colSpan={showPrio ? 19 : 18} className="py-8 text-center text-slate-500">
                  <Inbox className="mx-auto mb-2 size-7 opacity-50" />
                  No accepted applicants waiting{type ? ` for ${type}` : ''}{locFilter ? ` at ${locFilter}` : ''}{prioFilter ? ' in this priority' : ''}. Accept applications in Application Scrutiny first.
                </td>
              </tr>
            )}
            {list.map((a) => {
              const free = vacantByType.get(entitledType(a)) ?? 0;
              return (
                <tr key={a.id}>
                  <td className="text-center text-lg font-bold text-brand-700">{a.seniorityNo}</td>
                  <td className="whitespace-nowrap"><ApplicationLink no={a.applicationNo} /></td>
                  {showPrio && <td><PriorityChip row={a} /></td>}
                  <td className="whitespace-nowrap">{fmtDate(a.applicationDate)}</td>
                  <td>{a.rank || '—'}</td>
                  <td className="font-medium">{a.name}</td>
                  <td>{a.trade || '—'}</td>
                  <td>{a.officeName || '—'}</td>
                  <td>{a.serviceNo}</td>
                  <td><PayInfo row={a} /></td>
                  <td className="font-semibold">{entitledType(a)}</td>
                  <td>{a.accnPool || '—'} / {a.locationRequested || '—'}</td>
                  <td>{a.applicationGround || 'Regular'}</td>
                  <td className="whitespace-nowrap font-semibold">{fmtDate(a.dateOfEnrolment)}</td>
                  <td className="whitespace-nowrap">{fmtDate(a.scrutinyDate)}</td>
                  <td><Badge status={a.status} /></td>
                  <td className="text-center">
                    <span className={cx('rounded-md px-2 py-0.5 text-sm font-bold', free ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-500')}>{free}</span>
                    {a.locationRequested && (
                      <span className={cx('mt-0.5 block text-[14px] whitespace-nowrap', vacantAtLocation(a) ? 'font-semibold text-green-700' : 'text-slate-500')}>
                        {vacantAtLocation(a)} at {a.locationRequested}
                      </span>
                    )}
                  </td>
                  <td className="no-print min-w-56">
                    <Select
                      id={`qsel-${a.id}`}
                      value={chosenOf(a)}
                      disabled={!canEdit}
                      onChange={(v) => setOverrides((o) => ({ ...o, [a.applicationNo]: v }))}
                      options={quarterOptions(a)}
                      placeholder={sug.get(a.applicationNo)?.note || 'Choose a vacant quarter'}
                    />
                    {dupes.has(chosenOf(a)) && <span className="block text-xs font-semibold text-red-700">Chosen for another applicant too</span>}
                    {!overrides[a.applicationNo] && chosenOf(a) && <span className="block text-[14px] text-slate-500">Suggested by the system</span>}
                  </td>
                  <td className="no-print text-center whitespace-nowrap">
                    <Button size="sm" icon={Paperclip} className="mx-0.5" onClick={() => setModal(<DocumentsModal row={a} onClose={close} />)}>Documents</Button>
                    {canEdit && SEND_BACK_TO[a.status] && (
                      <Button size="sm" icon={Undo2} className="mx-0.5" title={`Send back to ${SEND_BACK_TO[a.status].page}`} onClick={() => setModal(<SendBackModal row={a} onClose={close} onDone={() => (close(), onAllotted())} />)}>
                        Send to Previous Page
                      </Button>
                    )}
                    {canEdit && (
                      <Button size="sm" variant="primary" icon={KeyRound} className="mx-0.5" disabled={!free} title={free ? undefined : `No vacant ${entitledType(a)} quarter`} onClick={() => openAllot(a)}>
                        Allot
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {modal}
    </Card>
  );
}

/** Moves a current allotment to another vacant quarter of the same type; the Quarter Register follows. */
export function ChangeQuarterModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [vacant, setVacant] = useState<Row[] | null>(null);
  const [quarterNo, setQuarterNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Page>('/c/quarters', { query: { status: 'Vacant', pageSize: 'all' } })
      .then((q) => setVacant(q.rows.filter((x) => x.category === row.category).sort((x, y) => String(x.quarterNo).localeCompare(String(y.quarterNo), 'en-GB', { numeric: true }))))
      .catch(toast.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.id]);
  const options = (vacant ?? []).map((q) => ({ value: String(q.quarterNo), label: `${q.quarterNo} · ${q.location || q.station || 'no location'}` }));

  const submit = async () => {
    if (!quarterNo) return setError('Choose a vacant quarter.');
    setBusy(true);
    setError('');
    try {
      await api(`/allotments/${row.id}/change-quarter`, { method: 'POST', body: { quarterNo, remarks } });
      toast.success(`${row.allotteeName} moved from ${row.quarterNo} to ${quarterNo}.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Change Quarter – ${row.orderNo}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Save} loading={busy} disabled={!options.length} onClick={submit}>Move to this Quarter</Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-700">
        <b>{row.allotteeName}</b> ({row.serviceNo}) is in <b>{row.quarterNo}</b>. The old quarter becomes vacant and the new one is marked occupied in the Quarter Register.
      </p>
      <Label htmlFor="cq-to" required>Vacant {row.category} quarters</Label>
      {vacant === null ? (
        <div className="h-9 animate-pulse rounded bg-slate-100" />
      ) : options.length === 0 ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">No vacant {row.category} quarter at present.</p>
      ) : (
        <Select id="cq-to" value={quarterNo} onChange={(v) => (setQuarterNo(v), setError(''))} options={options} placeholder="Choose a vacant quarter" />
      )}
      <div className="mt-3">
        <Label htmlFor="cq-rem">Reason / Remarks</Label>
        <textarea id="cq-rem" rows={2} className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>
      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </Modal>
  );
}
