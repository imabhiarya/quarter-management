/**
 * Reads the pay matrix (Pay Level → Cell → Basic Pay) from an uploaded pay-commission document, so that
 * choosing a Pay Level and a Basic Pay fills the Pay Cell, and a Pay Cell fills the Basic Pay.
 *
 * Two layouts are read:
 *  1. Blocks: a heading such as "Level 6" or "L-6", then lines "Cell 1  Rs 35,400" / "1  35400" …
 *  2. Table: one header line with the levels as columns (L-1 L-2 …), then rows "cell  amount  amount …".
 * Only amounts of Rs 5,000 or more are taken as basic pay, so grade pays and serial numbers are ignored.
 */
export type PayCell = { level: string; cell: string; basic: number };

const LEVEL_WORD = /\blevel\s*[-:.]?\s*(\d{1,2})\s?([AB])?\b/gi;
const LEVEL_CODE = /\bL\s*-\s*(\d{1,2})\s?([AB])?\b/gi;
const AMOUNT = '(\\d{1,3}(?:,\\d{2,3})+|\\d{4,6})';
const CELL_PAIR = new RegExp(`(?:^|\\s)(\\d{1,2})\\s+(?:Rs\\.?|₹)?\\s*${AMOUNT}(?=\\s|$)`, 'g');
const ROW_START = /^\s*(\d{1,2})\b/;

const levelOf = (n: string, ab?: string) => `L-${Number(n)}${ab ? ab.toUpperCase() : ''}`;

function levelsIn(line: string): string[] {
  const found: { at: number; label: string }[] = [];
  for (const re of [LEVEL_WORD, LEVEL_CODE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) found.push({ at: m.index, label: levelOf(m[1], m[2]) });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.label);
}

const toAmount = (s: string) => Number(s.replace(/,/g, ''));

export function parsePayMatrix(pages: string[]): PayCell[] {
  const out: PayCell[] = [];
  const seen = new Set<string>();
  const add = (level: string, cell: string, basic: number) => {
    const key = `${level}|${cell}`;
    if (seen.has(key) || basic < 5000 || Number(cell) < 1 || Number(cell) > 60) return;
    seen.add(key);
    out.push({ level, cell, basic });
  };

  const lines = pages.join('\n').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let block = ''; // current level heading (layout 1)
  let columns: string[] = []; // current table header (layout 2)

  for (const line of lines) {
    const levels = levelsIn(line);
    if (levels.length >= 3) {
      // Layout 2: a header with the levels as columns.
      columns = levels;
      block = '';
      continue;
    }
    if (levels.length === 1 && line.length < 40) {
      // Layout 1: a short heading line naming the level.
      block = levels[0];
      columns = [];
      continue;
    }
    const first = ROW_START.exec(line);
    if (columns.length && first) {
      // Layout 2: "cell  amount  amount …", one amount per column.
      const amounts = [...line.matchAll(new RegExp(AMOUNT, 'g'))].map((m) => toAmount(m[1]));
      if (amounts.length >= columns.length) {
        amounts.slice(0, columns.length).forEach((basic, i) => add(columns[i], first[1], basic));
        continue;
      }
    }
    if (block) {
      // Layout 1: "Cell 1 Rs 35,400" pairs on the line under the heading.
      CELL_PAIR.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = CELL_PAIR.exec(line))) add(block, m[1], toAmount(m[2]));
    }
  }
  return out;
}

/** Basic pay for a level and cell, or the cell for a level and basic pay. */
export function cellFor(rows: PayCell[], level: string, basic: number): PayCell | undefined {
  return rows.find((r) => r.level === level && r.basic === basic);
}
