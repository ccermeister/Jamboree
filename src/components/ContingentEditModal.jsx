import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { formatPHP } from '../lib/utils';

export default function ContingentEditModal({ group, participants, rates, busy, onClose, onSave }) {
  const [form, setForm] = useState(() => ({
    division: group.division,
    district: group.district,
    school: group.school,
    bankReference: group.bankReference || '',
    roster: participants.map((participant) => ({
      ...participant,
      rowKey: participant.dbId,
    })),
  }));
  const [newRowNumber, setNewRowNumber] = useState(1);

  const updateField = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const updateParticipant = (rowKey, field, value) => {
    setForm((current) => ({
      ...current,
      roster: current.roster.map((participant) =>
        participant.rowKey === rowKey ? { ...participant, [field]: value } : participant
      ),
    }));
  };
  const addParticipant = () => {
    const rowKey = `new-${newRowNumber}`;
    setNewRowNumber((current) => current + 1);
    setForm((current) => ({
      ...current,
      roster: [...current.roster, {
        rowKey,
        dbId: null,
        fullName: '',
        age: '',
        sex: 'Male',
        category: rates['Boy Scouts'] !== undefined ? 'Boy Scouts' : Object.keys(rates)[0] || 'Boy Scouts',
        school: form.school,
        feeSnapshot: 0,
        paidAmount: 0,
      }],
    }));
  };
  const removeParticipant = (rowKey) => {
    setForm((current) => ({
      ...current,
      roster: current.roster.filter((participant) => participant.rowKey !== rowKey),
    }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (form.roster.length === 0) return;
    onSave({
      division: form.division,
      district: form.district,
      school: form.school,
      bankReference: form.bankReference,
      participants: form.roster,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <form
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Edit contingent ${group.refNo}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-bold text-slate-900">Edit Contingent · {group.refNo}</h2>
            <p className="mt-1 text-xs text-slate-500">
              Existing fee snapshots remain unchanged. New participants are added unpaid.
              Removed participants are archived and their payments are voided from totals and audited.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-1.5 text-sm">
            Close
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {[
            ['division', 'Division'],
            ['district', 'District'],
            ['school', 'School or Unit'],
            ['bankReference', 'Bank Transfer / Deposit Reference No.'],
          ].map(([field, label]) => (
            <label key={field} className="text-xs font-semibold text-slate-600">
              {label}
              <input
                value={form[field]}
                onChange={(event) => updateField(field, event.target.value)}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-normal"
                required
              />
            </label>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-800">Participant Roster ({form.roster.length})</h3>
          <button
            type="button"
            onClick={addParticipant}
            className="flex items-center gap-1 text-sm font-semibold text-emerald-800"
          >
            <Plus className="h-4 w-4" /> Add participant
          </button>
        </div>

        <div className="max-h-[45vh] space-y-2 overflow-y-auto">
          {form.roster.map((participant, index) => (
            <fieldset key={participant.rowKey} className="grid grid-cols-1 items-end gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-12">
              <legend className="px-1 text-xs font-semibold text-slate-600">Participant {index + 1}</legend>
              <label className="text-xs font-semibold text-slate-600 md:col-span-3">
                Full name
                <input
                  value={participant.fullName}
                  onChange={(event) => updateParticipant(participant.rowKey, 'fullName', event.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal"
                  required
                />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2">
                Section
                <select
                  value={participant.category}
                  onChange={(event) => updateParticipant(participant.rowKey, 'category', event.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal"
                  required
                >
                  {Object.keys(rates).map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-1">
                Age
                <input
                  type="number"
                  min="0"
                  max="120"
                  step="1"
                  value={participant.age}
                  onChange={(event) => updateParticipant(participant.rowKey, 'age', event.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal"
                  required
                />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-1">
                Gender
                <select
                  value={participant.sex}
                  onChange={(event) => updateParticipant(participant.rowKey, 'sex', event.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal"
                >
                  <option>Male</option>
                  <option>Female</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-4">
                School / Unit
                <input
                  value={participant.school || form.school}
                  onChange={(event) => updateParticipant(participant.rowKey, 'school', event.target.value)}
                  placeholder="Uses contingent school if blank"
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal"
                />
              </label>
              <button
                type="button"
                aria-label={`Remove participant ${index + 1}`}
                disabled={form.roster.length === 1}
                onClick={() => removeParticipant(participant.rowKey)}
                className="mb-1 rounded p-1 text-slate-400 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30 md:col-span-1"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="text-[11px] text-slate-500 md:col-span-11">
                {participant.dbId
                  ? `Original fee ${formatPHP(participant.feeSnapshot)} · paid ${formatPHP(participant.paidAmount)}`
                  : `New participant · ${formatPHP(Number(rates[participant.category] || 0))} fee · unpaid`}
              </div>
            </fieldset>
          ))}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || form.roster.length === 0}
            className="rounded bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
