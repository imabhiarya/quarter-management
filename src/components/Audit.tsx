/**
 * Audit / RTI / FS / CP GRAM cases: the reply window and the appendix-style print of a reply.
 */
import { useEffect, useState } from 'react';
import { Printer, Save } from 'lucide-react';
import { api, type Page, type Row } from '../lib/api';
import { signatureDataUrl, type Signatory } from '../lib/printAllotmentLetter';
import { useToast } from '../lib/context';
import { esc, printHtml } from '../lib/exporters';
import { fmtDate, isoDate } from '../lib/format';
import { Button, Label, Modal, Select } from './ui';
import { DocumentsInput, ParaRepliesInput, type DocRow, type ParaReply } from './Form';

export const AUDIT_STATUSES = ['Pending', 'Under Process', 'Replied', 'Closed'];

/** "RTI · External · from PIO, CPIO …" */
export const auditHeading = (r: Row) => `${r.refType ?? ''}${r.source ? ` · ${r.source}` : ''}${r.office ? ` · ${r.office}` : ''}${r.receivedFrom ? ` · from ${r.receivedFrom}` : ''}`;

/** Days left to reply (negative = overdue), or null when not pending / no due date. */
export function daysToReply(r: Row): number | null {
  if (!r.dueDate || !['Pending', 'Under Process'].includes(r.status)) return null;
  return Math.round((new Date(r.dueDate).getTime() - new Date(isoDate()).getTime()) / 86400000);
}

/* ------------------------------------------------------------------ */
/* Print options: appendix heading and signature                       */
/* ------------------------------------------------------------------ */

export type AuditPrintOptions = { appendix: string; sign: boolean; signatoryId: string };
const OPTS_KEY = 'awas.auditPrint';
export function lastPrintOptions(): AuditPrintOptions {
  try {
    const o = JSON.parse(localStorage.getItem(OPTS_KEY) ?? '{}');
    return { appendix: typeof o.appendix === 'string' ? o.appendix : "Appendix 'A'", sign: o.sign !== false, signatoryId: String(o.signatoryId ?? '') };
  } catch {
    return { appendix: "Appendix 'A'", sign: true, signatoryId: '' };
  }
}
const savePrintOptions = (o: AuditPrintOptions) => {
  try {
    localStorage.setItem(OPTS_KEY, JSON.stringify(o));
  } catch {
    /* not remembered – fine */
  }
};

type Prepared = { appendix: string; signature: string; signatureAlign: string };

/**
 * Turns the options into what the print needs. The signatory is read fresh from Settings → Signatories
 * at print time, so a changed name, designation or signature image shows on every print.
 */
async function prepare(o: AuditPrintOptions): Promise<Prepared> {
  const cfg = await api<{ signatureAlign?: string }>('/config').catch((): { signatureAlign?: string } => ({}));
  let signature = '';
  if (o.sign && o.signatoryId) {
    const sig = await api<Signatory>(`/c/signatories/${o.signatoryId}`).catch(() => null);
    if (sig) {
      const img = sig.signature?.fileId ? await signatureDataUrl(sig.signature.fileId) : null;
      signature = `<div class="sigb">${img ? `<img src="${img}" alt="">` : '<div class="blank"></div>'}(${esc(sig.name)})<br>${esc(sig.designation)}${sig.forLine ? `<br>${esc(sig.forLine)}` : ''}</div>`;
    }
  } else if (o.sign) {
    signature = '<div class="sigb"><div class="blank"></div>(Signature)</div>';
  }
  return { appendix: o.appendix.trim(), signature, signatureAlign: cfg.signatureAlign === 'left' ? 'flex-start' : 'flex-end' };
}

const PRINT_EXTRA_CSS = `
  .apx{font-weight:700;font-size:13px;text-decoration:underline;margin-bottom:6px}
  .sigrow{display:flex;margin-top:40px}
  .sigb{width:max-content;min-width:200px;text-align:center}
  .sigb img{display:block;max-height:60px;max-width:200px;margin:0 auto 2px}
  .sigb .blank{height:48px}`;
const signatureRow = (p: Prepared) => (p.signature ? `<div class="sigrow" style="justify-content:${p.signatureAlign}">${p.signature}</div>` : '');

/** Asks for the appendix heading and whether / who signs, then prints. */
export function AuditPrintModal({ title, onPrint, onClose }: { title: string; onPrint: (o: AuditPrintOptions) => Promise<void>; onClose: () => void }) {
  const toast = useToast();
  const [o, setO] = useState<AuditPrintOptions>(lastPrintOptions);
  const [sigs, setSigs] = useState<Signatory[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Page<Signatory>>('/c/signatories', { query: { status: 'Active', pageSize: 'all' } })
      .then((p) => {
        setSigs(p.rows);
        setO((cur) => (cur.signatoryId && p.rows.some((x) => String(x.id) === cur.signatoryId) ? cur : { ...cur, signatoryId: p.rows[0] ? String(p.rows[0].id) : '' }));
      })
      .catch(() => setSigs([]));
  }, []);
  const chosen = sigs?.find((x) => String(x.id) === o.signatoryId);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon={Printer}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                savePrintOptions(o);
                await onPrint(o);
                onClose();
              } catch (e) {
                toast.error(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Print
          </Button>
        </>
      }
    >
      <Label htmlFor="ap-appendix">Heading at the top (instead of the office name)</Label>
      <input id="ap-appendix" className="input" value={o.appendix} placeholder="e.g. Appendix 'A'  (leave blank for none)" onChange={(e) => setO({ ...o, appendix: e.target.value })} />
      <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
        <input type="checkbox" className="size-4 accent-brand-700" checked={o.sign} onChange={(e) => setO({ ...o, sign: e.target.checked })} />
        Signature required at the bottom
      </label>
      {o.sign && (
        <div className="mt-2 pl-6">
          <Label htmlFor="ap-sig">Signing authority</Label>
          {sigs === null ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : sigs.length ? (
            <>
              <Select id="ap-sig" value={o.signatoryId} onChange={(v) => setO({ ...o, signatoryId: v })} options={sigs.map((x) => ({ value: String(x.id), label: `${x.name} – ${x.designation}` }))} />
              <p className="mt-1 text-xs text-slate-500">
                {chosen?.signature?.fileId ? 'Their uploaded signature image is printed.' : 'No signature image uploaded – a blank space is left to sign.'} Names, designations and signature images come from <b>Settings → Signatories</b>; a change there shows on every print.
              </p>
            </>
          ) : (
            <p className="text-sm text-amber-800">No signatory set up. Add one under <b>Settings → Signatories</b>; until then a blank space is left to sign.</p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Reply window: the observations are shown as received; type a reply against each, plus the covering reply. */
export function AuditReplyModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [points, setPoints] = useState<ParaReply[]>(Array.isArray(row.points) ? row.points : []);
  const [replyText, setReplyText] = useState<string>(row.replyText ?? '');
  const [replyNo, setReplyNo] = useState<string>(row.replyNo ?? '');
  const [replyDate, setReplyDate] = useState<string>(row.replyDate ?? isoDate());
  const [repliedBy, setRepliedBy] = useState<string>(row.repliedBy ?? '');
  const [replyDocuments, setReplyDocuments] = useState<DocRow[]>(Array.isArray(row.replyDocuments) ? row.replyDocuments : []);
  const [status, setStatus] = useState<string>(['Replied', 'Closed'].includes(row.status) ? row.status : 'Replied');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pendingParas = points.filter((p) => !p.reply.trim()).length;

  const save = async (print = false) => {
    if (['Replied', 'Closed'].includes(status)) {
      if (!replyDate) return setError('Enter the date of the reply.');
      if (!replyText.trim() && points.every((p) => !p.reply.trim())) return setError('Write the reply (para-wise, or the covering reply).');
    }
    setBusy(true);
    setError('');
    try {
      const saved = await api<Row>(`/c/audits/${row.id}`, { method: 'PUT', body: { points, replyText, replyNo, replyDate, repliedBy, replyDocuments, status } });
      toast.success(`Reply saved for ${row.auditNo}.`);
      onDone();
      if (print) printAuditReply(saved, lastPrintOptions()).catch(toast.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Reply – ${row.auditNo}`}
      wide
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button icon={Printer} loading={busy} onClick={() => save(true)}>Save &amp; Print</Button>
          <Button variant="primary" icon={Save} loading={busy} onClick={() => save(false)}>Save Reply</Button>
        </>
      }
    >
      <div className="mb-4 grid gap-x-6 gap-y-1 rounded-lg bg-slate-50 px-4 py-3 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2 text-base font-semibold text-slate-900">{row.subject}</div>
        <div>Type: <b>{row.refType}</b> · <b>{row.source}</b>{row.office && <> · Office / Section: <b>{row.office}</b></>}</div>
        <div>Received from: <b>{row.receivedFrom}</b></div>
        <div>Ref: <b>{row.referenceNo || '—'}</b>{row.referenceDate ? ` dated ${fmtDate(row.referenceDate)}` : ''}</div>
        <div>Received on: <b>{fmtDate(row.receivedDate)}</b>{row.dueDate ? <> · Reply due by <b>{fmtDate(row.dueDate)}</b></> : ''}</div>
        {row.applicantName && <div className="sm:col-span-2">Applicant / Complainant: <b>{row.applicantName}</b></div>}
      </div>

      <div className="mb-1 flex items-center justify-between">
        <Label>Para-wise Reply</Label>
        {points.length > 0 && <span className={`text-xs font-semibold ${pendingParas ? 'text-amber-700' : 'text-green-700'}`}>{pendingParas ? `${pendingParas} para(s) without reply` : 'All paras replied'}</span>}
      </div>
      <ParaRepliesInput value={points} onChange={setPoints} replyOnly />

      <div className="mt-4">
        <Label htmlFor="aud-reply">Covering Reply / Remarks</Label>
        <textarea id="aud-reply" className="input" rows={4} value={replyText} placeholder="Covering letter text, or the whole reply if not para-wise" onChange={(e) => setReplyText(e.target.value)} />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <div><Label htmlFor="aud-rno">Reply Letter No.</Label><input id="aud-rno" className="input" value={replyNo} onChange={(e) => setReplyNo(e.target.value)} /></div>
        <div><Label htmlFor="aud-rdate" required>Reply Date</Label><input id="aud-rdate" type="date" className="input" value={replyDate} onChange={(e) => setReplyDate(e.target.value)} /></div>
        <div><Label htmlFor="aud-rby">Replied By</Label><input id="aud-rby" className="input" placeholder="Name & designation" value={repliedBy} onChange={(e) => setRepliedBy(e.target.value)} /></div>
        <div><Label htmlFor="aud-status">Status</Label><Select id="aud-status" value={status} onChange={setStatus} options={AUDIT_STATUSES} /></div>
      </div>
      <div className="mt-3">
        <Label>Enclosures – documents sent with the reply</Label>
        <p className="mb-1 text-xs text-slate-500">Upload each document (PDF / JPG / PNG). They are listed under “Encl:-” at the foot of the printed reply.</p>
        <DocumentsInput field={{ name: 'replyDocuments', label: 'Enclosures', addLabel: 'Add Enclosure' }} value={replyDocuments} onChange={setReplyDocuments} />
      </div>
      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </Modal>
  );
}

const CSS = `
  @page{size:A4 portrait}
  body{font-size:11.5px;line-height:1.45}
  .anx{text-align:right;font-weight:700;text-decoration:underline}
  h1{font-size:14px;text-align:center;text-decoration:underline;margin:6px 0 10px;color:#000}
  table{width:100%;border-collapse:collapse;margin:6px 0}
  td,th{border:1px solid #777;padding:4px 6px;vertical-align:top;text-align:left}
  th{background:#f3e1e6}
  td.l{width:22%;font-weight:700;background:#fafafa}
  .paras td{white-space:pre-line}
  .paras th:first-child,.paras td:first-child{width:46px;text-align:center}
  .cover{margin-top:10px;white-space:pre-line}
  .encl{margin-top:10px} .encl ol{margin:2px 0 0;padding-left:22px}
  .sig{margin-top:44px;display:flex;justify-content:flex-end}
  .sig div{text-align:center;min-width:220px;border-top:1px solid #333;padding-top:3px}`;

/** "Encl:-" with the documents uploaded with the reply, numbered (nothing if none). */
function enclosures(list: unknown, tag?: (d: DocRow) => string): string {
  const docs = (Array.isArray(list) ? (list as DocRow[]) : []).filter((d) => d.fileId || d.description);
  if (!docs.length) return '';
  return `<div class="encl"><b>Encl:-</b><ol>${docs.map((d) => `<li>${esc(d.description || d.fileName || 'Document')}${tag ? tag(d) : ''}</li>`).join('')}</ol></div>`;
}

/**
 * List print of the register (as filtered): one row per para –
 * S.No | Audit Observation (with who raised it and their ref., e.g. RTI No.) | Reply by this Office | Remarks,
 * then the documents sent with the replies as enclosures.
 */
export async function printAuditList(rows: Row[], subtitle: string, options: AuditPrintOptions = lastPrintOptions()) {
  const pr = await prepare(options);
  const v = (x: unknown) => (x === undefined || x === null || x === '' ? '' : esc(String(x)));
  // "RTI – RTI No. 45/2026" reads twice: drop the type when the reference already starts with it.
  const ref = (r: Row) => (r.referenceNo ? (String(r.referenceNo).toLowerCase().startsWith(String(r.refType ?? '').toLowerCase()) ? v(r.referenceNo) : `${v(r.refType)} – ${v(r.referenceNo)}`) : v(r.refType));
  const raisedBy = (r: Row) =>
    `<b>${ref(r)}</b>${r.referenceDate ? ` dt ${fmtDate(r.referenceDate)}` : ''}<br><span class="muted">${v(r.receivedFrom)}${r.office ? `, ${v(r.office)}` : ''} (${v(r.source)})${r.applicantName ? ` · ${v(r.applicantName)}` : ''} · Our ref ${v(r.auditNo)}</span>`;
  const replyRef = (r: Row) => (r.replyDate ? `<br><span class="muted">Reply ${r.replyNo ? `${v(r.replyNo)} ` : ''}dt ${fmtDate(r.replyDate)}</span>` : '');
  let sl = 0;
  const encl: { d: DocRow; r: Row }[] = [];
  const body = rows
    .map((r) => {
      const points: ParaReply[] = Array.isArray(r.points) && r.points.length ? r.points : [{ observation: r.subject ?? '', reply: r.replyText ?? '', remarks: '' }];
      for (const d of Array.isArray(r.replyDocuments) ? (r.replyDocuments as DocRow[]) : []) if (d.fileId || d.description) encl.push({ d, r });
      return points
        .map((p, i) => {
          sl++;
          const head = i === 0 ? `${raisedBy(r)}<div class="subj">${v(r.subject)}</div>` : '';
          const pending = !p.reply && ['Pending', 'Under Process'].includes(r.status);
          const remarks = [p.remarks, i === 0 && r.remarks].filter(Boolean).map((x) => v(x)).join('<br>');
          return `<tr><td class="c">${sl}</td><td>${head}${points.length > 1 || r.points?.length ? `<div>${points.length > 1 ? `<b>Para ${i + 1}:</b> ` : ''}${v(p.observation)}</div>` : ''}</td><td>${p.reply ? v(p.reply) : pending ? '<i>Reply pending</i>' : ''}${i === points.length - 1 ? replyRef(r) : ''}</td><td>${remarks || (pending ? `<span class="muted">${v(r.status)}${r.dueDate ? `, due ${fmtDate(r.dueDate)}` : ''}</span>` : '')}</td></tr>`;
        })
        .join('');
    })
    .join('');
  const html = `<style>
    @page{size:A4 portrait} body{font-size:11px;line-height:1.4}
    h1{font-size:14px;text-align:center;text-decoration:underline;margin:6px 0 2px;color:#000} .sub{text-align:center;font-size:10.5px;color:#444;margin-bottom:8px}
    table{width:100%;border-collapse:collapse} th,td{border:1px solid #777;padding:4px 6px;vertical-align:top;text-align:left;white-space:pre-line}
    th{background:#f3e1e6} td.c{text-align:center;width:40px} .muted{color:#555;font-size:10px} .subj{margin:2px 0 4px;font-style:italic}
    .encl{margin-top:12px} .encl ol{margin:2px 0 0;padding-left:22px}${PRINT_EXTRA_CSS}
  </style>
    ${pr.appendix ? `<div class="apx">${esc(pr.appendix)}</div>` : ''}
    <h1>AUDIT / RTI / GRIEVANCE OBSERVATIONS AND REPLIES</h1>
    ${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ''}
    <table><thead><tr><th style="width:40px">S.No</th><th style="width:38%">Audit Observation / Query<br><span class="muted">(raised by, their ref. – e.g. RTI No.)</span></th><th>Reply by this Office</th><th style="width:16%">Remarks</th></tr></thead>
    <tbody>${body || '<tr><td colspan="4" style="text-align:center;padding:10px">No records</td></tr>'}</tbody></table>
    ${encl.length ? `<div class="encl"><b>Encl:-</b><ol>${encl.map(({ d, r }) => `<li>${esc(d.description || d.fileName || 'Document')} <span class="muted">(${ref(r)}, ${v(r.auditNo)})</span></li>`).join('')}</ol></div>` : ''}
    ${signatureRow(pr)}`;
  printHtml('Audit, RTI & Grievances', html);
}

/** Prints the reply in appendix form: reference details, then the para-wise observations with replies. */
export async function printAuditReply(r: Row, options: AuditPrintOptions = lastPrintOptions()) {
  const pr = await prepare(options);
  const v = (x: unknown) => (x === undefined || x === null || x === '' ? '—' : esc(String(x)));
  const points: ParaReply[] = Array.isArray(r.points) ? r.points : [];
  const html = `<style>${CSS}${PRINT_EXTRA_CSS}</style>
    ${pr.appendix ? `<div class="apx">${esc(pr.appendix)}</div>` : ''}
    <p style="display:flex;justify-content:space-between;margin:4px 0"><span>No. <b>${v(r.replyNo)}</b></span><span>Dated: <b>${r.replyDate ? fmtDate(r.replyDate) : '—'}</b></span></p>
    <h1>REPLY TO ${esc(String(r.refType ?? '').toUpperCase())} – ${v(r.referenceNo || r.auditNo)}</h1>
    <table>
      <tr><td class="l">Our Reference</td><td>${v(r.auditNo)}</td><td class="l">Type</td><td>${v(r.refType)} (${v(r.source)})${r.office ? ` · ${v(r.office)}` : ''}</td></tr>
      <tr><td class="l">Received From</td><td>${v(r.receivedFrom)}</td><td class="l">Their Ref. No. &amp; Date</td><td>${v(r.referenceNo)}${r.referenceDate ? ` dated ${fmtDate(r.referenceDate)}` : ''}</td></tr>
      <tr><td class="l">Date of Receipt</td><td>${r.receivedDate ? fmtDate(r.receivedDate) : '—'}</td><td class="l">Reply Due By</td><td>${r.dueDate ? fmtDate(r.dueDate) : '—'}</td></tr>
      ${r.applicantName ? `<tr><td class="l">Applicant / Complainant</td><td colspan="3">${v(r.applicantName)}</td></tr>` : ''}
      <tr><td class="l">Subject</td><td colspan="3"><b>${v(r.subject)}</b></td></tr>
    </table>
    ${points.length ? `<table class="paras"><thead><tr><th>Para</th><th>Observation / Query</th><th>Reply by this Office</th><th style="width:18%">Remarks</th></tr></thead><tbody>${points
      .map((p, i) => `<tr><td>${i + 1}</td><td>${v(p.observation)}</td><td>${p.reply ? esc(p.reply) : '<i>Reply pending</i>'}</td><td>${p.remarks ? esc(p.remarks) : ''}</td></tr>`)
      .join('')}</tbody></table>` : ''}
    ${r.replyText ? `<div class="cover">${esc(r.replyText)}</div>` : ''}
    ${enclosures(r.replyDocuments)}
    ${signatureRow(pr)}`;
  printHtml(`Reply ${r.auditNo}`, html);
}
