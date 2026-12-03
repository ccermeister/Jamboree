import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, ChevronRight, Download, Plus, Trophy, Upload, Users, XCircle } from 'lucide-react';
import { formatPHP } from '../lib/utils';

export const PALARO_CATEGORIES = ['Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader'];

const INITIAL_RATES = Object.fromEntries(PALARO_CATEGORIES.map((category) => [category, 200]));
const REGISTRATION_TEMPLATE_HEADERS = ['Full Name', 'Age', 'Gender', 'Section', 'School or Unit'];

function formatDate(date) {
  if (!date) return '—';
  return new Date(`${date}T00:00:00`).toLocaleDateString();
}

export default function PalaroRegistration({
  registrations,
  groups,
  rates,
  activeRole,
  isLocked,
  registrationBusy,
  ratesBusy,
  onRegister,
  onSaveRates,
}) {
  const [roster, setRoster] = useState([
    { rowId: 1, fullName: '', age: '', sex: 'Male', category: PALARO_CATEGORIES[0], school: '' },
  ]);
  const [location, setLocation] = useState({ division: '', district: '' });
  const [payment, setPayment] = useState({
    paymentMethod: 'Cash',
    paymentReference: '',
  });
  const [importNotice, setImportNotice] = useState('');
  const [expandedGroupId, setExpandedGroupId] = useState(null);
  const rosterFileInput = useRef(null);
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

  const totalDue = roster.reduce(
    (sum, participant) => sum + Number(configuredRates[participant.category] || 0),
    0,
  );

  const downloadRegistrationTemplate = async (format) => {
    try {
      const XLSX = await import('xlsx');
      const worksheet = XLSX.utils.aoa_to_sheet([REGISTRATION_TEMPLATE_HEADERS]);
      if (format === 'xlsx') {
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Participants');
        XLSX.writeFile(workbook, 'palaro-registration-template.xlsx');
        return;
      }

      const csv = XLSX.utils.sheet_to_csv(worksheet);
      const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'palaro-registration-template.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      console.error('Unable to generate Palaro registration template:', error);
      setImportNotice('Unable to generate the registration template. Please try again.');
    }
  };

  const handleRosterFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportNotice('');

    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setImportNotice('The selected file does not contain a worksheet.');
        return;
      }

      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], {
        header: 1,
        defval: '',
        raw: false,
        blankrows: false,
      });
      if (rows.length < 2) {
        setImportNotice('The file has no participant rows. Add rows below the header before uploading.');
        return;
      }

      const normalizeHeader = (value) => String(value).trim().toLowerCase().replace(/\s+/g, ' ');
      const headers = rows[0].map(normalizeHeader);
      const columnIndexes = REGISTRATION_TEMPLATE_HEADERS.map((header) => headers.indexOf(normalizeHeader(header)));
      const missingHeaders = REGISTRATION_TEMPLATE_HEADERS
        .slice(0, 4)
        .filter((_, index) => columnIndexes[index] === -1);
      if (missingHeaders.length > 0) {
        setImportNotice(`Missing required column${missingHeaders.length > 1 ? 's' : ''}: ${missingHeaders.join(', ')}. Use the downloadable template.`);
        return;
      }

      const categoriesByName = new Map(PALARO_CATEGORIES.map((category) => [category.toLowerCase(), category]));
      const importedRoster = [];
      const rowErrors = [];
      rows.slice(1).forEach((row, index) => {
        const [fullNameValue, ageValue, genderValue, categoryValue, schoolValue] =
          columnIndexes.map((columnIndex) => row[columnIndex]);
        const fullName = String(fullNameValue ?? '').trim();
        const ageText = String(ageValue ?? '').trim();
        const age = Number(ageText);
        const gender = String(genderValue ?? '').trim().toLowerCase();
        const category = categoriesByName.get(String(categoryValue ?? '').trim().toLowerCase());
        const school = String(schoolValue ?? '').trim();
        const errors = [];

        if (!fullName) errors.push('Full Name is required');
        if (!ageText || !Number.isInteger(age) || age < 0 || age > 120) {
          errors.push('Age must be a whole number from 0 to 120');
        }
        if (!['male', 'female'].includes(gender)) errors.push('Gender must be Male or Female');
        if (!category) errors.push(`Section must be one of: ${PALARO_CATEGORIES.join(', ')}`);
        if (errors.length > 0) {
          rowErrors.push(`Row ${index + 2}: ${errors.join('; ')}`);
          return;
        }

        importedRoster.push({
          rowId: Date.now() + index,
          fullName,
          age: String(age),
          sex: gender === 'male' ? 'Male' : 'Female',
          category,
          school,
        });
      });

      if (rowErrors.length > 0) {
        setImportNotice(`No participants were added. Correct these rows and upload again:\n${rowErrors.join('\n')}`);
        return;
      }
      if (importedRoster.length === 0) {
        setImportNotice('No participant rows found in the selected file.');
        return;
      }

      const hasRosterData = roster.some((participant) =>
        participant.fullName.trim() || String(participant.age).trim() || participant.school.trim()
      );
      setRoster((current) => hasRosterData ? [...current, ...importedRoster] : importedRoster);
      setImportNotice(`Validated and added ${importedRoster.length} participant${importedRoster.length === 1 ? '' : 's'} to the Palaro roster.`);
    } catch (error) {
      console.error('Unable to read Palaro registration file:', error);
      setImportNotice('Unable to read this file. Please upload a valid Excel (.xlsx, .xls) or CSV file.');
    } finally {
      event.target.value = '';
    }
  };

  const updateParticipant = (rowId, field, value) => {
    setRoster((current) => current.map((participant) =>
      participant.rowId === rowId ? { ...participant, [field]: value } : participant
    ));
  };

  const addParticipant = () => {
    setRoster((current) => [
      ...current,
      {
        rowId: Math.max(0, ...current.map((participant) => Number(participant.rowId) || 0)) + 1,
        fullName: '',
        age: '',
        sex: 'Male',
        category: PALARO_CATEGORIES[0],
        school: '',
      },
    ]);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canRegister || isLocked || registrationBusy || roster.length === 0) return;
    if (!location.division.trim() || !location.district.trim()) {
      setImportNotice('Division and district are required for the Palaro roster.');
      return;
    }
    if (roster.some((participant) =>
      !participant.fullName.trim() || String(participant.age).trim() === '' ||
      !Number.isInteger(Number(participant.age)) || Number(participant.age) < 0 || Number(participant.age) > 120
    )) {
      setImportNotice('Complete each participant name and enter a valid age from 0 to 120.');
      return;
    }
    onRegister({
      division: location.division.trim(),
      district: location.district.trim(),
      participants: roster.map((participant) => ({
        ...participant,
        fullName: participant.fullName.trim(),
        age: Number(participant.age),
        school: participant.school.trim(),
      })),
      ...payment,
      paymentReference: payment.paymentReference.trim(),
    }, () => {
      setRoster([{ rowId: 1, fullName: '', age: '', sex: 'Male', category: PALARO_CATEGORIES[0], school: '' }]);
      setLocation({ division: '', district: '' });
      setPayment((current) => ({ ...current, paymentReference: '' }));
      setImportNotice('');
    });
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
          <h3 className="font-bold text-slate-800">Register Palaro Roster</h3>
          <p className="mt-1 text-xs text-slate-500">Add the participant roster or upload an Excel/CSV file. Payment is recorded at the current Palaro rates.</p>
        </div>
        {canRegister ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-600">
                Division
                <input
                  required
                  value={location.division}
                  onChange={(event) => setLocation((current) => ({ ...current, division: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                District
                <input
                  required
                  value={location.district}
                  onChange={(event) => setLocation((current) => ({ ...current, district: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
            <p className="text-xs text-slate-500">The division and district are applied to every participant in this roster.</p>
            <div className="flex flex-wrap items-center gap-2 border-y border-slate-100 py-4">
              <input
                ref={rosterFileInput}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleRosterFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={isLocked || registrationBusy}
                onClick={() => rosterFileInput.current?.click()}
                className="flex items-center gap-2 rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" /> Upload Excel / CSV
              </button>
              <span className="text-xs text-slate-500">Required columns: Full Name, Age, Gender, Section. School or Unit is optional.</span>
              <div className="ml-auto flex gap-3">
                <button
                  type="button"
                  onClick={() => downloadRegistrationTemplate('xlsx')}
                  className="flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-emerald-800"
                >
                  <Download className="h-4 w-4" /> Excel Format
                </button>
                <button
                  type="button"
                  onClick={() => downloadRegistrationTemplate('csv')}
                  className="flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-emerald-800"
                >
                  <Download className="h-4 w-4" /> CSV Format
                </button>
              </div>
            </div>
            {importNotice && (
              <div
                role="status"
                className={`whitespace-pre-wrap rounded-lg px-3 py-2 text-xs ${
                  importNotice.startsWith('Validated')
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-amber-50 text-amber-900'
                }`}
              >
                {importNotice}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-semibold text-slate-700">Participant Roster ({roster.length})</h4>
                <button
                  type="button"
                  disabled={isLocked || registrationBusy}
                  onClick={addParticipant}
                  className="flex items-center gap-1 text-sm font-semibold text-emerald-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Add participant
                </button>
              </div>
              {roster.map((participant, index) => (
                <fieldset key={participant.rowId} className="grid grid-cols-1 items-end gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-12">
                  <legend className="px-1 text-xs font-semibold text-slate-600">Participant {index + 1}</legend>
                  <label className="text-xs font-semibold text-slate-600 md:col-span-3">
                    Full Name
                    <input
                      required
                      value={participant.fullName}
                      onChange={(event) => updateParticipant(participant.rowId, 'fullName', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600 md:col-span-1">
                    Age
                    <input
                      type="number"
                      min="0"
                      max="120"
                      step="1"
                      required
                      value={participant.age}
                      onChange={(event) => updateParticipant(participant.rowId, 'age', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600 md:col-span-2">
                    Section
                    <select
                      value={participant.category}
                      onChange={(event) => updateParticipant(participant.rowId, 'category', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    >
                      {PALARO_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-600 md:col-span-2">
                    Gender
                    <select
                      value={participant.sex}
                      onChange={(event) => updateParticipant(participant.rowId, 'sex', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    >
                      <option>Male</option>
                      <option>Female</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-600 md:col-span-3">
                    School or Unit (optional)
                    <input
                      value={participant.school}
                      onChange={(event) => updateParticipant(participant.rowId, 'school', event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove participant ${index + 1}`}
                    disabled={roster.length === 1 || isLocked || registrationBusy}
                    onClick={() => setRoster((current) => current.filter((row) => row.rowId !== participant.rowId))}
                    className="mb-1 rounded p-1 text-slate-400 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30 md:col-span-1"
                  >
                    <XCircle className="h-4 w-4" />
                  </button>
                </fieldset>
              ))}
            </div>

            <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-600">
                Payment Method
                <select
                  value={payment.paymentMethod}
                  onChange={(event) => setPayment((current) => ({ ...current, paymentMethod: event.target.value }))}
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
                  value={payment.paymentReference}
                  onChange={(event) => setPayment((current) => ({ ...current, paymentReference: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="text-sm text-slate-600">
                Roster total ({roster.length} participant{roster.length === 1 ? '' : 's'}):
                <span className="ml-1 font-mono font-bold text-emerald-800">{formatPHP(totalDue)}</span>
              </div>
              <button
                type="submit"
                disabled={isLocked || registrationBusy || roster.length === 0}
                className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {isLocked ? 'Jamboree Archived' : registrationBusy ? 'Registering…' : 'Register Roster and Record Payment'}
              </button>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Your role can view Palaro records but cannot register participants.</p>
        )}
      </form>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-5">
          <h3 className="font-bold text-slate-800">Palaro Registration Groups ({groups.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Registration No.</th>
                <th className="px-4 py-3">Division / District</th>
                <th className="px-4 py-3 text-right">Participants</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Registered</th>
                <th className="px-4 py-3 text-right">Collected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groups.map((group) => {
                const isExpanded = expandedGroupId === group.id;
                return (
                  <React.Fragment key={group.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedGroupId(isExpanded ? null : group.id)}
                          className="flex items-center gap-2 font-mono font-semibold text-emerald-800"
                        >
                          <ChevronRight className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                          {group.refNo}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="block">{group.division}</span>
                        <span className="block">{group.district}</span>
                      </td>
                      <td className="px-4 py-3 text-right">{group.participants.length}</td>
                      <td className="px-4 py-3">{group.paymentMethod}</td>
                      <td className="px-4 py-3">{group.paymentReference || '—'}</td>
                      <td className="px-4 py-3">{formatDate(group.registrationDate)}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatPHP(group.totalCollected)}</td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan="7" className="bg-slate-50 p-4">
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full min-w-[760px] text-left text-sm">
                              <thead className="text-xs uppercase text-slate-500">
                                <tr>
                                  <th className="px-3 py-2">Participant ID</th>
                                  <th className="px-3 py-2">Full Name</th>
                                  <th className="px-3 py-2">School / Unit</th>
                                  <th className="px-3 py-2">Section</th>
                                  <th className="px-3 py-2 text-right">Age</th>
                                  <th className="px-3 py-2">Gender</th>
                                  <th className="px-3 py-2 text-right">Fee</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {group.participants.map((participant) => (
                                  <tr key={participant.dbId}>
                                    <td className="px-3 py-2 font-mono text-xs font-semibold text-emerald-800">{participant.participantCode}</td>
                                    <td className="px-3 py-2 font-medium text-slate-900">{participant.fullName}</td>
                                    <td className="px-3 py-2">{participant.school || '—'}</td>
                                    <td className="px-3 py-2">{participant.category}</td>
                                    <td className="px-3 py-2 text-right">{participant.age}</td>
                                    <td className="px-3 py-2">{participant.sex}</td>
                                    <td className="px-3 py-2 text-right font-mono">{formatPHP(participant.fee)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {groups.length === 0 && (
                <tr><td colSpan="7" className="px-4 py-8 text-center text-slate-500">No Palaro registration groups yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
