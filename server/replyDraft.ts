import { all, type Rec } from './db.ts';
import { getConfig, priorityOf } from './logic.ts';
import { activePolicy } from './scrutiny.ts';
import { seniorityList } from './stats.ts';
import { cleanRule, ruleLabel } from '../src/lib/priority.ts';

/**
 * Drafts the reply to one para / RTI query / grievance from the system's own records: the policy in force and the
 * rules cited, the allotment procedure and priority rules (Settings), the seniority method, and – when the observation
 * names an applicant (service no. or name) – that applicant's application, seniority position and allotment.
 * It is a draft for the officer to check and edit before printing.
 */

const POLICY = /polic|sro|rule|basis|authority|under which|govt decision|order|regulation|entitle|eligib/i;
const PROCEDURE = /allot|procedure|process|method|board|criteria|how|vacan|take.?over|tenure|quarter|scrutin/i;
const SENIORITY = /senior|enrol|merit|priority|precedence|waiting|rank|order of|maintain/i;

const fmt = (d: unknown) => {
  const s = String(d ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('.') : s || '—';
};
const up = (s: unknown) => String(s ?? '').trim().toUpperCase();

/** Applicant named in the observation: by service no. (e.g. MES-123456, IC-12345 A), else by full name. */
function findApplicant(text: string): Rec | undefined {
  const apps = all('applications');
  const tokens = (text.toUpperCase().match(/[A-Z]{0,4}[-/]?\d{4,}[A-Z]?/g) ?? []).map((t) => t.replace(/\s+/g, ''));
  for (const t of tokens) {
    const hit = apps.find((a) => up(a.serviceNo).replace(/\s+/g, '') === t);
    if (hit) return hit;
  }
  const upper = text.toUpperCase();
  return apps.find((a) => {
    const name = up(a.name);
    return name.length >= 6 && upper.includes(name);
  });
}

/** Rules of the policy that the observation refers to: by rule number, else by shared words. */
function citedRules(text: string, rules: string[]): string[] {
  const picked: string[] = [];
  for (const m of text.matchAll(/rule\s*(\d+(?:\s*\(\d+\))?)/gi)) {
    const num = m[1].replace(/\s+/g, '');
    const hit = rules.find((r) => new RegExp(`^\\s*(rule\\s*)?${num.replace(/\(/, '\\(').replace(/\)/, '\\)')}[\\s.)]`, 'i').test(r));
    if (hit && !picked.includes(hit)) picked.push(hit);
  }
  if (picked.length) return picked;
  const words = [...new Set(text.toLowerCase().match(/[a-z]{5,}/g) ?? [])];
  return rules
    .map((r) => ({ r, score: words.filter((w) => r.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => x.r);
}

export function draftReply(observation: string): { reply: string; basis: string[] } {
  const text = String(observation ?? '').trim();
  if (!text) throw new Error('Write the observation first.');
  const cfg = getConfig();
  const policy = activePolicy();
  const rules: string[] = Array.isArray(policy?.rules) ? policy!.rules : [];
  const priorityRules = cfg.priorityRules ?? [];
  const applicant = findApplicant(text);
  const basis: string[] = [];
  const parts: string[] = [];
  const wantAll = !POLICY.test(text) && !PROCEDURE.test(text) && !SENIORITY.test(text) && !applicant;

  if (wantAll || POLICY.test(text)) {
    if (policy) {
      basis.push(policy.title);
      const cited = citedRules(text, rules);
      parts.push(
        `Allotment of Govt accommodation under this office is made under ${policy.title}${policy.short ? ` (${policy.short})` : ''}.` +
          (cited.length
            ? ` The relevant provisions are:\n${cited.map((r) => `   – ${r.trim()}`).join('\n')}`
            : ''),
      );
      if (cited.length) basis.push(...cited.map((r) => r.slice(0, 40)));
    } else {
      parts.push('No policy document is uploaded in the system yet. Upload the policy under Application Scrutiny → Authority before replying.');
    }
  }

  if (wantAll || PROCEDURE.test(text) || applicant) {
    parts.push(
      `Allotment procedure: applications are registered and scrutinised for eligibility and entitlement. Vacant quarters are allotted from the waiting list in order of seniority, through the allotment board, and allotment orders are issued. ` +
        `The allottee must take over the quarter within ${cfg.takeoverDays} days of the allotment letter, failing which action is taken as per Rule 7(1) of SRO 308. ` +
        `The allotment is valid for ${cfg.allotmentTenureYears} years, subject to the rules.`,
    );
    basis.push('Allotment procedure');
  }

  if (wantAll || SENIORITY.test(text) || applicant) {
    const order = priorityRules.length
      ? `First by priority group (${priorityRules.map((r, i) => `${i + 1}. ${ruleLabel(cleanRule(r))}`).join('; ')}; others after these), then`
      : 'Seniority is based on';
    parts.push(
      `Seniority is maintained as follows. Within each category of accommodation and accommodation pool, ${order.charAt(0).toLowerCase() + order.slice(1)} by date of enrolment in service, then by date of application, and finally by application number. Seniority numbers are assigned in that order and the waiting list is revised as applications are added.`,
    );
    basis.push('Seniority method');
  }

  if (applicant) {
    const a = applicant;
    const who = `${a.rank && a.rank !== 'Civilian' ? `${a.rank} ` : ''}${a.name} (Service No. ${a.serviceNo})`;
    const allot = all('allotments').find((x) => x.applicationNo === a.applicationNo && x.status === 'Allotted')
      ?? all('allotments').find((x) => up(x.serviceNo) === up(a.serviceNo) && x.status === 'Allotted');
    const lines = [`${who} applied on ${fmt(a.applicationDate)} vide Application No. ${a.applicationNo}, with date of enrolment ${fmt(a.dateOfEnrolment)}, for ${a.categoryRequested ?? 'the accommodation requested'}.`];
    const pr = priorityOf(a, priorityRules);
    if (allot) {
      lines.push(`Quarter ${allot.quarterNo} was allotted vide Order No. ${allot.orderNo} dated ${fmt(allot.allotmentDate)}, under ${priorityRules.length ? `priority group ${pr.label || pr.group}` : 'seniority'}.`);
      basis.push(`Order No. ${allot.orderNo}`);
    } else {
      const list = seniorityList({ category: String(a.categoryRequested ?? ''), accnPool: String(a.accnPool ?? '') }) as Rec[];
      const row = list.find((x) => x.applicationNo === a.applicationNo);
      lines.push(
        row
          ? `The applicant stands at Seniority No. ${row.seniorityNo} in the waiting list for ${a.categoryRequested}${a.accnPool ? ` (${a.accnPool})` : ''}${priorityRules.length ? `, priority group ${pr.label || pr.group}` : ''}. No quarter has been allotted to date.`
          : `The application is registered; the applicant is not yet in the waiting list (status: ${a.status}).`,
      );
    }
    parts.push(lines.join(' '));
    basis.push(`Applicant: ${a.applicationNo}`);
  }

  const reply = parts.map((p, i) => `${i + 1}. ${p}`).join('\n\n');
  return { reply, basis };
}
