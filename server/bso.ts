import { findOne, update, tx, isoDate, type Rec } from './db.ts';
import { afterWrite } from './logic.ts';

export type OccupantItem = { quarterNo: string; occupant: string; occupantServiceNo?: string; occupiedOn?: string };

/** The Quarter Register record for a quarter number (case-insensitive). */
export function quarterRecord(no: unknown): Rec | undefined {
  const k = String(no ?? '').trim().toUpperCase();
  return k ? findOne('quarters', (q) => String(q.quarterNo ?? '').trim().toUpperCase() === k) : undefined;
}

/**
 * Records the occupant of each quarter as reported by the BSO. The change goes through the same path as the
 * Quarter Register form, so an unoccupied quarter becomes Occupied and gets its allotment record, and the
 * Vacation Report (previous occupant) and Occupation report read the same occupant.
 * Callers validate the items first (see the route in index.ts).
 */
export function applyBsoOccupants(items: OccupantItem[]): number {
  return tx(() => {
    for (const it of items) {
      const q = quarterRecord(it.quarterNo)!;
      const occupiedSince = String(it.occupiedOn ?? '').trim() || isoDate();
      const prev = { ...q };
      const rec = update('quarters', q.id, {
        status: 'Occupied',
        occupant: String(it.occupant ?? '').trim(),
        occupantServiceNo: String(it.occupantServiceNo ?? '').trim().toUpperCase(),
        occupiedSince,
        // An allotted quarter keeps its allotment date; a quarter entered only now takes the occupation date.
        allotmentDate: prev.status === 'Occupied' && prev.allotmentDate ? prev.allotmentDate : occupiedSince,
      })!;
      afterWrite('quarters', rec, prev);
    }
    return items.length;
  });
}
