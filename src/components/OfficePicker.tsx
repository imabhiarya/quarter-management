import { useState } from 'react';
import { Plus, Trash2, Check, X } from 'lucide-react';
import { api } from '../lib/api';
import { useMasters, useToast } from '../lib/context';
import { Button, Select, cx } from './ui';

/** Internal cases come from our own sections, external ones from outside offices. */
export const officeListFor = (source: unknown) => (source === 'Internal' ? 'auditInternalOffices' : 'auditExternalOffices');

/**
 * Office / section picker with add and remove. Names added here go into the shared list, so they
 * appear for every case; removing a name only takes it off the list, saved cases keep their text.
 */
export function OfficePicker({ id, listKey, value, onChange, invalid, disabled }: {
  id: string; listKey: string; value: string; onChange: (v: string) => void; invalid?: boolean; disabled?: boolean;
}) {
  const { masters, reload } = useMasters();
  const toast = useToast();
  const list: string[] = masters[listKey] ?? [];
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const inList = !!value && list.includes(value);

  const change = async (action: 'add' | 'remove', name: string) => {
    setBusy(true);
    try {
      await api(`/masters/${listKey}/office`, { method: 'POST', body: { action, value: name } });
      await reload();
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const name = draft.trim();
    if (!name) return;
    if (await change('add', name)) {
      onChange(name);
      setDraft('');
      setAdding(false);
    }
  };

  const remove = async () => {
    if (!value || !window.confirm(`Remove "${value}" from the list? Cases already saved with it keep the name.`)) return;
    if (await change('remove', value)) onChange('');
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-60 flex-1">
          <Select
            id={id}
            value={value}
            disabled={disabled}
            invalid={invalid}
            onChange={onChange}
            options={value && !list.includes(value) ? [value, ...list] : list}
            placeholder="Select office / section"
          />
        </div>
        <Button type="button" icon={Plus} disabled={disabled || busy} onClick={() => setAdding((a) => !a)}>Add</Button>
        <Button type="button" icon={Trash2} disabled={disabled || busy || !inList} onClick={remove}>Remove</Button>
      </div>
      {adding && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50/50 p-2">
          <input
            className={cx('input min-w-60 flex-1')}
            placeholder="New office / section name"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); add(); }
              if (e.key === 'Escape') setAdding(false);
            }}
          />
          <Button type="button" variant="primary" icon={Check} disabled={busy || !draft.trim()} onClick={add}>Save to list</Button>
          <Button type="button" icon={X} onClick={() => setAdding(false)}>Cancel</Button>
        </div>
      )}
    </div>
  );
}
