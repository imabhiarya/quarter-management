import { isoDate, type Rec } from './db.ts';
import { vacantBeforeBoard } from './logic.ts';
import { seniorityList as seniorityRows } from './stats.ts';

/** What is kept of each applicant on the seniority list attached to a proceeding (Appendix 'E'). */
const SENIORITY_FIELDS = [
  'seniorityNo', 'applicationNo', 'applicationDate', 'rank', 'name', 'serviceNo', 'trade', 'officeName', 'payLevel',
  'categoryRequested', 'accnPool', 'locationRequested', 'dateOfEnrolment', 'priorityLabel', 'priorityGroup',
] as const;

const sameList = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/**
 * Snapshots kept with a proceeding when it is saved, so the record shows what the Board had before it:
 * - Appendix 'D': the vacant quarters before this board's allotments (taken again only when the allotments change);
 * - Appendix 'E': the seniority list, by the allotment priority rules, as on the day it was attached
 *   (kept on later edits; set "Include Seniority List" to No and back to Yes to take it again).
 */
export function boardSnapshot(p: Rec, prev?: Rec | null): Rec {
  const allotments: Rec[] = Array.isArray(p.allotments) ? p.allotments.filter(Boolean) : [];
  const vacantQuarters: Record<string, unknown>[] =
    prev && Array.isArray(prev.vacantQuarters) && sameList(prev.allotments, allotments) ? prev.vacantQuarters : vacantBeforeBoard(allotments);

  const attach = p.includeSeniority !== 'No';
  const keep = !!prev && prev.includeSeniority !== 'No' && Array.isArray(prev.seniorityList);
  const seniorityList: Record<string, unknown>[] = !attach ? [] : keep ? (prev!.seniorityList as Record<string, unknown>[]) : seniorityRows({}).map((a) => Object.fromEntries(SENIORITY_FIELDS.map((k) => [k, a[k] ?? ''])));
  const seniorityOn = !attach ? '' : keep ? String(prev!.seniorityOn ?? '') : isoDate();

  return { ...p, vacantQuarters, seniorityList, seniorityOn };
}
