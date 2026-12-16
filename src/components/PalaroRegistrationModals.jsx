import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Plus, Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { formatPHP } from '../lib/utils';
import {
  buildPalaroRegistrationExcelBuffer,
  buildParticipantLookupUrl,
  triggerExcelDownload,
} from '../lib/contingentExcelExport';

function formatDate(date) {
  if (!date) return '—';
  return new Date(`${date}T00:00:00`).toLocaleDateString();
}

export function PalaroRegistrationViewModal({ group, settings, isAdministrator, onClose, onEdit }) {
  const [exportBusy, setExportBusy] = useState(false);
  const participants = group.participants || [];
  const totalCollected = participants.reduce((sum, participant) => sum + Number(participant.fee || 0), 0);

  const downloadExcel = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const buffer = await buildPalaroRegistrationExcelBuffer({ group, participants, settings });
      const fileRef = String(group.refNo || 'palaro').replace(/[^a-zA-Z0-9._-]+/g, '-');
      triggerExcelDownload(buffer, `palaro-registration-${fileRef}.xlsx`);
    } finally {
      setExportBusy(false);
    }
  };

  return createPortal((
    <div
      id="palaro-registration-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="palaro-registration-title"
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
      >
        <div id="printable-palaro-registration" className="overflow-y-auto p-6">
          <header className="mb-6 border-b border-slate-300 pb-4 text-center">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-600">Boy Scouts of the Philippines · Agusan Council</div>
            <h2 id="palaro-registration-title" className="mt-1 text-xl font-bold text-slate-900">{settings.jamboreeName}</h2>
            <p className="mt-1 text-sm text-slate-600">{settings.venue}</p>
            <h3 className="mt-4 text-lg font-bold text-slate-900">Kid and Kab Scouts Palaro Registration</h3>
          </header>

          <div className="mb-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div><span className="block text-xs font-semibold uppercase text-slate-500">Registration No.</span><span className="font-mono font-semibold text-emerald-800">{group.refNo}</span></div>
            <div><span className="block text-xs font-semibold uppercase text-slate-500">Division</span><span className="font-medium text-slate-900">{group.division}</span></div>
            <div><span className="block text-xs font-semibold uppercase text-slate-500">District</span><span className="font-medium text-slate-900">{group.district}</span></div>
            <div><span className="block text-xs font-semibold uppercase text-slate-500">Registration Date</span><span className="font-medium text-slate-900">{formatDate(group.registrationDate)}</span></div>
            <div><span className="block text-xs font-semibold uppercase text-slate-500">Payment Method</span><span className="font-medium text-slate-900">{group.paymentMethod}</span></div>
            <div><span className="block text-xs font-semibold uppercase text-slate-500">Payment Reference</span><span className="font-medium text-slate-900">{group.paymentReference || '—'}</span></div>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-3">
            <div><span className="block text-xs text-slate-500">Participants</span><span className="font-mono font-semibold">{participants.length}</span></div>
            <div><span className="block text-xs text-slate-500">Payment</span><span className="font-semibold">{group.paymentMethod}</span></div>
            <div><span className="block text-xs text-slate-500">Total Collected</span><span className="font-mono font-semibold">{formatPHP(totalCollected)}</span></div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2">Participant ID</th>
                  <th className="px-3 py-2">Full Name</th>
                  <th className="px-3 py-2">School / Unit</th>
                  <th className="px-3 py-2">Section</th>
                  <th className="px-3 py-2 text-right">Age</th>
                  <th className="px-3 py-2">Gender</th>
                  <th className="px-3 py-2 text-right">Fee</th>
                  <th className="px-3 py-2 text-center">QR Code</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {participants.map((participant) => (
                  <tr key={participant.dbId}>
                    <td className="px-3 py-2 font-mono text-xs">{participant.participantCode}</td>
                    <td className="px-3 py-2 font-medium">{participant.fullName}</td>
                    <td className="px-3 py-2">{participant.school || '—'}</td>
                    <td className="px-3 py-2">{participant.category}</td>
                    <td className="px-3 py-2 text-right">{participant.age ?? '—'}</td>
                    <td className="px-3 py-2">{participant.sex || '—'}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatPHP(participant.fee)}</td>
                    <td className="px-3 py-2 text-center">
                      <QRCodeSVG
                        value={buildParticipantLookupUrl(participant.participantCode)}
                        size={64}
                        level="M"
                        marginSize={1}
                        title={`Participant lookup QR code for ${participant.fullName} (${participant.participantCode})`}
                        className="mx-auto h-14 w-14 print:h-12 print:w-12"
                      />
                    </td>
                  </tr>
                ))}
                {participants.length === 0 && (
                  <tr><td colSpan="8" className="px-3 py-6 text-center text-slate-500">No participants in this registration.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4 print:hidden">
          {isAdministrator && (
            <button type="button" onClick={onEdit} className="mr-auto rounded-lg border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-800">
              Edit Registration
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Close</button>
          <button
            type="button"
            onClick={downloadExcel}
            disabled={exportBusy}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-60"
          >
            <Download className="h-4 w-4" /> {exportBusy ? 'Generating Excel…' : 'Download Excel'}
          </button>
          <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white">
            <Printer className="h-4 w-4" /> Print Registration
          </button>
        </footer>
      </section>
    </div>
  ), document.body);
}

export function PalaroRegistrationEditModal({ group, rates, categories, busy, onClose, onSave }) {
  const [form, setForm] = useState(() => ({
    division: group.division,
    district: group.district,
    paymentMethod: group.paymentMethod,
    paymentReference: group.paymentReference || '',
    participants: group.participants.map((participant) => ({
      ...participant,
      rowKey: participant.dbId,
    })),
  }));
  const [notice, setNotice] = useState('');
  const [newRowNumber, setNewRowNumber] = useState(1);

  const updateParticipant = (rowKey, field, value) => {
    setForm((current) => ({
      ...current,
      participants: current.participants.map((participant) =>
        participant.rowKey === rowKey ? { ...participant, [field]: value } : participant
      ),
    }));
  };

  const addParticipant = () => {
    const rowKey = `new-${newRowNumber}`;
    setNewRowNumber((current) => current + 1);
    setForm((current) => ({
      ...current,
      participants: [...current.participants, {
        rowKey,
        dbId: null,
        fullName: '',
        age: '',
        sex: 'Male',
        category: categories[0],
        school: '',
        fee: Number(rates[categories[0]] || 0),
      }],
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.division.trim() || !form.district.trim()) {
      setNotice('Division and district are required.');
      return;
    }
    if (form.participants.length === 0) {
      setNotice('A registration must have at least one participant.');
      return;
    }
    if (form.participants.some((participant) =>
      !participant.fullName.trim() || String(participant.age).trim() === '' ||
      !Number.isInteger(Number(participant.age)) || Number(participant.age) < 0 || Number(participant.age) > 120
    )) {
      setNotice('Complete each participant name and enter a valid age from 0 to 120.');
      return;
    }

    const saved = await onSave(group, {
      division: form.division.trim(),
      district: form.district.trim(),
      paymentMethod: form.paymentMethod,
      paymentReference: form.paymentReference.trim(),
      participants: form.participants.map((participant) => ({
        ...participant,
        fullName: participant.fullName.trim(),
        age: Number(participant.age),
        school: (participant.school || '').trim(),
      })),
    });
    if (saved) onClose();
  };

  return createPortal((
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
      <form
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Edit Palaro registration ${group.refNo}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-bold text-slate-900">Edit Palaro Registration · {group.refNo}</h2>
            <p className="mt-1 text-xs text-slate-500">Existing participant fees remain unchanged. New participants use the current rate; removed participants are archived.</p>
          </div>
          <button type="button" aria-label="Close edit dialog" onClick={onClose} className="rounded p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-600">Division
            <input value={form.division} onChange={(event) => setForm((current) => ({ ...current, division: event.target.value }))} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-normal" required />
          </label>
          <label className="text-xs font-semibold text-slate-600">District
            <input value={form.district} onChange={(event) => setForm((current) => ({ ...current, district: event.target.value }))} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-normal" required />
          </label>
          <label className="text-xs font-semibold text-slate-600">Payment Method
            <select value={form.paymentMethod} onChange={(event) => setForm((current) => ({ ...current, paymentMethod: event.target.value }))} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-normal">
              <option>Cash</option><option>Bank Transfer</option><option>GCash</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">Payment Reference
            <input value={form.paymentReference} onChange={(event) => setForm((current) => ({ ...current, paymentReference: event.target.value }))} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-800">Participant Roster ({form.participants.length})</h3>
          <button type="button" onClick={addParticipant} className="flex items-center gap-1 text-sm font-semibold text-emerald-800"><Plus className="h-4 w-4" /> Add participant</button>
        </div>

        <div className="max-h-[45vh] space-y-2 overflow-y-auto">
          {form.participants.map((participant, index) => (
            <fieldset key={participant.rowKey} className="grid grid-cols-1 items-end gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-12">
              <legend className="px-1 text-xs font-semibold text-slate-600">Participant {index + 1}</legend>
              <label className="text-xs font-semibold text-slate-600 md:col-span-3">Full Name
                <input value={participant.fullName} onChange={(event) => updateParticipant(participant.rowKey, 'fullName', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2">Section
                <select value={participant.category} onChange={(event) => updateParticipant(participant.rowKey, 'category', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal">
                  {categories.map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-1">Age
                <input type="number" min="0" max="120" step="1" value={participant.age} onChange={(event) => updateParticipant(participant.rowKey, 'age', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-1">Gender
                <select value={participant.sex} onChange={(event) => updateParticipant(participant.rowKey, 'sex', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal"><option>Male</option><option>Female</option></select>
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-4">School / Unit
                <input value={participant.school || ''} onChange={(event) => updateParticipant(participant.rowKey, 'school', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" />
              </label>
              <button
                type="button"
                aria-label={`Remove participant ${index + 1}`}
                disabled={form.participants.length === 1}
                onClick={() => setForm((current) => ({ ...current, participants: current.participants.filter((row) => row.rowKey !== participant.rowKey) }))}
                className="mb-1 rounded p-1 text-slate-400 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30 md:col-span-1"
              ><X className="h-4 w-4" /></button>
              <div className="text-[11px] text-slate-500 md:col-span-11">
                {participant.dbId ? `Recorded fee ${formatPHP(participant.fee)}` : `New participant · ${formatPHP(Number(rates[participant.category] || 0))}`}
              </div>
            </fieldset>
          ))}
        </div>

        {notice && <p role="alert" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold">Cancel</button>
          <button type="submit" disabled={busy} className="rounded bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save Changes'}</button>
        </div>
      </form>
    </div>
  ), document.body);
}