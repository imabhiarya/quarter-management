/** Grounds of a retention / extension case. "Other" is followed by the typed grounds, shown as "Other – …". */
export const groundsLabel = (r: Record<string, unknown>) => {
  const reason = String(r.reason ?? '');
  const other = String(r.reasonOther ?? '').trim();
  return reason === 'Other' && other ? `Other – ${other}` : reason;
};
