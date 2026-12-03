import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Trophy, Users } from 'lucide-react';
import { formatPHP } from '../lib/utils';

export const PALARO_CATEGORIES = ['Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader'];

const INITIAL_RATES = Object.fromEntries(PALARO_CATEGORIES.map((category) => [category, 200]));

function formatDate(date) {
  if (!date) return '—';
  return new Date(`${date}T00:00:00`).toLocaleDateString();
}

export default function PalaroRegistration({
  registrations,
  rates,
  activeRole,
  isLocked,
  registrationBusy,
  ratesBusy,
  onRegister,
  onSaveRates,
}) {
  const [form, setForm] = useState({
    fullName: '',
    age: '',
    sex: 'Male',
    category: PALARO_CATEGORIES[0],
    paymentMethod: 'Cash',
    paymentReference: '',
  });
  const [rateDraft, setRateDraft] = useState(rates);
  const canRegister = ['System Administrator', 'Registration Personnel'].includes(activeRole);
  const isAdministrator = activeRole === 'System Administrator';
  const configuredRates = { ...INITIAL_RATES, ...rates };

  useEffect(() => {
    setRateDraft(rates);
  }, [rates]);

  const totalCollected = useMemo(
    () => registrations.reduce((sum, registration) => sum + Number(registration.fee || 0), 0),
    [registrations],
  );
  const todayCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return registrations.filter((registration) => registration.registrationDate === today).length;
  }, [registrations]);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canRegister || isLocked || registrationBusy) return;
    onRegister({
      ...form,
      fullName: form.fullName.trim(),
      paymentReference: form.paymentReference.trim(),
    }, () => setForm((current) => ({ ...current, fullName: '', age: '', paymentReference: '' })));
  };

  const handleRateSave = (event) => {
    event.preventDefault();
    if (!isAdministrator || ratesBusy) return;
    onSaveRates(rateDraft);
  };

  return (
    <section className="space-y-6">
      <header>
        <h2 className="text-xl font-bold text-slate-900">Kid and Kab Scouts Palaro</h2>
        <p className="mt-1 text-sm text-slate-500">
          Register Palaro participants and record their registration payment separately from Jamboree fees.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-500">
            <Users className="h-4 w-4" /> Total Participants
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{registrations.length}</div>
          <div className="mt-1 text-xs text-slate-500">{todayCount} registered today</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-500">
            <Banknote className="h-4 w-4" /> Total Registration Collection
          </div>
          <div className="mt-2 text-3xl font-bold text-emerald-800">{formatPHP(totalCollected)}</div>
          <div className="mt-1 text-xs text-slate-500">Palaro payments only</div>
        </div>
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-5 shadow-sm sm:col-span-2 lg:col-span-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-emerald-800">
            <Trophy className="h-4 w-4" /> Palaro Registration Rates
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {PALARO_CATEGORIES.map((category) => (
              <div key={category} className="flex justify-between gap-2">
                <span className="text-slate-600">{category}</span>
                <span className="font-mono font-semibold text-slate-900">{formatPHP(configuredRates[category])}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {isAdministrator && (
        <form onSubmit={handleRateSave} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="font-bold text-slate-800">Palaro Payment Settings</h3>
          <p className="mt-1 text-xs text-slate-500">These rates apply only to Palaro registrations. Existing registrations keep their recorded fee.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PALARO_CATEGORIES.map((category) => (
              <label key={category} className="text-xs font-semibold text-slate-600">
                {category} fee (PHP)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={rateDraft[category] ?? configuredRates[category]}
                  onChange={(event) => setRateDraft((current) => ({ ...current, [category]: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={ratesBusy}
              className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {ratesBusy ? 'Saving…' : 'Save Palaro Rates'}
            </button>
          </div>
        </form>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h3 className="font-bold text-slate-800">Register Participant</h3>
          <p className="mt-1 text-xs text-slate-500">Payment is recorded in full at registration using the current Palaro rate.</p>
        </div>
        {canRegister ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">
                Full Name
                <input
                  required
                  value={form.fullName}
                  onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Age
                <input
                  type="number"
                  min="0"
                  max="120"
                  step="1"
                  required
                  value={form.age}
                  onChange={(event) => setForm((current) => ({ ...current, age: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Category
                <select
                  value={form.category}
                  onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                >
                  {PALARO_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Gender
                <select
                  value={form.sex}
                  onChange={(event) => setForm((current) => ({ ...current, sex: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                >
                  <option>Male</option>
                  <option>Female</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Payment Method
                <select
                  value={form.paymentMethod}
                  onChange={(event) => setForm((current) => ({ ...current, paymentMethod: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                >
                  <option>Cash</option>
                  <option>Bank Transfer</option>
                  <option>GCash</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Payment Reference (optional)
                <input
                  value={form.paymentReference}
                  onChange={(event) => setForm((current) => ({ ...current, paymentReference: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="text-sm text-slate-600">
                Amount due: <span className="font-mono font-bold text-emerald-800">{formatPHP(configuredRates[form.category])}</span>
              </div>
              <button
                type="submit"
                disabled={isLocked || registrationBusy}
                className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {isLocked ? 'Jamboree Archived' : registrationBusy ? 'Registering…' : 'Register and Record Payment'}
              </button>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Your role can view Palaro records but cannot register participants.</p>
        )}
      </form>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-5">
          <h3 className="font-bold text-slate-800">Palaro Registrations ({registrations.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Participant</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Age</th>
                <th className="px-4 py-3">Gender</th>
                <th className="px-4 py-3">Registered</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3 text-right">Collected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {registrations.map((registration) => (
                <tr key={registration.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{registration.fullName}</td>
                  <td className="px-4 py-3">{registration.category}</td>
                  <td className="px-4 py-3 text-right">{registration.age}</td>
                  <td className="px-4 py-3">{registration.sex}</td>
                  <td className="px-4 py-3">{formatDate(registration.registrationDate)}</td>
                  <td className="px-4 py-3">{registration.paymentMethod}</td>
                  <td className="px-4 py-3">{registration.paymentReference || '—'}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">{formatPHP(registration.fee)}</td>
                </tr>
              ))}
              {registrations.length === 0 && (
                <tr><td colSpan="8" className="px-4 py-8 text-center text-slate-500">No Palaro participants registered yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
