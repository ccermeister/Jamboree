import React, { useRef, useState } from 'react';
import { Check, FileSpreadsheet, Pencil, Printer, Save, Search, Trash2, Upload, X, XCircle } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import jamboreeLogo from '../assets/jamboree-logo.png';
import bspLogo from '../assets/bsp-logo.png';

const STAFF_HEADERS = ['name', 'designation', 'id no.'];

function normalizeHeader(value) {
  return String(value ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function normalizeName(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export default function StaffRegistration({
  staffMembers,
  safeFromHarmNames = [],
  onImport,
  onUpdate,
  onDelete,
  onIssueCarPass,
  onSetCarPassDeactivated,
  pageTitle = 'Staff Registration',
  singularLabel = 'staff member',
  pluralLabel = 'staff members',
  sheetNames = ['Staff'],
  sheetDisplayName,
  enableCarPass = false,
}) {
  const fileInput = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [pendingImport, setPendingImport] = useState(null);
  const [keptDuplicateIds, setKeptDuplicateIds] = useState(new Set());
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [editSafeConfirmed, setEditSafeConfirmed] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [carPassMember, setCarPassMember] = useState(null);
  const [carPassBusy, setCarPassBusy] = useState(false);
  const [carPassError, setCarPassError] = useState('');
  const [confirmCarPassDeactivation, setConfirmCarPassDeactivation] = useState(false);
  const normalizedSearchTerm = searchTerm.trim().toLocaleLowerCase();
  const filteredMembers = normalizedSearchTerm
    ? staffMembers.filter((member) => [
      member.fullName,
      member.designation,
      member.idNumber,
    ].some((value) => String(value ?? '').toLocaleLowerCase().includes(normalizedSearchTerm)))
    : staffMembers;
  const carPassLookupUrl = carPassMember
    ? new URL(window.location.pathname, window.location.origin)
    : null;
  if (carPassLookupUrl && carPassMember) {
    carPassLookupUrl.searchParams.set('lookup', carPassMember.idNumber);
  }

  const printCarPass = () => {
    if (!carPassMember?.carPassIssued) {
      setCarPassError('Add the car pass before printing its QR code.');
      return;
    }

    const bodyClass = 'printing-car-pass-modal';
    const cleanup = () => document.body.classList.remove(bodyClass);
    document.body.classList.add(bodyClass);
    window.addEventListener('afterprint', cleanup, { once: true });

    try {
      window.print();
    } catch (error) {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
      console.error('Unable to print car pass:', error);
      setNotice({ type: 'error', text: `Unable to print car pass: ${error.message}` });
    }
  };

  const addCarPass = async () => {
    if (!carPassMember || carPassMember.carPassIssued) return;
    setCarPassBusy(true);
    setCarPassError('');
    try {
      await onIssueCarPass(carPassMember.idNumber);
      setCarPassMember((current) => ({
        ...current,
        carPassIssued: true,
        carPassDeactivated: false,
      }));
    } catch (error) {
      console.error('Unable to issue staff car pass:', error);
      setCarPassError(error.message || 'Unable to issue car pass.');
    } finally {
      setCarPassBusy(false);
    }
  };

  const changeCarPassDeactivation = async (isDeactivated) => {
    if (!carPassMember?.carPassIssued) return;
    setCarPassBusy(true);
    setCarPassError('');
    try {
      await onSetCarPassDeactivated(carPassMember.idNumber, isDeactivated);
      setCarPassMember((current) => ({ ...current, carPassDeactivated: isDeactivated }));
      setConfirmCarPassDeactivation(false);
    } catch (error) {
      console.error('Unable to change staff car-pass status:', error);
      setCarPassError(error.message || 'Unable to change car-pass status.');
    } finally {
      setCarPassBusy(false);
    }
  };

  const importMembers = async (members) => {
    if (members.length === 0) {
      setPendingImport(null);
      setNotice({ type: 'success', text: 'No records were imported.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const importedCount = await onImport(members);
      setPendingImport(null);
      setKeptDuplicateIds(new Set());
      setNotice({
        type: 'success',
        text: `${importedCount} ${singularLabel} record${importedCount === 1 ? '' : 's'} imported or updated. These records are stored separately from participants.`,
      });
    } catch (error) {
      console.error(`Unable to import ${pluralLabel}:`, error);
      setNotice({ type: 'error', text: error.message || `Unable to import ${pluralLabel}.` });
    } finally {
      setBusy(false);
    }
  };

  const queueOrImport = (members) => {
    const existingByName = new Map();
    staffMembers.forEach((member) => {
      const key = normalizeName(member.fullName);
      if (!existingByName.has(key)) existingByName.set(key, []);
      existingByName.get(key).push(member);
    });

    const firstUploadByName = new Map();
    const duplicates = [];
    members.forEach((member) => {
      const key = normalizeName(member.fullName);
      const existingMatches = (existingByName.get(key) || [])
        .filter((existing) => existing.idNumber !== member.idNumber);
      const uploadedMatch = firstUploadByName.get(key);
      const safeFromHarmMatch = safeFromHarmNames.find(
        (entry) => normalizeName(entry.fullName) === key,
      );
      if (existingMatches.length > 0 || uploadedMatch) {
        const reasons = [];
        if (existingMatches.length > 0) {
          reasons.push(`Already registered as ${existingMatches.map((match) => `${match.fullName} (${match.idNumber})`).join(', ')}`);
        }
        if (uploadedMatch) {
          reasons.push(`Also appears in this file as ${uploadedMatch.fullName} (${uploadedMatch.idNumber})`);
        }
        if (safeFromHarmMatch) {
          reasons.push('SAFE FROM HARM: this name is on the restricted roster');
        }
        duplicates.push({ idNumber: member.idNumber, fullName: member.fullName, reasons });
      } else if (safeFromHarmMatch) {
        duplicates.push({
          idNumber: member.idNumber,
          fullName: member.fullName,
          reasons: ['SAFE FROM HARM: this name is on the restricted roster'],
        });
      }
      if (!uploadedMatch) firstUploadByName.set(key, member);
    });

    if (duplicates.length === 0) {
      void importMembers(members);
      return;
    }

    setPendingImport({ members, duplicates });
    setKeptDuplicateIds(new Set());
    setNotice({
      type: 'warning',
      text: `${duplicates.length} uploaded row${duplicates.length === 1 ? ' has' : 's have'} a duplicate or Safe From Harm match. Choose which flagged rows to keep before importing.`,
    });
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPendingImport(null);
    setKeptDuplicateIds(new Set());
    setNotice(null);

    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const selectedSheetName = workbook.SheetNames.find((name) =>
        sheetNames.some((sheetName) => name.trim().toLocaleLowerCase() === sheetName.toLocaleLowerCase()),
      );
      const worksheetLabel = sheetNames.map((name) => `"${name}"`).join(', ');
      if (!selectedSheetName) {
        throw new Error(`The workbook must contain a worksheet named ${worksheetLabel}.`);
      }

      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[selectedSheetName], {
        header: 1,
        defval: '',
        raw: false,
        blankrows: false,
      });
      if (rows.length < 2) {
        throw new Error(`The ${selectedSheetName} worksheet has no rows to import.`);
      }

      const headers = rows[0].map(normalizeHeader);
      const columnIndexes = STAFF_HEADERS.map((header) => headers.indexOf(header));
      const missingHeaders = STAFF_HEADERS.filter(
        (_, index) => columnIndexes[index] === -1,
      );
      if (missingHeaders.length > 0) {
        throw new Error(`Missing required columns: ${missingHeaders.join(', ')}.`);
      }

      const seenIds = new Set();
      const members = [];
      const rowErrors = [];
      rows.slice(1).forEach((row, index) => {
        const [nameValue, designationValue, idValue] = columnIndexes.map(
          (columnIndex) => row[columnIndex],
        );
        const fullName = String(nameValue ?? '').trim();
        const designation = String(designationValue ?? '').trim();
        const idNumber = String(idValue ?? '').trim().toLocaleUpperCase();
        if (!fullName && !designation && !idNumber) return;

        const errors = [];
        if (!fullName) errors.push('name is required');
        if (!designation) errors.push('designation is required');
        if (!idNumber) errors.push('ID No. is required');
        if (fullName.length > 160) errors.push('name must be 160 characters or fewer');
        if (designation.length > 160) errors.push('designation must be 160 characters or fewer');
        if (idNumber.length > 64) errors.push('ID No. must be 64 characters or fewer');
        if (seenIds.has(idNumber)) errors.push(`duplicate ID No. ${idNumber}`);

        if (errors.length > 0) {
          rowErrors.push(`Row ${index + 2}: ${errors.join(', ')}.`);
          return;
        }

        seenIds.add(idNumber);
        members.push({ fullName, designation, idNumber });
      });

      if (rowErrors.length > 0) {
        throw new Error(rowErrors.slice(0, 5).join(' ') + (rowErrors.length > 5 ? ` And ${rowErrors.length - 5} more row errors.` : ''));
      }
      if (members.length === 0) {
        throw new Error(`The ${selectedSheetName} worksheet has no rows to import.`);
      }

      queueOrImport(members);
    } catch (error) {
      console.error(`Unable to import ${pluralLabel}:`, error);
      setNotice({ type: 'error', text: error.message || `Unable to import ${pluralLabel}.` });
    }
  };

  const confirmImport = () => {
    if (!pendingImport) return;
    const duplicateIds = new Set(pendingImport.duplicates.map((duplicate) => duplicate.idNumber));
    const members = pendingImport.members.filter(
      (member) => !duplicateIds.has(member.idNumber) || keptDuplicateIds.has(member.idNumber),
    );
    void importMembers(members);
  };

  const startEditing = (member) => {
    setConfirmDeleteId(null);
    setEditingId(member.idNumber);
    setEditDraft({ ...member });
    setEditSafeConfirmed(false);
    setNotice(null);
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    const updated = {
      fullName: editDraft.fullName.trim(),
      designation: editDraft.designation.trim(),
      idNumber: editDraft.idNumber.trim().toLocaleUpperCase(),
    };
    if (!updated.fullName || !updated.designation || !updated.idNumber) {
      setNotice({ type: 'error', text: 'Name, designation, and ID No. are required.' });
      return;
    }
    if (updated.fullName.length > 160 || updated.designation.length > 160 || updated.idNumber.length > 64) {
      setNotice({ type: 'error', text: 'Name and designation must be 160 characters or fewer, and ID No. must be 64 characters or fewer.' });
      return;
    }
    const safeMatch = safeFromHarmNames.find(
      (entry) => normalizeName(entry.fullName) === normalizeName(updated.fullName),
    );
    if (safeMatch && !editSafeConfirmed) {
      setEditSafeConfirmed(true);
      setNotice({
        type: 'warning',
        text: 'Safe From Harm match: this name is flagged. Select Save again to confirm this staff or service team assignment.',
      });
      return;
    }

    setActionBusy(true);
    setNotice(null);
    try {
      await onUpdate(editingId, updated);
      setEditingId(null);
      setEditDraft(null);
      setNotice({ type: 'success', text: `${singularLabel} record updated.` });
    } catch (error) {
      console.error(`Unable to update ${singularLabel}:`, error);
      setNotice({ type: 'error', text: error.message || `Unable to update ${singularLabel}.` });
    } finally {
      setActionBusy(false);
    }
  };

  const deleteMember = async (idNumber) => {
    setActionBusy(true);
    setNotice(null);
    try {
      await onDelete(idNumber);
      setConfirmDeleteId(null);
      setNotice({ type: 'success', text: `${singularLabel} record deleted.` });
    } catch (error) {
      console.error(`Unable to delete ${singularLabel}:`, error);
      setNotice({ type: 'error', text: error.message || `Unable to delete ${singularLabel}.` });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <section className="space-y-5">
      <header>
        <h2 className="text-lg font-bold text-slate-900">{pageTitle}</h2>
        <p className="mt-1 text-sm text-slate-500">
          Import {pluralLabel} from Excel. These records are kept separate from participant registrations.
        </p>
      </header>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-emerald-800" />
            <div>
              <h3 className="font-semibold text-slate-900">Upload {singularLabel} roster</h3>
              <p className="mt-1 text-sm text-slate-500">
                Use a worksheet named <strong>{sheetDisplayName || sheetNames.join(' / ')}</strong> with the columns Name, Designation, and ID No.
                Existing IDs are updated when the workbook is uploaded again.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy || actionBusy}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#115E34] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            {busy ? 'Importing…' : 'Choose Excel file'}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFile}
            className="hidden"
          />
        </div>

        {pendingImport && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
            <div>
              <h4 className="font-semibold text-amber-950">Review duplicate or Safe From Harm names</h4>
              <p className="mt-1 text-sm text-amber-900">
                Duplicate rows are skipped unless you select “Keep this row”. Unflagged rows will be imported.
              </p>
            </div>
            <div className="mt-3 space-y-2">
              {pendingImport.duplicates.map((duplicate) => (
                <label key={duplicate.idNumber} className="flex cursor-pointer items-start gap-3 rounded-lg border border-amber-200 bg-white p-3">
                  <input
                    type="checkbox"
                    checked={keptDuplicateIds.has(duplicate.idNumber)}
                    onChange={(event) => {
                      setKeptDuplicateIds((current) => {
                        const next = new Set(current);
                        if (event.target.checked) next.add(duplicate.idNumber);
                        else next.delete(duplicate.idNumber);
                        return next;
                      });
                    }}
                    className="mt-1 h-4 w-4 accent-emerald-700"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">
                      {duplicate.fullName} <span className="font-mono text-xs text-slate-600">({duplicate.idNumber})</span>
                    </span>
                    <span className="mt-1 block text-xs text-amber-900">{duplicate.reasons.join('. ')}</span>
                    <span className="mt-2 block text-sm font-semibold text-emerald-800">Keep this row</span>
                  </span>
                </label>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setKeptDuplicateIds(new Set(pendingImport.duplicates.map((duplicate) => duplicate.idNumber)))}
                  className="text-sm font-semibold text-emerald-800 underline"
                >
                  Keep all flagged
                </button>
                <button
                  type="button"
                  onClick={() => setKeptDuplicateIds(new Set())}
                  className="text-sm font-semibold text-slate-600 underline"
                >
                  Skip all flagged
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingImport(null);
                    setKeptDuplicateIds(new Set());
                  }}
                  disabled={busy}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-60"
                >
                  Cancel upload
                </button>
                <button
                  type="button"
                  onClick={confirmImport}
                  disabled={busy}
                  className="rounded-lg bg-[#115E34] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:opacity-60"
                >
                  {busy ? 'Importing…' : `Import ${pendingImport.members.length - pendingImport.duplicates.length + keptDuplicateIds.size} selected rows`}
                </button>
              </div>
            </div>
          </div>
        )}

        {notice && (
          <p
            role={notice.type === 'error' ? 'alert' : 'status'}
            className={`mt-4 rounded-lg p-3 text-sm ${
              notice.type === 'error'
                ? 'border border-rose-200 bg-rose-50 text-rose-800'
                : notice.type === 'warning'
                  ? 'border border-amber-200 bg-amber-50 text-amber-900'
                  : 'border border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            {notice.text}
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-slate-900">Registered {pluralLabel}</h3>
            <p className="mt-0.5 text-sm text-slate-500">
              {normalizedSearchTerm
                ? `${filteredMembers.length} of ${staffMembers.length} registered`
                : `${staffMembers.length} registered`}
            </p>
          </div>
          <label className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search by name, designation, or ID number"
              aria-label={`Search ${pluralLabel} by name, designation, or ID number`}
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[58rem] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Designation</th>
                <th className="px-4 py-3 font-semibold">ID No.</th>
                <th className="px-4 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMembers.map((member) => (
                <tr key={member.idNumber}>
                  {editingId === member.idNumber ? (
                    <td colSpan="4" className="px-4 py-3">
                      <form onSubmit={saveEdit} className="grid gap-3 md:grid-cols-[1.2fr_1.2fr_1fr_auto]">
                        <label className="text-xs font-medium text-slate-600">
                          Name
                          <input
                            autoFocus
                            value={editDraft.fullName}
                            onChange={(event) => {
                              setEditSafeConfirmed(false);
                              setEditDraft((current) => ({ ...current, fullName: event.target.value }));
                            }}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                            maxLength={160}
                            required
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Designation
                          <input
                            value={editDraft.designation}
                            onChange={(event) => setEditDraft((current) => ({ ...current, designation: event.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                            maxLength={160}
                            required
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          ID No.
                          <input
                            value={editDraft.idNumber}
                            onChange={(event) => setEditDraft((current) => ({ ...current, idNumber: event.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                            maxLength={64}
                            required
                          />
                        </label>
                        <div className="flex items-end gap-2">
                          <button
                            type="submit"
                            disabled={actionBusy}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#115E34] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                          >
                            <Save className="h-4 w-4" /> {editSafeConfirmed ? 'Confirm & Save' : 'Save'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setEditDraft(null);
                            }}
                            disabled={actionBusy}
                            className="rounded-lg border border-slate-300 p-2 text-slate-600 disabled:opacity-60"
                            aria-label="Cancel editing"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </form>
                    </td>
                  ) : (
                    <>
                      <td className="px-4 py-3 font-medium text-slate-900">{member.fullName}</td>
                      <td className="px-4 py-3 text-slate-600">{member.designation}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{member.idNumber}</td>
                      <td className="px-4 py-3">
                        {confirmDeleteId === member.idNumber ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-rose-700">Delete this {singularLabel} record?</span>
                            <button
                              type="button"
                              onClick={() => void deleteMember(member.idNumber)}
                              disabled={actionBusy}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              <Check className="h-3.5 w-3.5" /> Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={actionBusy}
                              className="rounded-lg border border-slate-300 p-1.5 text-slate-600 disabled:opacity-60"
                              aria-label="Cancel deleting"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex gap-2">
                            {enableCarPass && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCarPassMember(member);
                                  setCarPassError('');
                                  setConfirmCarPassDeactivation(false);
                                  setNotice(null);
                                }}
                                disabled={actionBusy}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                              >
                                {!member.carPassIssued
                                  ? <><Check className="h-3.5 w-3.5" /> Add Car Pass</>
                                  : member.carPassDeactivated
                                    ? <><XCircle className="h-3.5 w-3.5" /> Manage Car Pass</>
                                    : <><Printer className="h-3.5 w-3.5" /> Print Car Pass</>}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEditing(member)}
                              disabled={actionBusy}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setConfirmDeleteId(member.idNumber);
                                setNotice(null);
                              }}
                              disabled={actionBusy}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              ))}
              {filteredMembers.length === 0 && (
                <tr>
                  <td colSpan="4" className="px-4 py-8 text-center text-slate-500">
                    {staffMembers.length === 0
                      ? `No ${pluralLabel} yet. Upload the Excel roster to register ${pluralLabel}.`
                      : `No ${pluralLabel} match your search.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {carPassMember && carPassLookupUrl && (
        <div
          id="car-pass-modal-overlay"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !carPassBusy) setCarPassMember(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="car-pass-modal-title"
            id="printable-car-pass"
            className="max-h-[95vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
          >
            <div className="car-pass-modal-chrome mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 id="car-pass-modal-title" className="text-xl font-bold text-slate-900">
                  {!carPassMember.carPassIssued
                    ? 'Add Car Pass'
                    : carPassMember.carPassDeactivated
                      ? 'Car Pass Deactivated'
                      : 'Car Pass'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {!carPassMember.carPassIssued
                    ? `Issue a car pass to ${carPassMember.fullName} before printing its QR code.`
                    : carPassMember.carPassDeactivated
                      ? `This car pass for ${carPassMember.fullName} is deactivated. Its QR code will show this status when scanned.`
                      : `Print or deactivate the issued car pass for ${carPassMember.fullName}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCarPassMember(null)}
                disabled={carPassBusy}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Close car pass dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="car-pass-print-card flex min-h-[26rem] flex-col items-center justify-between rounded-xl border-4 border-[#115E34] bg-white px-6 py-7 text-center">
              <div className="car-pass-header flex w-full items-center justify-between gap-3">
                <img
                  src={jamboreeLogo}
                  alt="2026 Council-Wide Scouts Jamboree Logo"
                  className="car-pass-logo h-24 w-24 shrink-0 object-contain sm:h-28 sm:w-28"
                />
                <div className="min-w-0 flex-1 text-center">
                  <p className="car-pass-council text-sm font-bold uppercase tracking-[0.26em] text-[#115E34] sm:text-base">
                    BSP Agusan Council
                  </p>
                  <h3 className="car-pass-title mt-1.5 text-3xl font-black uppercase tracking-wide text-slate-900 sm:text-4xl">
                    Car Pass
                  </h3>
                </div>
                <img
                  src={bspLogo}
                  alt="Boy Scouts of the Philippines Logo"
                  className="car-pass-logo h-24 w-24 shrink-0 object-contain sm:h-28 sm:w-28"
                />
              </div>
              <div className="car-pass-member-info my-4 w-full">
                <p className="car-pass-member-name text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">
                  {carPassMember.fullName}
                </p>
                <p className="car-pass-member-designation mt-1.5 text-xl font-semibold text-slate-700 sm:text-2xl">
                  {carPassMember.designation}
                </p>
                <p className="car-pass-member-id mt-2 font-mono text-3xl font-black tracking-tight text-slate-800 sm:text-4xl">
                  {carPassMember.idNumber}
                </p>
              </div>
              {carPassMember.carPassIssued ? (
                <div className="flex flex-col items-center">
                  <QRCodeSVG
                    value={carPassLookupUrl.toString()}
                    size={512}
                    level="M"
                    marginSize={1}
                    title={`Staff lookup QR code for ${carPassMember.fullName}`}
                    className="car-pass-qr-svg h-72 w-72 sm:h-80 sm:w-80"
                  />
                  <p className="car-pass-scan-note mt-3 text-sm font-semibold uppercase tracking-wide text-slate-700">
                    {carPassMember.carPassDeactivated
                      ? 'Scan to see that this pass is deactivated'
                      : 'Scan to look up this staff member'}
                  </p>
                </div>
              ) : (
                <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                  No QR code is available until a car pass is issued.
                </p>
              )}
            </div>

            {carPassError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                {carPassError}
              </p>
            )}

            {confirmCarPassDeactivation && (
              <p role="alert" className="car-pass-modal-chrome mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Deactivate this pass? Its QR code will remain readable and show that the pass is deactivated.
              </p>
            )}

            <div className="car-pass-modal-chrome mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCarPassMember(null)}
                disabled={carPassBusy}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              {carPassMember.carPassIssued && carPassMember.carPassDeactivated ? (
                <button
                  type="button"
                  onClick={() => void changeCarPassDeactivation(false)}
                  disabled={carPassBusy}
                  className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:opacity-60"
                >
                  {carPassBusy ? 'Updating…' : 'Reactivate Car Pass'}
                </button>
              ) : carPassMember.carPassIssued && confirmCarPassDeactivation ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmCarPassDeactivation(false)}
                    disabled={carPassBusy}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Keep Active
                  </button>
                  <button
                    type="button"
                    onClick={() => void changeCarPassDeactivation(true)}
                    disabled={carPassBusy}
                    className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                  >
                    {carPassBusy ? 'Deactivating…' : 'Confirm Deactivation'}
                  </button>
                </>
              ) : carPassMember.carPassIssued ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmCarPassDeactivation(true)}
                    className="rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    Deactivate Car Pass
                  </button>
                  <button
                    type="button"
                    onClick={printCarPass}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E]"
                  >
                    <Printer className="h-4 w-4" /> Print QR Code
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={addCarPass}
                  disabled={carPassBusy}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:opacity-60"
                >
                  <Check className="h-4 w-4" /> {carPassBusy ? 'Adding…' : 'Add Car Pass'}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
