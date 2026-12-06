import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { User, Lock, Eye, EyeOff, Loader2, AlertCircle, Info, ShieldCheck, Wifi, Database, KeyRound, House, FilePlus2, ClipboardCheck, Award, DoorOpen, ArrowRight, UserPlus, ShieldQuestion, BadgeCheck, ArrowLeft, Upload, CheckCircle2, IdCard, Settings2 } from 'lucide-react';
import { SECURITY_QUESTIONS, OWN_QUESTION } from '../lib/securityQuestions';
import { useAuth } from '../lib/context';
import IndianFlag from '../components/IndianFlag';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/800.css';
import '@fontsource/playfair-display/600-italic.css';
import '../login.css';

/** How an application moves through AWAS (lights up step by step on the login page). */
const FLOW = [
  { icon: FilePlus2, label: 'Apply', note: 'New application' },
  { icon: ClipboardCheck, label: 'Scrutiny', note: 'As per policy' },
  { icon: Award, label: 'Seniority', note: 'Type & pool-wise' },
  { icon: KeyRound, label: 'Allotment', note: 'Order issued' },
  { icon: DoorOpen, label: 'Occupation', note: 'Take-over' },
];

const TRUST = [
  { icon: ShieldCheck, label: 'Secure Login' },
  { icon: Wifi, label: 'Works Offline' },
  { icon: Database, label: 'Data Backup' },
];

// "Remember Me" keeps only the username on this computer.
const REMEMBER_KEY = 'awas-login-username';
const readRemembered = () => {
  try {
    return localStorage.getItem(REMEMBER_KEY) || '';
  } catch {
    return '';
  }
};
const writeRemembered = (name: string) => {
  try {
    if (name) localStorage.setItem(REMEMBER_KEY, name);
    else localStorage.removeItem(REMEMBER_KEY);
  } catch {
    /* storage unavailable: nothing to remember */
  }
};

/** Large faint house silhouette ("shadow" picture) for the empty space between the title and the card. */
function ShadowHouse() {
  return (
    <svg className="aw-house" viewBox="0 0 520 380" aria-hidden="true">
      <ellipse cx="260" cy="352" rx="230" ry="16" className="gnd" />
      {/* tree */}
      <rect x="452" y="240" width="12" height="108" rx="4" className="sil" />
      <circle cx="458" cy="214" r="46" className="sil" />
      <circle cx="432" cy="240" r="30" className="sil" />
      <circle cx="486" cy="238" r="28" className="sil" />
      {/* chimney + smoke */}
      <rect x="292" y="58" width="26" height="60" className="sil" />
      <path className="smoke" d="M305 50 c-14 -14 14 -22 0 -38 c-12 -12 12 -20 2 -32" />
      {/* main two-storey block */}
      <path className="sil" d="M60 160 L210 52 L360 160 Z" />
      <rect x="82" y="156" width="256" height="196" className="sil" />
      {/* side wing */}
      <path className="sil" d="M330 214 L392 170 L438 214 Z" />
      <rect x="338" y="210" width="94" height="142" className="sil" />
      {/* windows and door (cut-outs) */}
      {[[108, 186], [176, 186], [244, 186], [108, 262], [244, 262]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width="46" height="46" rx="3" className="cut" />
          <path className="pane" d={`M${x + 23} ${y} V${y + 46} M${x} ${y + 23} H${x + 46}`} />
        </g>
      ))}
      <rect x="180" y="262" width="42" height="90" rx="3" className="cut" />
      <circle cx="214" cy="310" r="3" className="sil" />
      <rect x="360" y="236" width="50" height="40" rx="3" className="cut" />
      <circle cx="210" cy="112" r="16" className="cut" />
      {/* fence */}
      <path className="fence" d="M20 352 V318 M44 352 V318 M68 352 V318 M8 330 H80 M8 344 H80" />
    </svg>
  );
}

/** Evening skyline of married-quarter blocks with windows lighting up, and a road with moving lane marks. */
function Skyline() {
  const blocks: [number, number, number, boolean][] = [
    // x, width, height, back row
    [0, 120, 120, true], [100, 90, 165, false], [185, 130, 110, true], [300, 110, 150, false], [400, 150, 95, true],
    [530, 100, 175, false], [620, 140, 120, true], [745, 120, 155, false], [850, 160, 105, true], [990, 110, 170, false],
    [1085, 140, 125, true], [1210, 120, 150, false], [1315, 150, 100, true], [1450, 150, 140, false],
  ];
  return (
    <svg className="aw-skyline" viewBox="0 0 1600 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {blocks.map(([x, w, h, back], i) => {
        const y = 200 - h;
        const cols = Math.floor((w - 16) / 22);
        const rows = Math.floor((h - 20) / 26);
        return (
          <g key={x}>
            <rect x={x} y={y} width={w} height={h} className={back ? 'bk2' : 'bk'} />
            {Array.from({ length: rows }, (_, r) =>
              Array.from({ length: cols }, (_, c) => (
                <rect
                  key={`${r}-${c}`}
                  x={x + 10 + c * 22}
                  y={y + 12 + r * 26}
                  width="11"
                  height="13"
                  rx="1.5"
                  className="win"
                  style={{ animationDelay: `${((i * 7 + r * 3 + c * 5) % 23) * -0.31}s` }}
                />
              )),
            )}
          </g>
        );
      })}
      <rect x="0" y="198" width="1600" height="32" className="road" />
      <line x1="0" y1="214" x2="1600" y2="214" className="lane" />
    </svg>
  );
}

// Kept short: they sit in the narrow space between the emblem and the flag.
const QUOTES_LEFT = ['Service Before Self', 'Fair & Transparent', 'Integrity First'];
const QUOTES_RIGHT = ['Every Quarter Counts', 'Seniority First', 'Homes for Families'];

function RotatingQuote({ quotes, side }: { quotes: string[]; side: 'left' | 'right' }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % quotes.length), 5000);
    return () => clearInterval(t);
  }, [quotes.length]);
  return (
    <div className={`lw-quote ${side}`} aria-live="off">
      <span key={i} className="lw-quote-text">
        <b>“</b>
        {quotes[i]}
        <b>”</b>
      </span>
    </div>
  );
}

/** Text split into letters that animate in one by one. */
/** Text split into letters that animate in one by one. */
function Letters({ text, delay = 0.2, step = 0.05 }: { text: string; delay?: number; step?: number }) {
  return (
    <span className="lw-letters" aria-hidden="true" style={{ '--delay': `${delay}s`, '--step': `${step}s` } as CSSProperties}>
      {[...text].map((ch, i) => (
        <span key={i} className={ch === ' ' ? 'sp' : 'ch'} style={{ '--i': i } as CSSProperties}>
          {ch === ' ' ? ' ' : ch}
        </span>
      ))}
    </span>
  );
}

/** Floating-label input in the login card's style. */
function Field({ id, label, icon: Icon, value, onChange, type = 'text', auto, autoFocus, secret }: {
  id: string; label: string; icon: typeof User; value: string; onChange: (v: string) => void; type?: string; auto?: string; autoFocus?: boolean; secret?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="aw-field">
      <input id={id} placeholder=" " type={secret ? (show ? 'text' : 'password') : type} autoComplete={auto} autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} required />
      <label htmlFor={id}>{label}</label>
      <Icon className="ico" size={20} />
      {secret && (
        <button type="button" className="aw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff size={20} /> : <Eye size={20} />}
        </button>
      )}
    </div>
  );
}

/** Security question: a ready list or one's own, and the answer. */
function QuestionFields({ q, setQ, own, setOwn, answer, setAnswer }: { q: string; setQ: (v: string) => void; own: string; setOwn: (v: string) => void; answer: string; setAnswer: (v: string) => void }) {
  return (
    <>
      <div className="aw-field aw-select">
        <select id="sq" value={q} onChange={(e) => setQ(e.target.value)}>
          {[...SECURITY_QUESTIONS, OWN_QUESTION].map((x) => <option key={x}>{x}</option>)}
        </select>
        <label htmlFor="sq">Security question (for Forgot Password)</label>
        <ShieldQuestion className="ico" size={20} />
      </div>
      {q === OWN_QUESTION && <Field id="sq-own" label="Write your question" icon={ShieldQuestion} value={own} onChange={setOwn} />}
      <Field id="sq-ans" label="Answer" icon={BadgeCheck} value={answer} onChange={setAnswer} auto="off" />
    </>
  );
}

type Mode = 'login' | 'signup' | 'forgot' | 'setup';

function CardHead({ icon: Icon, title, sub }: { icon: typeof User; title: string; sub: string }) {
  return (
    <div className="aw-card-head">
      <span className="aw-key">
        <Icon size={32} strokeWidth={2} />
      </span>
      <h3>{title}</h3>
      <p>{sub}</p>
    </div>
  );
}
const Errors = ({ error }: { error: string }): ReactNode =>
  error ? (
    <div className="aw-msg err" role="alert">
      <AlertCircle size={18} /> {error}
    </div>
  ) : null;
const SubmitButton = ({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) => (
  <button className="aw-btn" disabled={busy}>
    {busy ? <Loader2 size={22} className="lw-spin" /> : null}
    {busy ? busyLabel : label}
    {!busy && <ArrowRight size={22} className="arrow" />}
  </button>
);
const BackLink = ({ onClick }: { onClick: () => void }) => (
  <p className="aw-alt">
    <button type="button" className="aw-link" onClick={onClick}><ArrowLeft size={14} /> Back to Sign In</button>
  </p>
);

/** Sign-up, first Administrator and password checks shared by the forms. */
function checkAccount(v: { fullName: string; username: string; password: string; confirm: string; question: string; answer: string }) {
  if (!v.fullName.trim()) return 'Enter your full name.';
  if (!/^[a-z0-9_.-]{3,32}$/.test(v.username.trim().toLowerCase())) return 'User ID must be 3–32 characters: letters, digits, _ . -';
  if (v.password.length < 8) return 'Password must be at least 8 characters.';
  if (v.password !== v.confirm) return 'The two passwords do not match.';
  if (v.question.trim().length < 5) return 'Write your security question.';
  if (v.answer.trim().length < 2) return 'Give an answer to the security question.';
  return '';
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
  return j as T;
}

export default function Login() {
  const { login } = useAuth();
  const [org, setOrg] = useState({ organisation: 'CWE Shillong', office: '' });
  const [username, setUsername] = useState(readRemembered);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(() => !!readRemembered());
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [mode, setMode] = useState<Mode>('login');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);
  // Sign up / first Administrator
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('Dealing Clerk');
  const [passkey, setPasskey] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [q, setQ] = useState<string>(SECURITY_QUESTIONS[0]);
  const [ownQ, setOwnQ] = useState('');
  const [answer, setAnswer] = useState('');
  // Forgot password
  const [question, setQuestion] = useState('');
  // First run
  const [setupTab, setSetupTab] = useState<'admin' | 'restore'>('admin');
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    fetch('/api/public-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j) return;
        setOrg(j);
        if (j.setupRequired) setMode('setup');
      })
      .catch(() => {});
  }, []);

  const go = (m: Mode) => {
    setMode(m);
    setError('');
    setNotice('');
    setBusy(false);
    setPassword('');
    setNewPw('');
    setConfirmPw('');
    setAnswer('');
    setQuestion('');
  };
  const failWith = (err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
    setShake(true);
    setBusy(false);
  };
  const questionText = q === OWN_QUESTION ? ownQ : q;
  const account = () => ({ fullName, username: username.trim().toLowerCase(), password: newPw, securityQuestion: questionText, securityAnswer: answer });

  const signup = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = checkAccount({ fullName, username, password: newPw, confirm: confirmPw, question: questionText, answer });
    if (bad) return failWith(bad);
    if (!passkey.trim()) return failWith('Enter the sign-up passkey given by the Administrator.');
    setBusy(true);
    setError('');
    try {
      await post('/api/auth/signup', { ...account(), role, passkey });
      go('login');
      setNotice('Sign-up request sent. You can sign in after the Administrator approves it (Settings → User Management).');
    } catch (err) {
      failWith(err);
    }
  };

  const setupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = checkAccount({ fullName, username, password: newPw, confirm: confirmPw, question: questionText, answer });
    if (bad) return failWith(bad);
    setBusy(true);
    setError('');
    try {
      await post('/api/setup/admin', account());
      await login(username.trim().toLowerCase(), newPw);
      writeRemembered(username.trim().toLowerCase());
    } catch (err) {
      failWith(err);
    }
  };

  const setupRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return failWith('Choose the AWAS backup ZIP file.');
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/setup/restore', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The backup could not be restored.');
      go('login');
      setNotice(`Backup restored: ${j.records ?? 0} records, ${j.documents ?? 0} documents and ${j.users ?? 0} user(s). Sign in with your usual user ID and password.`);
      fetch('/api/public-info').then((r) => r.json()).then(setOrg).catch(() => {});
    } catch (err) {
      failWith(err);
    }
  };

  const forgotStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!question) {
        const j = await post<{ question: string }>('/api/auth/forgot/question', { username });
        setQuestion(j.question);
        setBusy(false);
        return;
      }
      if (newPw.length < 8) throw new Error('New password must be at least 8 characters.');
      if (newPw !== confirmPw) throw new Error('The two passwords do not match.');
      await post('/api/auth/forgot/reset', { username, answer, newPassword: newPw });
      go('login');
      setNotice('Password changed. Sign in with your new password.');
    } catch (err) {
      failWith(err);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const name = username.trim();
    try {
      await login(name, password);
      writeRemembered(remember ? name : '');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setShake(true);
      setBusy(false);
    }
  };

  const capsCheck = (e: React.KeyboardEvent) => setCaps(e.getModifierState?.('CapsLock') || false);
  const title = `HQ ${org.organisation}`.toUpperCase().replace(/^HQ HQ /, 'HQ ');

  return (
    <div className="lw-page aw">
      <header className="lw-head">
        <span className="lw-emb">
          <img className="lw-emblem" src="/logo-left.png" alt="Corps of Engineers emblem" />
        </span>
        <div className="lw-head-center">
          <RotatingQuote quotes={QUOTES_LEFT} side="left" />
          <span className="lw-divider" />
          <IndianFlag side="left" />
          <div className="lw-head-mid">
            <h1 aria-label={title}>
              <Letters text={title} />
            </h1>
            <span className="lw-gold-rule" />
            <p aria-label="ONE MEETING EXPECTATION">
              <Letters text="ONE MEETING EXPECTATION" delay={0.9} step={0.035} />
            </p>
          </div>
          <IndianFlag side="right" />
          <span className="lw-divider" />
          <RotatingQuote quotes={QUOTES_RIGHT} side="right" />
        </div>
        <span className="lw-emb right">
          <img className="lw-emblem" src="/logo-right.png" alt="Military Engineer Services emblem" />
        </span>
      </header>

      <main className="aw-body">
        <span className="aw-moon" aria-hidden="true" />
        <ShadowHouse />
        <Skyline />

        <section className="aw-hero">
          <span className="aw-chip">
            <House size={16} /> Govt Married Accommodation
          </span>
          <h2 className="aw-title" aria-label="AWAS">
            <Letters text="AWAS" delay={0.4} step={0.12} />
          </h2>
          <p className="aw-sub">
            Married Accommodation <span>Management System</span>
          </p>
          <span className="aw-rule" />
          <ol className="aw-flow" aria-label="Application process">
            {FLOW.map(({ icon: Icon, label, note }, i) => (
              <li key={label} style={{ '--i': i } as CSSProperties}>
                <span className="dot">
                  <Icon size={26} strokeWidth={1.9} />
                </span>
                <span>
                  {label}
                  <small>{note}</small>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className={`aw-card ${shake ? 'shake' : ''}`} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(false)}>
          {mode === 'login' && (
            <>
              <CardHead icon={KeyRound} title="Welcome" sub="Sign in to continue to AWAS" />
            <form onSubmit={submit}>
              <div className="aw-field">
                <input
                  id="username"
                  placeholder=" "
                  autoComplete="username"
                  autoFocus={!username}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
                <label htmlFor="username">User ID / Login ID</label>
                <User className="ico" size={20} />
              </div>
              <div className="aw-field">
                <input
                  id="password"
                  placeholder=" "
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus={!!username}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={capsCheck}
                  onKeyDown={capsCheck}
                  onBlur={() => setCaps(false)}
                  required
                />
                <label htmlFor="password">Password</label>
                <Lock className="ico" size={20} />
                <button type="button" className="aw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {caps && <div className="aw-hint">Caps Lock is on</div>}

              <div className="aw-row">
                <label>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember Me
                </label>
                <button type="button" className="aw-link" onClick={() => go('forgot')}>
                  Forgot Password?
                </button>
              </div>
              {notice && (
                <div className="aw-msg ok" role="status">
                  <CheckCircle2 size={18} /> {notice}
                </div>
              )}
              {error && (
                <div className="aw-msg err" role="alert">
                  <AlertCircle size={18} /> {error}
                </div>
              )}

              <button className="aw-btn" disabled={busy}>
                {busy ? <Loader2 size={22} className="lw-spin" /> : null}
                {busy ? 'Signing in…' : 'Sign In'}
                {!busy && <ArrowRight size={22} className="arrow" />}
              </button>
              <p className="aw-alt">
                New user? <button type="button" className="aw-link" onClick={() => go('signup')}>Sign Up</button>
              </p>
            </form>
            </>
          )}

          {mode === 'signup' && (
            <>
              <CardHead icon={UserPlus} title="Sign Up" sub="Request a login – the Administrator approves it" />
              <form onSubmit={signup} className="aw-scroll">
                <Field id="su-name" label="Full name (Rank & Name)" icon={IdCard} value={fullName} onChange={setFullName} autoFocus />
                <Field id="su-user" label="Choose a User ID" icon={User} value={username} onChange={setUsername} auto="username" />
                <div className="aw-field aw-select">
                  <select id="su-role" value={role} onChange={(e) => setRole(e.target.value)}>
                    <option>Dealing Clerk</option>
                    <option>Committee Member</option>
                  </select>
                  <label htmlFor="su-role">Role requested</label>
                  <Settings2 className="ico" size={20} />
                </div>
                <Field id="su-passkey" label="Sign-up Passkey (from the Administrator)" icon={KeyRound} value={passkey} onChange={setPasskey} auto="off" secret />
                <Field id="su-pw" label="Password (at least 8 characters)" icon={Lock} value={newPw} onChange={setNewPw} auto="new-password" secret />
                <Field id="su-cf" label="Confirm password" icon={Lock} value={confirmPw} onChange={setConfirmPw} auto="new-password" secret />
                <QuestionFields q={q} setQ={setQ} own={ownQ} setOwn={setOwnQ} answer={answer} setAnswer={setAnswer} />
                <Errors error={error} />
                <SubmitButton busy={busy} label="Send Sign-up Request" busyLabel="Sending…" />
                <BackLink onClick={() => go('login')} />
              </form>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <CardHead icon={ShieldQuestion} title="Forgot Password" sub={question ? 'Answer your security question' : 'Enter your User ID'} />
              <form onSubmit={forgotStep}>
                <Field id="fp-user" label="User ID / Login ID" icon={User} value={username} onChange={(v) => (setUsername(v), setQuestion(''))} auto="username" autoFocus={!question} />
                {question && (
                  <>
                    <div className="aw-question"><ShieldQuestion size={18} /> {question}</div>
                    <Field id="fp-ans" label="Your answer" icon={BadgeCheck} value={answer} onChange={setAnswer} auto="off" autoFocus />
                    <Field id="fp-pw" label="New password (at least 8 characters)" icon={Lock} value={newPw} onChange={setNewPw} auto="new-password" secret />
                    <Field id="fp-cf" label="Confirm new password" icon={Lock} value={confirmPw} onChange={setConfirmPw} auto="new-password" secret />
                  </>
                )}
                {!question && <div className="aw-msg info"><Info size={18} /> No security question set? Ask the Administrator to reset your password.</div>}
                <Errors error={error} />
                <SubmitButton busy={busy} label={question ? 'Set New Password' : 'Next'} busyLabel="Please wait…" />
                <BackLink onClick={() => go('login')} />
              </form>
            </>
          )}

          {mode === 'setup' && (
            <>
              <CardHead icon={Settings2} title="Set up AWAS" sub="New installation – no user yet" />
              <div className="aw-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={setupTab === 'admin'} className={setupTab === 'admin' ? 'on' : ''} onClick={() => (setSetupTab('admin'), setError(''))}>
                  <UserPlus size={16} /> Create Administrator
                </button>
                <button type="button" role="tab" aria-selected={setupTab === 'restore'} className={setupTab === 'restore' ? 'on' : ''} onClick={() => (setSetupTab('restore'), setError(''))}>
                  <Upload size={16} /> Restore from Backup
                </button>
              </div>
              {setupTab === 'admin' ? (
                <form onSubmit={setupAdmin} className="aw-scroll">
                  <div className="aw-msg info"><Info size={18} /> Starting fresh? Create the first Administrator. Others can then use Sign Up.</div>
                  <Field id="ad-name" label="Full name (Rank & Name)" icon={IdCard} value={fullName} onChange={setFullName} autoFocus />
                  <Field id="ad-user" label="Administrator User ID" icon={User} value={username} onChange={setUsername} auto="username" />
                  <Field id="ad-pw" label="Password (at least 8 characters)" icon={Lock} value={newPw} onChange={setNewPw} auto="new-password" secret />
                  <Field id="ad-cf" label="Confirm password" icon={Lock} value={confirmPw} onChange={setConfirmPw} auto="new-password" secret />
                  <QuestionFields q={q} setQ={setQ} own={ownQ} setOwn={setOwnQ} answer={answer} setAnswer={setAnswer} />
                  <Errors error={error} />
                  <SubmitButton busy={busy} label="Create & Sign In" busyLabel="Creating…" />
                </form>
              ) : (
                <form onSubmit={setupRestore}>
                  <div className="aw-msg info"><Info size={18} /> Moving from another computer? Choose the latest AWAS backup ZIP. All data and the same users come back – sign in with the old User ID and password.</div>
                  <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  <button type="button" className="aw-file" onClick={() => fileRef.current?.click()}>
                    <Upload size={20} />
                    <span>{file ? <><b>{file.name}</b><small>{(file.size / 1048576).toFixed(1)} MB – click to change</small></> : <><b>Choose Backup File…</b><small>AWAS-backup-….zip</small></>}</span>
                  </button>
                  <Errors error={error} />
                  <SubmitButton busy={busy} label="Restore Backup" busyLabel="Restoring…" />
                </form>
              )}
            </>
          )}

          <div className="aw-trust">
            {TRUST.map(({ icon: Icon, label }) => (
              <span key={label}>
                <Icon size={15} /> {label}
              </span>
            ))}
          </div>
        </section>
      </main>
      <footer className="lw-foot">AWAS — Govt Married Accommodation Management System{org.office ? ` · ${org.office}, ${org.organisation}` : ''}</footer>
    </div>
  );
}
