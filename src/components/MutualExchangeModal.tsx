import { useState } from 'react';
import { api, type Row } from '../lib/api';
import { useToast } from '../lib/context';
import { fmtDate, isoDate } from '../lib/format';
import { Button, Label, Modal } from './ui';

/** Approves a mutual exchange: the quarter register swaps the two occupants and the allotments are re-issued. */
export function MutualExchangeModal({ app, onClose, onDone }: { app: Row; onClose: () => void; onDone: () => void }) {
  const [noteSheetRef, setNoteSheetRef] = useState('');
  const [approvedOn, setApprovedOn] = useState(isoDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const approve = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ orderFirst: string; orderSecond: string }>(`/applications/${app.id}/mutual-exchange`, {
        method: 'POST',
        body: { noteSheetRef, approvedOn },
      });
      toast.success(`Mutual exchange approved. Orders ${r.orderFirst} and ${r.orderSecond} issued; Quarter Register updated.`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Approve Mutual Exchange – ${app.applicationNo}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={approve}>Approve Exchange</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-4 text-sm">
          <div className="mb-1 font-semibold text-brand-700">First applicant</div>
          <div>{app.name} · {app.serviceNo || '—'}</div>
          <div>Present quarter: <b>{app.exchangeFirstQuarter || '—'}</b></div>
          <div className="mt-1 text-slate-500">Moves to: {app.exchangeSecondQuarter || '—'}</div>
        </div>
        <div className="rounded-lg border border-slate-200 p-4 text-sm">
          <div className="mb-1 font-semibold text-brand-700">Second applicant</div>
          <div>{app.exchangeSecondName || '—'} · {app.exchangeSecondServiceNo || '—'}</div>
          <div>Present quarter: <b>{app.exchangeSecondQuarter || '—'}</b></div>
          <div className="mt-1 text-slate-500">Moves to: {app.exchangeFirstQuarter || '—'}</div>
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="noteSheetRef">Approved vide Noting Sheet No. (optional)</Label>
          <input id="noteSheetRef" className="input" placeholder="e.g. NS/12/2026" value={noteSheetRef} onChange={(e) => setNoteSheetRef(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="approvedOn">Date of Approval (optional)</Label>
          <input id="approvedOn" type="date" className="input" value={approvedOn} onChange={(e) => setApprovedOn(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">Shown as {fmtDate(approvedOn) || 'today'} on the exchange orders.</p>
        </div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </Modal>
  );
}
