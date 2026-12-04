/**
 * Splits a rules document (e.g. SRO 308) into rules and their paras / sub-rules:
 *   Rule 3(1), Rule 3(2) …, Rule 2(a) …, Rule 20(i) …, Rule 7 – GoI Decision (1) …
 *
 * Works on the text of each PDF page: page numbers and the footnotes at the foot of a page
 * are dropped, rules are found by their running number ("1.", "2." … in order) and paras by
 * the markers at the start of a line — (1)/(l), (i), (a) — whichever the rule uses first.
 */

export type Para = {
  /** "3" */
  rule: string;
  /** "(1)", "(a)", "GoI Decision (1)", or "" for a rule with no paras. */
  para: string;
  /** "Allotment to husband and wife" */
  title: string;
  /** Full text of the para, as in the document. */
  text: string;
};

const MAX_TEXT = 3000;

/** Page text without its page number line and without the footnotes at its foot. */
function cleanPage(page: string): string[] {
  const lines = page.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length && /^\d{1,3}$/.test(lines[0])) lines.shift();
  // A footnote line starts with its number and a capital: "2 Now Type II …", "13 Sub Clause (i) …".
  const foot = lines.findIndex((l) => /^\d{1,2}\s+[A-Z“"]/.test(l) && !/^\d{1,2}\s+(?:months?|days?|years?)\b/i.test(l));
  return foot >= 0 ? lines.slice(0, foot) : lines;
}

/** Joins lines into running text, re-joining words broken with a hyphen at a line end. */
function flow(lines: string[]): string {
  let out = '';
  for (const l of lines) out += out ? (out.endsWith('-') && /^[a-z]/.test(l) ? l : ` ${l}`) : l;
  return out.replace(/\s+/g, ' ').trim();
}

type Kind = 'num' | 'roman' | 'letter';
type Marker = { at: number; end: number; token: string };

const ROMAN = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv)$/;

/** Para markers at the start of a line or straight after the rule heading ("…commencement- (1) …"). */
function markers(lines: string[]): Marker[] {
  const text = lines.join('\n');
  const re = /(^|\n|[-–:]\s)\[?\(\s*(\d{1,2}|[a-z]{1,5})\s*\)\s+(?=["“'‘A-Za-z])/g;
  const out: Marker[] = [];
  for (let m; (m = re.exec(text)); ) {
    const token = m[2];
    if (/^[a-z]+$/.test(token) && token.length > 1 && !ROMAN.test(token)) continue;
    out.push({ at: m.index + m[1].length, end: m.index + m[0].length, token });
  }
  return out;
}

function kindOf(token: string, primary?: Kind): Kind | null {
  if (/^\d+$/.test(token)) return 'num';
  if (primary === 'letter' && /^[a-z]$/.test(token)) return 'letter';
  if (token === 'l') return primary === 'num' || !primary ? 'num' : null;
  if (ROMAN.test(token)) return primary === 'letter' ? null : 'roman';
  return /^[a-z]$/.test(token) ? 'letter' : null;
}

const label = (token: string, kind: Kind) => `(${kind === 'num' && token === 'l' ? '1' : token})`;

/** Splits text at the given kind of marker. Returns the text before the first one, and the paras. */
function splitAt(lines: string[], kind: Kind | null): { intro: string; paras: { label: string; text: string }[]; first?: string } {
  const text = lines.join('\n');
  const ms = kind ? markers(lines).filter((m) => kindOf(m.token, kind) === kind) : [];
  if (!ms.length) return { intro: flow(text.split('\n')), paras: [] };
  const paras = ms.map((m, i) => ({ label: label(m.token, kind!), text: flow(text.slice(m.end, ms[i + 1]?.at ?? text.length).split('\n')) }));
  return { intro: flow(text.slice(0, ms[0].at).split('\n')), paras, first: paras[0].label };
}

/** "Allotment to husband and wife - eligibility …" → title and the rest. */
function titleOf(intro: string): { title: string; rest: string } {
  const t = intro.trim();
  const colon = t.search(/:\s*[-–]/);
  let at = -1;
  if (colon > 0 && colon <= 80) at = colon;
  else if (/[-–:]$/.test(t) && t.length <= 200) return { title: t.replace(/[\s:–-]+$/, ''), rest: '' };
  else at = [t.search(/\s[-–]\s/), t.search(/[-–]\s/)].filter((i) => i > 0).reduce((m, i) => (m < 0 ? i : Math.min(m, i)), -1);
  if (at < 0) return t.length <= 200 ? { title: t.replace(/[.\s]+$/, ''), rest: '' } : { title: t.slice(0, 120), rest: t };
  return { title: t.slice(0, at).trim(), rest: t.slice(at).replace(/^[\s:–-]+/, '').trim() };
}

const ROMANS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];
/** The marker that would continue the rule after `token`: (2) → (3), (h) → (i), (ii) → (iii). */
function successor(token: string, kind: Kind): string {
  if (kind === 'num') return String((token === 'l' ? 1 : Number(token)) + 1);
  if (kind === 'roman') return ROMANS[ROMANS.indexOf(token) + 1] ?? '';
  return String.fromCharCode(token.charCodeAt(0) + 1);
}
const lineMarker = (line: string) => line.match(/^\[?\(\s*(\d{1,2}|[a-z]{1,5})\s*\)\s+["“'‘A-Za-z]/)?.[1];
const GOI = /^GOVERNMENT\s+OF\s+INDIA\s+DECISIONS?\s*:?\s*/i;

export function splitParas(pages: string[]): Para[] {
  const lines = pages.flatMap(cleanPage);

  // Rules: "1. …", "2. …" in running order.
  const starts: { n: number; at: number }[] = [];
  for (let i = 0, next = 1; i < lines.length; i++) {
    const m = lines[i].match(/^(\d{1,2})\.\s+\S/);
    if (m && Number(m[1]) === next) (starts.push({ n: next, at: i }), next++);
  }
  if (starts.length < 3) return [];

  const out: Para[] = [];
  starts.forEach((s, i) => {
    const block = lines.slice(s.at, starts[i + 1]?.at ?? lines.length);
    block[0] = block[0].replace(/^\d{1,2}\.\s+/, '');
    const rule = String(s.n);

    // The kind of para marker the rule uses first decides how it is split.
    const firstGoi = block.findIndex((l) => GOI.test(l));
    const firstMarker = markers(firstGoi >= 0 ? block.slice(0, firstGoi) : block)[0];
    const primary = firstMarker ? kindOf(firstMarker.token) : null;

    // Separate Government of India decisions printed inside the rule. A decision ends where the
    // rule's own numbering carries on (e.g. (3) after (2), or (i) after (h)).
    const main: string[] = [];
    const gois: string[][] = [];
    let inGoi = false;
    let last = '';
    for (let li = 0; li < block.length; li++) {
      const line = block[li];
      if (GOI.test(line)) {
        inGoi = true;
        gois.push([line.replace(GOI, '')].filter(Boolean));
        continue;
      }
      const tok = lineMarker(line);
      if (inGoi && primary && tok && last && kindOf(tok, primary) === primary && tok === successor(last, primary)) {
        // "(i)" followed by "(ii)" is a list inside the decision, not the rule's next para (i).
        const nextTok = block.slice(li + 1).map(lineMarker).find(Boolean);
        const romanList = ROMANS.includes(tok) && nextTok === ROMANS[ROMANS.indexOf(tok) + 1];
        if (!(primary === 'letter' && romanList)) inGoi = false;
      }
      if (inGoi) gois[gois.length - 1].push(line);
      else {
        main.push(line);
        if (primary) for (const m of markers([line])) if (kindOf(m.token, primary) === primary) last = m.token;
      }
    }

    const { intro, paras } = splitAt(main, primary);
    const { title, rest } = titleOf(intro);

    if (!paras.length) out.push({ rule, para: '', title, text: rest || intro });
    else {
      // Text before the first marker counts as para (1) / (i) / (a) when the first marker is the second one.
      const implied = { num: ['(2)', '(1)'], roman: ['(ii)', '(i)'], letter: ['(b)', '(a)'] }[primary!];
      if (rest.length > 40) out.push({ rule, para: paras[0].label === implied[0] ? implied[1] : '', title, text: rest });
      const seen = new Set<string>();
      for (const p of paras) {
        const para = seen.has(p.label) ? `${p.label} (contd.)` : p.label;
        seen.add(p.label);
        out.push({ rule, para, title, text: p.text });
      }
    }

    gois.forEach((goi, gi) => {
      if (!goi.length) return;
      const name = gois.length > 1 ? `GoI Decision ${gi + 1}` : 'GoI Decision';
      const g = splitAt(goi, 'num');
      if (!g.paras.length) return out.push({ rule, para: name, title, text: g.intro });
      // A short line before the first para is the decision's subject: keep it with para (1).
      if (g.intro && g.intro.length <= 160) g.paras[0].text = `[${g.intro.replace(/[\s:–-]+$/, '')}] ${g.paras[0].text}`;
      else if (g.intro) out.push({ rule, para: name, title, text: g.intro });
      for (const p of g.paras) out.push({ rule, para: `${name} ${p.label}`, title, text: p.text });
    });
  });
  return out.map((p) => ({ ...p, text: p.text.slice(0, MAX_TEXT) }));
}

/** How a para is cited and stored: "Rule 3(1) – No officer shall be allotted …". */
export function paraRef(p: Pick<Para, 'rule' | 'para'>): string {
  return `Rule ${p.rule}${p.para ? (p.para.startsWith('(') ? p.para : ` – ${p.para}`) : ''}`;
}
export const paraString = (p: Para) => `${paraRef(p)} – ${p.text}`.slice(0, 1000);
