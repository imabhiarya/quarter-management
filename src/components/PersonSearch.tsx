import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Search, Printer, Pencil, FileText, Loader2 } from 'lucide-react';
import { api, type Row } from '../lib/api';
import { useToast } from '../lib/context';
import { fmtDate } from '../lib/format';
import { esc, printHtml } from '../lib/exporters';
import { printApplication } from '../lib/printApplication';
import { printExchangeOrder } from '../lib/printExchange';
import { FormModal } from './Form';
import { Badge, Button, Card, Modal, cx } from './ui';
import { quarterRegister } from '../modules';

type Hit = { kind: 'applicant' | 'quarter'; label: string; serviceNo: string; quarterNo: string; applicationNo: string };
type Profile = {
  serviceNo: string;
  quarterNo: string;
  name: string;
  applications: Row[];
  allotments: Row[];
  quarters: Row[];
  vacations: Row[];
};

/** Dashboard box: type a name, service no., application no. or quarter no. and open the person's full record. */
export function PersonSearch() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Hit | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      api<Hit[]>('/search', { query: { q: q.trim() } }).then(setHits).catch((e) => toast.error(e));
    }, 250);
    return () => clearTimeout(t);
  }, [q, toast]);

  return (
    <Card className="mb-4 p-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input
          id="person-search"
          className="input h-11 pl-9 text-[19px]"
          placeholder="Search applicant by name, service no., application no. or quarter no."
          value={q}
          onChange={(e) => (setQ(e.target.value), setOpen(true))}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hits[0]) {
              setSelected(hits[0]);
              setOpen(false);
            }
          }}
        />
        {open && q.trim().length >= 2 && (
          <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
            {hits.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matching applicant or quarter.</li>}
            {hits.map((h, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => (setSelected(h), setOpen(false))}
                >
                  <span className={cx('mr-2 rounded px-1.5 py-0.5 text-[14px] font-semibold', h.kind === 'applicant' ? 'bg-violet-100 text-violet-800' : 'bg-teal-100 text-teal-800')}>
                    {h.kind === 'applicant' ? 'Applicant' : 'Quarter'}
                  </span>
                  {h.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {selected && <PersonModal hit={selected} onClose={() => setSelected(null)} />}
    </Card>
  );
}

function PersonModal({ hit, onClose }: { hit: Hit; onClose: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [editQuarter, setEditQuarter] = useState<Row | null>(null);
  const [tick, setTick] = useState(0);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    setProfile(null);
    api<Profile>('/person', { query: { serviceNo: hit.serviceNo, quarterNo: hit.quarterNo } })
      .then(setProfile)
      .catch((e) => toast.error(e));
  }, [hit.serviceNo, hit.quarterNo, tick, toast]);

  const reload = () => setTick((t) => t + 1);

  const printSummary = () => {
    if (!profile) return;
    const table = (head: string[], rows: string[][]) =>
      rows.length
        ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c || '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`
        : '<p>No record.</p>';
    const body = `
      <header><div><h1>Personal Record</h1><h2>${esc(profile.name || hit.label)}</h2></div><div class="meta">AWAS<br>Printed ${esc(new Date().toLocaleString('en-GB'))}</div></header>
      <h3>Service No.: ${esc(profile.serviceNo || '—')}</h3>
      <h3>Applications</h3>
      ${table(['Application No.', 'Date', 'Status', 'Type', 'Location', 'Trade'], profile.applications.map((a) => [String(a.applicationNo), fmtDate(String(a.applicationDate)), String(a.status), String(a.applicationType), String(a.locationRequested ?? ''), String(a.trade ?? '')]))}
      <h3>Quarters</h3>
      ${table(['Quarter No.', 'Category', 'Location', 'Status', 'Occupant', 'Occupied Since'], profile.quarters.map((q) => [String(q.quarterNo), String(q.category), String(q.location ?? ''), String(q.status), String(q.occupant ?? ''), fmtDate(String(q.occupiedSince ?? ''))]))}
      <h3>Allotments</h3>
      ${table(['Order No.', 'Quarter No.', 'Allotment Date', 'Status', 'Occupied On', 'Remarks'], profile.allotments.map((a) => [String(a.orderNo), String(a.quarterNo), fmtDate(String(a.allotmentDate)), String(a.status), fmtDate(String(a.occupiedOn ?? '')), String(a.remarks ?? '')]))}
      <h3>Vacation Reports</h3>
      ${table(['Quarter No.', 'Vacation Date', 'Reason', 'Status'], profile.vacations.map((v) => [String(v.quarterNo), fmtDate(String(v.vacationDate ?? '')), String(v.reason ?? ''), String(v.status ?? '')]))}`;
    printHtml(`Personal Record – ${profile.name || hit.label}`, body);
  };

  return (
    <>
      <Modal
        title={profile ? `${profile.name || 'Record'}${profile.serviceNo ? ` · ${profile.serviceNo}` : ''}` : 'Loading record…'}
        onClose={onClose}
        wide
        footer={
          <>
            <Button onClick={onClose}>Close</Button>
            <Button icon={Printer} disabled={!profile} onClick={printSummary}>Print Record</Button>
          </>
        }
      >
        {!profile ? (
          <div className="flex items-center gap-2 text-slate-500"><Loader2 className="size-4 animate-spin" /> Loading…</div>
        ) : (
          <div className="space-y-5">
            <Section title={`Applications (${profile.applications.length})`}>
              {profile.applications.length === 0 && <p className="text-sm text-slate-500">No application for this service no.</p>}
              {profile.applications.map((a) => (
                <div key={String(a.id)} className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-2 text-sm last:border-0">
                  <b>{String(a.applicationNo)}</b>
                  <Badge status={String(a.status)} />
                  <span className="text-slate-600">{String(a.applicationType)} · {String(a.categoryRequested ?? '')} · {String(a.trade || 'Trade not set')}</span>
                  <span className="ml-auto flex gap-2">
                    <Button size="sm" icon={Pencil} onClick={() => navigate(`/new-application?id=${a.id}`)}>Edit</Button>
                    <Button size="sm" icon={Printer} onClick={() => printApplication(a, Array.isArray(a.documents) ? (a.documents as never[]) : [], String(a.applicationNo), String(a.applicationDate)).catch(toast.error)}>Print</Button>
                    {a.exchangeApproval ? <Button size="sm" icon={FileText} onClick={() => printExchangeOrder(a).catch(toast.error)}>Exchange Orders</Button> : null}
                  </span>
                </div>
              ))}
            </Section>

            <Section title={`Quarters (${profile.quarters.length})`}>
              {profile.quarters.length === 0 && <p className="text-sm text-slate-500">No quarter held or matched.</p>}
              {profile.quarters.map((q) => (
                <div key={String(q.id)} className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-2 text-sm last:border-0">
                  <b>{String(q.quarterNo)}</b>
                  <Badge status={String(q.status)} />
                  <span className="text-slate-600">{String(q.category)} · {String(q.location || q.station || '')} · {String(q.occupant || 'No occupant')}{q.occupiedSince ? ` · since ${fmtDate(String(q.occupiedSince))}` : ''}</span>
                  <span className="ml-auto">
                    <Button size="sm" icon={Pencil} onClick={() => setEditQuarter(q)}>Edit</Button>
                  </span>
                </div>
              ))}
            </Section>

            <Section title={`Allotments (${profile.allotments.length})`}>
              {profile.allotments.length === 0 && <p className="text-sm text-slate-500">No allotment order.</p>}
              {profile.allotments.length > 0 && (
                <table className="data-table">
                  <thead><tr><th>Order No.</th><th>Quarter</th><th>Allotment Date</th><th>Status</th><th>Occupied On</th><th>Remarks</th></tr></thead>
                  <tbody>
                    {profile.allotments.map((a) => (
                      <tr key={String(a.id)}>
                        <td>{String(a.orderNo)}</td>
                        <td>{String(a.quarterNo)}</td>
                        <td>{fmtDate(String(a.allotmentDate))}</td>
                        <td><Badge status={String(a.status)} /></td>
                        <td>{a.occupiedOn ? fmtDate(String(a.occupiedOn)) : '—'}</td>
                        <td className="text-xs">{String(a.remarks ?? '')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-2 text-xs text-slate-500">Allotment orders are printed from Allotment Orders.</p>
            </Section>

            <Section title={`Vacation Reports (${profile.vacations.length})`}>
              {profile.vacations.length === 0 && <p className="text-sm text-slate-500">No vacation report.</p>}
              {profile.vacations.map((v) => (
                <div key={String(v.id)} className="border-b border-slate-100 py-2 text-sm last:border-0">
                  {String(v.quarterNo)} · {v.vacationDate ? fmtDate(String(v.vacationDate)) : '—'} · {String(v.reason ?? '')} · <Badge status={String(v.status ?? '')} />
                </div>
              ))}
            </Section>
          </div>
        )}
      </Modal>

      {editQuarter && (
        <FormModal
          title={`Edit Quarter ${String(editQuarter.quarterNo)}`}
          fields={quarterRegister.fields ?? []}
          initial={editQuarter}
          isEdit
          onClose={() => setEditQuarter(null)}
          onSubmit={async (values) => {
            await api(`/c/quarters/${editQuarter.id}`, { method: 'PUT', body: values });
            toast.success(`Quarter ${String(editQuarter.quarterNo)} updated. Quarter Register and all pages now show the change.`);
            setEditQuarter(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-1 text-sm font-bold text-brand-700">{title}</h4>
      <div>{children}</div>
    </section>
  );
}
