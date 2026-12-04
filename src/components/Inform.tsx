/**
 * Inform an applicant (received, accepted, allotted, rejected, take-over reminder, cancelled) by email from the office Gmail, or by WhatsApp / SMS.
 *
 * Nothing is sent by the app itself and no Gmail password is stored: the message opens ready-filled in the
 * office Gmail (in the browser), WhatsApp or the SMS app, and the clerk checks it and presses Send there.
 */
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Mail, MessageCircle, Send, Smartphone, XCircle } from 'lucide-react';
import { api, type Page, type Row } from '../lib/api';
import { useAuth, useToast } from '../lib/context';
import { fmtDate } from '../lib/format';
import { Button, Label, Modal } from './ui';
import { DEFAULT_ACCEPTED_TEMPLATE, DEFAULT_ALLOTTED_TEMPLATE, DEFAULT_CANCELLED_TEMPLATE, DEFAULT_RECEIVED_TEMPLATE, DEFAULT_REJECTED_TEMPLATE, DEFAULT_TAKEOVER_TEMPLATE, DEFAULT_WAITING_TEMPLATE } from '../lib/notifyTemplates';
import { Select } from './ui';

type Cfg = {
  organisation?: string; office?: string; officeEmail?: string; takeoverDays?: number;
  notifyAllottedTemplate?: string; notifyRejectedTemplate?: string; notifyReceivedTemplate?: string;
  notifyAcceptedTemplate?: string; notifyTakeoverTemplate?: string; notifyCancelledTemplate?: string; notifyWaitingTemplate?: string;
};

/** What the applicant is being told. */
export type MessageKind = 'received' | 'accepted' | 'waiting' | 'allotted' | 'rejected' | 'takeover' | 'cancelled';
export const KIND_LABEL: Record<MessageKind, string> = {
  received: 'Application received – awaiting Board',
  accepted: 'Accepted – on waiting list',
  waiting: 'Waiting list – no quarter vacant in this month’s Board',
  allotted: 'Quarter allotted',
  rejected: 'Application rejected',
  takeover: 'Not taken over – reminder (Rule 7 (1))',
  cancelled: 'Allotment cancelled',
};
const KIND_TONE: Record<MessageKind, string> = { received: 'text-sky-700', accepted: 'text-indigo-700', waiting: 'text-violet-700', allotted: 'text-green-700', rejected: 'text-red-700', takeover: 'text-amber-700', cancelled: 'text-red-700' };

/** The message that fits where the case stands. */
export function autoKind(a: Row | null, al: Row | null): MessageKind {
  if (al?.status === 'Cancelled') return 'cancelled';
  if (al?.status === 'Allotted') return ['Overdue', 'Not Taken Over'].includes(al.occState) ? 'takeover' : 'allotted';
  if (a?.status === 'Rejected') return 'rejected';
  if (a?.status === 'Allotted') return 'allotted';
  if (a && ['Eligible', 'Recommended'].includes(a.status)) return 'accepted';
  return 'received';
}

const fill = (tpl: string, v: Record<string, string>) =>
  tpl
    .replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Subject and message for one applicant, from the templates in Settings. */
export function buildMessage(a: Row | null, al: Row | null, c: Cfg, kindIn?: MessageKind): { kind: MessageKind; subject: string; body: string } {
  const kind = kindIn ?? autoKind(a, al);
  const v: Record<string, string> = {
    rank: a?.rank && a.rank !== 'Civilian' ? a.rank : al?.rank && al.rank !== 'Civilian' ? al.rank : '',
    name: a?.name ?? al?.allotteeName ?? '',
    applicationNo: a?.applicationNo ?? al?.applicationNo ?? '',
    applicationDate: a?.applicationDate ? fmtDate(a.applicationDate) : '',
    // Their own letter: "No. 123/Q dated 01-Nov-2026", else our number.
    indRef: a?.indApplicationNo ? `No. ${a.indApplicationNo}${a.indApplicationDate ? ` dated ${fmtDate(a.indApplicationDate)}` : ''}` : a?.indApplicationDate ? `dated ${fmtDate(a.indApplicationDate)}` : `dated ${a?.applicationDate ? fmtDate(a.applicationDate) : ''}`,
    quarterNo: al?.quarterNo ?? a?.allottedQuarter ?? '',
    category: al?.category ?? a?.entitlement ?? a?.categoryRequested ?? '',
    location: al?.location ? `, ${al.location}` : '',
    orderNo: al?.orderNo ?? '',
    allotmentDate: al?.allotmentDate ? fmtDate(al.allotmentDate) : '',
    takeoverDays: String(c.takeoverDays ?? 8),
    month: new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
    waitingDays: a?.waitingDays != null && a.waitingDays !== '' ? String(a.waitingDays) : '—',
    takeoverBy: al?.occDeadline ? fmtDate(al.occDeadline) : al?.takeoverBy ? fmtDate(al.takeoverBy) : 'the due date',
    cancelReason: al?.cancelReason || '—',
    reason: a?.rejectionReason || '—',
    rule: a?.scrutinyRuleShort || a?.scrutinyRule ? `(Under ${a?.scrutinyRuleShort || a?.scrutinyRule}${a?.scrutinyPolicy ? `, ${a.scrutinyPolicy}` : ''})` : '',
    office: c.office ?? '',
    organisation: c.organisation ?? '',
  };
  const tpl: Record<MessageKind, string> = {
    received: c.notifyReceivedTemplate || DEFAULT_RECEIVED_TEMPLATE,
    accepted: c.notifyAcceptedTemplate || DEFAULT_ACCEPTED_TEMPLATE,
    waiting: c.notifyWaitingTemplate || DEFAULT_WAITING_TEMPLATE,
    allotted: c.notifyAllottedTemplate || DEFAULT_ALLOTTED_TEMPLATE,
    rejected: c.notifyRejectedTemplate || DEFAULT_REJECTED_TEMPLATE,
    takeover: c.notifyTakeoverTemplate || DEFAULT_TAKEOVER_TEMPLATE,
    cancelled: c.notifyCancelledTemplate || DEFAULT_CANCELLED_TEMPLATE,
  };
  const subject: Record<MessageKind, string> = {
    received: `Your application for Govt Married Accommodation – our Application No. ${v.applicationNo}`,
    accepted: `Application ${v.applicationNo} accepted – placed on waiting list`,
    waiting: `Board ${v.month}: you remain on the waiting list – Application ${v.applicationNo}`,
    allotted: `Allotment of Govt Married Accommodation – ${v.quarterNo} (${v.applicationNo})`,
    rejected: `Your application ${v.applicationNo} for Govt Married Accommodation`,
    takeover: `Reminder: take over quarter ${v.quarterNo} by ${v.takeoverBy} – Allotment Order ${v.orderNo}`,
    cancelled: `Allotment of quarter ${v.quarterNo} cancelled – Order ${v.orderNo}`,
  };
  return { kind, subject: subject[kind], body: fill(tpl[kind], v) };
}

type SendResult = { applicationId: number; applicationNo: string; to?: string; ok: boolean; error?: string };
const sendEmails = (items: { applicationId: number; subject: string; body: string }[]) => api<{ sent: number; results: SendResult[] }>('/notify/email', { method: 'POST', body: { items } });

/** 10-digit Indian mobile → 91XXXXXXXXXX (other lengths kept as typed, digits only). */
const intl = (m: string) => {
  const d = m.replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d;
};

/**
 * `app` is the application. For an allotted applicant the in-force allotment order is looked up
 * (or passed in as `allotment`, e.g. from Allotment Orders).
 */
export function InformModal({ app: appIn, applicationNo, allotment: allotIn, kind: kindIn, onClose }: { app?: Row; applicationNo?: string; allotment?: Row; kind?: MessageKind; onClose: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const [app, setApp] = useState<Row | null>(appIn ?? null);
  const [allot, setAllot] = useState<Row | null>(allotIn ?? null);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [to, setTo] = useState('');
  const [mobile, setMobile] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<MessageKind>(kindIn ?? 'received');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);

  // Load what is missing: the application (from Allotment Orders), the allotment (from Applicant Register), settings.
  useEffect(() => {
    (async () => {
      try {
        const c = await api<Cfg>('/config');
        let a = appIn ?? null;
        if (!a && applicationNo) a = (await api<Page>('/c/applications', { query: { applicationNo, pageSize: 'all' } })).rows.find((x) => x.applicationNo === applicationNo) ?? null;
        let al = allotIn ?? null;
        if (!al && a && a.status === 'Allotted') {
          const list = (await api<Page>('/c/allotments', { query: { applicationNo: a.applicationNo, status: 'Allotted', pageSize: 'all' } })).rows;
          al = list.find((x) => x.applicationNo === a!.applicationNo) ?? null;
        }
        setCfg(c);
        setApp(a);
        setAllot(al);
        if (!a && !al) return setError('The application could not be found.');
        const m = buildMessage(a, al, c, kindIn);
        setKind(m.kind);
        setTo(a?.email ?? '');
        setMobile(a?.mobile ?? '');
        setSubject(m.subject);
        setBody(m.body);
        api<{ ready: boolean }>('/mail-ready').then((x) => setReady(x.ready)).catch(() => {});
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Notes on the application when and how the applicant was informed. */
  const record = (via: string) => {
    if (!app?.id) return;
    const entry = { on: new Date().toISOString(), via, by: user?.fullName ?? '' };
    api(`/c/applications/${app.id}`, { method: 'PUT', body: { informed: [...(Array.isArray(app.informed) ? app.informed : []), entry] } })
      .then(() => setApp({ ...app, informed: [...(Array.isArray(app.informed) ? app.informed : []), entry] }))
      .catch(() => {});
  };

  const openGmail = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) return setError('Enter the applicant’s email address.');
    const q = new URLSearchParams({ view: 'cm', fs: '1', to: to.trim(), su: subject, body });
    if (cfg?.officeEmail) q.set('authuser', cfg.officeEmail);
    window.open(`https://mail.google.com/mail/?${q}`, '_blank', 'noopener');
    record('Email (Gmail)');
  };
  /** Sends straight from the office Gmail (App Password saved in Settings → Office Email). */
  const sendNow = async () => {
    if (!app?.id) return;
    if (to.trim() !== String(app.email ?? '').trim()) return setError('Direct sending goes to the email on the application. Correct the email on the application first, or use “Open in Gmail”.');
    setSending(true);
    setError('');
    try {
      const r = await sendEmails([{ applicationId: app.id, subject, body }]);
      const res = r.results[0];
      if (!res?.ok) throw new Error(res?.error ?? 'The email could not be sent.');
      toast.success(`Email sent to ${res.to}.`);
      setApp({ ...app, informed: [...(Array.isArray(app.informed) ? app.informed : []), { on: new Date().toISOString(), via: 'Email (sent from office Gmail)', by: user?.fullName ?? '' }] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const openWhatsApp = () => {
    if (intl(mobile).length < 10) return setError('Enter the applicant’s mobile number.');
    window.open(`https://wa.me/${intl(mobile)}?text=${encodeURIComponent(`${subject}\n\n${body}`)}`, '_blank', 'noopener');
    record('WhatsApp');
  };
  const openSms = () => {
    if (intl(mobile).length < 10) return setError('Enter the applicant’s mobile number.');
    window.location.href = `sms:+${intl(mobile)}?body=${encodeURIComponent(body)}`;
    record('SMS');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${body}`);
      toast.success('Message copied.');
    } catch {
      toast.error('Could not copy – select the text and copy it.');
    }
  };

  const changeKind = (k: MessageKind) => {
    setKind(k);
    if (cfg) {
      const m = buildMessage(app, allot, cfg, k);
      setSubject(m.subject);
      setBody(m.body);
    }
  };
  const kinds: MessageKind[] = allot ? ['allotted', 'takeover', 'cancelled', 'received', 'accepted'] : ['received', 'accepted', 'waiting', 'rejected', 'allotted'];
  const last = Array.isArray(app?.informed) && app!.informed.length ? app!.informed[app!.informed.length - 1] : null;

  return (
    <Modal title="Inform Applicant" wide onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
      {!cfg && !error ? (
        <p className="text-sm text-slate-500">Preparing the message…</p>
      ) : (
        <>
          <div className="mb-3 rounded-lg bg-slate-50 px-4 py-2.5 text-sm">
            <b>{app?.rank && app.rank !== 'Civilian' ? `${app.rank} ` : ''}{app?.name ?? allot?.allotteeName}</b> ({app?.serviceNo ?? allot?.serviceNo}) · {app?.applicationNo ?? allot?.applicationNo} ·{' '}
            <span className="font-semibold text-slate-700">{allot ? `${allot.quarterNo} · Order ${allot.orderNo} (${allot.status === 'Allotted' ? allot.occState || 'Allotted' : allot.status})` : app?.status}</span>
            {last && <div className="mt-1 text-xs text-slate-600">Last informed {fmtDate(String(last.on).slice(0, 10))} by {last.via}{last.by ? ` (${last.by})` : ''}.</div>}
          </div>
          <div className="mb-3">
            <Label htmlFor="inf-kind">Message type</Label>
            <Select id="inf-kind" value={kind} onChange={(v) => changeKind(v as MessageKind)} options={[...new Set([kind, ...kinds])].map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
            <p className={`mt-1 text-xs font-semibold ${KIND_TONE[kind]}`}>Chosen automatically from where the case stands – change it if needed. Wording can be edited below, or for all in Settings.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="inf-to">Email (as on the application)</Label><input id="inf-to" type="email" className="input" value={to} onChange={(e) => (setTo(e.target.value), setError(''))} /></div>
            <div><Label htmlFor="inf-mob">Mobile</Label><input id="inf-mob" className="input" value={mobile} onChange={(e) => (setMobile(e.target.value), setError(''))} /></div>
            <div className="sm:col-span-2"><Label htmlFor="inf-sub">Subject</Label><input id="inf-sub" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div className="sm:col-span-2"><Label htmlFor="inf-body">Message</Label><textarea id="inf-body" className="input" rows={11} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          </div>
          {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {ready && <Button variant="primary" icon={Send} loading={sending} onClick={sendNow}>Send Email Now</Button>}
            <Button variant={ready ? 'outline' : 'primary'} icon={Mail} onClick={openGmail}>{ready ? 'Open in Gmail' : 'Send by Email (Gmail)'}</Button>
            <Button icon={MessageCircle} className="border-green-600 text-green-700 hover:bg-green-50" onClick={openWhatsApp}>WhatsApp</Button>
            <Button icon={Smartphone} onClick={openSms}>SMS</Button>
            <Button icon={Copy} onClick={copy}>Copy Message</Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Opens the message ready-filled{cfg?.officeEmail ? <> in the office Gmail (<b>{cfg.officeEmail}</b>)</> : ' in Gmail'} / WhatsApp / SMS – check it and press <b>Send</b> there. Nothing is sent without you.
            {!cfg?.officeEmail && <> Set the office Gmail address in <b>Settings → System Configuration</b> so the right account opens.</>} The message wording can be changed in Settings.
          </p>
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Bulk: email every allotted / rejected applicant at once             */
/* ------------------------------------------------------------------ */

type Item = { app: Row; allot: Row | null; subject: string; body: string; kind: MessageKind };
export type Group = 'allotted' | 'takeover' | 'rejected' | 'awaiting' | 'waiting' | 'all';
const GROUPS: [Group, string][] = [['allotted', 'Allotted'], ['takeover', 'Not taken over'], ['rejected', 'Rejected'], ['awaiting', 'Awaiting Board'], ['waiting', 'Waiting list – Board update'], ['all', 'All']];
const onWaitingList = (a: Row) => ['Eligible', 'Recommended'].includes(a.status);
const inGroup = (i: Item, g: Group) =>
  g === 'all' || (g === 'waiting' ? onWaitingList(i.app) : g === 'awaiting' ? i.kind === 'received' || i.kind === 'accepted' : i.kind === g);
const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Lists applicants by where their case stands; tick them and email all from the office Gmail in one go. */
export function BulkInformModal({ onClose, onDone, initialGroup = 'allotted' }: { onClose: () => void; onDone?: () => void; initialGroup?: Group }) {
  const toast = useToast();
  const [items, setItems] = useState<Item[] | null>(null);
  const [ready, setReady] = useState<{ ready: boolean; email: string } | null>(null);
  const [show, setShow] = useState<Group>(initialGroup);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [onlyNew, setOnlyNew] = useState(true);
  const [q, setQ] = useState('');
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [preview, setPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [c, apps, allots, rd] = await Promise.all([
          api<Cfg>('/config'),
          api<Page>('/c/applications', { query: { in_status: 'Allotted,Rejected,Pending,Scrutiny,Eligible,Recommended', pageSize: 'all' } }),
          api<Page>('/c/allotments', { query: { status: 'Allotted', pageSize: 'all' } }),
          api<{ ready: boolean; email: string }>('/mail-ready'),
        ]);
        const byApp = new Map(allots.rows.map((a) => [a.applicationNo, a]));
        const list = apps.rows.map((a) => {
          const al = a.status === 'Allotted' ? (byApp.get(a.applicationNo) ?? null) : null;
          const m = buildMessage(a, al, c);
          return { app: a, allot: al, ...m };
        });
        setItems(list);
        setCfg(c);
        setReady(rd);
        // Tick everyone with an email who has not been informed yet.
        setTicked(new Set(list.filter((i) => hasEmail(i.app) && !informed(i.app)).map((i) => i.app.id)));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setItems([]);
      }
    })();
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items ?? [])
      .map((i) => (show === 'waiting' && cfg ? { ...i, ...buildMessage(i.app, i.allot, cfg, 'waiting') } : i))
      .filter(
      (i) =>
        inGroup(i, show) &&
        // The Board update goes every month: "not yet informed" means not informed this month.
        (!onlyNew || (show === 'waiting' ? !String(informed(i.app)?.on ?? '').startsWith(thisMonth()) : !informed(i.app))) &&
        (!needle || `${i.app.applicationNo} ${i.app.name} ${i.app.serviceNo} ${i.app.email ?? ''} ${i.allot?.quarterNo ?? ''}`.toLowerCase().includes(needle)),
    );
  }, [items, show, onlyNew, q, cfg]);
  const selected = shown.filter((i) => ticked.has(i.app.id) && hasEmail(i.app));
  useEffect(() => {
    if (show === 'waiting' && items) setTicked(new Set(items.filter((i) => onWaitingList(i.app) && hasEmail(i.app) && !String(informed(i.app)?.on ?? '').startsWith(thisMonth())).map((i) => i.app.id)));
  }, [show, items === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const flip = (id: number, on: boolean) => setTicked((t) => { const n = new Set(t); if (on) n.add(id); else n.delete(id); return n; });
  const prev = shown.find((i) => i.app.id === preview) ?? selected[0] ?? shown[0];

  const send = async () => {
    if (!selected.length) return setError('Tick at least one applicant with an email address.');
    setBusy(true);
    setError('');
    try {
      const r = await sendEmails(selected.map((i) => ({ applicationId: i.app.id, subject: i.subject, body: i.body })));
      setResults(r.results);
      if (r.sent) toast.success(`${r.sent} email(s) sent from the office Gmail.`);
      const failed = r.results.length - r.sent;
      if (failed) toast.error(`${failed} email(s) could not be sent – see the list.`);
      // Mark the sent ones as informed in this window too.
      const okIds = new Set(r.results.filter((x) => x.ok).map((x) => x.applicationId));
      setItems((cur) => (cur ?? []).map((i) => (okIds.has(i.app.id) ? { ...i, app: { ...i.app, informed: [...(Array.isArray(i.app.informed) ? i.app.informed : []), { on: new Date().toISOString(), via: 'Email (sent from office Gmail)' }] } } : i)));
      setTicked((t) => new Set([...t].filter((id) => !okIds.has(id))));
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const resultFor = (id: number) => results?.find((x) => x.applicationId === id);

  /** Opens that person's own message in WhatsApp / the SMS app (sent by you there), and notes it on the application. */
  const quickSend = (via: 'SMS' | 'WhatsApp', i: Item) => {
    const num = intl(String(i.app.mobile ?? ''));
    if (via === 'WhatsApp') window.open(`https://wa.me/${num}?text=${encodeURIComponent(`${i.subject}

${i.body}`)}`, '_blank', 'noopener');
    else window.location.href = `sms:+${num}?body=${encodeURIComponent(i.body)}`;
    const entry = { on: new Date().toISOString(), via };
    api(`/c/applications/${i.app.id}`, { method: 'PUT', body: { informed: [...(Array.isArray(i.app.informed) ? i.app.informed : []), entry] } }).catch(() => {});
    setItems((cur) => (cur ?? []).map((x) => (x.app.id === i.app.id ? { ...x, app: { ...x.app, informed: [...(Array.isArray(x.app.informed) ? x.app.informed : []), entry] } } : x)));
    setPreview(i.app.id);
  };

  return (
    <Modal
      title="Inform Applicants – Bulk (Email / SMS / WhatsApp)"
      wide
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" icon={Send} loading={busy} disabled={!ready?.ready || !selected.length} onClick={send}>
            Send {selected.length} Email{selected.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      {ready && !ready.ready && (
        <p className="mb-3 flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Sending all at once needs the office Gmail and its App Password in <b>Settings → Office Email</b> (Administrator). Until then, use “Inform Applicant” on each one.
        </p>
      )}
      {ready?.ready && <p className="mb-3 text-sm text-slate-600">Emails go from <b>{ready.email}</b> to the email on each application, with each person’s own details.</p>}

      <div className="mb-2 flex flex-wrap items-center gap-3">
        <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm" role="tablist">
          {GROUPS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)} className={`px-3 py-1.5 font-semibold ${show === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 hover:bg-brand-50'}`}>
              {label} <span className="opacity-70">({(items ?? []).filter((i) => inGroup(i, k)).length})</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> {show === 'waiting' ? 'Only those not informed this month' : 'Only those not yet informed'}</label>
        <input type="search" className="input h-9 min-w-48 flex-1 text-sm" placeholder="Search name, application, quarter, email" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {items === null ? (
        <p className="text-sm text-slate-500">Loading applicants…</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="max-h-[22rem] overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-brand-50 text-left text-xs">
                <tr>
                  <th className="w-8 px-2 py-1.5">
                    <input type="checkbox" aria-label="Tick all shown" className="size-4 accent-brand-700" checked={shown.some((i) => hasEmail(i.app)) && shown.filter((i) => hasEmail(i.app)).every((i) => ticked.has(i.app.id))} onChange={(e) => shown.filter((i) => hasEmail(i.app)).forEach((i) => flip(i.app.id, e.target.checked))} />
                  </th>
                  <th className="px-2 py-1.5">Applicant</th>
                  <th className="px-2 py-1.5">Outcome</th>
                  <th className="px-2 py-1.5">Email</th>
                  <th className="px-2 py-1.5 text-center">SMS / WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                {!shown.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">No applicants to show.</td></tr>}
                {shown.map((i) => {
                  const res = resultFor(i.app.id);
                  const last = informed(i.app);
                  return (
                    <tr key={i.app.id} onClick={() => setPreview(i.app.id)} className={`cursor-pointer border-t border-slate-100 align-top hover:bg-brand-50/60 ${prev?.app.id === i.app.id ? 'bg-brand-50' : ''}`}>
                      <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${i.app.name}`} className="size-4 accent-brand-700" disabled={!hasEmail(i.app)} checked={ticked.has(i.app.id) && hasEmail(i.app)} onChange={(e) => flip(i.app.id, e.target.checked)} />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="font-medium">{i.app.rank && i.app.rank !== 'Civilian' ? `${i.app.rank} ` : ''}{i.app.name}</div>
                        <div className="text-xs text-slate-500">{i.app.applicationNo}</div>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className={`font-semibold ${KIND_TONE[i.kind]}`}>{KIND_LABEL[i.kind]}{i.allot ? ` · ${i.allot.quarterNo}` : ''}</span>
                        {last && <div className="text-xs text-slate-500">Informed {fmtDate(String(last.on).slice(0, 10))}</div>}
                      </td>
                      <td className="px-2 py-1.5 text-xs">
                        {hasEmail(i.app) ? i.app.email : <span className="text-amber-700">No email on application</span>}
                        {res && (res.ok ? <div className="flex items-center gap-1 font-semibold text-green-700"><CheckCircle2 className="size-3.5" /> Sent</div> : <div className="flex items-center gap-1 font-semibold text-red-700"><XCircle className="size-3.5" /> {res.error}</div>)}
                      </td>
                      <td className="px-2 py-1.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {intl(String(i.app.mobile ?? '')).length >= 10 ? (
                          <>
                            <button type="button" title={`SMS to ${i.app.mobile}`} aria-label={`SMS to ${i.app.name}`} className="rounded p-1 text-slate-700 hover:bg-slate-100" onClick={() => quickSend('SMS', i)}>
                              <Smartphone className="size-4" />
                            </button>
                            <button type="button" title={`WhatsApp to ${i.app.mobile}`} aria-label={`WhatsApp to ${i.app.name}`} className="rounded p-1 text-green-700 hover:bg-green-50" onClick={() => quickSend('WhatsApp', i)}>
                              <MessageCircle className="size-4" />
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">No mobile</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="mb-1 text-xs font-semibold text-slate-500">PREVIEW {prev ? `– ${prev.app.name}` : ''}</div>
            {prev ? (
              <>
                <div className="mb-1 text-sm font-semibold">{prev.subject}</div>
                <pre className="max-h-72 overflow-y-auto font-sans text-sm whitespace-pre-wrap text-slate-800">{prev.body}</pre>
              </>
            ) : (
              <p className="text-sm text-slate-500">Click an applicant to see their message.</p>
            )}
            <p className="mt-2 text-xs text-slate-500">Wording comes from Settings → System Configuration (Message to Applicant). To change one person’s message, use “Inform Applicant” on that row.</p>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </Modal>
  );
}

const hasEmail = (a: Row) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(a.email ?? ''));
const informed = (a: Row) => (Array.isArray(a.informed) && a.informed.length ? a.informed[a.informed.length - 1] : null);
