import React, { useRef, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';

const STAFF_HEADERS = ['name', 'designation', 'id no.'];

function normalizeHeader(value) {
  return String(value ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export default function StaffRegistration({ staffMembers, onImport }) {
  const fileInput = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setNotice(null);

    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const staffSheetName = workbook.SheetNames.find(
        (name) => name.trim().toLocaleLowerCase() === 'staff',
      );
      if (!staffSheetName) {
        throw new Error('The workbook must contain a worksheet named "Staff".');
      }

      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[staffSheetName], {
        header: 1,
        defval: '',
        raw: false,
        blankrows: false,
      });
      if (rows.length < 2) {
        throw new Error('The Staff worksheet has no staff rows to import.');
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
        throw new Error('The Staff worksheet has no staff rows to import.');
      }

      setBusy(true);
      const importedCount = await onImport(members);
      setNotice({
        type: 'success',
        text: `${importedCount} staff record${importedCount === 1 ? '' : 's'} imported or updated. Staff are stored separately from participants.`,
      });
    } catch (error) {
      console.error('Unable to import staff roster:', error);
      setNotice({ type: 'error', text: error.message || 'Unable to import the staff roster.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5">
      <header>
        <h2 className="text-lg font-bold text-slate-900">Staff Registration</h2>
        <p className="mt-1 text-sm text-slate-500">
          Import staff from the Excel workbook. Staff records are kept separate from participant registrations.
        </p>
      </header>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-emerald-800" />
            <div>
              <h3 className="font-semibold text-slate-900">Upload staff workbook</h3>
              <p className="mt-1 text-sm text-slate-500">
                Use a worksheet named <strong>Staff</strong> with the columns Name, Designation, and ID No.
                Existing IDs are updated when the workbook is uploaded again.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy}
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
        {notice && (
          <p
            role={notice.type === 'error' ? 'alert' : 'status'}
            className={`mt-4 rounded-lg p-3 text-sm ${
              notice.type === 'error'
                ? 'border border-rose-200 bg-rose-50 text-rose-800'
                : 'border border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            {notice.text}
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="font-semibold text-slate-900">Registered staff</h3>
          <p className="mt-0.5 text-sm text-slate-500">{staffMembers.length} staff records</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Designation</th>
                <th className="px-4 py-3 font-semibold">ID No.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffMembers.map((member) => (
                <tr key={member.idNumber}>
                  <td className="px-4 py-3 font-medium text-slate-900">{member.fullName}</td>
                  <td className="px-4 py-3 text-slate-600">{member.designation}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{member.idNumber}</td>
                </tr>
              ))}
              {staffMembers.length === 0 && (
                <tr>
                  <td colSpan="3" className="px-4 py-8 text-center text-slate-500">
                    No staff records yet. Upload the Excel roster to register staff.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
