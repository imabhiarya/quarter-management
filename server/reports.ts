import { HTTPException } from 'hono/http-exception';
import { all } from './db.ts';
import { waitingList } from './stats.ts';
import { ACCEPTED_STATUSES, occupation, getConfig } from './logic.ts';
import { groundsLabel } from '../src/lib/grounds.ts';

/**
 * Every report comes in two prints: the SUMMARY (counts by category / status / state) and the DETAILED list
 * (one line per person or quarter, with name, occupied date and vacation date). The screen shows either view.
 */
type Col = { key: string; label: string; type?: 'date' | 'number' };
type Report = { title: string; subtitle: string; columns: Col[]; rows: Record<string, unknown>[] };
type Rec = Record<string, unknown>;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const byDate = (key: string) => (a: Rec, b: Rec) => String(a[key] ?? '').localeCompare(String(b[key] ?? ''), 'en-GB', { numeric: true });
const sorted = (rows: Rec[], key: string) => [...rows].sort(byDate(key));
const str = (v: unknown) => String(v ?? '');

/** Counts rows by one or more fields, with a total line. */
function summarize(rows: Rec[], by: { key: string; label: string }[], countLabel: string): Report {
  const groups = new Map<string, Rec>();
  for (const r of rows) {
    const k = by.map((b) => str(r[b.key]) || '—').join('|');
    const g = groups.get(k) ?? Object.fromEntries(by.map((b) => [b.key, str(r[b.key]) || '—']));
    groups.set(k, { ...g, count: Number(g.count ?? 0) + 1 });
  }
  const body = [...groups.values()].sort((a, b) => by.map((x) => str(a[x.key])).join('|').localeCompare(by.map((x) => str(b[x.key])).join('|'), 'en-GB', { numeric: true }));
  const total: Rec = { ...Object.fromEntries(by.map((b, i) => [b.key, i === 0 ? 'Total' : ''])), count: rows.length };
  return {
    title: '', subtitle: '',
    columns: [...by.map((b) => ({ key: b.key, label: b.label })), { key: 'count', label: countLabel, type: 'number' as const }],
    rows: [...body, total],
  };
}

/** The quarter register, one line per quarter, with the occupant and the dates. */
function quarterLines(): Rec[] {
  return sorted(
    all('quarters').map((q) => ({
      station: q.station, quarterNo: q.quarterNo, category: q.category, location: q.location ?? '', status: q.status,
      occupant: q.occupant ?? '', serviceNo: q.occupantServiceNo ?? '', occupiedSince: q.occupiedSince || (q.status === 'Occupied' ? q.allotmentDate : '') || '', vacationDue: q.vacationDue ?? '',
    })),
    'quarterNo',
  );
}
const QUARTER_COLUMNS: Col[] = [
  { key: 'station', label: 'Station' }, { key: 'quarterNo', label: 'Quarter No.' }, { key: 'category', label: 'Type' }, { key: 'location', label: 'Location' },
  { key: 'status', label: 'Status' }, { key: 'serviceNo', label: 'Service No.' }, { key: 'occupant', label: 'Name & Rank of Occupant' },
  { key: 'occupiedSince', label: 'Occupied On', type: 'date' }, { key: 'vacationDue', label: 'Vacation Date (Due)', type: 'date' },
];

/** Occupation and vacation dates of a quarter's occupant, from the allotment and vacation records. */
function stayDates() {
  const allots = all('allotments').filter((a) => a.status !== 'Cancelled');
  const vacs = all('vacations');
  const quarters = new Map(all('quarters').map((q) => [String(q.quarterNo), q]));
  /** The date the occupant (service no. svc) took quarter qno, on or before `on` when given. */
  const occupiedOn = (qno: string, svc: string, on?: string) => {
    const cands = allots.filter((a) => String(a.quarterNo) === qno && (!on || String(a.allotmentDate) <= on));
    const same = cands.filter((a) => svc && a.serviceNo === svc);
    const pick = [...(same.length ? same : cands)].sort((x, y) => String(y.allotmentDate).localeCompare(String(x.allotmentDate)))[0];
    if (pick) return String(pick.occupiedOn || pick.allotmentDate || '');
    const q = quarters.get(qno);
    return q && (!svc || q.occupantServiceNo === svc) ? String(q.occupiedSince || q.allotmentDate || '') : '';
  };
  /** The date an allotment ended: the vacation recorded for its quarter after it was taken. */
  const vacatedOn = (a: Rec) => {
    const v = vacs.filter((x) => String(x.quarterNo) === String(a.quarterNo) && String(x.vacationDate) >= String(a.allotmentDate)).sort(byDate('vacationDate'))[0];
    return String(a.vacatedOn || v?.vacationDate || '');
  };
  return { occupiedOn, vacatedOn };
}

export function buildReport(key: string, q: Record<string, string>): Report {
  const year = q.year || String(new Date().getFullYear());
  const month = q.month || `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const view = q.view === 'summary' ? 'summary' : 'detail';
  const categories = (all('masters').find((m) => m.key === 'categories')?.values as string[]) ?? ['Type I', 'Type II', 'Type III', 'Type IV'];
  const titled = (r: Report, title: string, subtitle: string): Report => ({ ...r, title, subtitle });
  const stay = stayDates();

  switch (key) {
    case 'monthly-vacation': {
      const vac = sorted(all('vacations').filter((v) => String(v.vacationDate).startsWith(month)), 'vacationDate');
      if (view === 'summary')
        return titled(summarize(vac, [{ key: 'category', label: 'Type' }, { key: 'reason', label: 'Reason' }], 'Quarters Vacated'), 'Monthly Vacation Summary', `Quarters vacated during ${monthName(month)}, by type and reason`);
      return {
        title: 'Monthly Vacation Report',
        subtitle: `Quarters vacated during ${monthName(month)} – detailed`,
        columns: [
          { key: 'subDivision', label: 'Sub-Division' }, { key: 'quarterNo', label: 'Quarter No.' }, { key: 'category', label: 'Category' },
          { key: 'serviceNo', label: 'Service No.' }, { key: 'prevOccupant', label: 'Name of Occupant (Previous)' },
          { key: 'occupiedOn', label: 'Occupied On', type: 'date' }, { key: 'vacationDate', label: 'Vacation Date', type: 'date' }, { key: 'reason', label: 'Reason' },
        ],
        rows: vac.map((v) => ({ ...v, occupiedOn: stay.occupiedOn(String(v.quarterNo), String(v.serviceNo ?? ''), String(v.vacationDate)) })),
      };
    }

    case 'occupancy': {
      if (view === 'detail')
        return { title: 'Quarter Occupancy – Detailed', subtitle: 'Each quarter with its occupant, occupied date and vacation due date, as on date', columns: QUARTER_COLUMNS, rows: quarterLines() };
      const quarters = all('quarters');
      const stations = [...new Set(quarters.map((x) => x.station))].sort();
      const rows: Rec[] = [];
      for (const station of stations)
        for (const category of categories) {
          const set = quarters.filter((x) => x.station === station && x.category === category);
          if (!set.length) continue;
          const n = (s: string) => set.filter((x) => x.status === s).length;
          rows.push({ station, category, total: set.length, occupied: n('Occupied'), vacant: n('Vacant'), repair: n('Under Repair'), rate: `${Math.round((n('Occupied') / set.length) * 100)}%` });
        }
      return {
        title: 'Quarter Occupancy Report',
        subtitle: 'Station and category-wise occupancy position as on date',
        columns: [
          { key: 'station', label: 'Station' }, { key: 'category', label: 'Category' }, { key: 'total', label: 'Total', type: 'number' },
          { key: 'occupied', label: 'Occupied', type: 'number' }, { key: 'vacant', label: 'Vacant', type: 'number' },
          { key: 'repair', label: 'Under Repair', type: 'number' }, { key: 'rate', label: 'Occupancy' },
        ],
        rows,
      };
    }

    case 'applicant-summary': {
      const apps = all('applications').filter((a) => String(a.applicationDate).startsWith(year));
      if (view === 'detail')
        return {
          title: 'Applicant Summary – Detailed',
          subtitle: `Applications received during ${year}, one line each`,
          columns: [
            { key: 'applicationNo', label: 'Application No.' }, { key: 'applicationDate', label: 'Application Date', type: 'date' },
            { key: 'serviceNo', label: 'Service No.' }, { key: 'name', label: 'Name' }, { key: 'rank', label: 'Rank' }, { key: 'trade', label: 'Trade' },
            { key: 'categoryRequested', label: 'Category' }, { key: 'locationRequested', label: 'Location Applied For' }, { key: 'status', label: 'Status' },
          ],
          rows: sorted(apps, 'applicationNo'),
        };
      const statuses = ['Pending', 'Scrutiny', 'Eligible', 'Recommended', 'Allotted', 'Rejected', 'Withdrawn'];
      const rows = categories.map((category) => {
        const set = apps.filter((a) => a.categoryRequested === category);
        const row: Rec = { category, total: set.length };
        for (const s of statuses) row[s] = set.filter((a) => a.status === s).length;
        return row;
      });
      return {
        title: 'Applicant Summary',
        subtitle: `Applications received during ${year}, by category and status`,
        columns: [{ key: 'category', label: 'Category' }, { key: 'total', label: 'Total', type: 'number' }, ...statuses.map((s) => ({ key: s, label: s, type: 'number' as const }))],
        rows,
      };
    }

    case 'waiting-list': {
      // Allotment priority rules first (as on the Waiting List page), then the Priority column (I → IV), then waiting-list order.
      const PRIO: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4 };
      const list = [...waitingList()].sort(
        (a, b) =>
          (Number(a.priorityGroup) || 0) - (Number(b.priorityGroup) || 0) ||
          (PRIO[String(a.priority)] ?? 9) - (PRIO[String(b.priority)] ?? 9) ||
          (Number(a.waitingOrder) || 0) - (Number(b.waitingOrder) || 0),
      );
      if (view === 'summary')
        return titled(summarize(list, [{ key: 'categoryRequested', label: 'Type' }, { key: 'priorityLabel', label: 'Priority' }], 'Applicants'), 'Waiting List Summary', 'Applicants awaiting allotment, by type and priority');
      return {
        title: 'Waiting List Report',
        subtitle: 'Applicants accepted in scrutiny and awaiting allotment, by priority, then in waiting-list order – detailed',
        columns: [
          { key: 'applicationNo', label: 'Application No.' }, { key: 'serviceNo', label: 'Service No.' }, { key: 'name', label: 'Name' }, { key: 'rank', label: 'Rank' }, { key: 'trade', label: 'Trade' },
          { key: 'dateOfEnrolment', label: 'Date of Enrolment', type: 'date' },
          { key: 'dateOfBirth', label: 'Date of Birth', type: 'date' }, { key: 'payLevel', label: 'Pay Level' },
          { key: 'categoryRequested', label: 'Category' }, { key: 'applicationType', label: 'Type' },
          { key: 'applicationDate', label: 'Date of Application', type: 'date' },
          { key: 'waitingDays', label: 'Waiting Days', type: 'number' }, { key: 'priority', label: 'Priority' },
        ],
        rows: list,
      };
    }

    case 'allotment-statement': {
      const allots = sorted(all('allotments').filter((a) => String(a.allotmentDate).startsWith(year)), 'allotmentDate');
      if (view === 'summary')
        return titled(summarize(allots, [{ key: 'category', label: 'Type' }, { key: 'allotmentType', label: 'Allotment Type' }, { key: 'status', label: 'Status' }], 'Allotments'), 'Allotment Statement – Summary', `Allotments made during ${year}, by type and status`);
      return {
        title: 'Allotment Statement',
        subtitle: `Allotments made during ${year} – detailed`,
        columns: [
          { key: 'orderNo', label: 'Order No.' }, { key: 'allotmentDate', label: 'Allotment Date', type: 'date' }, { key: 'quarterNo', label: 'Quarter No.' },
          { key: 'category', label: 'Type' }, { key: 'serviceNo', label: 'Service No.' }, { key: 'allotteeName', label: 'Name' },
          { key: 'occupiedOn', label: 'Occupied On', type: 'date' }, { key: 'vacatedOn', label: 'Vacation Date', type: 'date' },
          { key: 'toDate', label: 'Retention Upto', type: 'date' }, { key: 'allotmentType', label: 'Allotment Type' }, { key: 'status', label: 'Status' },
        ],
        rows: allots.map((a) => ({ ...a, occupiedOn: a.occupiedOn || a.allotmentDate, vacatedOn: stay.vacatedOn(a) })),
      };
    }

    case 'retention-extension': {
      const cases: Rec[] = sorted(all('retentions').filter((r) => String(r.fromDate).startsWith(year)), 'fromDate').map((r) => ({ ...r, reason: groundsLabel(r) }));
      if (view === 'summary')
        return titled(summarize(cases, [{ key: 'caseType', label: 'Case Type' }, { key: 'status', label: 'Status' }], 'Cases'), 'Retention / Extension – Summary', `Cases commencing in ${year}, by type and status`);
      return {
        title: 'Retention / Extension Report',
        subtitle: `Cases commencing in ${year} – detailed`,
        columns: [
          { key: 'serviceNo', label: 'Service No.' }, { key: 'name', label: 'Name' }, { key: 'quarterNo', label: 'Quarter No.' },
          { key: 'caseType', label: 'Case Type' }, { key: 'occupiedOn', label: 'Occupied On', type: 'date' }, { key: 'fromDate', label: 'Retention From', type: 'date' }, { key: 'toDate', label: 'Vacation Date (Upto)', type: 'date' },
          { key: 'reason', label: 'Grounds' }, { key: 'caseNo', label: "Competent Authority's Case No." }, { key: 'status', label: 'Status' },
        ],
        rows: cases.map((r) => ({ ...r, occupiedOn: stay.occupiedOn(String(r.quarterNo), String(r.serviceNo ?? ''), String(r.fromDate)) })),
      };
    }

    case 'proceedings-register': {
      const procs = sorted(all('proceedings').filter((p) => String(p.proceedingsDate).startsWith(year)), 'proceedingsDate');
      if (view === 'summary')
        return titled(
          summarize(procs.map((p) => ({ ...p, authority: p.authority || '—' })), [{ key: 'authority', label: 'Authority' }], 'Proceedings'),
          'Proceedings Register – Summary', `Proceedings recorded during ${year}, by authority`,
        );
      return {
        title: 'Proceedings Register',
        subtitle: `Proceedings recorded during ${year} – detailed`,
        columns: [
          { key: 'proceedingsNo', label: 'Proceedings No.' }, { key: 'proceedingsDate', label: 'Date', type: 'date' },
          { key: 'authority', label: 'Authority' }, { key: 'presidingOfficer', label: 'Presiding Officer' },
          { key: 'memberList', label: 'Members' }, { key: 'allotmentList', label: 'Allotments' },
        ],
        rows: procs.map((p) => ({
          ...p,
          memberList: Array.isArray(p.members) ? p.members.join(', ') : '',
          allotmentList: Array.isArray(p.allotments) ? p.allotments.map((a: Record<string, string>) => `${a.quarterNo} – ${a.allotteeName}`).join('; ') : '',
        })),
      };
    }

    case 'occupation': {
      const cfg = getConfig();
      const apps = new Map(all('applications').map((a) => [a.applicationNo, a]));
      const quarters = new Map(all('quarters').map((q) => [q.quarterNo, q]));
      const d = (s: string) => (s ? s.split('-').reverse().join('-') : '');
      const rows: Rec[] = all('allotments')
        .filter((a) => String(a.allotmentDate).startsWith(year) && a.status !== 'Cancelled')
        .map((a) => {
          const o = occupation(a, cfg);
          const app = a.applicationNo ? apps.get(a.applicationNo) : undefined;
          const remarks =
            o.occState === 'Occupied' ? (a.occupiedOn ? `Occupied on ${d(a.occupiedOn)}` : 'Occupied')
            : o.occState === 'Deferment Granted' ? `Deferment up to ${d(a.deferredUpto)}`
            : o.occState === 'Awaiting Take-over' ? `Take-over due by ${d(o.occDeadline)}`
            : o.occState;
          return {
            orderNo: a.orderNo, allotmentDate: a.allotmentDate, serviceNo: a.occupantServiceNo || a.serviceNo,
            // The occupant reported by the BSO, when it differs from the allottee, is shown with the allottee.
            name: `${a.occupantName || a.allotteeName}${app?.trade ? `, ${app.trade}` : ''}${a.occupantName && a.occupantName !== a.allotteeName ? ` (allottee: ${a.allotteeName})` : ''}`,
            quarter: `${a.quarterNo}${quarters.get(a.quarterNo)?.station ? ` (${quarters.get(a.quarterNo)!.station})` : ''}`,
            category: a.category, unit: app?.officeName ?? '', remarks,
            occupiedOn: a.occupiedOn || a.allotmentDate, vacatedOn: stay.vacatedOn(a), state: o.occState,
            action: o.occState === 'Overdue' || o.occState === 'Not Taken Over' ? o.occAction : '',
          };
        })
        .sort(byDate('allotmentDate'));
      if (view === 'summary')
        return titled(summarize(rows, [{ key: 'state', label: 'Take-over Status' }], 'Allotments'), 'Quarter Occupation (Take-over) – Summary', `Take-over position of quarters allotted during ${year}`);
      return {
        title: 'Quarter Occupation Report',
        subtitle: `Take-over position of quarters allotted during ${year} – detailed`,
        columns: [
          { key: 'orderNo', label: 'Order No.' }, { key: 'allotmentDate', label: 'Allotted On', type: 'date' },
          { key: 'serviceNo', label: 'MES / Service No.' }, { key: 'name', label: 'Name & Designation' },
          { key: 'quarter', label: 'Qtr No & Location' }, { key: 'category', label: 'Type of Qtr' },
          { key: 'occupiedOn', label: 'Occupied On', type: 'date' }, { key: 'vacatedOn', label: 'Vacation Date', type: 'date' },
          { key: 'unit', label: 'Unit' }, { key: 'remarks', label: 'Remarks' }, { key: 'action', label: 'Action as per SRO 308' },
        ],
        rows,
      };
    }

    case 'annual-return': {
      if (view === 'detail')
        return { title: 'Annual Return – Detailed', subtitle: `Quarter-wise position for the year ${year}, with occupant and dates`, columns: QUARTER_COLUMNS, rows: quarterLines() };
      const quarters = all('quarters');
      const allotments = all('allotments').filter((a) => String(a.allotmentDate).startsWith(year) && a.status !== 'Cancelled');
      const vacations = all('vacations').filter((v) => String(v.vacationDate).startsWith(year));
      const apps = all('applications');
      const rows = categories.map((category) => {
        const qs = quarters.filter((x) => x.category === category);
        return {
          category,
          held: qs.length,
          occupied: qs.filter((x) => x.status === 'Occupied').length,
          vacant: qs.filter((x) => x.status === 'Vacant').length,
          repair: qs.filter((x) => x.status === 'Under Repair').length,
          allotted: allotments.filter((a) => a.category === category).length,
          vacated: vacations.filter((v) => v.category === category).length,
          received: apps.filter((a) => a.categoryRequested === category && String(a.applicationDate).startsWith(year)).length,
          waiting: apps.filter((a) => a.categoryRequested === category && ACCEPTED_STATUSES.includes(a.status)).length,
        };
      });
      return {
        title: 'Annual Return',
        subtitle: `Annual return of married accommodation for the year ${year}`,
        columns: [
          { key: 'category', label: 'Category' }, { key: 'held', label: 'Quarters Held', type: 'number' },
          { key: 'occupied', label: 'Occupied', type: 'number' }, { key: 'vacant', label: 'Vacant', type: 'number' },
          { key: 'repair', label: 'Under Repair', type: 'number' }, { key: 'allotted', label: 'Allotted in Year', type: 'number' },
          { key: 'vacated', label: 'Vacated in Year', type: 'number' }, { key: 'received', label: 'Applications Received', type: 'number' },
          { key: 'waiting', label: 'On Waiting List', type: 'number' },
        ],
        rows,
      };
    }
  }
  throw new HTTPException(404, { message: 'Unknown report.' });
}
