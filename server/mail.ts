/**
 * Sending email from the office Gmail account (smtp.gmail.com, SSL port 465) with a Google App Password.
 *
 * - No extra packages: a small SMTP client on node:tls.
 * - The App Password is kept only on this computer (DATA_DIR/mail-secret.json), never sent back to the
 *   browser and not included in backups (backups hold the database and uploads only).
 */
import { connect, type TLSSocket } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './db.ts';

const SECRET = join(DATA_DIR, 'mail-secret.json');
type Secret = { appPassword: string; senderName?: string };

function readSecret(): Secret | null {
  try {
    const s = JSON.parse(readFileSync(SECRET, 'utf8'));
    return s?.appPassword ? { appPassword: String(s.appPassword), senderName: s.senderName ? String(s.senderName) : '' } : null;
  } catch {
    return null;
  }
}

/** What the browser may know: whether a password is saved, and the sender name. */
export function mailStatus() {
  const s = readSecret();
  return { passwordSet: !!s, senderName: s?.senderName ?? '' };
}

/** Saves the sender name and (when given) a new App Password; an empty `appPassword` keeps the saved one. `clear` removes it. */
export function saveMailSecret(input: { appPassword?: string; senderName?: string; clear?: boolean }) {
  if (input.clear) {
    if (existsSync(SECRET)) unlinkSync(SECRET);
    return mailStatus();
  }
  const cur = readSecret();
  const pass = String(input.appPassword ?? '').replace(/\s+/g, '');
  if (pass && !/^[A-Za-z0-9]{16}$/.test(pass)) throw new Error('A Google App Password is 16 letters (shown in 4 groups of 4). Copy it exactly from your Google account.');
  const appPassword = pass || cur?.appPassword;
  if (!appPassword) throw new Error('Enter the App Password.');
  writeFileSync(SECRET, JSON.stringify({ appPassword, senderName: String(input.senderName ?? cur?.senderName ?? '').trim().slice(0, 80) }), { mode: 0o600 });
  return mailStatus();
}

/* ------------------------------------------------------------------ */
/* Minimal SMTP session                                                */
/* ------------------------------------------------------------------ */

class Smtp {
  private buf = '';
  private waiters: ((line: string) => void)[] = [];
  /** Replies that arrived before anyone was waiting for them (e.g. the greeting). */
  private replies: string[] = [];
  private sock: TLSSocket;
  private constructor(sock: TLSSocket) {
    this.sock = sock;
    sock.setEncoding('utf8');
    sock.on('data', (d: string) => {
      this.buf += d;
      // A reply is complete at a line "NNN text" (a "NNN-text" line means more follows).
      let m: RegExpExecArray | null;
      while ((m = /^(\d{3}) .*\r?\n/m.exec(this.buf))) {
        const end = m.index + m[0].length;
        const reply = this.buf.slice(0, end);
        this.buf = this.buf.slice(end);
        const w = this.waiters.shift();
        if (w) w(reply);
        else this.replies.push(reply);
      }
    });
  }

  static open(): Promise<Smtp> {
    return new Promise((resolve, reject) => {
      // Gmail, unless a test mail server is given (AWAS_SMTP_HOST / AWAS_SMTP_PORT; AWAS_SMTP_TEST_CA for its certificate).
      const host = process.env.AWAS_SMTP_HOST || 'smtp.gmail.com';
      const port = Number(process.env.AWAS_SMTP_PORT) || 465;
      const ca = process.env.AWAS_SMTP_TEST_CA ? readFileSync(process.env.AWAS_SMTP_TEST_CA) : undefined;
      const sock = connect({ host, port, servername: host, timeout: 20000, ...(ca ? { ca } : {}) });
      const fail = (e: Error) => reject(new Error(`Could not reach Gmail (${e.message}). Check the internet connection.`));
      sock.once('error', fail);
      sock.once('timeout', () => (sock.destroy(), fail(new Error('timed out'))));
      sock.once('secureConnect', async () => {
        const s = new Smtp(sock);
        try {
          await s.expect(null, 220);
          resolve(s);
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  /** Sends a command (or nothing, for the greeting) and checks the reply code. */
  expect(cmd: string | null, ...codes: number[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Gmail did not answer in time.')), 30000);
      const handle = (reply: string) => {
        clearTimeout(t);
        const code = Number(reply.slice(0, 3));
        if (codes.includes(code)) resolve(reply);
        else reject(new Error(reply.trim().split(/\r?\n/).pop()!.slice(4) || `Gmail refused (${code}).`));
      };
      // Only a reply nobody asked for yet (the greeting, or the answer to a message body) can be waiting.
      const early = cmd === null ? this.replies.shift() : undefined;
      if (early !== undefined) handle(early);
      else this.waiters.push(handle);
      if (cmd !== null) this.sock.write(`${cmd}\r\n`);
    });
  }

  write(data: string) {
    this.sock.write(data);
  }

  close() {
    try {
      this.sock.write('QUIT\r\n');
    } catch {
      /* already closed */
    }
    this.sock.end();
  }
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const wrap76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n');

export type Outgoing = { to: string; subject: string; body: string };
export type Result = { to: string; ok: boolean; error?: string };

/** Sends each message over one Gmail session. Returns a result per message (one failure does not stop the rest). */
export async function sendMails(from: string, messages: Outgoing[]): Promise<Result[]> {
  const secret = readSecret();
  if (!from) throw new Error('Set the office Gmail address in Settings → Office Email.');
  if (!secret) throw new Error('Save the Gmail App Password in Settings → Office Email first.');
  const s = await Smtp.open();
  const results: Result[] = [];
  try {
    await s.expect('EHLO awas.local', 250);
    await s.expect('AUTH LOGIN', 334);
    await s.expect(b64(from), 334);
    try {
      await s.expect(b64(secret.appPassword), 235);
    } catch {
      throw new Error('Gmail did not accept the sign-in. Check the Gmail address and the App Password (Settings → Office Email).');
    }
    const fromHeader = secret.senderName ? `${encodeHeader(secret.senderName)} <${from}>` : from;
    for (const m of messages) {
      try {
        if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(m.to)) throw new Error('Invalid email address.');
        await s.expect(`MAIL FROM:<${from}>`, 250);
        await s.expect(`RCPT TO:<${m.to}>`, 250, 251);
        await s.expect('DATA', 354);
        const msg = [
          `From: ${fromHeader}`,
          `To: <${m.to}>`,
          `Subject: ${encodeHeader(m.subject)}`,
          `Date: ${new Date().toUTCString()}`,
          `Message-ID: <${randomUUID()}@awas.local>`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          wrap76(b64(m.body.replace(/\r?\n/g, '\r\n'))),
        ].join('\r\n');
        s.write(`${msg}\r\n.\r\n`);
        await s.expect(null, 250);
        results.push({ to: m.to, ok: true });
        // Gentle pace: Gmail limits bursts.
        await new Promise((r) => setTimeout(r, 400));
      } catch (e) {
        results.push({ to: m.to, ok: false, error: e instanceof Error ? e.message : String(e) });
        try {
          await s.expect('RSET', 250);
        } catch {
          /* session may be gone; remaining sends will report their own errors */
        }
      }
    }
  } finally {
    s.close();
  }
  return results;
}
