import { useState } from 'react';

/** One rule / para / sub-rule of a policy, as read from its PDF. */
export type PolicyPara = { rule: string; para: string; title: string; text: string };
export const paraRef = (p: PolicyPara) => `Rule ${p.rule}${p.para ? (p.para.startsWith('(') ? p.para : ` – ${p.para}`) : ''}`;
/** First ~n characters, cut at a word. */
export function brief(t: string, n = 200): string {
  const s = t.replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  return `${cut.slice(0, cut.lastIndexOf(' ') > n * 0.6 ? cut.lastIndexOf(' ') : n).replace(/[,;:\s]+$/, '')}…`;
}

/**
 * Tick boxes for the rules of a policy, grouped rule-wise with each para / sub-rule on its own
 * (Rule 3(1), Rule 3(2) …). Each shows the opening of its text as in the PDF; "more" shows all of it.
 */
export function RuleChooser({ rules, paras, chosen, onToggle }: { rules: string[]; paras?: PolicyPara[]; chosen: string[]; onToggle: (r: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const needle = q.trim().toLowerCase();
  const items = rules
    .map((r, i) => ({ r, i, p: paras?.[i] }))
    .filter((x) => !needle || (x.p ? `${paraRef(x.p)} ${x.p.title} ${x.p.text}` : x.r).toLowerCase().includes(needle));

  const groups: { key: string; head: string; items: typeof items }[] = [];
  for (const x of items) {
    const key = x.p?.rule ?? '';
    const g = groups[groups.length - 1];
    if (g && g.key === key) g.items.push(x);
    else groups.push({ key, head: x.p ? `Rule ${x.p.rule} – ${x.p.title}` : '', items: [x] });
  }
  const flip = (i: number) => setOpen((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <div>
      <input
        type="search"
        className="input mb-2 h-9 text-sm"
        placeholder={paras ? 'Search rule / para, e.g. 4(1) or licence fee' : 'Search rules'}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Search rules"
      />
      <div className="max-h-80 overflow-y-auto rounded-md border border-slate-100 pr-1">
        {!items.length && <p className="px-2 py-3 text-sm text-slate-500">No rule matches “{q}”.</p>}
        {groups.map((g) => {
          const ticked = g.items.filter((x) => chosen.includes(x.r)).length;
          return (
            <div key={`${g.key}-${g.items[0].i}`}>
              {g.head && (
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-brand-100 bg-brand-50 px-2 py-1 text-xs font-bold text-brand-800">
                  <span>{g.head}</span>
                  {ticked > 0 && <span className="rounded-full bg-brand-700 px-1.5 text-[11px] text-white">{ticked}</span>}
                </div>
              )}
              <ul className="space-y-0.5 py-1">
                {g.items.map(({ r, i, p }) => {
                  const full = p ? p.text : r;
                  const long = full.length > 200;
                  return (
                    <li key={i}>
                      <label className={`flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-brand-50 ${chosen.includes(r) ? 'bg-brand-50' : ''}`}>
                        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-700" checked={chosen.includes(r)} onChange={() => onToggle(r)} />
                        <span className="min-w-0">
                          {p && <b className="mr-1 whitespace-nowrap text-brand-800">{paraRef(p)}</b>}
                          {open.has(i) || !long ? full : brief(full)}
                          {long && (
                            <button type="button" className="ml-1 text-xs font-semibold text-blue-700 underline" onClick={(e) => (e.preventDefault(), flip(i))}>
                              {open.has(i) ? 'less' : 'more'}
                            </button>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
