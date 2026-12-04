import type { Row } from '../lib/api';
import { fmtGradePay } from '../lib/format';

const rupees = (n: unknown) => (n === undefined || n === null || n === '' ? '' : `₹${Number(n).toLocaleString('en-IN')}`);

/** "GP ₹4,200 · BP ₹52,000" for an application (blank parts left out). */
export function payDetail(r: Row): string {
  return [r.gradePay ? `GP ${fmtGradePay(r.gradePay)}` : '', r.basicPay ? `BP ${rupees(r.basicPay)}` : ''].filter(Boolean).join(' · ');
}

/** Pay level with grade pay and basic pay, as plain text (exports, CSV). */
export function payText(r: Row): string {
  return [r.payLevel ?? '', payDetail(r)].filter(Boolean).join(' · ');
}

/** Pay level, with grade pay and basic pay on a second line. */
export function PayInfo({ row }: { row: Row }) {
  const detail = payDetail(row);
  return (
    <span className="whitespace-nowrap">
      {row.payLevel || '—'}
      {detail && <span className="block text-xs text-slate-600">{detail}</span>}
    </span>
  );
}
