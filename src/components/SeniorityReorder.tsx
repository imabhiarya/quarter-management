import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, Save } from 'lucide-react';
import { api, type Row } from '../lib/api';
import { useToast } from '../lib/context';
import { fmtDate } from '../lib/format';
import { Button, Modal } from './ui';
import { PriorityChip } from './PriorityControls';

/**
 * Manual seniority order for one accn type and accn pool, as on the Seniority List.
 * Like the waiting list, applicants move only within their own allotment priority group, so the priority rules still hold.
 * Saved positions are kept on each application; applicants added later follow the manual ones, by date of enrolment.
 */
export function SeniorityReorderModal({ category, accnPool, onClose, onDone }: { category: string; accnPool: string; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const title = `Reorder seniority · ${category || '—'} · ${accnPool || 'No pool'}`;

  useEffect(() => {
    // The list is numbered per accn type; the pool is matched here so that applicants with no pool are included.
    api<Row[]>('/seniority', { query: { category } })
      .then((all) => setRows(all.filter((r) => (r.categoryRequested ?? '') === category && (r.accnPool ?? '') === accnPool)))
      .catch(toast.error);
  }, [category, accnPool, toast]);

  const move = (i: number, d: number) =>
    setRows((rs) => {
      if (!rs) return rs;
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      if (rs[i].priorityGroup !== rs[j].priorityGroup) return rs; // stay within the allotment priority
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const save = async (positions: (i: number) => number) => {
    if (!rows) return;
    setBusy(true);
    try {
      const patch = rows.map((r, i) => ({ id: r.id, data: { manualSeniority: positions(i) } })).filter((p, i) => Number(rows[i].manualSeniority || 0) !== p.data.manualSeniority);
      if (patch.length) await api('/c/applications/bulk', { method: 'POST', body: { patch } });
      toast.success(positions(0) ? 'Seniority order saved.' : 'Seniority reset to the automatic order.');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      wide
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button icon={RotateCcw} disabled={!rows || busy} onClick={() => save(() => 0)} title="Remove the manual positions and go back to the automatic order">
            Reset to automatic
          </Button>
          <Button variant="primary" icon={Save} loading={busy} disabled={!rows} onClick={() => save((i) => i + 1)}>
            Save Order
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        Move applicants up or down to set their seniority. They move only within their own allotment priority group. Seniority numbers follow this order on the Seniority List, the allotment pickers and Appendix 'E'.
      </p>
      {!rows ? (
        <p className="text-slate-500">Loading…</p>
      ) : !rows.length ? (
        <p className="text-slate-500">No applicants in this accn type and pool.</p>
      ) : (
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-7 text-right font-semibold text-brand-700">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{r.rank && r.rank !== 'Civilian' ? `${r.rank} ` : ''}{r.name} <span className="text-slate-500">({r.serviceNo})</span></span>
                  <PriorityChip row={r} />
                  {Number(r.manualSeniority) > 0 && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-xs font-semibold text-violet-800">manual</span>}
                </div>
                <div className="text-xs text-slate-500">
                  {r.applicationNo} · enrolled {fmtDate(r.dateOfEnrolment)} · applied {fmtDate(r.applicationDate)}
                </div>
              </div>
              <Button size="sm" icon={ArrowUp} aria-label="Move up" disabled={i === 0 || rows[i - 1].priorityGroup !== r.priorityGroup} onClick={() => move(i, -1)} />
              <Button size="sm" icon={ArrowDown} aria-label="Move down" disabled={i === rows.length - 1 || rows[i + 1].priorityGroup !== r.priorityGroup} onClick={() => move(i, 1)} />
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}
