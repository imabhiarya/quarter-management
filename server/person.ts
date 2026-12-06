import { all, type Rec } from './db.ts';

const up = (x: unknown) => String(x ?? '').trim().toUpperCase();

export type SearchHit = {
  kind: 'applicant' | 'quarter';
  label: string;
  serviceNo: string;
  quarterNo: string;
  applicationNo: string;
};

/**
 * Quick search across applicants and quarters by name, service no., application no. or quarter no.
 * Each hit can be opened as a full profile with /api/person.
 */
export function searchPeople(query: string): SearchHit[] {
  const t = String(query ?? '').trim().toLowerCase();
  if (t.length < 2) return [];
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  const add = (key: string, hit: SearchHit) => {
    if (seen.has(key)) return;
    seen.add(key);
    hits.push(hit);
  };
  for (const a of all('applications')) {
    const hay = [a.name, a.serviceNo, a.applicationNo].map((x) => String(x ?? '').toLowerCase()).join(' ');
    if (!hay.includes(t)) continue;
    const svc = up(a.serviceNo);
    add(svc ? `S:${svc}` : `A:${a.applicationNo}`, {
      kind: 'applicant',
      label: `${a.name} · ${a.serviceNo || 'no service no.'} · ${a.applicationNo}`,
      serviceNo: svc,
      quarterNo: '',
      applicationNo: String(a.applicationNo ?? ''),
    });
  }
  for (const q of all('quarters')) {
    const hay = [q.quarterNo, q.occupant, q.occupantServiceNo].map((x) => String(x ?? '').toLowerCase()).join(' ');
    if (!hay.includes(t)) continue;
    const svc = up(q.occupantServiceNo);
    add(`Q:${up(q.quarterNo)}`, {
      kind: 'quarter',
      label: `${q.quarterNo} · ${q.occupant ? q.occupant : 'Vacant'}${svc ? ` · ${svc}` : ''}`,
      serviceNo: svc,
      quarterNo: up(q.quarterNo),
      applicationNo: '',
    });
  }
  return hits.slice(0, 25);
}

/**
 * Everything on record for one person: applications, allotments, the quarters they occupy (or the quarter
 * asked for), and vacation reports. Matching is by service no.; a quarter number also brings in its occupant.
 */
export function personProfile(serviceNoIn: string, quarterNoIn: string) {
  const qno = up(quarterNoIn);
  // A quarter number brings in its occupant, so the profile follows the person who holds it.
  const quartersByNo = qno ? all('quarters').filter((q) => up(q.quarterNo) === qno) : [];
  const svc = up(serviceNoIn) || up(quartersByNo[0]?.occupantServiceNo);
  const apps = svc
    ? all('applications').filter((a) => up(a.serviceNo) === svc).sort((x, y) => String(y.applicationDate ?? '').localeCompare(String(x.applicationDate ?? '')))
    : [];
  const appNos = new Set(apps.map((a) => a.applicationNo));
  const allotments = all('allotments')
    .filter((a) => (svc && up(a.serviceNo) === svc) || (a.applicationNo && appNos.has(a.applicationNo)) || (qno && up(a.quarterNo) === qno))
    .sort((x, y) => String(y.allotmentDate ?? '').localeCompare(String(x.allotmentDate ?? '')));
  const quarters = all('quarters').filter((q) => (svc && up(q.occupantServiceNo) === svc) || (qno && up(q.quarterNo) === qno));
  const quarterNos = new Set<string>([...quarters.map((q) => up(q.quarterNo)), ...allotments.map((a) => up(a.quarterNo))]);
  const vacations = all('vacations')
    .filter((v) => (svc && up(v.serviceNo) === svc) || quarterNos.has(up(v.quarterNo)))
    .sort((x, y) => String(y.vacationDate ?? '').localeCompare(String(x.vacationDate ?? '')));

  const name = String(apps[0]?.name ?? allotments[0]?.allotteeName ?? quarters[0]?.occupant ?? '');
  return { serviceNo: svc, quarterNo: qno, name, applications: apps as Rec[], allotments: allotments as Rec[], quarters: quarters as Rec[], vacations: vacations as Rec[] };
}
