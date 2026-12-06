import { useCallback, useEffect, useState } from 'react';
import { Settings as SettingsIcon, Plus, Pencil, Trash2, KeyRound, Save, Copy, Mail, Send, CheckCircle2, AlertTriangle, UserCheck, UserPlus } from 'lucide-react';
import { api, type Row } from '../lib/api';
import { MASTER_LABELS, useAuth, useMasters, useToast } from '../lib/context';
import { fmtDateTime } from '../lib/format';
import { applyPrintConfig } from '../lib/printSettings';
import { THEMES, applyTheme } from '../lib/theme';
import { Badge, Button, Card, DataTable, IconButton, Label, Modal, PageHeader, cx, useConfirm } from '../components/ui';
import { PriorityPanel } from '../components/PriorityControls';
import { FormModal } from '../components/Form';
import { CrudPage } from '../components/CrudPage';
import { signatories } from '../modules';

const TABS = ['User Management', 'Master Data', 'Allotment Priority', 'Signatories', 'Office Email', 'Appearance', 'System Configuration'] as const;

function PasswordReveal({ title, username, password, onClose }: { title: string; username: string; password: string; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <p className="text-sm text-slate-700">Share this temporary password with <b>{username}</b> securely. It will not be shown again.</p>
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-lg">
        <span className="flex-1 select-all">{password}</span>
        <Button size="sm" icon={Copy} onClick={() => navigator.clipboard?.writeText(password)}>Copy</Button>
      </div>
    </Modal>
  );
}

function Users() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Row | null>(null);
  const [modal, setModal] = useState<React.ReactNode>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const close = useCallback(() => setModal(null), []);

  const load = useCallback(() => {
    setLoading(true);
    api<Row[]>('/users').then(setRows).catch(toast.error).finally(() => setLoading(false));
  }, [toast]);
  useEffect(load, [load]);

  const form = (row: Row | null) =>
    setModal(
      <FormModal
        title={row ? 'Edit User' : 'Add User'}
        isEdit={!!row}
        initial={row ?? { role: 'Dealing Clerk', status: 'Active' }}
        onClose={close}
        fields={[
          { name: 'username', label: 'User Name', required: true, lockedOnEdit: true, hint: row ? undefined : 'Lowercase letters, digits, _ . -' },
          { name: 'fullName', label: 'Full Name', required: true },
          { name: 'role', label: 'Role', type: 'select', options: ['Administrator', 'Dealing Clerk', 'Committee Member'], required: true },
          { name: 'status', label: 'Status', type: 'select', options: row?.status === 'Pending' ? ['Pending', 'Active', 'Inactive'] : ['Active', 'Inactive'], required: true },
          { name: 'email', label: 'Email' },
          ...(row ? [] : [{ name: 'password', label: 'Password', hint: 'Leave blank to generate a temporary password.' }]),
        ]}
        onSubmit={async (v) => {
          if (row) {
            await api(`/users/${row.id}`, { method: 'PUT', body: v });
            toast.success('User updated.');
            close();
          } else {
            const r = await api<{ user: Row; password?: string }>('/users', { method: 'POST', body: v });
            toast.success(`User ${r.user.username} created.`);
            setModal(r.password ? <PasswordReveal title="User Created" username={r.user.username} password={r.password} onClose={close} /> : null);
          }
          load();
        }}
      />,
    );

  const need = (fn: (r: Row) => void) => () => (selected ? fn(selected) : toast.error('Select a user in the table first.'));

  const removeUser = async (r: Row) => {
    if (r.id === user?.id) return toast.error('You cannot remove your own account.');
    if (!(await confirm({ title: 'Remove user', message: <>Remove user <b>{r.username}</b> ({r.fullName})? They will no longer be able to log in. Records they made are kept.</>, confirmLabel: 'Remove', danger: true }))) return;
    try {
      await api(`/users/${r.id}`, { method: 'DELETE' });
      toast.success(`User ${r.username} removed.`);
      setSelected(null);
      load();
    } catch (e) {
      toast.error(e);
    }
  };
  const approve = async (r: Row) => {
    if (r.status !== 'Pending') return toast.error(`${r.username} is not waiting for approval.`);
    if (!(await confirm({ title: 'Approve sign-up', message: <>Allow <b>{r.fullName}</b> (<span className="font-mono">{r.username}</span>) to sign in as <b>{r.role}</b>? You can change the role with Edit.</>, confirmLabel: 'Approve' }))) return;
    try {
      await api(`/users/${r.id}`, { method: 'PUT', body: { status: 'Active' } });
      toast.success(`${r.username} approved – they can sign in now.`);
      load();
    } catch (e) {
      toast.error(e);
    }
  };
  const pending = rows.filter((r) => r.status === 'Pending');

  const resetPassword = async (r: Row) => {
    if (!(await confirm({ title: 'Reset password', message: <>Generate a new temporary password for <b>{r.username}</b>?</>, confirmLabel: 'Reset Password' }))) return;
    try {
      const { password } = await api<{ password: string }>(`/users/${r.id}/reset-password`, { method: 'POST' });
      setModal(<PasswordReveal title="Password Reset" username={r.username} password={password} onClose={close} />);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={Plus} onClick={() => form(null)}>Add User</Button>
        <Button icon={Pencil} onClick={need(form)}>Edit</Button>
        <Button icon={Trash2} onClick={need(removeUser)}>Remove</Button>
        <Button icon={KeyRound} onClick={need(resetPassword)}>Reset Password</Button>
        <Button icon={UserCheck} onClick={need(approve)}>Approve</Button>
      </div>
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <UserPlus className="size-5 shrink-0" />
          <span className="flex-1">
            <b>{pending.length}</b> sign-up request{pending.length > 1 ? 's' : ''} waiting for approval: {pending.map((r) => `${r.fullName} (${r.role})`).join(', ')}.
          </span>
          {pending.length === 1 && <Button size="sm" variant="primary" icon={UserCheck} onClick={() => approve(pending[0]!)}>Approve</Button>}
        </div>
      )}
      <p className="text-sm text-slate-600">
        Use the buttons on each row, or select a row and use the buttons above. To stop someone logging in without removing them, edit the user and set Status to <b>Inactive</b>. People who use <b>Sign Up</b> on the login page appear here as <b>Pending</b> until approved; to refuse a request, remove it.
      </p>
      <Card className="overflow-hidden">
        <DataTable
          loading={loading}
          rows={rows}
          selectedId={selected?.id}
          onSelect={(r) => setSelected((s) => (s?.id === r.id ? null : r))}
          columns={[
            { key: 'username', label: 'User Name', render: (r) => r.username },
            { key: 'fullName', label: 'Full Name', render: (r) => r.fullName },
            { key: 'role', label: 'Role', render: (r) => r.role },
            { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
            { key: 'hasSecurityQuestion', label: 'Security Question', render: (r) => (r.hasSecurityQuestion ? 'Set' : <span className="text-amber-700">Not set</span>) },
            { key: 'lastLogin', label: 'Last Login', render: (r) => (r.status === 'Pending' ? <span className="text-slate-500">Requested {fmtDateTime(r.requestedOn)}</span> : fmtDateTime(r.lastLogin)) },
          ]}
          actions={(r) => (
            <span className="whitespace-nowrap">
              {r.status === 'Pending' && <IconButton icon={UserCheck} label="Approve sign-up" tone="brand" onClick={() => approve(r)} />}
              <IconButton icon={Pencil} label="Edit user" onClick={() => form(r)} />
              <IconButton icon={KeyRound} label="Reset password" tone="brand" onClick={() => resetPassword(r)} />
              <IconButton icon={Trash2} label={r.id === user?.id ? 'You cannot remove your own account' : 'Remove user'} tone="red" disabled={r.id === user?.id} onClick={() => removeUser(r)} />
            </span>
          )}
        />
      </Card>
      {modal}
    </div>
  );
}

function MasterData() {
  const { masters, reload } = useMasters();
  const [key, setKey] = useState('stations');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => setText((masters[key] ?? []).join('\n')), [key, masters]);
  const keys = Object.keys(MASTER_LABELS);

  return (
    <div className="grid gap-4 md:grid-cols-[260px_1fr]">
      <Card className="h-fit overflow-hidden">
        <ul>
          {keys.map((k) => (
            <li key={k}>
              <button
                onClick={() => setKey(k)}
                className={cx('flex w-full items-center justify-between border-b border-slate-100 px-4 py-2.5 text-left text-[19px]', key === k ? 'bg-brand-700 font-semibold text-white' : 'hover:bg-brand-50')}
              >
                {MASTER_LABELS[k]}
                <span className={cx('rounded-full px-2 text-xs', key === k ? 'bg-white/20' : 'bg-slate-100 text-slate-600')}>{masters[k]?.length ?? 0}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-5">
        <Label htmlFor="master-values">{MASTER_LABELS[key]} — one value per line</Label>
        <textarea id="master-values" className="input font-mono" rows={14} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="mt-2 text-xs text-slate-500">Renaming a value does not change existing records that already use the old value.</p>
        <Button
          variant="primary"
          icon={Save}
          loading={busy}
          className="mt-3"
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/masters/${key}`, { method: 'PUT', body: { values: text.split('\n') } });
              await reload();
              toast.success(`${MASTER_LABELS[key]} saved.`);
            } catch (e) {
              toast.error(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Save
        </Button>
      </Card>
    </div>
  );
}

/** Choose the look of the whole app for everyone; a click applies it at once. */
function Appearance() {
  const toast = useToast();
  const [cur, setCur] = useState<{ theme: string; motion: boolean } | null>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    api<{ theme?: string; themeMotion?: boolean }>('/config')
      .then((c) => setCur({ theme: c.theme || 'classic', motion: c.themeMotion !== false }))
      .catch(toast.error);
  }, [toast]);
  if (!cur) return <p className="text-slate-500">Loading…</p>;

  const save = async (next: { theme: string; motion: boolean }) => {
    const prev = cur;
    setCur(next);
    applyTheme(next.theme, next.motion);
    setBusy(next.theme);
    try {
      await api('/config', { method: 'PUT', body: { theme: next.theme, themeMotion: next.motion } });
      if (next.theme !== prev.theme) toast.success(`${THEMES.find((t) => t.id === next.theme)?.name} applied for everyone.`);
    } catch (e) {
      setCur(prev);
      applyTheme(prev.theme, prev.motion);
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  const dark = (id: string) => id === 'aurora' || id === 'midnight';

  return (
    <div className="max-w-6xl space-y-4">
      <p className="text-sm text-slate-600">Click a design to apply it to the whole app – for every user on every computer. You can change it back at any time. Printouts are not affected.</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {THEMES.map((t) => {
          const on = cur.theme === t.id;
          const [a, b, c, d] = t.swatches;
          const head = t.id === 'classic' ? `linear-gradient(110deg, ${a}, #7a1040, #4c1d5e)` : t.id === 'tiranga' || t.id === 'bento' ? '#ffffff' : t.id === 'aurora' ? 'rgba(255,255,255,.08)' : `linear-gradient(110deg, #3b0617, ${b})`;
          const panel = t.id === 'aurora' ? 'rgba(255,255,255,.06)' : t.id === 'midnight' ? '#2b0a18' : '#ffffff';
          const line = dark(t.id) ? '#ffffff' : '#94a3b8';
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => !on && save({ ...cur, theme: t.id })}
              className={cx('group overflow-hidden rounded-2xl border-2 bg-white text-left shadow-sm transition hover:-translate-y-1 hover:shadow-lg', on ? 'border-brand-600 ring-4 ring-brand-500/20' : 'border-slate-200')}
            >
              <div aria-hidden="true" className="h-36 p-2" style={{ background: dark(t.id) || t.id === 'bento' ? a : b }}>
                <div className="mb-1.5 flex h-6 items-center gap-1.5 rounded-md px-2" style={{ background: head }}>
                  <span className="size-3.5 rounded" style={{ background: `linear-gradient(135deg, ${c}, ${d})` }} />
                  <span className="h-1.5 w-16 rounded-full" style={{ background: t.id === 'tiranga' ? '#7a1338' : t.id === 'bento' ? '#1e1b4b' : '#ffffffb0' }} />
                </div>
                {t.id === 'tiranga' && <div className="-mt-1 mb-1 h-1 rounded" style={{ background: 'linear-gradient(90deg,#ff9933 0 33%,#fff 33% 66%,#138808 66%)' }} />}
                <div className="flex h-[calc(100%-2rem)] gap-1.5">
                  <div className="w-1/4 space-y-1 rounded-md p-1.5" style={{ background: panel }}>
                    {[c, d, b, c].map((col, i) => (
                      <span key={i} className="block h-2.5 rounded" style={{ background: i === 1 ? `linear-gradient(90deg, ${c}, ${d})` : col, opacity: i === 1 ? 1 : 0.55 }} />
                    ))}
                  </div>
                  <div className="flex-1 space-y-1.5 rounded-md p-1.5" style={{ background: t.id === 'aurora' ? 'rgba(255,255,255,.05)' : t.id === 'midnight' ? '#1c0812' : '#ffffff' }}>
                    <span className="block h-2 w-1/2 rounded-full" style={{ background: t.id === 'midnight' ? c : t.id === 'aurora' ? d : t.id === 'tiranga' ? '#7a1338' : b }} />
                    {t.id === 'bento' ? (
                      <div className="grid grid-cols-4 gap-1">{['#ede9fe', '#dcfce7', '#fef3c7', '#ffe4e6'].map((x) => <span key={x} className="h-6 rounded" style={{ background: x }} />)}</div>
                    ) : (
                      <span className="block h-6 rounded" style={{ background: `linear-gradient(90deg, ${c}55, ${d}55)` }} />
                    )}
                    <span className="block h-1.5 rounded-full opacity-40" style={{ background: line }} />
                    <span className="block h-1.5 w-4/5 rounded-full opacity-40" style={{ background: line }} />
                  </div>
                </div>
              </div>
              <div className="flex items-start justify-between gap-2 p-3">
                <div>
                  <div className="font-bold text-slate-900">{t.name}</div>
                  <div className="text-xs text-slate-600">{t.tagline}</div>
                </div>
                {on ? (
                  <span className="shrink-0 rounded-full bg-brand-700 px-2.5 py-0.5 text-xs font-semibold text-white">In use</span>
                ) : (
                  <span className="shrink-0 rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-semibold text-slate-700 group-hover:border-brand-500">{busy === t.id ? 'Applying…' : 'Apply'}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <div className="font-semibold text-slate-900">Animations</div>
          <div className="text-sm text-slate-600">Moving lights, colour lines and menu effects. Turn off for a calmer screen or slower computers.</div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
          <input type="checkbox" className="size-5 accent-brand-700" checked={cur.motion} onChange={(e) => save({ ...cur, motion: e.target.checked })} />
          {cur.motion ? 'On' : 'Off'}
        </label>
      </Card>
    </div>
  );
}

/**
 * Office Gmail used to email applicants. Sending needs a Google "App Password" (16 letters), typed here by
 * the Administrator; it is stored only on this computer and never shown again.
 */
function OfficeEmail() {
  const toast = useToast();
  const confirm = useConfirm();
  const [st, setSt] = useState<{ email: string; senderName: string; passwordSet: boolean } | null>(null);
  const [email, setEmail] = useState('');
  const [senderName, setSenderName] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    api<{ email: string; senderName: string; passwordSet: boolean }>('/mail-settings')
      .then((s) => (setSt(s), setEmail(s.email), setSenderName(s.senderName)))
      .catch(toast.error);
  }, [toast]);
  useEffect(load, [load]);
  if (!st) return <p className="text-slate-500">Loading…</p>;

  const save = async () => {
    setBusy('save');
    try {
      const s = await api<{ email: string; senderName: string; passwordSet: boolean }>('/mail-settings', { method: 'PUT', body: { email, senderName, appPassword } });
      setSt(s);
      setAppPassword('');
      toast.success('Office email settings saved.');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  const test = async () => {
    setBusy('test');
    try {
      const r = await api<{ to: string }>('/mail-test', { method: 'POST' });
      toast.success(`Test email sent to ${r.to}. Check that inbox.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  const forget = async () => {
    if (!(await confirm({ title: 'Remove App Password', message: 'Remove the saved App Password from this computer? Emails will then open in Gmail to be sent by hand.', confirmLabel: 'Remove', danger: true }))) return;
    try {
      setSt(await api('/mail-settings', { method: 'PUT', body: { email, clear: true } }));
      toast.success('App Password removed.');
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="p-5">
        <h3 className="mb-1 flex items-center gap-2 text-lg font-bold text-brand-700"><Mail className="size-5" /> Office Gmail</h3>
        <p className="mb-4 text-sm text-slate-600">Used to email applicants when their application is allotted or rejected – one at a time or all together.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="om-email">Office Gmail address</Label>
            <input id="om-email" type="email" className="input" placeholder="e.g. bsoshillong@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="om-name">Sender name (shown to the applicant)</Label>
            <input id="om-name" className="input" placeholder="e.g. BSO (Accommodation), CWE Shillong" value={senderName} onChange={(e) => setSenderName(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="om-pass">Gmail App Password {st.passwordSet && <span className="font-normal text-green-700">(saved)</span>}</Label>
            <input
              id="om-pass"
              type="password"
              autoComplete="new-password"
              className="input font-mono"
              placeholder={st.passwordSet ? 'Saved – type a new one only to change it' : '16 letters, e.g. abcd efgh ijkl mnop'}
              value={appPassword}
              onChange={(e) => setAppPassword(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">Not your normal Gmail password. Kept only on this computer, never shown again and not included in backups.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" icon={Save} loading={busy === 'save'} disabled={!!busy} onClick={save}>Save</Button>
          <Button icon={Send} loading={busy === 'test'} disabled={!!busy || !st.passwordSet || !st.email} onClick={test}>Send Test Email</Button>
          {st.passwordSet && <Button icon={Trash2} disabled={!!busy} onClick={forget}>Remove App Password</Button>}
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-sm">
          {st.passwordSet && st.email ? (
            <span className="flex items-start gap-1.5 text-green-800"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /> Ready: emails can be sent directly from {st.email}.</span>
          ) : (
            <span className="flex items-start gap-1.5 text-amber-800"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {st.email ? 'No App Password saved: emails open in Gmail to be sent one by one.' : 'Enter the office Gmail address.'}</span>
          )}
        </p>
      </Card>
      <Card className="p-5 text-sm">
        <h3 className="mb-2 font-bold text-brand-700">How to get a Gmail App Password</h3>
        <ol className="list-decimal space-y-1.5 pl-5 text-slate-700">
          <li>Sign in to the <b>office Gmail</b> in the browser.</li>
          <li>Open <b>Google Account → Security</b> and turn on <b>2-Step Verification</b> (needed once).</li>
          <li>In Google Account search for <b>App passwords</b>.</li>
          <li>Type a name such as <b>AWAS</b> and click <b>Create</b>.</li>
          <li>Google shows a 16-letter password. Copy it into the box here and click <b>Save</b>.</li>
          <li>Click <b>Send Test Email</b> – a test mail should reach the office inbox.</li>
        </ol>
        <p className="mt-3 text-xs text-slate-500">Gmail allows about 500 emails a day from one account. The App Password can be removed here or cancelled in the Google account at any time.</p>
      </Card>
    </div>
  );
}

const CONFIG_FIELDS: { key: string; label: string; type?: string; hint?: string; options?: [string, string][] }[] = [
  { key: 'appName', label: 'Application Name (header)', hint: 'Shown large at the top left, e.g. AWAS.' },
  { key: 'appTagline', label: 'Application Tagline (under the name)', hint: 'Small text under the name, e.g. Accommodation. Leave blank to hide the tagline.' },
  { key: 'appTitle', label: 'Application Title (header)', hint: 'Full name shown next to the name, e.g. Govt Married Accommodation Management System.' },
  { key: 'organisation', label: 'Organisation', hint: 'Printed on the letterhead of orders and proceedings.' },
  { key: 'office', label: 'Office' },
  { key: 'address', label: 'Address' },
  { key: 'ordersSignatory', label: 'Signing Authority for Orders' },
  { key: 'allotmentTenureYears', label: 'Standard Allotment Tenure (years)', type: 'number', hint: 'Used when an allotment is saved without a To Date.' },
  { key: 'vacationNoticeDays', label: 'Vacation Alert Window (days)', type: 'number', hint: 'Quarters due for vacation within this window appear in notifications.' },
  { key: 'notifyReceivedTemplate', label: 'Message to Applicant – Application Received / Awaiting Board', type: 'textarea', hint: 'Placeholders: {rank} {name} {indRef} (their own letter no. & date) {applicationNo} {applicationDate} {office} {organisation}' },
  { key: 'notifyAcceptedTemplate', label: 'Message to Applicant – Accepted / On Waiting List', type: 'textarea', hint: 'Placeholders: {rank} {name} {indRef} {applicationNo} {applicationDate} {category} {office} {organisation}' },
  { key: 'notifyWaitingTemplate', label: 'Message to Applicant – Waiting List: no quarter vacant in this month’s Board', type: 'textarea', hint: 'Placeholders: {rank} {name} {indRef} {applicationNo} {applicationDate} {month} {category} {waitingDays} {office} {organisation}' },
  { key: 'notifyAllottedTemplate', label: 'Message to Applicant – Allotted', type: 'textarea', hint: 'Placeholders: {rank} {name} {applicationNo} {applicationDate} {quarterNo} {category} {location} {orderNo} {allotmentDate} {takeoverDays} {office} {organisation}' },
  { key: 'notifyRejectedTemplate', label: 'Message to Applicant – Rejected', type: 'textarea', hint: 'Placeholders: {rank} {name} {applicationNo} {applicationDate} {reason} {rule} {office} {organisation}' },
  { key: 'notifyTakeoverTemplate', label: 'Message to Allottee – Not Taken Over (reminder)', type: 'textarea', hint: 'Placeholders: {rank} {name} {orderNo} {allotmentDate} {quarterNo} {category} {location} {takeoverBy} {office} {organisation}' },
  { key: 'notifyCancelledTemplate', label: 'Message to Allottee – Allotment Cancelled', type: 'textarea', hint: 'Placeholders: {rank} {name} {orderNo} {allotmentDate} {quarterNo} {cancelReason} {office} {organisation}' },
  { key: 'applicationNoPrefix', label: 'Application No. Prefix', hint: 'New applications are numbered <prefix>/<year>/0001, e.g. CWE/SHG/2026/0001. The serial restarts each year; existing numbers are not changed.' },
  { key: 'applicationAnnexure', label: 'Application Print – Annexure Label', hint: "Printed at the top right of the application, e.g. Annexure 'A'. Leave blank to omit." },
  { key: 'applicationAuthority', label: 'Application Print – Authority / Rules Heading', type: 'textarea', hint: 'Printed at the top of the application, bold and underlined. One line per line.' },
  { key: 'letterheadAlign', label: 'Letterhead Alignment (all letters)', type: 'select', options: [['left', 'Left'], ['centre', 'Centre']] },
  { key: 'signatureAlign', label: 'Signature Block Position', type: 'select', options: [['left', 'Left'], ['right', 'Right']] },
  { key: 'takeoverDays', label: 'Take-over Period (days)', type: 'number', hint: 'Days after allotment within which the quarter must be taken over from the BSO (default 8).' },
  { key: 'takeoverAction', label: 'Action when not taken over (SRO 308)', type: 'textarea' },
  { key: 'quarterStatusEditable', label: 'Quarter Status Editable in Register', type: 'select', options: [['no', 'No – only Allotment / Vacation change Occupied (default)'], ['yes', 'Yes – Status can be changed in Quarter Register']], hint: 'If Yes, the Status and occupant of a quarter can be edited directly in the Quarter Register. Allotment records are kept in step.' },
  { key: 'printMarginTop', label: 'Print Margin – Top (mm)', type: 'number', hint: 'Applies to every printout (0–40 mm).' },
  { key: 'printMarginBottom', label: 'Print Margin – Bottom (mm)', type: 'number' },
  { key: 'printMarginLeft', label: 'Print Margin – Left (mm)', type: 'number', hint: 'Keep wider for filing / binding.' },
  { key: 'printMarginRight', label: 'Print Margin – Right (mm)', type: 'number' },
  { key: 'allotmentNotes', label: 'Allotment Order – Notes (one note per line; lettered (a), (b)… automatically)', type: 'textarea' },
  { key: 'retentionNotes', label: 'Retention / Extension Order – Notes (one note per line)', type: 'textarea' },
];

function SystemConfig() {
  const [cfg, setCfg] = useState<Record<string, string | number> | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    api<Record<string, string | number>>('/config').then(setCfg).catch(toast.error);
  }, [toast]);
  if (!cfg) return <p className="text-slate-500">Loading…</p>;
  return (
    <Card className="max-w-3xl p-5">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const saved = await api<Record<string, string | number>>('/config', {
              method: 'PUT',
              body: {
                ...cfg,
                allotmentTenureYears: Number(cfg.allotmentTenureYears),
                vacationNoticeDays: Number(cfg.vacationNoticeDays),
                takeoverDays: Number(cfg.takeoverDays),
                printMarginTop: Number(cfg.printMarginTop),
                printMarginRight: Number(cfg.printMarginRight),
                printMarginBottom: Number(cfg.printMarginBottom),
                printMarginLeft: Number(cfg.printMarginLeft),
              },
            });
            setCfg(saved);
            applyPrintConfig(saved);
            toast.success('Configuration saved.');
          } catch (err) {
            toast.error(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        {CONFIG_FIELDS.map((f) => (
          <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2' : undefined}>
            <Label htmlFor={`cfg-${f.key}`}>{f.label}</Label>
            {f.type === 'select' ? (
              <select id={`cfg-${f.key}`} className="input" value={String(cfg[f.key] ?? f.options![0][0])} onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })}>
                {f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea id={`cfg-${f.key}`} rows={8} className="input" value={cfg[f.key] ?? ''} onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })} />
            ) : (
              <input id={`cfg-${f.key}`} type={f.type ?? 'text'} className="input" value={cfg[f.key] ?? ''} onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })} />
            )}
            {f.hint && <p className="mt-1 text-xs text-slate-500">{f.hint}</p>}
          </div>
        ))}
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" icon={Save} loading={busy}>Save Configuration</Button>
        </div>
      </form>
    </Card>
  );
}

/** The passkey a new user must enter to request an account. Only the Administrator sets it. */
function SignupPasskeyCard() {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [pk, setPk] = useState('');
  const [pk2, setPk2] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    api<{ signupPasskeySet?: boolean }>('/public-info').then((r) => setIsSet(!!r.signupPasskeySet)).catch(() => setIsSet(null));
  }, []);
  const save = async () => {
    if (pk.length < 6) return toast.error('Use at least 6 characters.');
    if (pk !== pk2) return toast.error('The two passkeys do not match.');
    setBusy(true);
    try {
      await api('/auth/signup-passkey', { method: 'PUT', body: { passkey: pk } });
      setIsSet(true);
      setPk('');
      setPk2('');
      toast.success('Sign-up passkey saved. Give it only to the person who should create accounts.');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3 p-4">
      <div>
        <h3 className="font-semibold text-slate-900">Sign-up Passkey</h3>
        <p className="text-sm text-slate-600">
          A new user must enter this passkey to request an account, so only the right owner decides who gets access.{' '}
          {isSet === false && <b className="text-red-700">Not set yet – sign-up is closed until you set one.</b>}
          {isSet === true && <b className="text-emerald-700">A passkey is set.</b>}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="pk-new">New passkey (at least 6 characters)</Label>
          <input id="pk-new" type="password" className="input" value={pk} autoComplete="new-password" onChange={(e) => setPk(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="pk-cf">Confirm passkey</Label>
          <input id="pk-cf" type="password" className="input" value={pk2} autoComplete="new-password" onChange={(e) => setPk2(e.target.value)} />
        </div>
        <div className="flex items-end">
          <Button variant="primary" icon={Save} loading={busy} disabled={!pk} onClick={save}>{isSet ? 'Change Passkey' : 'Set Passkey'}</Button>
        </div>
      </div>
    </Card>
  );
}

export default function Settings() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('User Management');
  const { isAdmin } = useAuth();
  return (
    <div className="space-y-4">
      <PageHeader icon={SettingsIcon} title="Settings" subtitle="Users, master data and system configuration" />
      {!isAdmin ? (
        <Card className="p-6 text-slate-700">Only administrators can change settings. Contact your administrator for access.</Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-1 border-b-2 border-brand-700/80" role="tablist">
            {TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('rounded-t-md px-5 py-2 text-sm font-semibold', tab === t ? 'bg-brand-700 text-white' : 'bg-brand-50 text-slate-800 hover:bg-brand-100')}>
                {t}
              </button>
            ))}
          </div>
          {tab === 'User Management' && (
            <>
              <SignupPasskeyCard />
              <Users />
            </>
          )}
          {tab === 'Master Data' && <MasterData />}
          {tab === 'Allotment Priority' && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                The order in which accepted applicants are taken up for allotment. It applies on the Seniority List, Waiting List and Quarter Allotment;
                the office names come from <b>Master Data → Office Names</b>.
              </p>
              <PriorityPanel onChanged={() => {}} />
            </div>
          )}
          {tab === 'Signatories' && <CrudPage cfg={signatories} embedded />}
          {tab === 'Office Email' && <OfficeEmail />}
          {tab === 'Appearance' && <Appearance />}
          {tab === 'System Configuration' && <SystemConfig />}
        </>
      )}
    </div>
  );
}
