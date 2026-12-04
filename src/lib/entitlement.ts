/**
 * Entitlement to a type of residence, as per Rule 4 (Classification of residences) of SRO 308:
 * an officer is eligible for the type whose Grade Pay (or, above Grade Pay, Basic Pay) band
 * they fall in.
 *
 * Shared by the server (scrutiny) and the browser (New Application), so it has no imports.
 * The table is read from the uploaded SRO 308 PDF where possible; RULE4_DEFAULT is the same
 * table as printed in the Amended SRO 308, used when a policy has no readable table.
 */

export type EntRow = {
  /** As printed in the table, e.g. "II", "IV (Spl)", "V-A(D-II)". */
  label: string;
  /** Lowest Grade Pay / Basic Pay of the band (₹). */
  min: number;
  basis: 'gradePay' | 'basicPay';
};

export const RULE4_DEFAULT: EntRow[] = [
  { label: 'I', min: 1300, basis: 'gradePay' },
  { label: 'II', min: 1900, basis: 'gradePay' },
  { label: 'III', min: 4200, basis: 'gradePay' },
  { label: 'IV', min: 5400, basis: 'gradePay' },
  { label: 'IV (Spl)', min: 6600, basis: 'gradePay' },
  { label: 'V-A(D-II)', min: 7600, basis: 'gradePay' },
  { label: 'V-B(D-I)', min: 8700, basis: 'gradePay' },
  { label: 'VI-A(C-II)', min: 10000, basis: 'gradePay' },
  { label: 'VI-B(C-I)', min: 67000, basis: 'basicPay' },
  { label: 'VII', min: 75000, basis: 'basicPay' },
  { label: 'VIII', min: 80000, basis: 'basicPay' },
];

/** Pay level (7th CPC) → grade pay (6th CPC), as per the 7th CPC pay matrix concordance. */
const GRADE_PAY: Record<string, string> = {
  '1': '1800', '2': '1900', '3': '2000', '4': '2400', '5': '2800', '6': '4200', '7': '4600', '8': '4800',
  '9': '5400', '10': '5400', '11': '6600', '12': '7600', '13': '8700', '13A': '8900', '14': '10000',
};
export function gradePayFor(payLevel?: unknown): string {
  const k = String(payLevel ?? '').toUpperCase().replace(/^L-?\s*/, '').trim();
  return GRADE_PAY[k] ?? '';
}

// A table row starts with the type: VIII, VII, VI-A(C-II), V-B(D-I), IV (Spl), III, II, I …
const ROW = /^((?:VIII|VII|VI|V|IV|III|II|I)(?:\s*\(\s*spl\s*\)|\s*-\s*[AB](?:\s*\(\s*[A-Z]\s*-?\s*[IV]+\s*\))?)?)\s+(.*\d.*)$/i;

/**
 * Reads the Rule 4 table out of the policy text. Only the lowest amount of each band is kept,
 * which makes it tolerant of typing errors in the printed table (e.g. "Rs 400" for Rs 2,400).
 */
export function parseRule4(text: string): EntRow[] | null {
  const start = text.search(/classification\s+of\s+residences/i);
  if (start < 0) return null;
  let seg = text.slice(start);
  const end = seg.search(/\(\s*2\s*\)\s*save\s+as\s+otherwise|type\s+of\s+hostel/i);
  if (end > 0) seg = seg.slice(0, end);
  const rows: EntRow[] = [];
  for (const raw of seg.split(/\r?\n/)) {
    const m = raw.trim().match(ROW);
    if (!m) continue;
    const amounts = (m[2].replace(/rs\.?/gi, ' ').match(/\d{1,3}(?:,\d{3})+|\d+/g) ?? []).map((n) => Number(n.replace(/,/g, ''))).filter((n) => n >= 1000);
    if (!amounts.length) continue;
    const min = Math.min(...amounts);
    rows.push({ label: m[1].replace(/\s+/g, ' ').replace(/\(\s*spl\s*\)/i, '(Spl)').replace(/\s*-\s*/g, '-').trim(), min, basis: min >= 20000 ? 'basicPay' : 'gradePay' });
  }
  return rows.length >= 4 ? rows : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const typeName = (label: string) => `Type ${label}`;
/** "IV (Spl)" → "IV", "V-A(D-II)" → "V-A". */
const root = (label: string) => label.replace(/\s*\(.*$/, '').trim();

function categoryOf(label: string, categories: string[]): string | undefined {
  const wanted = [norm(typeName(label)), norm(typeName(root(label)))];
  return categories.find((c) => wanted.includes(norm(c)));
}

export type Entitlement = {
  /** Row of the Rule 4 table the officer falls in (null when pay is not recorded). */
  row: EntRow | null;
  /** Type as per Rule 4, e.g. "Type II", "Type V-A(D-II)". */
  type: string;
  /** Highest quarter category kept at this station that the officer is eligible for. */
  category: string;
  /** e.g. "GP ₹2,000" or "L-3 (GP ₹2,000)". */
  basis: string;
};

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export function entitlementOf(
  rows: EntRow[],
  app: { gradePay?: unknown; basicPay?: unknown; payLevel?: unknown; [k: string]: unknown },
  categories: string[] = [],
): Entitlement {
  const table = rows.length ? rows : RULE4_DEFAULT;
  const recordedGp = Number(String(app.gradePay ?? '').replace(/[^\d]/g, ''));
  const gp = recordedGp || Number(gradePayFor(app.payLevel)) || 0;
  const bp = Number(String(app.basicPay ?? '').replace(/[^\d]/g, '')) || 0;

  let idx = -1;
  let basis = '';
  if (gp) {
    table.forEach((r, i) => { if (r.basis === 'gradePay' && r.min <= gp) idx = i; });
    basis = recordedGp ? `GP ${rupees(gp)}` : `${String(app.payLevel)} (GP ${rupees(gp)})`;
  } else if (bp) {
    table.forEach((r, i) => { if (r.basis === 'basicPay' && r.min <= bp) idx = i; });
    basis = `BP ${rupees(bp)}`;
  }
  if (idx < 0) return { row: null, type: '', category: '', basis };

  const row = table[idx];
  // A type this station does not keep (e.g. V-A): eligible for the highest type below it that it does.
  let category = '';
  if (!categories.length) category = typeName(root(row.label));
  else for (let i = idx; i >= 0 && !category; i--) category = categoryOf(table[i].label, categories) ?? '';
  return { row, type: typeName(row.label), category, basis };
}
