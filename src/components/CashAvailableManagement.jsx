import React, { useMemo, useState } from 'react';
import { Ban, Landmark, Pencil, Plus, Save, X } from 'lucide-react';
import { formatPHP } from '../lib/utils';
import {
  createCashAvailableEntry,
  updateCashAvailableEntry,
  voidCashAvailableEntry,
} from '../lib/jamboreeRepository';

function localDateToday() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function emptyForm() {
  return {
    amount: '',
    source: '',
    receivedDate: localDateToday(),
    notes: '',
  };
}

export default function CashAvailableManagement({
  entries,
  cashAvailable,
  cashSourcesTotal,
  releasedCashAdvances,
  returnedCashAdvances,
  activeRole,
  profile,
  isLocked,
  onRefresh,
  onAudit,
  notify,
}) {
  const [form, setForm] = useState(emptyForm);
  const [editingEntryId, setEditingEntryId] = useState('');
  const [editForm, setEditForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [voidingEntryId, setVoidingEntryId] = useState('');
  const canCreate = ['System Administrator', 'Finance Admin', 'Collection Personnel'].includes(activeRole);
  const canVoid = ['System Administrator', 'Finance Admin'].includes(activeRole);
  const netCashReleases = releasedCashAdvances - returnedCashAdvances;
  const activeEntries = useMemo(
    () => entries.filter((entry) => entry.status === 'active'),
    [entries],
  );

  const startEditing = (entry) => {
    setEditingEntryId(entry.id);
    setEditForm({
      amount: String(entry.amount),
      source: entry.source,
      receivedDate: entry.receivedDate,
      notes: entry.notes,
    });
  };

  const handleUpdate = async (event, entry) => {
    event.preventDefault();
    if (busy || isLocked) return;
    const amount = Number(editForm.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !editForm.source.trim() || !editForm.receivedDate) {
      return notify('Enter a valid amount, funds source, and date received.', 'error');
    }

    setBusy(true);
    try {
      const values = {
        amount,
        source: editForm.source.trim(),
        receivedDate: editForm.receivedDate,
        notes: editForm.notes.trim(),
      };
      await updateCashAvailableEntry(entry.id, values);
      setEditingEntryId('');
      setEditForm(null);
      await onAudit('CASH_AVAILABLE_SOURCE_UPDATE', `Updated ${formatPHP(amount)} from ${values.source}`);
      try {
        await onRefresh();
      } catch (error) {
        console.error('Cash source was updated, but workspace refresh failed:', error);
        return notify(`Cash source was updated, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify('Cash source updated.');
    } catch (error) {
      console.error('Unable to update cash source:', error);
      notify(`Cash source was not updated: ${error.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (isLocked) return notify('Jamboree is Archived. Cash sources are locked.', 'error');

    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return notify('Enter an amount greater than zero.', 'error');
    }
    if (!form.source.trim() || !form.receivedDate) {
      return notify('Funds source and date received are required.', 'error');
    }

    setBusy(true);
    try {
      const values = {
        amount,
        source: form.source.trim(),
        receivedDate: form.receivedDate,
        notes: form.notes.trim(),
      };
      const savedEntry = await createCashAvailableEntry(values);
      setForm(emptyForm());
      await onAudit(
        'CASH_AVAILABLE_SOURCE_ADD',
        `Recorded ${formatPHP(amount)} from ${values.source}`,
      );
      try {
        await onRefresh();
      } catch (error) {
        console.error('Cash source was saved, but workspace refresh failed:', error);
        return notify(`Cash source ${savedEntry.id} was saved, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify('Cash source recorded.');
    } catch (error) {
      console.error('Unable to record cash source:', error);
      notify(`Cash source was not recorded: ${error.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (entry) => {
    if (!canVoid || isLocked || entry.status !== 'active' || voidingEntryId) return;
    if (!window.confirm(`Void ${formatPHP(entry.amount)} from ${entry.source}? It will remain in the ledger but no longer count toward Cash Available.`)) {
      return;
    }

    setVoidingEntryId(entry.id);
    try {
      await voidCashAvailableEntry(entry.id, {
        actorId: profile.id,
        reason: `Voided by ${profile.full_name}`,
      });
      await onAudit(
        'CASH_AVAILABLE_SOURCE_VOID',
        `Voided ${formatPHP(entry.amount)} from ${entry.source}`,
      );
      try {
        await onRefresh();
      } catch (error) {
        console.error('Cash source was voided, but workspace refresh failed:', error);
        return notify(`Cash source was voided, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify('Cash source voided and excluded from Cash Available.');
    } catch (error) {
      console.error('Unable to void cash source:', error);
      notify(`Cash source was not voided: ${error.message}`, 'error');
    } finally {
      setVoidingEntryId('');
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-xl font-bold text-slate-900">Cash Available</h2>
        <p className="mt-1 text-sm text-slate-500">
          The first entry is the current cash on hand. Earlier registration totals and cash releases are ignored; later source entries add funds, and future releases reduce the balance.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[
          { label: 'Cash Sources Entered', amount: cashSourcesTotal },
          { label: 'Cash Advances Released (net of returns)', amount: netCashReleases },
          { label: 'Cash Available', amount: cashAvailable },
        ].map((card, index) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase text-slate-500">{card.label}</div>
            <div className={`mt-2 text-2xl font-bold ${index === 2 ? 'text-emerald-800' : 'text-slate-900'}`}>
              {index === 1 && card.amount !== 0 ? (card.amount > 0 ? '−' : '+') : ''}
              {formatPHP(Math.abs(card.amount))}
            </div>
            {index === 2 && (
              <p className="mt-1 text-xs text-slate-500">
                Cash Sources Entered minus releases, plus returned cash
              </p>
            )}
          </div>
        ))}
      </div>

      {canCreate ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Landmark className="h-5 w-5 text-emerald-800" />
            <h3 className="font-semibold text-slate-900">Add Cash Source</h3>
          </div>
          <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              Funds From
              <input
                type="text"
                required
                maxLength={200}
                value={form.source}
                onChange={(event) => setForm((current) => ({ ...current, source: event.target.value }))}
                placeholder="e.g. Council allocation or sponsor"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Amount
              <div className="mt-1 flex items-center rounded-lg border border-slate-300 px-3">
                <span className="text-slate-500">₱</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={form.amount}
                  onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                  placeholder="0.00"
                  className="w-full border-0 px-2 py-2 outline-none"
                />
              </div>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Date Received
              <input
                type="date"
                required
                value={form.receivedDate}
                onChange={(event) => setForm((current) => ({ ...current, receivedDate: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Notes <span className="font-normal text-slate-500">(optional)</span>
              <input
                type="text"
                maxLength={1000}
                value={form.notes}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy || isLocked}
                className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {busy ? 'Recording…' : 'Add to Cash Available'}
              </button>
              {isLocked && <p className="mt-2 text-sm text-rose-700">Cash sources are locked because the Jamboree is archived.</p>}
            </div>
          </form>
        </section>
      ) : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Cash source entries can be added by System Administrators, Finance Admins, or Collection Personnel.
        </p>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4">
          <h3 className="font-semibold text-slate-900">Cash Source Ledger</h3>
          <p className="mt-1 text-sm text-slate-500">
            Active sources contribute to Cash Available. Voided entries remain visible for the audit trail.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date Received</th>
                <th className="px-4 py-3">Funds From</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((entry) => (
                <tr key={entry.id} className={entry.status === 'voided' ? 'bg-slate-50 text-slate-500' : ''}>
                  {editingEntryId === entry.id ? (
                    <td colSpan="6" className="px-4 py-3">
                      <form onSubmit={(event) => handleUpdate(event, entry)} className="grid gap-3 md:grid-cols-[1fr_1.5fr_1fr_1.5fr_auto]">
                        <label className="text-xs font-medium text-slate-600">
                          Amount
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                            value={editForm.amount}
                            onChange={(event) => setEditForm((current) => ({ ...current, amount: event.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Funds From
                          <input
                            required
                            maxLength={200}
                            value={editForm.source}
                            onChange={(event) => setEditForm((current) => ({ ...current, source: event.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Date Received
                          <input
                            type="date"
                            required
                            value={editForm.receivedDate}
                            onChange={(event) => setEditForm((current) => ({ ...current, receivedDate: event.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Notes
                          <input
                            maxLength={1000}
                            value={editForm.notes}
                            onChange={(event) => setEditForm((current) => ({ ...current, notes: event.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                          />
                        </label>
                        <div className="flex items-end gap-2">
                          <button
                            type="submit"
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#115E34] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                          >
                            <Save className="h-4 w-4" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEntryId('');
                              setEditForm(null);
                            }}
                            disabled={busy}
                            className="rounded-lg border border-slate-300 p-2 text-slate-600 disabled:opacity-60"
                            aria-label="Cancel editing cash source"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </form>
                    </td>
                  ) : (
                    <>
                      <td className="whitespace-nowrap px-4 py-3">{entry.receivedDate}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{entry.source}</div>
                        <div className="mt-1 text-xs text-slate-500">
                          {entry.isOpeningBalance ? 'Opening cash on hand' : 'Additional funds'}
                        </div>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3" title={entry.notes}>{entry.notes || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold">{formatPHP(entry.amount)}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-semibold ${entry.status === 'active' ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {entry.status === 'active' ? 'Active' : 'Voided'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {canVoid && !isLocked && entry.status === 'active' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEditing(entry)}
                              disabled={busy || Boolean(voidingEntryId)}
                              className="inline-flex items-center gap-1 rounded border border-emerald-300 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            {!entry.isOpeningBalance ? (
                              <button
                                type="button"
                                onClick={() => handleVoid(entry)}
                                disabled={busy || Boolean(voidingEntryId)}
                                className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                              >
                                <Ban className="h-3 w-3" /> Void
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">Opening balance cannot be voided</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {entry.status === 'voided' ? entry.voidReason || 'Kept for audit' : 'View only'}
                          </span>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-4 py-10 text-center text-slate-500">
                    No cash sources have been entered.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          {activeEntries.length} active source entr{activeEntries.length === 1 ? 'y' : 'ies'}
        </div>
      </section>
    </div>
  );
}
