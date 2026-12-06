import { HTTPException } from 'hono/http-exception';
import { all, findOne, insert, update, tx, isoDate, addYears, type Rec } from './db.ts';
import { getConfig, nextNumber } from './logic.ts';

const bad = (message: string): never => {
  throw new HTTPException(400, { message });
};

/** Occupant as the Quarter Register writes it: "Name (Rank)" when a rank is known. */
const occupantLabel = (name: string, rank?: string) => (rank ? `${name} (${rank})` : name);

/**
 * Approves a mutual exchange between two occupied quarters.
 * The quarter register swaps the two occupants, the old allotments are closed as "Exchanged", and fresh
 * allotments are issued to each person for the quarter they now hold. The noting sheet reference is recorded
 * on the application (optional). Returns the two new order numbers: first applicant, then second applicant.
 */
export function approveMutualExchange(app: Rec, input: { noteSheetRef?: string; approvedOn?: string }) {
  if (app.applicationType !== 'Mutual Exchange') bad('This application is not a mutual exchange.');
  if (app.exchangeApproval) bad('This mutual exchange is already approved.');

  const date = String(input.approvedOn || isoDate());
  const noteSheetRef = String(input.noteSheetRef ?? '').trim();
  const qa = String(app.exchangeFirstQuarter ?? '').trim().toUpperCase();
  const qb = String(app.exchangeSecondQuarter ?? '').trim().toUpperCase();
  const bName = String(app.exchangeSecondName ?? '').trim().toUpperCase();
  const bService = String(app.exchangeSecondServiceNo ?? '').trim().toUpperCase();
  if (!qa || !qb || !bName) bad('Enter both quarter numbers and the second applicant\'s name before approving.');
  if (qa === qb) bad('Both applicants have the same quarter.');

  const A = findOne('quarters', (q) => q.quarterNo === qa);
  const B = findOne('quarters', (q) => q.quarterNo === qb);
  if (!A) bad(`Quarter ${qa} is not in the Quarter Register.`);
  if (!B) bad(`Quarter ${qb} is not in the Quarter Register.`);
  if (A!.status !== 'Occupied') bad(`${qa} is ${String(A!.status).toLowerCase()} in the Quarter Register. Only an occupied quarter can be exchanged.`);
  if (B!.status !== 'Occupied') bad(`${qb} is ${String(B!.status).toLowerCase()} in the Quarter Register. Only an occupied quarter can be exchanged.`);
  if (A!.occupantServiceNo && app.serviceNo && A!.occupantServiceNo !== app.serviceNo)
    bad(`${qa} is occupied by ${A!.occupant}, not by ${app.name}. Correct the Quarter Register first.`);
  if (B!.occupantServiceNo && bService && B!.occupantServiceNo !== bService)
    bad(`${qb} is occupied by ${B!.occupant}, not by ${bName}. Correct the Quarter Register first.`);

  const cfg = getConfig();
  const tenure = Number(cfg.allotmentTenureYears) || 3;
  const otherApp = bService ? findOne('applications', (x) => x.serviceNo === bService) : undefined;

  return tx(() => {
    // The quarter register: each quarter now belongs to the other applicant.
    update('quarters', A!.id, { occupant: occupantLabel(bName), occupantServiceNo: bService, occupiedSince: date, allotmentDate: date });
    update('quarters', B!.id, { occupant: occupantLabel(app.name, app.rank), occupantServiceNo: app.serviceNo ?? '', occupiedSince: date, allotmentDate: date });

    // Close the allotments that held the two quarters before the exchange.
    for (const a of all('allotments'))
      if ((a.quarterNo === qa || a.quarterNo === qb) && a.status === 'Allotted')
        update('allotments', a.id, { status: 'Exchanged', vacatedOn: date });

    const issue = (toQ: Rec, fromNo: string, who: { name: string; serviceNo: string; rank: string; applicationNo: string }) => {
      const orderNo = nextNumber('allotments', date)!;
      insert('allotments', {
        orderNo, applicationNo: who.applicationNo, quarterNo: toQ.quarterNo, allotmentDate: date, fromDate: date,
        toDate: addYears(date, tenure), status: 'Allotted', allotteeName: who.name, serviceNo: who.serviceNo, rank: who.rank,
        payLevel: '', allotmentType: 'Change', category: toQ.category, station: toQ.station, subDivision: toQ.subDivision,
        occupationStatus: 'Occupied', occupiedOn: date, takeoverBy: date,
        remarks: `Mutual exchange ${fromNo} ↔ ${toQ.quarterNo}. Noting sheet: ${noteSheetRef || '—'}.`,
      });
      return orderNo;
    };

    // The first applicant moves to the second quarter, and the second applicant to the first.
    const orderFirst = issue(B!, qa, { name: app.name, serviceNo: app.serviceNo ?? '', rank: app.rank ?? '', applicationNo: app.applicationNo ?? '' });
    const orderSecond = issue(A!, qb, { name: bName, serviceNo: bService, rank: otherApp?.rank ?? '', applicationNo: otherApp?.applicationNo ?? '' });

    update('applications', app.id, {
      exchangeApproval: { noteSheetRef, approvedOn: date, fromQuarter: qa, toQuarter: qb, orderFirst, orderSecond },
    });
    return { orderFirst, orderSecond, approvedOn: date, noteSheetRef };
  });
}
