import React, { useEffect, useMemo, useState } from 'react';
import {
  Car,
  CheckCircle2,
  Clock3,
  Printer,
  Search,
  ShieldCheck,
  ShieldOff,
  UserPlus,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import jamboreeLogo from '../assets/jamboree-logo.png';
import bspLogo from '../assets/bsp-logo.png';
import { buildParticipantLookupUrl } from '../lib/contingentExcelExport';

function getPhilippineTimeMinutes() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  return hour * 60 + minute;
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value || '18:00').slice(0, 5).split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function formatTime(value) {
  const minutes = timeToMinutes(value);
  const hours = Math.floor(minutes / 60) % 24;
  const remainder = minutes % 60;
  return `${hours % 12 || 12}:${String(remainder).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

function formatValidity(adult) {
  return `${formatTime(adult.validFrom)}–${formatTime(adult.validUntil)}`;
}

function isRestrictedNow(adult) {
  const minutes = getPhilippineTimeMinutes();
  const validFrom = timeToMinutes(adult.validFrom);
  const validUntil = timeToMinutes(adult.validUntil);
  const isWithinWindow = validFrom < validUntil
    ? minutes >= validFrom && minutes < validUntil
    : minutes >= validFrom || minutes < validUntil;
  return adult.carPassIssued && !adult.restrictionExempt && !isWithinWindow;
}

export default function AccompanyingAdultCarPass({
  adults,
  participants,
  isAdministrator,
  lookupQuery = '',
  onCreate,
  onIssue,
  onSetRestrictionExempt,
  onSetValidity,
}) {
  const [fullName, setFullName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [scoutQuery, setScoutQuery] = useState('');
  const [selectedScoutCodes, setSelectedScoutCodes] = useState([]);
  const [search, setSearch] = useState(lookupQuery);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selectedPass, setSelectedPass] = useState(null);
  const [validityPass, setValidityPass] = useState(null);
  const [validityStart, setValidityStart] = useState('18:00');
  const [validityEnd, setValidityEnd] = useState('08:00');
  const [validityError, setValidityError] = useState('');
  const [, setMinuteTick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setMinuteTick((current) => current + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const scoutOptions = useMemo(() => {
    const query = scoutQuery.trim().toLocaleLowerCase();
    return participants
      .filter((participant) => !query || [
        participant.id,
        participant.fullName,
        participant.school,
        participant.division,
        participant.district,
      ].some((value) => String(value || '').toLocaleLowerCase().includes(query)))
      .slice(0, 100);
  }, [participants, scoutQuery]);

  const toggleScout = (participantCode) => {
    setSelectedScoutCodes((current) => current.includes(participantCode)
      ? current.filter((code) => code !== participantCode)
      : [...current, participantCode]);
  };

  const submitAdult = async (event) => {
    event.preventDefault();
    if (!fullName.trim() || !vehiclePlate.trim()) {
      setNotice({ type: 'error', text: 'Enter the adult name and vehicle plate.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const created = await onCreate({
        fullName: fullName.trim(),
        contactNumber: contactNumber.trim(),
        vehiclePlate: vehiclePlate.trim(),
        scoutParticipantCodes: selectedScoutCodes,
      });
      setFullName('');
      setContactNumber('');
      setVehiclePlate('');
      setScoutQuery('');
      setSelectedScoutCodes([]);
      setNotice({ type: 'success', text: `${created.passCode} created. Issue the pass before using the QR code.` });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Unable to register accompanying adult.' });
    } finally {
      setBusy(false);
    }
  };

  const issuePass = async (adult) => {
    setBusy(true);
    setNotice(null);
    try {
      const issued = await onIssue(adult.id);
      setSelectedPass(issued);
      setNotice({ type: 'success', text: `Car Pass ${issued.passCode} issued.` });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Unable to issue Car Pass.' });
    } finally {
      setBusy(false);
    }
  };

  const changeRestriction = async (adult) => {
    setBusy(true);
    setNotice(null);
    try {
      const updated = await onSetRestrictionExempt(adult.id, !adult.restrictionExempt);
      setSelectedPass((current) => current?.id === adult.id ? updated : current);
      setNotice({
        type: 'success',
        text: updated.restrictionExempt
          ? `Time restriction lifted for ${updated.passCode}.`
          : `Daily time restriction restored for ${updated.passCode}.`,
      });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Unable to update time restriction.' });
    } finally {
      setBusy(false);
    }
  };

  const openValidityEditor = (adult) => {
    setValidityPass(adult);
    setValidityStart(String(adult.validFrom || '18:00').slice(0, 5));
    setValidityEnd(String(adult.validUntil || '08:00').slice(0, 5));
    setValidityError('');
  };

  const saveValidity = async (event) => {
    event.preventDefault();
    if (!validityPass || validityStart === validityEnd) {
      setValidityError('Choose different start and end times.');
      return;
    }

    setBusy(true);
    setValidityError('');
    try {
      const updated = await onSetValidity(validityPass.id, validityStart, validityEnd);
      setSelectedPass((current) => current?.id === updated.id ? updated : current);
      setValidityPass(null);
      setNotice({ type: 'success', text: `Valid hours for ${updated.passCode} set to ${formatValidity(updated)}.` });
    } catch (error) {
      setValidityError(error.message || 'Unable to update valid hours.');
    } finally {
      setBusy(false);
    }
  };

  const currentFilteredAdults = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return adults.filter((adult) => !query || [
      adult.passCode,
      adult.fullName,
      adult.vehiclePlate,
      adult.contactNumber,
      ...adult.scoutParticipantCodes,
    ].some((value) => String(value || '').toLocaleLowerCase().includes(query)));
  }, [adults, search]);

  const printPass = () => {
    if (!selectedPass?.carPassIssued) return;
    const bodyClass = 'printing-car-pass-modal';
    const cleanup = () => document.body.classList.remove(bodyClass);
    document.body.classList.add(bodyClass);
    window.addEventListener('afterprint', cleanup, { once: true });
    try {
      window.print();
    } catch (error) {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
      setNotice({ type: 'error', text: `Unable to print Car Pass: ${error.message}` });
    }
  };

  return (
    <section className="space-y-6">
      <header>
        <h2 className="text-xl font-bold text-slate-900">Accompanying Adult Car Pass</h2>
        <p className="mt-1 text-sm text-slate-500">
            Register adults accompanying scouts and issue a QR Car Pass. Each pass has its own daily valid-hours window; System Administrators can adjust the hours or lift the restriction.
        </p>
      </header>

      {notice && (
        <p role={notice.type === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${
          notice.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'
        }`}>
          {notice.text}
        </p>
      )}

      <form onSubmit={submitAdult} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h3 className="font-bold text-slate-800">Register Accompanying Adult</h3>
          <p className="mt-1 text-xs text-slate-500">Link active scout registrations when known. Scout selection is optional.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-semibold text-slate-600">Adult full name
            <input value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={160} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-semibold text-slate-600">Contact number (optional)
            <input value={contactNumber} onChange={(event) => setContactNumber(event.target.value)} maxLength={40} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-semibold text-slate-600">Vehicle plate number
            <input value={vehiclePlate} onChange={(event) => setVehiclePlate(event.target.value)} maxLength={32} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal uppercase" />
          </label>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(16rem,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <label className="text-xs font-semibold text-slate-600">Find scouts (optional)
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input value={scoutQuery} onChange={(event) => setScoutQuery(event.target.value)} placeholder="Search name, participant ID, or school" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm font-normal" />
              </div>
            </label>
            <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-slate-200">
              {scoutOptions.map((participant) => (
                <label key={participant.id} className="flex cursor-pointer items-start gap-2 border-b border-slate-100 px-3 py-2 last:border-b-0 hover:bg-slate-50">
                  <input type="checkbox" checked={selectedScoutCodes.includes(participant.id)} onChange={() => toggleScout(participant.id)} className="mt-0.5 accent-emerald-800" />
                  <span className="min-w-0 text-xs">
                    <span className="block font-mono font-semibold text-emerald-800">{participant.id}</span>
                    <span className="block truncate font-medium text-slate-800">{participant.fullName}</span>
                    <span className="block truncate text-slate-500">{participant.school || participant.district || 'Registered scout'}</span>
                  </span>
                </label>
              ))}
              {scoutOptions.length === 0 && <p className="px-3 py-5 text-center text-xs text-slate-500">No matching active scouts.</p>}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-800">Selected scouts</h4>
              <span className="font-mono text-xs font-semibold text-emerald-800">{selectedScoutCodes.length}</span>
            </div>
            <div className="mt-2 flex max-h-52 flex-wrap content-start gap-2 overflow-y-auto">
              {selectedScoutCodes.map((code) => {
                const scout = participants.find((participant) => participant.id === code);
                return (
                  <span key={code} className="inline-flex max-w-full items-center gap-1 rounded border border-emerald-200 bg-white px-2 py-1 text-xs">
                    <span className="truncate">{scout?.fullName || code} · {code}</span>
                    <button type="button" aria-label={`Remove scout ${code}`} onClick={() => toggleScout(code)} className="shrink-0 text-slate-400 hover:text-rose-700"><X className="h-3.5 w-3.5" /></button>
                  </span>
                );
              })}
              {selectedScoutCodes.length === 0 && <p className="text-xs text-slate-500">No scouts linked.</p>}
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-100 pt-4">
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            <UserPlus className="h-4 w-4" /> {busy ? 'Saving…' : 'Register Adult'}
          </button>
        </div>
      </form>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-bold text-slate-800">Registered Adults ({adults.length})</h3>
            <p className="mt-1 text-xs text-slate-500">Daily restricted hours use Philippines local time.</p>
          </div>
          <label className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search adult, pass, plate, or scout ID" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Pass ID</th>
                <th className="px-4 py-3">Accompanying Adult</th>
                <th className="px-4 py-3">Vehicle</th>
                <th className="px-4 py-3">Scout IDs</th>
                <th className="px-4 py-3">Valid Hours</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentFilteredAdults.map((adult) => (
                <tr key={adult.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-emerald-800">{adult.passCode}</td>
                  <td className="px-4 py-3">
                    <span className="block font-medium text-slate-900">{adult.fullName}</span>
                    <span className="text-xs text-slate-500">{adult.contactNumber || 'No contact number'}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{adult.vehiclePlate}</td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-64 flex-wrap gap-1">
                      {adult.scoutParticipantCodes.length > 0
                        ? adult.scoutParticipantCodes.map((code) => <span key={code} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">{code}</span>)
                        : <span className="text-xs text-slate-400">None linked</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {adult.restrictionExempt ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800"><ShieldCheck className="h-4 w-4" /> Lifted by admin</span>
                    ) : (
                      <span className="inline-flex flex-col gap-0.5">
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${isRestrictedNow(adult) ? 'text-rose-700' : 'text-amber-800'}`}>
                          <Clock3 className="h-4 w-4" /> {isRestrictedNow(adult) ? 'Restricted now' : 'Scheduled daily'}
                        </span>
                        <span className="text-[11px] text-slate-500">{formatValidity(adult)}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => adult.carPassIssued ? setSelectedPass(adult) : void issuePass(adult)}
                        className="inline-flex items-center gap-1 rounded border border-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                      >
                        {adult.carPassIssued ? <><Printer className="h-3.5 w-3.5" /> View / Print</> : <><Car className="h-3.5 w-3.5" /> Issue Pass</>}
                      </button>
                      {isAdministrator && (
                        <>
                          <button type="button" disabled={busy} onClick={() => openValidityEditor(adult)} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">
                            <Clock3 className="h-3.5 w-3.5" /> Set Valid Hours
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void changeRestriction(adult)}
                            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                              adult.restrictionExempt ? 'border-amber-300 text-amber-800' : 'border-slate-300 text-slate-700'
                            }`}
                          >
                            {adult.restrictionExempt ? <><ShieldOff className="h-3.5 w-3.5" /> Restore Restriction</> : <><ShieldCheck className="h-3.5 w-3.5" /> Lift Restriction</>}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {currentFilteredAdults.length === 0 && (
                <tr><td colSpan="6" className="px-4 py-8 text-center text-slate-500">{adults.length ? 'No accompanying adults match your search.' : 'No accompanying adults registered yet.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedPass && (
        <div
          id="car-pass-modal-overlay"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedPass(null);
          }}
        >
          <section id="printable-car-pass" role="dialog" aria-modal="true" aria-label={`Accompanying adult Car Pass ${selectedPass.passCode}`} className="max-h-[95vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
            <div className="car-pass-modal-chrome mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Accompanying Adult Car Pass</h2>
                <p className="mt-1 text-sm text-slate-600">Scan the QR code to verify the pass status and restricted hours.</p>
              </div>
              <button type="button" onClick={() => setSelectedPass(null)} aria-label="Close Car Pass dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>

            <div className="car-pass-print-card flex min-h-[26rem] flex-col items-center justify-between rounded-xl border-4 border-[#115E34] bg-white px-6 py-7 text-center">
              <div className="flex w-full items-center justify-between gap-3">
                <img src={jamboreeLogo} alt="2026 Scouts Jamboree" className="car-pass-logo h-24 w-24 shrink-0 object-contain sm:h-28 sm:w-28" />
                <div className="min-w-0 flex-1 text-center">
                  <p className="car-pass-council text-sm font-bold uppercase tracking-[0.26em] text-[#115E34] sm:text-base">BSP Agusan Council</p>
                  <h3 className="car-pass-title mt-2 text-3xl font-black uppercase text-slate-950">Adult Car Pass</h3>
                  <p className="mt-2 text-sm font-semibold text-slate-700">2026 Council-wide Scouts Jamboree</p>
                </div>
                <img src={bspLogo} alt="Boy Scouts of the Philippines" className="car-pass-logo h-24 w-24 shrink-0 object-contain sm:h-28 sm:w-28" />
              </div>

              <div className="car-pass-member-info my-3 w-full">
                <p className="car-pass-member-name text-2xl font-black text-slate-950">{selectedPass.fullName}</p>
                <p className="car-pass-member-designation mt-1 text-base font-semibold text-slate-700">Vehicle: {selectedPass.vehiclePlate}</p>
                <p className="car-pass-member-id mt-2 font-mono text-2xl font-black text-[#115E34]">{selectedPass.passCode}</p>
              </div>

              <QRCodeSVG
                value={buildParticipantLookupUrl(selectedPass.passCode)}
                size={220}
                level="M"
                marginSize={2}
                title={`Car Pass lookup QR for ${selectedPass.fullName} (${selectedPass.passCode})`}
                className="car-pass-qr-svg h-48 w-48"
              />

              <div className="mt-3 max-w-xl text-sm font-semibold text-slate-800">
                {selectedPass.restrictionExempt
                  ? 'TIME RESTRICTION LIFTED BY SYSTEM ADMINISTRATOR'
                  : `VALID DAILY ${formatValidity(selectedPass)} · RESTRICTED OUTSIDE THESE HOURS`}
              </div>
              <p className="car-pass-scan-note mt-2 text-xs text-slate-500">Valid only for the accompanying adult and vehicle shown. QR lookup reflects current time restrictions.</p>
            </div>

              <div className="car-pass-modal-chrome mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setSelectedPass(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Close</button>
              <button type="button" onClick={printPass} className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white">
                <Printer className="h-4 w-4" /> Print Car Pass
              </button>
            </div>
          </section>
        </div>
      )}

      {validityPass && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={saveValidity} role="dialog" aria-modal="true" aria-labelledby="adult-pass-validity-title" className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="adult-pass-validity-title" className="font-bold text-slate-900">Set Valid Hours</h2>
                <p className="mt-1 text-sm text-slate-500">{validityPass.passCode} · {validityPass.fullName}</p>
              </div>
              <button type="button" onClick={() => setValidityPass(null)} aria-label="Close valid hours dialog" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-sm text-slate-600">The pass is valid daily from the start time up to, but not including, the end time. Overnight windows are supported.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-600">Valid from
                <input type="time" required value={validityStart} onChange={(event) => setValidityStart(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Valid until
                <input type="time" required value={validityEnd} onChange={(event) => setValidityEnd(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
              </label>
            </div>
            {validityError && <p role="alert" className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-800">{validityError}</p>}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => setValidityPass(null)} className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busy} className="rounded bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save Hours'}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
