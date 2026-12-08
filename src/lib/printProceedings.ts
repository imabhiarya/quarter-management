import { api, type Row } from './api';
import { esc, printHtml, PAGE_BREAK } from './exporters';
import { fmtDate, isoDate } from './format';

type Appendix = {
  proceeding: Row;
  appendixA: { allotment: Row; quarter: Row | null; application: Row | null; boardRemarks: string }[];
  appendixB: Row[];
  /** Appendix B lists only the applicants selected for these proceedings (else the whole waiting list). */
  appendixBSelected?: boolean;
  appendixC: Row[];
  config: { organisation: string; office: string; address: string; letterheadAlign?: string };
  categories: string[];
  /** Appendix D: vacant quarters before the allotments of this board (location and type wise). */
  appendixD: Row[];
  /** Appendix E: the seniority list attached to these proceedings, in seniority order. */
  appendixE: Row[];
  seniorityOn?: string;
  /** Preview of a proceeding not yet saved: nothing is recorded; the appendices show what would print. */
  preview?: boolean;
  /** Blank format: the headings and empty rows only, with no data, to fill in by hand. */
  blank?: boolean;
};

export type ProceedingsParts = { proceedings: boolean; appendixA: boolean; appendixB: boolean; appendixC: boolean; appendixD: boolean; appendixE: boolean };

/* Appendix pages are A4 landscape (named page), the proceedings themselves portrait. */
const CSS = `
  @page{size:A4 portrait}
  @page appendix{size:A4 landscape}
  .appendix{page:appendix;font-size:9px;line-height:1.3}
  .appendix h2{font-size:13px;margin:0 0 2px;color:#7a1030;text-align:center;text-decoration:underline}
  .appendix .sub{text-align:center;font-size:10px;color:#444;margin-bottom:6px}
  .appendix h4{break-after:avoid;margin:8px 0 3px;font-size:10.5px;background:#f3e1e6;padding:2px 6px;border-left:3px solid #7a1030}
  .appendix table{width:100%;border-collapse:collapse;table-layout:auto}
  .appendix th,.appendix td{border:1px solid #999;padding:2px 4px;vertical-align:top;text-align:left}
  .appendix th{background:#f3e1e6;font-size:9px}
  .appendix tr{break-inside:avoid}
  .muted{color:#666}
  .sigs{display:flex;justify-content:space-between;gap:24px;margin-top:40px;font-size:10.5px}
  .sigs div{text-align:center;min-width:150px;border-top:1px solid #333;padding-top:2px}
  .letter{font-family:"Times New Roman",Times,serif;font-size:12.5px;line-height:1.45;color:#000}
  .letter .head{display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;margin-bottom:10px}
  .letter .restricted{text-align:center;font-weight:bold;text-decoration:underline}
  .letter .lieu{text-align:right}
  .letter .plain{width:100%;border-collapse:collapse}
  .letter .plain td{padding:4px;vertical-align:top;border:none}
  .letter .plain td.k{width:34%}
  .letter .plain td.c{width:16px;text-align:center}
  .letter .mem{margin:0 0 8px}
  .letter .body{margin-top:10px}
  .letter .sect{font-weight:bold;text-align:center;text-decoration:underline;margin:14px 0 8px}
  .letter .para{margin:6px 0;text-align:justify}
  .letter .num{margin:6px 0;text-align:justify;padding-left:24px;text-indent:-24px}
  .letter .sub2{margin:4px 0 4px 56px;text-indent:-40px;text-align:justify}
  .letter .rf{margin-top:28px;text-align:center;font-weight:bold;text-decoration:underline;font-size:11px}
  .fill{border-bottom:1px dotted #777;min-height:16px}`;

/** A blank entry in the blank format: shows as an empty space, not as a dash. */
const BLANK = ' ';
const v = (x: unknown) => (x === BLANK ? '&nbsp;' : x === undefined || x === null || x === '' ? '—' : esc(String(x)));
const d = (x: unknown) => (x === BLANK ? '&nbsp;' : x ? fmtDate(String(x)) : '—');
const rankName = (r: Row) => `${r.rank && r.rank !== 'Civilian' ? `${esc(r.rank)} ` : ''}${esc(r.name ?? r.allotteeName ?? '')}`;

const join = (...xs: unknown[]) => xs.filter((x) => x !== undefined && x !== null && x !== '').map((x) => esc(String(x))).join(' · ');

/** Cells holding everything entered on the individual application, in a fixed column order. */
const cells = {
  applicant: (a: Row) => `<td><b>${rankName(a)}</b><br>${join(a.serviceNo, a.trade)}${a.mobile ? `<br>${v(a.mobile)}` : ''}${a.email ? `<br>${v(a.email)}` : ''}</td>`,
  office: (a: Row) => `<td><b>${v(a.officeName)}</b><br>${join(a.station, a.subDivision) || '—'}</td>`,
  enrolment: (a: Row) => `<td><b>${d(a.dateOfEnrolment)}</b><br><span class="muted">Stn: ${d(a.dateOfJoiningStation)}${a.dateOfRetirement ? `<br>Retd: ${d(a.dateOfRetirement)}` : ''}</span></td>`,
  pay: (a: Row) => `<td>${join(a.payLevel, a.payCell && `Cell ${a.payCell}`)}${a.gradePay ? `<br>GP ₹${v(a.gradePay)}` : ''}<br>BP ₹${v(a.basicPay)}</td>`,
  accn: (a: Row) => {
    const change = a.applicationType === 'Change of Accn' ? `Change${a.changeReason ? ` (${esc(a.changeReason)})` : ''}` : a.applicationType === 'Mutual Exchange' ? 'Mutual Exchange' : 'Fresh';
    const where = join(a.accnPool, a.locationRequested);
    return `<td>Entitled: <b>${v(a.entitlement)}</b><br>Req: ${v(a.categoryRequested)}${where ? `<br>${where}` : ''}<br>${join(a.applicationGround || 'Regular')} · ${change}</td>`;
  },
  application: (a: Row) =>
    `<td>${v(a.applicationNo)}<br>${d(a.applicationDate)}${a.indApplicationNo ? `<br>Indl: ${v(a.indApplicationNo)} (${d(a.indApplicationDate)})` : ''}${a.forwardingLetterNo ? `<br>Ltr: ${v(a.forwardingLetterNo)} (${d(a.forwardingLetterDate)})` : ''}${a.forwardedBy ? `<br>Fwd: ${v(a.forwardedBy)}` : ''}</td>`,
  other: (a: Row) => {
    const ex =
      a.exServiceman === 'Yes'
        ? ['Ex-SM: Yes', join(a.exRank, a.exServiceNo), a.exFrom || a.exTo ? `${d(a.exFrom)} – ${d(a.exTo)}` : '', join(a.exPayLevel && `Last ${a.exPayLevel}`, a.exBasicPay && `₹${a.exBasicPay}`)].filter(Boolean).join('<br>')
        : 'Ex-SM: No';
    const prev = a.prevQuarterNo ? `<br>Prev: ${v(a.prevQuarterNo)} (${v(a.prevCategory)}) ${v(a.prevStation)}<br>${d(a.prevFrom)} – ${d(a.prevTo)}${a.prevReason ? ` · ${v(a.prevReason)}` : ''}${a.prevLocation ? `<br>Residing at: ${v(a.prevLocation)}` : ''}` : '';
    return `<td>${ex}${prev}</td>`;
  },
};
const APPLICANT_HEAD = '<th>Rank, Name &amp; Service No.</th><th>Office Name</th><th>Date of Enrolment</th><th>Pay</th><th>Accommodation Requested</th><th>Application</th>';
const applicantCells = (a: Row) => cells.applicant(a) + cells.office(a) + cells.enrolment(a) + cells.pay(a) + cells.accn(a) + cells.application(a);

function appendixA(data: Appendix): string {
  const rows = data.appendixA
    .map(({ allotment: al, quarter: q, application: a, boardRemarks }, i) => {
      // Applications removed since: fall back to what the allotment itself records.
      const app: Row = a ?? { id: 0, name: al.allotteeName, rank: al.rank, serviceNo: al.serviceNo, payLevel: al.payLevel, applicationNo: al.applicationNo };
      const allotted = `<td><b>${v(al.quarterNo)}</b> (${v(al.category)})<br>${join(q?.station ?? al.station, q?.subDivision ?? al.subDivision)}${q?.accnPool ? `<br>${v(q.accnPool)}` : ''}<br>Order ${v(al.orderNo)}<br>${d(al.allotmentDate)}<br>${d(al.fromDate)} – ${d(al.toDate)}${al.status && al.status !== 'Allotted' ? `<br><b>${v(al.status)}</b>` : al.occState === 'Occupied' ? `<br>Occupied${al.occupiedOn ? ` on ${d(al.occupiedOn)}` : ''}` : al.occState === 'Overdue' || al.occState === 'Not Taken Over' ? '<br><b>Not Taken Over (Rule 7 (1) SRO 308)</b>' : al.occState ? `<br>${v(al.occState)}` : ''}</td>`;
      return `<tr><td>${i + 1}</td>${applicantCells(app)}${allotted}<td>${boardRemarks ? esc(boardRemarks) : '&nbsp;'}</td>${cells.other(app)}</tr>`;
    })
    .join('');
  const remarks = data.proceeding.remarks ? `<p style="margin-top:6px"><b>Remarks by the Board:</b> <span style="white-space:pre-line">${esc(data.proceeding.remarks)}</span></p>` : '';
  return `<section class="appendix">
    <h2>APPENDIX 'A' — QUARTER ALLOTMENT</h2>
    <div class="sub">To proceedings No. ${v(data.proceeding.proceedingsNo)} dated ${d(data.proceeding.proceedingsDate)} · details as in Quarter Allotment on ${fmtDate(isoDate())}</div>
    <table><thead><tr><th>Sl.</th>${APPLICANT_HEAD}<th>Quarter Allotted</th><th style="min-width:110px">Remarks by the Board</th><th>Ex-SM / Previous Accn</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="10" style="text-align:center;padding:8px">No allotments have been added to these proceedings. Edit the proceedings and select the allotments under “Allotments Considered”.</td></tr>`}</tbody></table>
    ${remarks}
    ${signatures(data)}
  </section>`;
}

function appendixB(data: Appendix): string {
  const groups = new Map<string, Row[]>();
  for (const a of data.appendixB) groups.set(a.categoryRequested || '—', [...(groups.get(a.categoryRequested || '—') ?? []), a]);
  const pos = (t: string) => (data.categories.indexOf(t) + 1 || 99);
  const body = [...groups.entries()]
    .sort(([x], [y]) => pos(x) - pos(y) || x.localeCompare(y))
    .map(
      ([type, list]) => `<h4>${esc(type)} — ${list.length} applicant(s)</h4>
      <table><thead><tr><th>Sl.</th>${APPLICANT_HEAD}<th>Waiting</th>${data.appendixBSelected ? '<th style="min-width:110px">Remarks by the Board</th>' : ''}<th>Ex-SM / Previous Accn</th></tr></thead><tbody>${list
        .map((a, i) => `<tr><td>${i + 1}</td>${applicantCells(a)}<td>${a.priorityLabel ? `${v(a.priorityLabel)}<br>` : ''}${v(a.waitingDays)} days<br>${v(a.status)}</td>${data.appendixBSelected ? `<td>${a.boardRemarks ? esc(a.boardRemarks) : '&nbsp;'}</td>` : ''}${cells.other(a)}</tr>`)
        .join('')}</tbody></table>`,
    )
    .join('');
  return `<section class="appendix">
    <h2>APPENDIX 'B' — WAITING LIST</h2>
    <div class="sub">To proceedings No. ${v(data.proceeding.proceedingsNo)} dated ${d(data.proceeding.proceedingsDate)} · ${data.appendixBSelected ? 'waiting-list applicants considered by the Board' : 'applicants accepted in scrutiny and awaiting allotment, in waiting-list order'}, as on ${fmtDate(isoDate())}</div>
    ${body || '<p style="text-align:center">No applicants on the waiting list.</p>'}
    ${signatures(data)}
  </section>`;
}

function appendixC(data: Appendix): string {
  const rows = data.appendixC
    .map((a, i) => {
      const why = [a.rejectionReason && `<b>${esc(a.rejectionReason)}</b>`, (a.scrutinyRuleShort || a.scrutinyRule) && `Against ${esc(a.scrutinyRuleShort || a.scrutinyRule)}`, a.scrutinyPolicy && `<span class="muted">${esc(a.scrutinyPolicy)}</span>`, a.scrutinyDate && `on ${d(a.scrutinyDate)}`]
        .filter(Boolean)
        .join('<br>');
      return `<tr><td>${i + 1}</td>${applicantCells(a)}<td>${why || (a.status === 'Deleted' ? '<b>Application deleted</b>' : '—')}${a.status && !['Rejected', 'Deleted'].includes(a.status) ? `<br><b>Now: ${esc(a.status)}</b>` : ''}</td><td>${a.boardRemarks ? esc(a.boardRemarks) : '&nbsp;'}</td></tr>`;
    })
    .join('');
  return `<section class="appendix">
    <h2>APPENDIX 'C' — APPLICATIONS REJECTED</h2>
    <div class="sub">To proceedings No. ${v(data.proceeding.proceedingsNo)} dated ${d(data.proceeding.proceedingsDate)} · rejected applications considered by the Board, as on ${fmtDate(isoDate())}</div>
    <table><thead><tr><th>Sl.</th>${APPLICANT_HEAD}<th>Reason for Rejection / Rule</th><th style="min-width:110px">Remarks by the Board</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="9" style="text-align:center;padding:8px">No rejected applications have been added to these proceedings. Edit the proceedings and select them under “Rejected – Applications Considered”.</td></tr>`}</tbody></table>
    ${signatures(data)}
  </section>`;
}

/** Appendix D: vacant quarters before this board's allotments, one table per location, with a count by type. */
function appendixD(data: Appendix): string {
  const groups = new Map<string, Row[]>();
  for (const q of data.appendixD ?? []) groups.set(String(q.location || '—'), [...(groups.get(String(q.location || '—')) ?? []), q]);
  const total = (data.appendixD ?? []).length;
  const body = [...groups.entries()]
    .sort(([x], [y]) => x.localeCompare(y, 'en-GB'))
    .map(([location, list]) => {
      const byType = new Map<string, number>();
      for (const q of list) byType.set(String(q.category || '—'), (byType.get(String(q.category || '—')) ?? 0) + 1);
      const summary = [...byType.entries()].map(([t, n]) => `${esc(t)}: ${n}`).join(' · ');
      return `<h4>${esc(location)} — ${list.length} quarter(s) <span class="muted" style="font-weight:normal">(${summary})</span></h4>
      <table><thead><tr><th>Sl.</th><th>Quarter No.</th><th>Type</th><th>Station / Sub-Division</th><th>Accn Pool</th><th>Position before this board</th></tr></thead><tbody>${list
        .map((q, i) => `<tr><td>${i + 1}</td><td><b>${v(q.quarterNo)}</b></td><td>${v(q.category)}</td><td>${join(q.station, q.subDivision) || '—'}</td><td>${v(q.accnPool)}</td><td>${q.allottedInBoard ? `<b>Vacant – allotted in this board</b><br>${esc(String(q.allottedInBoard))}` : 'Vacant'}</td></tr>`)
        .join('')}</tbody></table>`;
    })
    .join('');
  return `<section class="appendix">
    <h2>APPENDIX 'D' — VACANT QUARTERS BEFORE ALLOTMENT</h2>
    <div class="sub">To proceedings No. ${v(data.proceeding.proceedingsNo)} dated ${d(data.proceeding.proceedingsDate)} · quarters vacant before the allotments made in these proceedings, location and type wise · total ${total}</div>
    ${body || '<p style="text-align:center">No vacant quarters were recorded for these proceedings.</p>'}
    ${signatures(data)}
  </section>`;
}

/** Appendix E: the seniority list attached to these proceedings, as on the day it was taken, grouped by accn type and pool. */
function appendixE(data: Appendix): string {
  const list = data.appendixE ?? [];
  const head = `<h2>APPENDIX 'E' — SENIORITY LIST (AS PER ALLOTMENT PRIORITY)</h2>
    <div class="sub">To proceedings No. ${v(data.proceeding.proceedingsNo)} dated ${d(data.proceeding.proceedingsDate)} · seniority by accn type and pool, then allotment priority, date of enrolment and date of application${data.seniorityOn ? ` · taken on ${d(data.seniorityOn)}` : ''}</div>`;
  if (!list.length) return `<section class="appendix">${head}<p style="text-align:center">No seniority list is attached to these proceedings.</p>${signatures(data)}</section>`;
  const groups = new Map<string, Row[]>();
  for (const a of list) {
    const k = `${a.categoryRequested || '—'} · ${a.accnPool || 'No pool'}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const body = [...groups.entries()]
    .map(
      ([k, items]) => `<h4>${esc(k)} — ${items.length} applicant(s)</h4>
      <table><thead><tr><th>Sr. No.</th><th>Rank, Name &amp; Service No.</th><th>Office Name</th><th>Date of Enrolment</th><th>Application</th><th>Allotment Priority</th><th>Pay Level</th><th>Location Applied For</th></tr></thead><tbody>${items
        .map((a) => `<tr><td class="center"><b>${v(a.seniorityNo)}</b></td><td><b>${rankName(a)}</b><br>${join(a.serviceNo, a.trade)}</td><td>${v(a.officeName)}</td><td>${d(a.dateOfEnrolment)}</td><td>${v(a.applicationNo)}<br>${d(a.applicationDate)}</td><td>${v(a.priorityLabel)}</td><td>${v(a.payLevel)}</td><td>${v(a.locationRequested)}</td></tr>`)
        .join('')}</tbody></table>`,
    )
    .join('');
  return `<section class="appendix">${head}${body}${signatures(data)}</section>`;
}

const BLANK_SUB = 'To proceedings No. ______________________ dated ______________________';
const APPLICANT_HEADINGS = ['Rank, Name &amp; Service No.', 'Office Name', 'Date of Enrolment', 'Pay', 'Accommodation Requested', 'Application'];

/** Blank form: a table with these headings and empty rows to be filled in by hand. */
function blankTable(headings: string[], rows: number, cls = ''): string {
  const head = headings.map((h) => `<th>${h}</th>`).join('');
  const body = Array.from({ length: rows }, () => `<tr style="height:26px">${headings.map(() => '<td>&nbsp;</td>').join('')}</tr>`).join('');
  return `<table${cls ? ` class="${cls}"` : ''}><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** One appendix in the blank format: the same title, headings and columns as the filled one, with no data. */
function blankAppendix(key: 'A' | 'B' | 'C' | 'D' | 'E', data: Appendix): string {
  const section = (title: string, body: string) => `<section class="appendix"><h2>${title}</h2><div class="sub">${BLANK_SUB}</div>${body}${signatures(data)}</section>`;
  if (key === 'A')
    return section("APPENDIX 'A' — QUARTER ALLOTMENT", blankTable(['Sl.', ...APPLICANT_HEADINGS, 'Quarter Allotted', 'Remarks by the Board', 'Ex-SM / Previous Accn'], 8));
  if (key === 'B')
    return section(
      "APPENDIX 'B' — WAITING LIST",
      (data.categories.length ? data.categories : ['Accn type']).map((cat) => `<h4>${esc(cat)} — ______ applicant(s)</h4>${blankTable(['Sl.', ...APPLICANT_HEADINGS, 'Waiting', 'Ex-SM / Previous Accn'], 5)}`).join(''),
    );
  if (key === 'C')
    return section("APPENDIX 'C' — APPLICATIONS REJECTED", blankTable(['Sl.', ...APPLICANT_HEADINGS, 'Reason for Rejection / Rule', 'Remarks by the Board'], 6));
  if (key === 'D')
    return section("APPENDIX 'D' — VACANT QUARTERS BEFORE ALLOTMENT", `<h4>Location: ______________________</h4>${blankTable(['Sl.', 'Quarter No.', 'Type', 'Station / Sub-Division', 'Accn Pool', 'Position before this board'], 8)}`);
  return section(
    "APPENDIX 'E' — SENIORITY LIST (AS PER ALLOTMENT PRIORITY)",
    `<h4>Accn type: ______________ · Pool: ______________</h4>${blankTable(['Sr. No.', 'Rank, Name &amp; Service No.', 'Office Name', 'Date of Enrolment', 'Application', 'Allotment Priority', 'Pay Level', 'Location Applied For'], 8)}`,
  );
}

function signatures(data: Appendix): string {
  const members: string[] = Array.isArray(data.proceeding.members) ? data.proceeding.members : [];
  return `<div class="sigs">${members.map((m) => `<div>${esc(m)}<br>(Member)</div>`).join('')}<div>${data.proceeding.presidingOfficer ? esc(data.proceeding.presidingOfficer) : '&nbsp;'}<br>(Presiding Officer)</div></div>`;
}

/** Main proceedings page, in the Board of Officers format: RESTRICTED, the particulars table, then the numbered text as typed. */
function mainProceedings(data: Appendix, parts: ProceedingsParts): string {
  const p = data.proceeding;
  const blank = !!data.blank;
  const banner = data.preview
    ? '<p style="color:#b00000;font-weight:bold;border:1px dashed #b00000;padding:4px 8px">PREVIEW – not saved. The appendices show what will be printed if these proceedings are saved with these entries.</p>'
    : '';
  const members: string[] = Array.isArray(p.members) ? p.members.filter((m) => m === BLANK || String(m ?? '').trim() !== '') : [];
  const rejected: Row[] = Array.isArray(p.rejections) ? p.rejections.filter(Boolean) : [];
  const refs = [
    parts.appendixA && "Appendix 'A' (Quarter Allotment)",
    parts.appendixB && "Appendix 'B' (Waiting List)",
    parts.appendixC && (rejected.length > 0 || blank) && "Appendix 'C' (Applications Rejected)",
    parts.appendixD && "Appendix 'D' (Vacant Quarters before Allotment)",
    parts.appendixE && "Appendix 'E' (Seniority List)",
  ].filter(Boolean).join(', ');

  // In the blank format every entry is a fill-in line; filled entries print as they are.
  const f = (html: string) => (blank ? `<div class="fill">${html}</div>` : html);
  const fillLines = (n: number) => Array.from({ length: n }, () => '<div class="fill" style="height:18px"></div>').join('');
  const multi = (x: unknown) => (x === BLANK ? '&nbsp;' : x ? `<span style="white-space:pre-line">${esc(String(x))}</span>` : '—');
  const row = (label: string, value: string) => `<tr><td class="k">${label}</td><td class="c">:</td><td>${value}</td></tr>`;
  const sect = (title: string) => `<p class="sect">${title}</p>`;
  const memberLines = members.length ? members.map((m, i) => `<div class="mem">${f(`${i + 1}. ${v(m)}`)}</div>`).join('') : f('—');
  const numberOf = (x: unknown) => String(x ?? '').trim();

  /** Each line of an entered text is a paragraph: "1." lines hang, "(2.1)" lines are indented, other lines are plain. */
  const paras = (text: unknown, blankLines: number) => {
    if (blank) return fillLines(blankLines);
    const lines = numberOf(text).split('\n').map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return '<p class="muted">—</p>';
    return lines
      .map((l) => (/^\(\d+(\.\d+)?\)/.test(l) ? `<p class="sub2">${esc(l)}</p>` : /^\d+[.)]/.test(l) ? `<p class="num">${esc(l)}</p>` : `<p class="para">${esc(l)}</p>`))
      .join('');
  };

  const remarksHtml = blank
    ? `<p class="num"><b>Remarks by the Board:</b></p>${fillLines(2)}`
    : p.remarks
      ? `<p class="num"><b>Remarks by the Board:</b></p><p class="para" style="white-space:pre-line">${esc(String(p.remarks))}</p>`
      : '';

  return `<div class="letter">
    ${banner}
    <div class="head"><span></span><span class="restricted">RESTRICTED</span><span class="lieu">${p.inLieuOf ? `In lieu of ${v(p.inLieuOf)}` : ''}</span></div>
    <table class="plain">
      ${row('Proceedings No. and date', blank ? f('&nbsp;') : f(`${v(p.proceedingsNo)}, dated ${d(p.proceedingsDate)}`))}
      ${row('Proceedings of a', f(v(p.proceedingType)))}
      ${row('Assembled at', f(v(p.assembledAt)))}
      ${row('On the day of', f(v(p.onDay)))}
      ${row('By the order of', f(multi(p.authority)))}
      ${row('For the purpose of', f(multi(p.purpose)))}
      ${row('Presiding Officer', f(v(p.presidingOfficer)))}
      ${row('Members', memberLines)}
    </table>
    <div class="body">
      ${paras(p.opening, 3)}
      ${sect('FINDINGS OF THE BOARD')}
      ${paras(p.findings, 4)}
      ${sect('RECOMMENDATIONS OF THE QUARTERING COMMITTEE')}
      ${paras(p.recommendations, 6)}
      ${remarksHtml}
      ${refs ? `<p class="muted" style="font-size:10.5px;margin-top:10px">Enclosures: ${refs}.</p>` : ''}
    </div>
    ${signatures(data)}
    <div class="rf">RESTRICTED</div>
  </div>`;
}

/** Fetches live data and prints the selected parts of a proceeding. */
export async function printProceedingsDoc(id: number, parts: ProceedingsParts) {
  printAppendix(await api<Appendix>(`/proceedings/${id}/appendix`), parts);
}

/** Prints the selected parts as they would be if this draft were saved now (nothing is saved). */
export async function printProceedingsPreview(draft: Partial<Row>, parts: ProceedingsParts) {
  printAppendix(await api<Appendix>('/proceedings/appendix-preview', { method: 'POST', body: draft }), parts);
}

/** Blank format: the proceedings and the chosen appendices as empty forms, with no data, to fill in by hand. */
export async function printProceedingsBlank(parts: ProceedingsParts) {
  // Only the configuration (organisation, categories) is needed from the server; no records are read into the form.
  const base = await api<Appendix>('/proceedings/appendix-preview', { method: 'POST', body: {} });
  const blankProceeding: Row = {
    id: 0,
    proceedingsNo: BLANK,
    proceedingsDate: BLANK,
    inLieuOf: 'IAFD-931',
    proceedingType: BLANK,
    assembledAt: BLANK,
    onDay: BLANK,
    authority: BLANK,
    purpose: BLANK,
    presidingOfficer: BLANK,
    members: [BLANK, BLANK, BLANK],
    opening: BLANK,
    findings: BLANK,
    recommendations: BLANK,
    allotments: [],
    rejections: [],
    waitingList: [],
    remarks: '',
  };
  printAppendix({ ...base, blank: true, preview: false, proceeding: blankProceeding, appendixA: [], appendixB: [], appendixBSelected: false, appendixC: [], appendixD: [], appendixE: [], seniorityOn: '' }, parts);
}

function printAppendix(data: Appendix, parts: ProceedingsParts) {
  // Proceedings and each appendix are separate pages (PAGE_BREAK splits them in the preview and in print).
  const part = (key: 'A' | 'B' | 'C' | 'D' | 'E', filled: (x: Appendix) => string) => (data.blank ? blankAppendix(key, data) : filled(data));
  const html = [
    parts.proceedings && mainProceedings(data, parts),
    parts.appendixA && part('A', appendixA),
    parts.appendixB && part('B', appendixB),
    parts.appendixC && part('C', appendixC),
    parts.appendixD && part('D', appendixD),
    parts.appendixE && part('E', appendixE),
  ].filter(Boolean).join(PAGE_BREAK);
  const title = data.blank ? 'Blank format – Proceedings' : data.preview ? 'Preview – Proceedings' : `Proceedings ${data.proceeding.proceedingsNo}`;
  printHtml(title, `<style>${CSS}</style>${html}`);
}
