/**
 * Allotment priority rules, shared by the server (ranking) and the browser (the priority panel).
 * No imports, so both can use it.
 *
 * Each rule picks out applicants by any mix of: office, type of application (Fresh / Change of
 * Accn), ground of application (Regular / Medical / …) and a range of date of enrolment.
 * A blank field means "any". An applicant goes into the first rule they match; within a rule,
 * seniority is by date of enrolment, then date of application.
 */

export type PriorityRule = {
  office: string;
  /** '' | 'Fresh' | 'Change of Accn' */
  type: string;
  /** '' or a ground of application, e.g. 'Medical'. */
  ground?: string;
  /** Date of enrolment from / to (ISO yyyy-mm-dd), either may be blank. */
  enrolFrom?: string;
  enrolTo?: string;
};

export const PRIORITY_TYPES = ['', 'Change of Accn', 'Fresh'];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const d = (iso: string) => (ISO.test(iso) ? `${iso.slice(8, 10)}-${MON[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : iso);
const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();

/** Trimmed, with blanks for anything unset. */
export function cleanRule(r: Partial<Record<keyof PriorityRule, unknown>> | null | undefined): PriorityRule {
  return {
    office: String(r?.office ?? '').trim(),
    type: String(r?.type ?? ''),
    ground: String(r?.ground ?? '').trim(),
    enrolFrom: String(r?.enrolFrom ?? '').trim(),
    enrolTo: String(r?.enrolTo ?? '').trim(),
  };
}

/** Checks a rule; returns what is wrong with it, or ''. */
export function ruleProblem(r: PriorityRule): string {
  if (!PRIORITY_TYPES.includes(r.type)) return 'Type of application must be Change of Accn, Fresh or Any.';
  if (r.enrolFrom && !ISO.test(r.enrolFrom)) return 'Enrolment "from" date is not a valid date.';
  if (r.enrolTo && !ISO.test(r.enrolTo)) return 'Enrolment "to" date is not a valid date.';
  if (r.enrolFrom && r.enrolTo && r.enrolFrom > r.enrolTo) return 'Enrolment "from" date is after the "to" date.';
  return '';
}

export const ruleKey = (r: PriorityRule) => [norm(r.office), r.type, norm(r.ground), r.enrolFrom ?? '', r.enrolTo ?? ''].join('|');

/** Matches every applicant (all fields blank). */
export const isCatchAll = (r: PriorityRule) => !r.office && !r.type && !r.ground && !r.enrolFrom && !r.enrolTo;

/** "Enrolled 01-Jan-2005 to 31-Dec-2010", "Enrolled up to 31-Dec-2010", "" */
export function enrolText(r: PriorityRule): string {
  if (r.enrolFrom && r.enrolTo) return `Enrolled ${d(r.enrolFrom)} to ${d(r.enrolTo)}`;
  if (r.enrolTo) return `Enrolled up to ${d(r.enrolTo)}`;
  if (r.enrolFrom) return `Enrolled from ${d(r.enrolFrom)}`;
  return '';
}

/** "GE SHILLONG · Change of Accn · Medical · Enrolled up to 31-Dec-2010" */
export function ruleLabel(r: PriorityRule): string {
  return [r.office || 'Any office', r.type || 'Any type', r.ground || '', enrolText(r)].filter(Boolean).join(' · ');
}

export function matchesRule(r: PriorityRule, a: { officeName?: unknown; applicationType?: unknown; applicationGround?: unknown; dateOfEnrolment?: unknown; [k: string]: unknown }): boolean {
  if (r.office && norm(r.office) !== norm(a.officeName)) return false;
  if (r.type && r.type !== a.applicationType) return false;
  if (r.ground && norm(r.ground) !== norm(a.applicationGround || 'Regular')) return false;
  const doe = String(a.dateOfEnrolment ?? '');
  if ((r.enrolFrom || r.enrolTo) && !ISO.test(doe)) return false;
  if (r.enrolFrom && doe < r.enrolFrom) return false;
  if (r.enrolTo && doe > r.enrolTo) return false;
  return true;
}
