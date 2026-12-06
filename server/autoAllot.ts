import { HTTPException } from 'hono/http-exception';
import { all, findOne, get, insert, update, tx, isoDate, type Rec } from './db.ts';
import { ACCEPTED_STATUSES, afterWrite, decorate, prepareCreate } from './logic.ts';
import { seniorityList } from './stats.ts';

/**
 * Auto-allotment suggestions: each accepted applicant, in priority sequence (P1, P2, …) then seniority, is matched to a vacant quarter of their
 * entitlement type at the location they applied for (any location if none was given). Accn pool and station break ties.
 * A quarter is suggested to one applicant only. Nothing is allotted until the officer applies the suggestions.
 */
export type Suggestion = {
  applicationNo: string; name: string; serviceNo: string; seniorityNo: number;
  type: string; location: string; quarterNo: string; note: string;
};

const typeOf = (a: Rec) => String(a.entitlement || a.categoryRequested || '');
/** Allotment sequence: priority P1, P2, … first; within a priority, earlier date of enrolment, then application date and number. */
export const allotSequence = (x: Rec, y: Rec) => {
  const s = (v: unknown) => String(v ?? '');
  return (Number(x.priorityGroup) || 0) - (Number(y.priorityGroup) || 0) ||
    (s(x.dateOfEnrolment) || '9999').localeCompare(s(y.dateOfEnrolment) || '9999') ||
    s(x.applicationDate).localeCompare(s(y.applicationDate)) ||
    s(x.applicationNo).localeCompare(s(y.applicationNo), 'en-GB', { numeric: true });
};
const byNo = (x: Rec, y: Rec) => String(x.quarterNo).localeCompare(String(y.quarterNo), 'en-GB', { numeric: true });

export function suggestAllotments(): Suggestion[] {
  const apps = (seniorityList({}) as Rec[]).filter((a) => ACCEPTED_STATUSES.includes(String(a.status))).sort(allotSequence);
  const vacant = all('quarters').filter((q) => q.status === 'Vacant');
  const used = new Set<string>();
  return apps.map((a) => {
    const type = typeOf(a);
    const loc = String(a.locationRequested ?? '');
    const pool = String(a.accnPool ?? '');
    const picks = vacant
      .filter((q) => q.category === type && !used.has(String(q.quarterNo)) && (!loc || q.location === loc))
      .map((q) => ({ q, score: (pool && q.accnPool === pool ? 2 : 0) + (a.station && q.station === a.station ? 1 : 0) }))
      .sort((x, y) => y.score - x.score || byNo(x.q, y.q));
    const pick = picks[0]?.q;
    if (pick) used.add(String(pick.quarterNo));
    return {
      applicationNo: String(a.applicationNo), name: String(a.name ?? ''), serviceNo: String(a.serviceNo ?? ''), seniorityNo: Number(a.seniorityNo ?? 0),
      type, location: loc, quarterNo: pick ? String(pick.quarterNo) : '',
      note: pick ? '' : loc ? `No vacant ${type} quarter at ${loc}` : `No vacant ${type} quarter`,
    };
  });
}

type AllotItem = { applicationNo: string; quarterNo: string; allotmentDate?: string; fromDate?: string; toDate?: string; remarks?: string };

/** Creates the allotments as one batch: if any row fails, none is saved. Same rules as a manual allotment. */
export function applyAllotments(items: AllotItem[]): Rec[] {
  return tx(() =>
    items.map((it, i) => {
      try {
        const rec = insert('allotments', prepareCreate('allotments', { ...it }));
        afterWrite('allotments', rec, null);
        return decorate('allotments', rec);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        throw new HTTPException(400, { message: `Row ${i + 1} (${it.quarterNo || 'no quarter'}): ${msg}` });
      }
    }),
  );
}

/** Moves a current allotment to another vacant quarter of the same type (the Quarter Register follows). */
export function changeAllotmentQuarter(id: number, quarterNo: string, remarks: string): Rec {
  return tx(() => {
    const a = get('allotments', id);
    const qno = String(quarterNo ?? '').trim().toUpperCase();
    if (!a || a.status !== 'Allotted') throw new HTTPException(400, { message: 'Only a current allotment can be moved to another quarter.' });
    const nq = findOne('quarters', (q) => String(q.quarterNo).toUpperCase() === qno);
    if (!nq) throw new HTTPException(400, { message: `${qno || 'This quarter'} is not in the Quarter Register.` });
    if (nq.status !== 'Vacant') throw new HTTPException(400, { message: `${qno} is ${String(nq.status).toLowerCase()}${nq.occupant ? ` (${nq.occupant})` : ''}. Choose a vacant quarter.` });
    if (nq.category !== a.category) throw new HTTPException(400, { message: `${qno} is ${nq.category}; this allotment is for ${a.category}.` });
    const old = String(a.quarterNo);
    const oq = findOne('quarters', (q) => String(q.quarterNo) === old);
    if (oq) update('quarters', oq.id, { status: 'Vacant', occupant: '', occupantServiceNo: '', allotmentDate: '', vacationDue: '' });
    update('quarters', nq.id, {
      status: 'Occupied',
      occupant: a.rank ? `${a.allotteeName} (${a.rank})` : a.allotteeName,
      occupantServiceNo: a.serviceNo,
      allotmentDate: a.allotmentDate,
      vacationDue: a.toDate,
    });
    const note = `Quarter changed from ${old} to ${qno} on ${isoDate()}${remarks ? `: ${remarks}` : '.'}`;
    update('allotments', a.id, {
      quarterNo: qno, station: nq.station, subDivision: nq.subDivision, block: nq.block,
      remarks: a.remarks ? `${a.remarks} ${note}` : note,
    });
    return decorate('allotments', get('allotments', id)!);
  });
}
