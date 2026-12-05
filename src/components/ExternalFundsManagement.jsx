import React, { useMemo, useState } from 'react';
import { Ban, Landmark, Pencil, Plus, Search, X } from 'lucide-react';
import { formatPHP } from '../lib/utils';
import {
  addExternalFundToCashAvailable,
  createExternalFund,
  updateExternalFund,
  voidExternalFund,
} from '../lib/jamboreeRepository';

const FUND_TYPES = ['Council Funds', 'Donation Funds'];

function localDateToday() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function emptyForm() {
  return {
    fundType: 'Council Funds',
    amount: '',
    sourceReference: '',
    dateReceived: localDateToday(),
    notes: '',
  };
}

export default function ExternalFundsManagement({
  externalFunds,
  cashAvailableEntries,
  activeRole,
  profile,
  isLocked,
  onRefresh,
  onAudit,
  notify,
}) {
  const [typeFilter, setTypeFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [editingFund, setEditingFund] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voidingFundId, setVoidingFundId] = useState('');
  const [addingFundId, setAddingFundId] = useState('');

  const canCreate = ['System Administrator', 'Finance Admin', 'Collection Personnel'].includes(activeRole);
  const canManage = ['System Administrator', 'Finance Admin'].includes(activeRole);
  const activeCashAvailableFundIds = useMemo(
    () => new Set(cashAvailableEntries
      .filter((entry) => entry.status === 'active' && entry.externalFundId)
      .map((entry) => entry.externalFundId)),
    [cashAvailableEntries],
  );

  const totals = useMemo(() => externalFunds
    .filter((fund) => fund.status === 'active')
    .reduce((result, fund) => {
      result.total += fund.amount;
      if (fund.fundType === 'Council Funds') result.council += fund.amount;
      if (fund.fundType === 'Donation Funds') result.donations += fund.amount;
      return result;
    }, { total: 0, council: 0, donations: 0 }), [externalFunds]);

  const filteredFunds = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return externalFunds.filter((fund) => {
      const matchesType = typeFilter === 'All' || fund.fundType === typeFilter;
      const matchesSearch = !query ||
        fund.sourceReference.toLowerCase().includes(query) ||
        fund.notes.toLowerCase().includes(query);
      return matchesType && matchesSearch;
    });
  }, [externalFunds, searchTerm, typeFilter]);

  const closeForm = () => {
    setFormOpen(false);
    setEditingFund(null);
    setForm(emptyForm());
  };

  const openCreateForm = () => {
    setEditingFund(null);
    setForm(emptyForm());
    setFormOpen(true);
  };

  const openEditForm = (fund) => {
    if (!canManage || fund.status !== 'active') return;
    setEditingFund(fund);
    setForm({
      fundType: fund.fundType,
      amount: String(fund.amount),
      sourceReference: fund.sourceReference,
      dateReceived: fund.dateReceived,
      notes: fund.notes,
    });
    setFormOpen(true);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (busy) return;
    const amount = Number(form.amount);
    if (!FUND_TYPES.includes(form.fundType) || !Number.isFinite(amount) || amount <= 0) {
      return notify('Choose a fund type and enter an amount greater than zero.', 'error');
    }
    if (!form.sourceReference.trim() || !form.dateReceived) {
      return notify('Source/reference and date received are required.', 'error');
    }

    setBusy(true);
    try {
      const values = {
        ...form,
        amount,
        sourceReference: form.sourceReference.trim(),
        notes: form.notes.trim(),
      };
      const savedFund = editingFund
        ? await updateExternalFund(editingFund.id, values)
        : await createExternalFund(values);
      const action = editingFund ? 'UPDATE_EXTERNAL_FUND' : 'CREATE_EXTERNAL_FUND';
      closeForm();
      await onAudit(action, `${editingFund ? 'Updated' : 'Recorded'} ${values.fundType} of ${formatPHP(amount)} from ${values.sourceReference}`);
      try {
        await onRefresh();
      } catch (error) {
        console.error('External fund was saved, but workspace refresh failed:', error);
        return notify(`External fund ${savedFund.id} was saved, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify(editingFund ? 'External fund updated.' : 'External fund recorded.');
    } catch (error) {
      console.error('Unable to save external fund:', error);
      notify(`External fund was not saved: ${error.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (fund) => {
    if (!canManage || fund.status !== 'active' || voidingFundId) return;
    if (!window.confirm(`Void this ${fund.fundType} entry for ${formatPHP(fund.amount)} from ${fund.sourceReference}? It will remain in the ledger but no longer count toward totals.`)) {
      return;
    }

    setVoidingFundId(fund.id);
    try {
      await voidExternalFund(fund.id, {
        actorId: profile.id,
        reason: `Voided by ${profile.full_name}`,
      });
      await onAudit('VOID_EXTERNAL_FUND', `Voided ${fund.fundType} of ${formatPHP(fund.amount)} from ${fund.sourceReference}`);
      try {
        await onRefresh();
      } catch (error) {
        console.error('External fund was voided, but workspace refresh failed:', error);
        return notify(`External fund was voided, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify('External fund voided and excluded from totals.');
    } catch (error) {
      console.error('Unable to void external fund:', error);
      notify(`External fund was not voided: ${error.message}`, 'error');
    } finally {
      setVoidingFundId('');
    }
  };

  const handleAddToCashAvailable = async (fund) => {
    if (!canCreate || isLocked || fund.status !== 'active' || addingFundId) return;
    if (!window.confirm(`Add ${formatPHP(fund.amount)} from ${fund.sourceReference} to Cash Available?`)) {
      return;
    }

    setAddingFundId(fund.id);
    try {
      await addExternalFundToCashAvailable(fund.id);
      let auditError = null;
      try {
        await onAudit(
          'ADD_EXTERNAL_FUND_TO_CASH_AVAILABLE',
          `Added ${fund.fundType} of ${formatPHP(fund.amount)} from ${fund.sourceReference} to Cash Available`,
        );
      } catch (error) {
        auditError = error;
        console.error('External fund was added to Cash Available, but audit logging failed:', error);
      }
      try {
        await onRefresh();
      } catch (error) {
        console.error('External fund was added to Cash Available, but workspace refresh failed:', error);
        return notify(`External fund ${fund.id} was added to Cash Available, but the workspace could not refresh: ${error.message}`, 'error');
      }
      if (auditError) {
        return notify(`External fund was added to Cash Available, but audit logging failed: ${auditError.message}`, 'error');
      }
      notify('External fund added to Cash Available.');
    } catch (error) {
      console.error('Unable to add external fund to Cash Available:', error);
      notify(`External fund was not added to Cash Available: ${error.message}`, 'error');
    } finally {
      setAddingFundId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">External Funds</h2>
          <p className="mt-1 text-sm text-slate-500">Track Council and donation funding separately from registration collections.</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0A361E]"
          >
            <Plus className="h-4 w-4" /> Add External Fund
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[
          { label: 'Total External Funds', amount: totals.total, icon: Landmark, color: 'text-emerald-800' },
          { label: 'Total Council Funds', amount: totals.council, icon: Landmark, color: 'text-blue-800' },
          { label: 'Total Donation Funds', amount: totals.donations, icon: Landmark, color: 'text-amber-800' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase text-slate-500">{card.label}</div>
                <Icon className={`h-4 w-4 ${card.color}`} />
              </div>
              <div className={`mt-2 text-2xl font-bold ${card.color}`}>{formatPHP(card.amount)}</div>
              <div className="mt-1 text-xs text-slate-500">Active records only</div>
            </div>
          );
        })}
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div className="relative min-w-[220px] flex-1 sm:max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search source or notes"
              aria-label="Search external funds"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            aria-label="Filter external funds by type"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="All">All fund types</option>
            {FUND_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date Received</th>
                <th className="px-4 py-3">Fund Type</th>
                <th className="px-4 py-3">Source / Reference</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFunds.map((fund) => {
                const isAddedToCashAvailable = activeCashAvailableFundIds.has(fund.id);
                return (
                  <tr key={fund.id} className={fund.status === 'voided' ? 'bg-slate-50 text-slate-500' : ''}>
                  <td className="whitespace-nowrap px-4 py-3">{fund.dateReceived}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                      fund.fundType === 'Council Funds'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {fund.fundType}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-800">{fund.sourceReference}</td>
                  <td className="max-w-xs truncate px-4 py-3" title={fund.notes}>{fund.notes || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold">{formatPHP(fund.amount)}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs font-semibold ${fund.status === 'active' ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {fund.status === 'active' ? 'Active' : 'Voided'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {isAddedToCashAvailable ? (
                      <span className="text-xs text-emerald-700">Added to Cash Available</span>
                    ) : fund.status === 'active' && (canManage || canCreate) ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(fund)}
                              disabled={Boolean(voidingFundId) || Boolean(addingFundId)}
                              className="inline-flex items-center gap-1 rounded border border-emerald-300 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVoid(fund)}
                              disabled={Boolean(voidingFundId) || Boolean(addingFundId)}
                              className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Ban className="h-3 w-3" /> Void
                            </button>
                          </>
                        )}
                        {canCreate && (
                          <button
                            type="button"
                            onClick={() => handleAddToCashAvailable(fund)}
                            disabled={isLocked || Boolean(addingFundId) || Boolean(voidingFundId)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-300 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" />
                            {addingFundId === fund.id ? 'Adding…' : 'Add to Cash Available'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {fund.status === 'voided' ? fund.voidReason || 'Kept for audit' : 'View only'}
                      </span>
                    )}
                  </td>
                  </tr>
                );
              })}
              {filteredFunds.length === 0 && (
                <tr>
                  <td colSpan="7" className="px-4 py-10 text-center text-slate-500">
                    No external funds match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="external-fund-form-title"
            className="w-full max-w-xl rounded-xl bg-white shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-slate-200 p-5">
              <div>
                <h3 id="external-fund-form-title" className="text-lg font-bold text-slate-900">
                  {editingFund ? 'Edit External Fund' : 'Add External Fund'}
                </h3>
                <p className="mt-1 text-sm text-slate-500">Enter the source and receipt details.</p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                disabled={busy}
                aria-label="Close form"
                className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <form onSubmit={handleSave} className="space-y-4 p-5">
              <label className="block text-sm font-medium text-slate-700">
                Fund Type
                <select
                  required
                  value={form.fundType}
                  onChange={(event) => setForm((current) => ({ ...current, fundType: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {FUND_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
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
                      className="w-full border-0 px-2 py-2 outline-none"
                      placeholder="0.00"
                    />
                  </div>
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Date Received
                  <input
                    type="date"
                    required
                    value={form.dateReceived}
                    onChange={(event) => setForm((current) => ({ ...current, dateReceived: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              </div>
              <label className="block text-sm font-medium text-slate-700">
                Source / Donor / Reference No.
                <input
                  type="text"
                  required
                  maxLength="200"
                  value={form.sourceReference}
                  onChange={(event) => setForm((current) => ({ ...current, sourceReference: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  placeholder="Council voucher/resolution or donor/sponsor"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Notes / Purpose <span className="font-normal text-slate-400">(optional)</span>
                <textarea
                  rows="3"
                  maxLength="2000"
                  value={form.notes}
                  onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  placeholder="Allocation, purpose, or remarks"
                />
              </label>
              <footer className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={busy}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? 'Saving...' : editingFund ? 'Save Changes' : 'Record Fund'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
