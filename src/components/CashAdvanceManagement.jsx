import React, { useMemo, useState } from 'react';
import { formatPHP } from '../lib/utils';
import {
  createCashAdvance,
  finalizeCashAdvanceLiquidation,
  getCashAdvanceDocumentUrl,
  releaseCashAdvance,
  reviewCashAdvance,
  submitCashAdvanceLiquidation,
  updateCashAdvanceReimbursement,
  uploadCashAdvanceDocument,
} from '../lib/jamboreeRepository';

const today = () => new Date().toISOString().slice(0, 10);
const emptyExpense = () => ({
  date: today(),
  description: '',
  amount: '',
  receipt: '',
  receiptName: '',
  remarks: '',
});

function DocumentLink({ path, label }) {
  const [signedUrl, setSignedUrl] = useState('');
  const [error, setError] = useState('');

  const prepareLink = async () => {
    try {
      setError('');
      setSignedUrl(await getCashAdvanceDocumentUrl(path));
    } catch (linkError) {
      console.error('Unable to prepare cash advance document:', linkError);
      setError(linkError.message || 'Unable to open document.');
    }
  };

  if (!path) return <span className="text-xs text-slate-400">Not provided</span>;
  return (
    <span className="inline-flex items-center gap-2">
      {signedUrl ? (
        <a
          href={signedUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs font-semibold text-emerald-800 underline"
        >
          {label}
        </a>
      ) : (
        <button type="button" onClick={prepareLink} className="text-xs font-semibold text-emerald-800 underline">
          View / download {label}
        </button>
      )}
      {error && <span role="alert" className="text-xs text-rose-700">{error}</span>}
    </span>
  );
}

function DocumentUpload({ label, file, onChange }) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label} (optional)
      <input
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
        onChange={onChange}
        className="mt-1 block w-full text-xs font-normal text-slate-600 file:mr-2 file:rounded file:border-0 file:bg-emerald-50 file:px-3 file:py-1.5 file:font-semibold file:text-emerald-800"
      />
      {file && <span className="mt-1 block truncate font-normal text-emerald-800">{file.name}</span>}
      <span className="mt-1 block font-normal text-slate-400">PDF or image, up to 10 MB</span>
    </label>
  );
}

function formatHistorySentence(entry, fallbackActor) {
  const actor = entry.actorName || fallbackActor || 'A staff member';
  const details = entry.details || {};

  switch (entry.event) {
    case 'Request submitted':
      return `Request ${details.request_no || 'for this cash advance'} was submitted by ${actor} for ${details.recipient || 'the recipient'} in the amount of ${formatPHP(details.amount)} for the purpose of "${details.purpose || 'Not specified'}".`;
    case 'Request Approved':
      return `The cash advance request was approved by ${actor}.${details.self_approved ? ' This is a self-approved request.' : ''}`;
    case 'Request Rejected':
      return `The cash advance request was rejected by ${actor}${details.rejection_reason ? ` with the reason: "${details.rejection_reason}"` : ''}.`;
    case 'Funds released':
      return `${formatPHP(details.amount)} was released by ${actor}${details.crv ? ` under CRV ${details.crv}` : ''}.`;
    case 'Liquidation submitted':
      return `${actor} submitted the liquidation with ${formatPHP(details.expenses)} in expenses and ${formatPHP(details.cash_returned)} returned in cash.${Number(details.excess) > 0 ? ` There was an excess of ${formatPHP(details.excess)}.` : ''}${details.difference_flagged ? ' A balance difference was flagged.' : ''}`;
    case 'Liquidation finalized':
      return `The liquidation was finalized by ${actor} with verified expenses totaling ${formatPHP(details.verified_expenses)}.`;
    case 'Reimbursement Paid':
      return `A reimbursement of ${formatPHP(details.amount)} was paid by ${actor}${details.remarks ? ` with the note: "${details.remarks}"` : ''}.`;
    case 'Cash advance migrated':
      return `The cash advance was migrated with status "${details.status || 'unknown'}".`;
    default:
      if (entry.event.startsWith('Reimbursement ')) {
        return `The reimbursement was marked "${entry.event.replace('Reimbursement ', '')}" by ${actor}${details.amount ? ` for ${formatPHP(details.amount)}` : ''}${details.remarks ? ` with the note: "${details.remarks}"` : ''}.`;
      }
      return `${entry.event || 'A transaction update'} was recorded by ${actor}.`;
  }
}

export default function CashAdvanceManagement({
  advances,
  liquidations,
  transactions,
  reimbursements,
  history,
  totalFundsAvailable,
  totalUnliquidated,
  profile,
  activeRole,
  isLocked,
  onRefresh,
  notify,
}) {
  const [requestForm, setRequestForm] = useState({
    recipient: profile.full_name,
    amount: '',
    category: 'Camp Logistics',
    purpose: '',
    remarks: '',
  });
  const [requestDocument, setRequestDocument] = useState(null);
  const [requestBusy, setRequestBusy] = useState(false);
  const [expandedAdvanceId, setExpandedAdvanceId] = useState(null);
  const [releaseAdvanceId, setReleaseAdvanceId] = useState(null);
  const [releaseReceipt, setReleaseReceipt] = useState(null);
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [liquidationAdvanceId, setLiquidationAdvanceId] = useState(null);
  const [expenseItems, setExpenseItems] = useState([emptyExpense()]);
  const [returnChoice, setReturnChoice] = useState(null);
  const [returnAmount, setReturnAmount] = useState('');
  const [returnProof, setReturnProof] = useState(null);
  const [returnReceivedBy, setReturnReceivedBy] = useState('');
  const [differenceExplanation, setDifferenceExplanation] = useState('');
  const [excessMethod, setExcessMethod] = useState('');
  const [reimbursementRequested, setReimbursementRequested] = useState(false);
  const [liquidationBusy, setLiquidationBusy] = useState(false);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [rejectingAdvance, setRejectingAdvance] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const canManageCashAdvances = ['Finance Admin', 'System Administrator'].includes(activeRole);
  const canSelfApprove = activeRole === 'System Administrator';

  const amountTotals = useMemo(() => expenseItems.reduce((totals, item) => {
    const amount = Number(item.amount);
    if (Number.isFinite(amount) && amount > 0) totals.expenses += amount;
    return totals;
  }, { expenses: 0 }), [expenseItems]);

  const selectedAdvance = advances.find((item) => item.dbId === liquidationAdvanceId);
  const activeExpectedReturn = selectedAdvance
    ? Math.max(selectedAdvance.amount - amountTotals.expenses, 0)
    : 0;
  const activeExcess = selectedAdvance
    ? Math.max(amountTotals.expenses - selectedAdvance.amount, 0)
    : 0;

  const handleRequestSubmit = async (event) => {
    event.preventDefault();
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    const amount = Number(requestForm.amount);
    if (!requestForm.recipient.trim() || !requestForm.purpose.trim() || !Number.isFinite(amount) || amount <= 0) {
      return notify('Enter a recipient, purpose, and valid positive amount.', 'error');
    }

    setRequestBusy(true);
    try {
      const supportingDocument = requestDocument
        ? await uploadCashAdvanceDocument(requestDocument, 'requests')
        : '';
      await createCashAdvance({
        recipient: requestForm.recipient.trim(),
        purpose: requestForm.purpose.trim(),
        amount,
        dateNeeded: today(),
        category: requestForm.category,
        supportingDocument,
        remarks: requestForm.remarks.trim(),
      });
      await onRefresh();
      setRequestForm({ recipient: profile.full_name, amount: '', category: 'Camp Logistics', purpose: '', remarks: '' });
      setRequestDocument(null);
      notify('Cash advance request submitted for Finance Admin review.');
    } catch (error) {
      console.error('Unable to submit cash advance request:', error);
      notify(`Cash advance request was not saved: ${error.message}`, 'error');
    } finally {
      setRequestBusy(false);
    }
  };

  const handleReview = async (advance, decision, reason = '') => {
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    if (decision === 'Rejected' && !reason.trim()) {
      return notify('Enter a reason before rejecting this cash advance.', 'error');
    }
    setBusyAction(`${advance.dbId}:${decision}`);
    try {
      await reviewCashAdvance(advance.dbId, decision, decision === 'Rejected' ? reason.trim() : null);
      await onRefresh();
      if (decision === 'Rejected') {
        setRejectingAdvance(null);
        setRejectionReason('');
      }
      notify(`Cash advance ${advance.id} ${decision.toLowerCase()}.`);
    } catch (error) {
      console.error('Unable to review cash advance:', error);
      notify(`Request review failed: ${error.message}`, 'error');
    } finally {
      setBusyAction('');
    }
  };

  const startReject = (advance) => {
    setRejectingAdvance(advance);
    setRejectionReason('');
  };

  const handleRejectSubmit = (event) => {
    event.preventDefault();
    if (rejectingAdvance) handleReview(rejectingAdvance, 'Rejected', rejectionReason);
  };

  const handleRelease = async (event, advance) => {
    event.preventDefault();
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    setReleaseBusy(true);
    try {
      const receiptPath = releaseReceipt
        ? await uploadCashAdvanceDocument(releaseReceipt, `${advance.dbId}/release`)
        : '';
      await releaseCashAdvance(advance.dbId, receiptPath);
      await onRefresh();
      setReleaseAdvanceId(null);
      setReleaseReceipt(null);
      notify(`${advance.id} released and deducted from Total Cash/Funds Available.`);
    } catch (error) {
      console.error('Unable to release cash advance:', error);
      notify(`Funds were not released: ${error.message}`, 'error');
    } finally {
      setReleaseBusy(false);
    }
  };

  const startLiquidation = (advance) => {
    setLiquidationAdvanceId(advance.dbId);
    setExpandedAdvanceId(advance.dbId);
    setExpenseItems([emptyExpense()]);
    setReturnChoice(null);
    setReturnAmount('');
    setReturnProof(null);
    setReturnReceivedBy('');
    setDifferenceExplanation('');
    setExcessMethod('');
    setReimbursementRequested(false);
  };

  const updateExpense = (index, key, value) => {
    setExpenseItems((items) => items.map((item, itemIndex) =>
      itemIndex === index ? { ...item, [key]: value } : item
    ));
  };

  const uploadExpenseReceipt = async (index, file) => {
    if (!file) return;
    try {
      const path = await uploadCashAdvanceDocument(file, `${liquidationAdvanceId}/expenses`);
      setExpenseItems((items) => items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, receipt: path, receiptName: file.name } : item
      ));
    } catch (error) {
      console.error('Unable to upload expense receipt:', error);
      notify(`Receipt was not uploaded: ${error.message}`, 'error');
    }
  };

  const handleSubmitLiquidation = async (event) => {
    event.preventDefault();
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    if (!selectedAdvance) return;
    if (expenseItems.some((item) =>
      !item.date || !item.description.trim() || !Number.isFinite(Number(item.amount)) ||
      Number(item.amount) <= 0
    )) {
      return notify('Each expense needs a date, description, and positive amount.', 'error');
    }
    if (activeExpectedReturn > 0 && returnChoice === null) {
      return notify('Answer whether any cash balance or change was returned.', 'error');
    }
    if (activeExpectedReturn > 0 && returnChoice === 'yes') {
      if (Number(returnAmount) !== activeExpectedReturn || !returnReceivedBy.trim()) {
        return notify(`Enter the exact unused balance (${formatPHP(activeExpectedReturn)}) and recipient name.`, 'error');
      }
    }
    if (activeExpectedReturn > 0 && returnChoice === 'no' && !differenceExplanation.trim()) {
      return notify('Explain why the unused cash balance was not returned.', 'error');
    }
    if (activeExcess > 0 && !excessMethod) {
      return notify('Select how the excess expense was covered.', 'error');
    }

    setLiquidationBusy(true);
    try {
      const returnProofPath = returnChoice === 'yes'
        ? await uploadCashAdvanceDocument(returnProof, `${liquidationAdvanceId}/returns`)
        : '';
      await submitCashAdvanceLiquidation({
        advanceId: liquidationAdvanceId,
        items: expenseItems,
        cashReturned: returnChoice === 'yes' ? Number(returnAmount) : 0,
        returnProof: returnProofPath,
        returnReceivedBy: returnReceivedBy.trim(),
        differenceExplanation: returnChoice === 'no' ? differenceExplanation.trim() : '',
        excessSettlementMethod: activeExcess > 0 ? excessMethod : '',
        reimbursementRequested: activeExcess > 0 && excessMethod === 'Personally Shouldered' && reimbursementRequested,
      });
      await onRefresh();
      setLiquidationAdvanceId(null);
      setReturnChoice(null);
      notify('Liquidation submitted. It remains open until Finance Admin verification.');
    } catch (error) {
      console.error('Unable to submit cash advance liquidation:', error);
      notify(`Liquidation was not saved: ${error.message}`, 'error');
    } finally {
      setLiquidationBusy(false);
    }
  };

  const finalizeLiquidation = async (liquidation) => {
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    setBusyAction(liquidation.id);
    try {
      await finalizeCashAdvanceLiquidation(liquidation.id, reviewRemarks);
      await onRefresh();
      setReviewRemarks('');
      notify('Liquidation verified and finalized.');
    } catch (error) {
      console.error('Unable to finalize cash advance liquidation:', error);
      notify(`Liquidation was not finalized: ${error.message}`, 'error');
    } finally {
      setBusyAction('');
    }
  };

  const updateReimbursement = async (reimbursement, status) => {
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    setBusyAction(reimbursement.id);
    try {
      await updateCashAdvanceReimbursement(reimbursement.id, status, reviewRemarks);
      await onRefresh();
      setReviewRemarks('');
      notify(`Reimbursement marked ${status.toLowerCase()}.`);
    } catch (error) {
      console.error('Unable to update reimbursement:', error);
      notify(`Reimbursement update failed: ${error.message}`, 'error');
    } finally {
      setBusyAction('');
    }
  };

  const printCashAdvanceModal = () => {
    const bodyClass = 'printing-cash-advance-modal';
    const cleanup = () => document.body.classList.remove(bodyClass);
    document.body.classList.add(bodyClass);
    window.addEventListener('afterprint', cleanup, { once: true });

    try {
      window.print();
    } catch (error) {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
      console.error('Unable to print cash advances:', error);
      notify(`Unable to print cash advances: ${error.message}`, 'error');
    }
  };

  const printAllCashAdvances = () => {
    const report = document.getElementById('printable-cash-advances');
    if (!report) return notify('Cash advance print report is unavailable.', 'error');

    const printWindow = window.open('', '_blank');
    if (!printWindow) return notify('Allow pop-ups to print all cash advances.', 'error');

    try {
      printWindow.opener = null;
      printWindow.document.open();
      printWindow.document.write(`<!doctype html>
        <html>
          <head>
            <meta charset="utf-8">
            <title>Cash Advance Records</title>
            <style>
              @page { size: portrait; margin: 0.35in; }
              * { box-sizing: border-box; }
              body { margin: 0; color: #0f172a; font: 9pt/1.3 Arial, sans-serif; }
              .print-header { margin-bottom: 14px; border-bottom: 2px solid #0f172a; padding-bottom: 8px; }
              .print-header h1 { margin: 0; font-size: 18pt; }
              .print-header p { margin: 4px 0 0; color: #475569; }
              .print-advance + .print-advance { break-before: page; page-break-before: always; }
              .print-advance { break-inside: avoid; page-break-inside: avoid; }
              h2 { margin: 10px 0 6px; font-size: 13pt; }
              h3 { margin: 10px 0 5px; font-size: 10pt; }
              table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8pt; }
              thead { display: table-header-group; }
              tr, th, td { break-inside: avoid; page-break-inside: avoid; }
              th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
              .print-advance > table th { width: 24%; }
              .print-advance > table td { width: 76%; }
              th { background: #f1f5f9; }
              .print-history p, .print-liquidation p { margin: 3px 0; break-inside: avoid; page-break-inside: avoid; orphans: 2; widows: 2; }
              .print-history span { color: #64748b; }
            </style>
          </head>
          <body>${report.innerHTML}</body>
        </html>`);
      printWindow.document.close();
      printWindow.addEventListener('afterprint', () => printWindow.close(), { once: true });
      window.setTimeout(() => {
        if (!printWindow.closed) {
          printWindow.focus();
          printWindow.print();
        }
      }, 250);
    } catch (error) {
      printWindow.close();
      console.error('Unable to print all cash advances:', error);
      notify(`Unable to print all cash advances: ${error.message || 'Unexpected print error.'}`, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-bold text-slate-800">Cash Advance & Liquidation Management</h2>
            <p className="mt-1 text-xs text-slate-500">
              Available funds come from the Total Jamboree and Kid and Kab Fund. Releases reduce funds immediately, returned cash is added back, and verified liquidation expenses are included in releases rather than deducted twice.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="rounded-lg bg-emerald-50 px-4 py-3 text-right">
              <div className="text-xs font-semibold uppercase text-emerald-800">Total Funds Available</div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-900">{formatPHP(totalFundsAvailable)}</div>
            </div>
            <div className="rounded-lg bg-amber-50 px-4 py-3 text-right">
              <div className="text-xs font-semibold uppercase text-amber-800">Total Unliquidated</div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-900">{formatPHP(totalUnliquidated)}</div>
              <div className="mt-1 text-xs text-amber-700">Released advances awaiting finalization</div>
            </div>
          </div>
        </div>

        <form hidden={activeRole === 'Viewer'} onSubmit={handleRequestSubmit} className="mt-5 space-y-4 border-t border-slate-100 pt-4">
          <h3 className="text-sm font-bold text-slate-800">Submit Cash Advance Request</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-semibold text-slate-600">
              Requester
              <input value={profile.full_name} readOnly className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Recipient / Payee
              <input
                value={requestForm.recipient}
                onChange={(event) => setRequestForm({ ...requestForm, recipient: event.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                required
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Amount (PHP)
              <input
                type="number" min="0.01" step="0.01" value={requestForm.amount}
                onChange={(event) => setRequestForm({ ...requestForm, amount: event.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                required
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Expense Category
              <select
                value={requestForm.category}
                onChange={(event) => setRequestForm({ ...requestForm, category: event.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              >
                {['Camp Logistics', 'Health & First Aid', 'Program & Awards', 'Food & Supplies', 'Transportation', 'Other Purchase'].map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Funding Source
              <input value="Total Cash/Funds Available" readOnly className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Date of Request
              <input value={new Date().toLocaleDateString()} readOnly className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-slate-600 md:col-span-2">
              Purpose / Description
              <textarea
                value={requestForm.purpose}
                onChange={(event) => setRequestForm({ ...requestForm, purpose: event.target.value })}
                className="mt-1 min-h-20 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                required
              />
            </label>
            <label className="text-xs font-semibold text-slate-600 md:col-span-2">
              Remarks
              <textarea
                value={requestForm.remarks}
                onChange={(event) => setRequestForm({ ...requestForm, remarks: event.target.value })}
                className="mt-1 min-h-20 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <DocumentUpload label="Supporting document / acknowledgment" file={requestDocument} onChange={(event) => setRequestDocument(event.target.files?.[0] || null)} />
          </div>
          <div className="flex justify-end">
            <button disabled={requestBusy || isLocked} className="rounded-lg bg-[#115E34] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {requestBusy ? 'Submitting…' : 'Submit for Finance Admin Review'}
            </button>
          </div>
        </form>
      </section>

      <div id="printable-cash-advances" className="hidden">
        <div className="print-header">
          <h1>Cash Advance Records</h1>
          <p>Printed {new Date().toLocaleString()}</p>
        </div>
        {advances.map((advance) => {
          const liquidation = liquidations.find((item) => item.advanceId === advance.id);
          const advanceHistory = history.filter((entry) => entry.advanceId === advance.dbId);
          const advanceTransactions = transactions.filter((entry) => entry.advanceId === advance.dbId);
          return (
            <section key={advance.dbId} className="print-advance">
              <h2>Cash Advance · {advance.id}</h2>
              <table>
                <tbody>
                  <tr><th>Recipient</th><td>{advance.requester}</td></tr>
                  <tr><th>Amount</th><td>{formatPHP(advance.amount)}</td></tr>
                  <tr><th>Date Requested</th><td>{advance.requestDate}</td></tr>
                  <tr><th>Status</th><td>{advance.status}</td></tr>
                  <tr><th>Purpose</th><td>{advance.purpose}</td></tr>
                  <tr><th>Remarks</th><td>{advance.remarks || '—'}</td></tr>
                  <tr><th>Approved / Reviewed By</th><td>{advance.reviewedByName || 'Not reviewed'}</td></tr>
                  <tr><th>Date Released</th><td>{advance.releasedAt ? new Date(advance.releasedAt).toLocaleString() : 'Not released'}</td></tr>
                  <tr><th>Released By</th><td>{advance.releasedByName || '—'}</td></tr>
                  <tr><th>CRV</th><td>{advance.crvNo || '—'}</td></tr>
                </tbody>
              </table>

              {(advanceHistory.length > 0 || advanceTransactions.length > 0) && (
                <div className="print-history">
                  <h3>Transaction History</h3>
                  {advanceHistory.map((entry) => (
                    <p key={entry.id}>
                      {formatHistorySentence(entry, entry.actorId === profile.id ? profile.full_name : '')}
                      {' '}<span>({new Date(entry.createdAt).toLocaleString()} · {entry.actorName || 'System'})</span>
                    </p>
                  ))}
                  {advanceTransactions.map((entry) => (
                    <p key={entry.id}>
                      {entry.type}: {formatPHP(entry.amount)} — {entry.notes || 'No notes'}
                      {' '}<span>({new Date(entry.createdAt).toLocaleString()} · {entry.actorName || 'Staff'})</span>
                    </p>
                  ))}
                </div>
              )}

              {liquidation && (
                <div className="print-liquidation">
                  <h3>Liquidation · {liquidation.status}</h3>
                  <p>Submitted: {liquidation.submittedAt ? new Date(liquidation.submittedAt).toLocaleString() : liquidation.dateSubmitted}</p>
                  <p>Verified actual expenses: {formatPHP(liquidation.items.reduce((sum, item) => sum + item.amount, 0))}</p>
                  <p>Unused balance returned: {formatPHP(liquidation.cashReturned)} · Excess expenses: {formatPHP(liquidation.excessAmount)}</p>
                  {liquidation.items.length > 0 && (
                    <table>
                      <thead><tr><th>Date</th><th>Expense</th><th>Amount</th><th>Remarks</th></tr></thead>
                      <tbody>
                        {liquidation.items.map((item) => (
                          <tr key={item.id}><td>{item.date}</td><td>{item.description}</td><td>{formatPHP(item.amount)}</td><td>{item.remarks || '—'}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </section>
          );
        })}
        {advances.length === 0 && <p>No cash advance records found.</p>}
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4">
          <div>
            <h3 className="font-bold text-slate-800">Cash Advance Records</h3>
            <p className="mt-1 text-xs text-slate-500">Each record retains approval, release, receipt, liquidation, and transaction history.</p>
          </div>
          <button
            type="button"
            onClick={printAllCashAdvances}
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Print All
          </button>
        </div>
        <div className="space-y-3 p-3 xl:hidden">
          {advances.map((advance) => {
            const liquidation = liquidations.find((item) => item.advanceId === advance.id);
            const requestHistoryEntry = history.find((entry) => entry.advanceId === advance.dbId && entry.event === 'Request submitted');
            return (
              <article key={advance.dbId} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="break-all font-mono text-sm font-bold text-slate-900">{advance.id}</h4>
                    <p className="mt-1 text-xs text-slate-500">Requested {advance.requestDate}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">{advance.status}</span>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs font-medium text-slate-500">Recipient / Payee</dt>
                    <dd className="mt-0.5 break-words font-semibold text-slate-900">{advance.requester}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Amount</dt>
                    <dd className="mt-0.5 font-mono font-bold text-slate-900">{formatPHP(advance.amount)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Funding source</dt>
                    <dd className="mt-0.5 break-words text-slate-800">Total Cash/Funds</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Category</dt>
                    <dd className="mt-0.5 break-words text-slate-800">{advance.category || 'Not specified'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Requested by</dt>
                    <dd className="mt-0.5 break-words text-slate-800">{requestHistoryEntry?.actorName || 'Staff member'}</dd>
                  </div>
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs font-medium text-slate-500">Purpose</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap break-words text-slate-800">{advance.purpose || 'Not provided'}</dd>
                  </div>
                  {advance.remarks && (
                    <div className="col-span-2 min-w-0">
                      <dt className="text-xs font-medium text-slate-500">Remarks</dt>
                      <dd className="mt-0.5 whitespace-pre-wrap break-words text-slate-800">{advance.remarks}</dd>
                    </div>
                  )}
                  {advance.reviewedByName && (
                    <div className="col-span-2 min-w-0">
                      <dt className="text-xs font-medium text-slate-500">Reviewed by</dt>
                      <dd className="mt-0.5 break-words text-slate-800">{advance.reviewedByName}</dd>
                    </div>
                  )}
                </dl>

                {liquidation?.differenceFlagged && (
                  <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Balance difference flagged</p>
                )}
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setExpandedAdvanceId(advance.dbId)}
                    className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${
                      canManageCashAdvances && !isLocked && advance.status === 'Pending'
                        ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                        : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    {canManageCashAdvances && !isLocked && advance.status === 'Pending' ? 'Review Request & Decide' : 'View Full Details'}
                  </button>
                  {canManageCashAdvances && !isLocked && advance.status === 'Approved' && (
                    <button
                      type="button"
                      onClick={() => { setReleaseAdvanceId(advance.dbId); setReleaseReceipt(null); }}
                      className="min-h-11 rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white"
                    >
                      Record Release
                    </button>
                  )}
                  {activeRole !== 'Viewer' && !isLocked && ['Open', 'Ongoing'].includes(advance.status) &&
                    (advance.requesterId === profile.id || canManageCashAdvances) && (
                    <button
                      type="button"
                      onClick={() => startLiquidation(advance)}
                      className="min-h-11 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      Submit Liquidation
                    </button>
                  )}
                </div>
                {releaseAdvanceId === advance.dbId && (
                  <form onSubmit={(event) => handleRelease(event, advance)} className="mt-3 space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm text-amber-900">Confirm funds were handed to {advance.requester}.</p>
                    <DocumentUpload label="Release receipt / acknowledgment" file={releaseReceipt} onChange={(event) => setReleaseReceipt(event.target.files?.[0] || null)} />
                    <div className="flex flex-wrap gap-2">
                      <button disabled={releaseBusy} className="min-h-10 rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{releaseBusy ? 'Recording…' : 'Confirm Release'}</button>
                      <button type="button" onClick={() => setReleaseAdvanceId(null)} className="min-h-10 rounded-lg border border-slate-300 px-3 py-2 text-sm">Cancel</button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
          {advances.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No cash advance requests yet.</p>}
        </div>
        <div className="relative overflow-x-auto max-xl:absolute max-xl:left-0 max-xl:top-0 max-xl:h-0 max-xl:w-0 max-xl:overflow-hidden xl:static xl:block">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Reference / Date</th>
                <th className="px-4 py-3">Recipient / Purpose</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {advances.map((advance) => {
                const liquidation = liquidations.find((item) => item.advanceId === advance.id);
                const isExpanded = expandedAdvanceId === advance.dbId;
                const requestHistoryEntry = history.find((entry) => entry.advanceId === advance.dbId && entry.event === 'Request submitted');
                return (
                  <React.Fragment key={advance.dbId}>
                    <tr>
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold">{advance.id}</div>
                        <div className="text-xs text-slate-500">{advance.requestDate}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{advance.requester}</div>
                        <div className="max-w-sm truncate text-xs text-slate-500">{advance.purpose}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatPHP(advance.amount)}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">{advance.status}</span>
                        {liquidation?.differenceFlagged && <div className="mt-1 text-xs font-semibold text-amber-700">Difference flagged</div>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedAdvanceId(isExpanded ? null : advance.dbId)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                          >
                            {isExpanded ? 'Close Details' : 'Open Details'}
                          </button>
                          {canManageCashAdvances && !isLocked && advance.status === 'Pending' &&
                            (advance.requesterId !== profile.id || canSelfApprove) && (
                            <>
                              <button type="button" disabled={Boolean(busyAction)} onClick={() => handleReview(advance, 'Approved')} className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">Approve</button>
                              <button type="button" disabled={Boolean(busyAction)} onClick={() => startReject(advance)} className="rounded bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">Reject</button>
                            </>
                          )}
                          {canManageCashAdvances && !isLocked && advance.status === 'Approved' && (
                            <button
                              type="button"
                              onClick={() => { setReleaseAdvanceId(advance.dbId); setReleaseReceipt(null); }}
                              className="rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Record Release
                            </button>
                          )}
                          {activeRole !== 'Viewer' && !isLocked && ['Open', 'Ongoing'].includes(advance.status) &&
                            (advance.requesterId === profile.id || canManageCashAdvances) && (
                            <button type="button" onClick={() => startLiquidation(advance)} className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white">
                              Submit Liquidation
                            </button>
                          )}
                        </div>
                        {releaseAdvanceId === advance.dbId && (
                          <form onSubmit={(event) => handleRelease(event, advance)} className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                            <p className="text-xs text-amber-900">Confirm funds were actually handed to {advance.requester}.</p>
                            <DocumentUpload label="Release receipt / acknowledgment" file={releaseReceipt} onChange={(event) => setReleaseReceipt(event.target.files?.[0] || null)} />
                            <div className="flex gap-2">
                              <button disabled={releaseBusy} className="rounded bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{releaseBusy ? 'Recording…' : 'Confirm Release'}</button>
                              <button type="button" onClick={() => setReleaseAdvanceId(null)} className="rounded border border-slate-300 px-3 py-1.5 text-xs">Cancel</button>
                            </div>
                          </form>
                        )}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan="5" className="p-0">
                          <div id="cash-advance-modal-overlay" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-0 sm:p-2 xl:p-4">
                            <section id="printable-cash-advance-modal" role="dialog" aria-modal="true" aria-label={`Cash advance details ${advance.id}`} className="h-[100dvh] max-h-[100dvh] w-full max-w-none overflow-y-auto rounded-none bg-slate-50 p-3 shadow-xl sm:p-4 xl:h-auto xl:max-h-full xl:max-w-6xl xl:rounded-xl">
                              <div className="sticky top-0 z-10 -mx-3 -mt-3 mb-4 flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-3 py-3 sm:-mx-4 sm:-mt-4 sm:px-4 xl:static xl:mx-0 xl:mt-0 xl:flex-row xl:items-center xl:justify-between xl:gap-3 xl:border-b-0 xl:px-0 xl:py-0">
                                <h3 className="break-words text-base font-bold text-slate-900 sm:text-lg">Cash Advance Details · {advance.id}</h3>
                                <div className="flex flex-wrap gap-2">
                                  {canManageCashAdvances && !isLocked && advance.status === 'Pending' &&
                                    (advance.requesterId !== profile.id || canSelfApprove) && (
                                    <>
                                      <button type="button" disabled={Boolean(busyAction)} onClick={() => handleReview(advance, 'Approved')} className="min-h-10 flex-1 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none">
                                        {busyAction === `${advance.dbId}:Approved` ? 'Approving…' : 'Approve Request'}
                                      </button>
                                      <button type="button" disabled={Boolean(busyAction)} onClick={() => startReject(advance)} className="min-h-10 flex-1 rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50 sm:flex-none">
                                        Reject
                                      </button>
                                    </>
                                  )}
                                  <button type="button" onClick={printCashAdvanceModal} className="print:hidden rounded bg-[#115E34] px-3 py-1.5 text-sm font-semibold text-white">Print</button>
                                  <button type="button" onClick={() => setExpandedAdvanceId(null)} className="print:hidden min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold">Close</button>
                                </div>
                              </div>
                          <div className="grid min-w-0 gap-3 xl:grid-cols-2 xl:gap-4">
                            <div className="min-w-0 space-y-3 rounded-lg border border-slate-200 bg-white p-3 sm:p-4">
                              <h4 className="font-bold text-slate-800">Cash Advance Details</h4>
                              <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-x-2 gap-y-2 text-xs sm:grid-cols-2">
                                <span className="text-slate-500">Requested by</span><strong className="break-words">{requestHistoryEntry?.actorName || 'Staff member'}</strong>
                                <span className="text-slate-500">Recipient</span><strong>{advance.requester}</strong>
                                <span className="text-slate-500">Expense category</span><strong>{advance.category || 'Not specified'}</strong>
                                <span className="text-slate-500">Original amount released</span><strong>{formatPHP(advance.amount)}</strong>
                                <span className="text-slate-500">Funding source</span><strong>Total Cash/Funds Available</strong>
                                <span className="text-slate-500">Date requested</span><strong>{advance.requestDate}</strong>
                                <span className="text-slate-500">Date released</span><strong>{advance.releasedAt ? new Date(advance.releasedAt).toLocaleString() : 'Not released'}</strong>
                                <span className="text-slate-500">Released by</span><strong>{advance.releasedByName || (advance.releasedAt ? 'Finance Admin' : '—')}</strong>
                                <span className="text-slate-500">Approval recorded</span><strong>{advance.reviewedAt ? `${advance.reviewedByName || 'Finance Admin'} · ${new Date(advance.reviewedAt).toLocaleString()}` : 'Not reviewed'}</strong>
                                <span className="text-slate-500">Current status</span><strong>{advance.status}</strong>
                              </div>
                              <p className="text-xs"><strong>Purpose:</strong> {advance.purpose}</p>
                              {advance.remarks && <p className="text-xs"><strong>Remarks:</strong> {advance.remarks}</p>}
                              <div className="space-y-1">
                                <div><DocumentLink path={advance.supportingDocument} label="request document" /></div>
                                <div><DocumentLink path={advance.releaseReceipt} label="release receipt" /></div>
                                <div>{advance.crvNo && <span className="text-xs"><strong>CRV:</strong> {advance.crvNo}</span>}</div>
                              </div>
                            </div>

                            <div className="min-w-0 space-y-3 rounded-lg border border-slate-200 bg-white p-3 sm:p-4">
                              <h4 className="font-bold text-slate-800">Transaction History</h4>
                              <ol className="space-y-2">
                                {history.filter((entry) => entry.advanceId === advance.dbId).map((entry) => (
                                  <li key={entry.id} className="border-l-2 border-emerald-600 pl-3 text-xs">
                                    <div className="font-semibold leading-relaxed">
                                      {formatHistorySentence(
                                        entry,
                                        entry.actorId === profile.id ? profile.full_name : ''
                                      )}
                                    </div>
                                    <div className="text-slate-500">{new Date(entry.createdAt).toLocaleString()} · {entry.actorName || (entry.actorId === profile.id ? profile.full_name : entry.actorId || 'System')}</div>
                                  </li>
                                ))}
                                {transactions.filter((entry) => entry.advanceId === advance.dbId).map((entry) => (
                                  <li key={entry.id} className="border-l-2 border-blue-500 pl-3 text-xs">
                                    <div className="font-semibold">{entry.type} · {formatPHP(entry.amount)}</div>
                                    <div className="text-slate-500">{new Date(entry.createdAt).toLocaleString()} · {entry.actorName || 'Staff'} · {entry.notes}</div>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          </div>

                          {liquidation && (
                            <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <h4 className="font-bold text-slate-800">Liquidation · {liquidation.status}</h4>
                                  <p className="mt-1 text-xs text-slate-500">Submitted {liquidation.submittedAt ? new Date(liquidation.submittedAt).toLocaleString() : liquidation.dateSubmitted}</p>
                                  {liquidation.reviewedAt && <p className="mt-1 text-xs text-slate-500">Verified by {liquidation.reviewedByName || 'Finance Admin'} · {new Date(liquidation.reviewedAt).toLocaleString()}</p>}
                                </div>
                                <div className="text-right text-xs">
                                  <div>{liquidation.status === 'Liquidated' ? 'Verified actual expenses' : 'Submitted expenses'}: <strong>{formatPHP(liquidation.items.reduce((sum, item) => sum + item.amount, 0))}</strong></div>
                                  <div>Unused balance returned: <strong>{formatPHP(liquidation.cashReturned)}</strong></div>
                                  <div>Excess expenses: <strong>{formatPHP(liquidation.excessAmount)}</strong></div>
                                  {liquidation.excessSettlementMethod && <div>Excess covered by: <strong>{liquidation.excessSettlementMethod}</strong></div>}
                                  {liquidation.reimbursementStatus && <div>Reimbursement: <strong>{liquidation.reimbursementStatus}</strong></div>}
                                </div>
                              </div>
                              {liquidation.differenceFlagged && (
                                <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">
                                  Balance difference flagged for Finance Admin review: {liquidation.differenceExplanation}
                                </p>
                              )}
                              {liquidation.returnReceivedBy && (
                                <p className="text-xs">Cash return verified by <strong>{liquidation.returnReceivedBy}</strong> · <DocumentLink path={liquidation.returnProof} label="return proof" /></p>
                              )}
                              <div className="space-y-2 md:hidden">
                                {liquidation.items.map((item) => (
                                  <article key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-900">{item.description}</div>
                                        <div className="mt-1 text-slate-500">{item.date}</div>
                                      </div>
                                      <div className="shrink-0 font-mono font-bold text-slate-900">{formatPHP(item.amount)}</div>
                                    </div>
                                    <div className="mt-2 grid grid-cols-2 gap-3 border-t border-slate-200 pt-2">
                                      <div>
                                        <div className="text-slate-500">Receipt</div>
                                        <DocumentLink path={item.receipt} label="View receipt" />
                                      </div>
                                      <div className="min-w-0">
                                        <div className="text-slate-500">Remarks</div>
                                        <div className="break-words text-slate-800">{item.remarks || '—'}</div>
                                      </div>
                                    </div>
                                  </article>
                                ))}
                                {liquidation.items.length === 0 && <p className="text-xs text-slate-500">No expense items recorded.</p>}
                              </div>
                              <div className="hidden overflow-x-auto md:block">
                                <table className="w-full min-w-[650px] text-left text-xs">
                                  <thead className="bg-slate-50 text-slate-500">
                                    <tr><th className="p-2">Date</th><th className="p-2">Expense</th><th className="p-2 text-right">Amount</th><th className="p-2">Receipt</th><th className="p-2">Remarks</th></tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {liquidation.items.map((item) => (
                                      <tr key={item.id}>
                                        <td className="p-2">{item.date}</td>
                                        <td className="p-2">{item.description}</td>
                                        <td className="p-2 text-right font-mono">{formatPHP(item.amount)}</td>
                                        <td className="p-2"><DocumentLink path={item.receipt} label="receipt" /></td>
                                        <td className="p-2">{item.remarks || '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              {canManageCashAdvances && !isLocked && liquidation.status === 'Submitted' && (
                                <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                                  <label className="min-w-64 flex-1 text-xs font-semibold text-slate-600">
                                    Finance review remarks
                                    <input value={reviewRemarks} onChange={(event) => setReviewRemarks(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-normal" />
                                  </label>
                                  <button type="button" disabled={Boolean(busyAction)} onClick={() => finalizeLiquidation(liquidation)} className="rounded bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                                    Verify & Finalize
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {reimbursements.filter((item) => item.advanceId === advance.dbId).map((reimbursement) => (
                            <div key={reimbursement.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs">
                              <div><strong>Excess reimbursement:</strong> {formatPHP(reimbursement.amount)} · Status: <strong>{reimbursement.status}</strong>{reimbursement.reviewedByName && ` · ${reimbursement.reviewedByName}`}</div>
                              {canManageCashAdvances && !isLocked && reimbursement.status !== 'Paid' && reimbursement.status !== 'Rejected' && (
                                <div className="flex gap-2">
                                  {reimbursement.status === 'Pending' && <button type="button" disabled={Boolean(busyAction)} onClick={() => updateReimbursement(reimbursement, 'Approved')} className="rounded bg-emerald-700 px-2.5 py-1.5 font-semibold text-white">Approve</button>}
                                  {reimbursement.status === 'Approved' && <button type="button" disabled={Boolean(busyAction)} onClick={() => updateReimbursement(reimbursement, 'Paid')} className="rounded bg-blue-700 px-2.5 py-1.5 font-semibold text-white">Mark Paid</button>}
                                  <button type="button" disabled={Boolean(busyAction)} onClick={() => updateReimbursement(reimbursement, 'Rejected')} className="rounded bg-rose-600 px-2.5 py-1.5 font-semibold text-white">Reject</button>
                                </div>
                              )}
                            </div>
                          ))}
                            </section>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {advances.length === 0 && <tr><td colSpan="5" className="px-4 py-8 text-center text-sm text-slate-500">No cash advance requests yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {rejectingAdvance && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleRejectSubmit}
            className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cash-advance-rejection-title"
          >
            <div>
              <h3 id="cash-advance-rejection-title" className="font-bold text-slate-900">Reject Cash Advance · {rejectingAdvance.id}</h3>
              <p className="mt-1 text-sm text-slate-600">Provide a reason for rejecting this request. It will be recorded in the request history.</p>
            </div>
            <label className="block text-xs font-semibold text-slate-600">
              Reason for rejection
              <textarea
                autoFocus
                value={rejectionReason}
                onChange={(event) => setRejectionReason(event.target.value)}
                className="mt-1 min-h-24 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                required
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingAdvance(null)}
                disabled={Boolean(busyAction)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyAction) || !rejectionReason.trim()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busyAction === `${rejectingAdvance.dbId}:Rejected` ? 'Rejecting…' : 'Reject Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {liquidationAdvanceId && selectedAdvance && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
          <form onSubmit={handleSubmitLiquidation} className="max-h-[92vh] w-full max-w-4xl space-y-4 overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-slate-900">Submit Liquidation · {selectedAdvance.id}</h3>
                <p className="mt-1 text-xs text-slate-500">Original advance: {formatPHP(selectedAdvance.amount)}</p>
              </div>
              <button type="button" onClick={() => setLiquidationAdvanceId(null)} className="rounded border border-slate-300 px-3 py-1.5 text-sm">Close</button>
            </div>
            {expenseItems.map((item, index) => (
              <fieldset key={index} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-2 xl:grid-cols-4">
                <legend className="px-1 text-xs font-bold text-slate-700">Expense {index + 1}</legend>
                <label className="text-xs font-semibold text-slate-600">Expense date
                  <input type="date" value={item.date} onChange={(event) => updateExpense(index, 'date', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
                </label>
                <label className="text-xs font-semibold text-slate-600">Amount (PHP)
                  <input type="number" min="0.01" step="0.01" value={item.amount} onChange={(event) => updateExpense(index, 'amount', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
                </label>
                <label className="text-xs font-semibold text-slate-600 xl:col-span-2">Description
                  <input value={item.description} onChange={(event) => updateExpense(index, 'description', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
                </label>
                <label className="text-xs font-semibold text-slate-600 md:col-span-2">Remarks
                  <input value={item.remarks} onChange={(event) => updateExpense(index, 'remarks', event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" />
                </label>
                <DocumentUpload
                  label="Expense receipt / supporting document"
                  file={item.receiptName ? { name: item.receiptName } : null}
                  onChange={(event) => uploadExpenseReceipt(index, event.target.files?.[0])}
                />
                {expenseItems.length > 1 && (
                  <button type="button" onClick={() => setExpenseItems((items) => items.filter((_, itemIndex) => itemIndex !== index))} className="self-end text-left text-xs font-semibold text-rose-700 underline">Remove expense</button>
                )}
              </fieldset>
            ))}
            <button type="button" onClick={() => setExpenseItems((items) => [...items, emptyExpense()])} className="rounded border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800">+ Add Expense</button>

            <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-3">
              <div>Total actual expenses: <strong>{formatPHP(amountTotals.expenses)}</strong></div>
              <div>Unused balance: <strong>{formatPHP(activeExpectedReturn)}</strong></div>
              <div>Excess expenses: <strong>{formatPHP(activeExcess)}</strong></div>
            </div>

            {activeExpectedReturn > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-bold text-amber-950">Is there any remaining cash balance or change from this cash advance?</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setReturnChoice('yes')} className={`rounded px-3 py-1.5 text-xs font-semibold ${returnChoice === 'yes' ? 'bg-emerald-700 text-white' : 'border border-slate-300 bg-white'}`}>Yes, returned</button>
                  <button type="button" onClick={() => setReturnChoice('no')} className={`rounded px-3 py-1.5 text-xs font-semibold ${returnChoice === 'no' ? 'bg-rose-700 text-white' : 'border border-slate-300 bg-white'}`}>No</button>
                </div>
                {returnChoice === 'yes' && (
                  <div className="mt-3 grid gap-3 md:grid-cols-3">
                    <label className="text-xs font-semibold text-slate-600">Exact amount returned (PHP)
                      <input type="number" min="0" step="0.01" value={returnAmount} onChange={(event) => setReturnAmount(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">Received and verified by
                      <input value={returnReceivedBy} onChange={(event) => setReturnReceivedBy(event.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
                    </label>
                    <DocumentUpload label="Proof of return / acknowledgment" file={returnProof} onChange={(event) => setReturnProof(event.target.files?.[0] || null)} />
                  </div>
                )}
                {returnChoice === 'no' && (
                  <label className="mt-3 block text-xs font-semibold text-slate-600">Explain the difference for Finance Admin review
                    <textarea value={differenceExplanation} onChange={(event) => setDifferenceExplanation(event.target.value)} className="mt-1 min-h-16 w-full rounded border border-slate-300 px-2 py-2 text-sm font-normal" required />
                  </label>
                )}
              </div>
            )}

            {activeExcess > 0 && (
              <div className="space-y-3 rounded-lg border border-violet-200 bg-violet-50 p-4">
                <p className="text-sm font-bold text-violet-950">How was the excess expense of {formatPHP(activeExcess)} covered?</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {['Personally Shouldered', 'Council Payable', 'Settled'].map((method) => (
                    <label key={method} className="flex items-center gap-2 rounded border border-violet-200 bg-white p-2 text-xs">
                      <input type="radio" name="excess-method" value={method} checked={excessMethod === method} onChange={() => setExcessMethod(method)} required />
                      {method}
                    </label>
                  ))}
                </div>
                {excessMethod === 'Personally Shouldered' && (
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={reimbursementRequested} onChange={(event) => setReimbursementRequested(event.target.checked)} />
                    Request separate reimbursement tracking
                  </label>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button type="button" onClick={() => setLiquidationAdvanceId(null)} className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold">Cancel</button>
              <button disabled={liquidationBusy} className="rounded bg-[#115E34] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{liquidationBusy ? 'Submitting…' : 'Submit Liquidation'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
