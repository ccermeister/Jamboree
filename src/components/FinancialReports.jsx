import React, { useMemo, useState } from 'react';
import { formatPHP } from '../lib/utils';
import { createOperationsExpense, voidOperationsExpense } from '../lib/jamboreeRepository';

function localDateToday() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function formatReportDate(date) {
  return date ? new Date(`${date}T00:00:00`).toLocaleDateString() : '—';
}

function emptyExpenseForm() {
  return {
    expenseDate: localDateToday(),
    description: '',
    referenceNumber: '',
    amount: '',
  };
}

export default function FinancialReports({
  registrationPayments,
  externalFunds,
  liquidations,
  donations,
  operationsExpenses,
  activeRole,
  isLocked,
  onRefresh,
  onAudit,
  notify,
}) {
  const [expenseForm, setExpenseForm] = useState(emptyExpenseForm);
  const [savingExpense, setSavingExpense] = useState(false);
  const [voidingExpenseId, setVoidingExpenseId] = useState('');
  const canCreateExpenses = !isLocked && [
    'System Administrator',
    'Finance Admin',
    'Collection Personnel',
  ].includes(activeRole);
  const canVoidExpenses = !isLocked && ['System Administrator', 'Finance Admin'].includes(activeRole);

  const report = useMemo(() => {
    const dailyTotals = new Map();
    const getDailyTotal = (date) => {
      if (!dailyTotals.has(date)) {
        dailyTotals.set(date, {
          date,
          registration: 0,
          councilFunds: 0,
          donationFunds: 0,
          donations: 0,
          directOperationsExpenses: 0,
          liquidationExpenses: 0,
        });
      }
      return dailyTotals.get(date);
    };

    let totalRegistration = 0;
    registrationPayments.forEach((payment) => {
      if (!payment.date) return;
      getDailyTotal(payment.date).registration += payment.amount;
      totalRegistration += payment.amount;
    });

    let totalCouncilFunds = 0;
    let totalDonationFunds = 0;
    externalFunds
      .filter((fund) => fund.status === 'active')
      .forEach((fund) => {
        if (!fund.dateReceived) return;
        const dailyTotal = getDailyTotal(fund.dateReceived);
        if (fund.fundType === 'Council Funds') {
          dailyTotal.councilFunds += fund.amount;
          totalCouncilFunds += fund.amount;
        } else if (fund.fundType === 'Donation Funds') {
          dailyTotal.donationFunds += fund.amount;
          totalDonationFunds += fund.amount;
        }
      });

    let totalDonations = 0;
    donations.forEach((donation) => {
      if (!donation.date) return;
      getDailyTotal(donation.date).donations += donation.amount;
      totalDonations += donation.amount;
    });

    let totalLiquidationExpenses = 0;
    liquidations
      .filter((liquidation) => liquidation.status === 'Liquidated')
      .forEach((liquidation) => {
        (liquidation.items || []).forEach((item) => {
          if (!item.date) return;
          getDailyTotal(item.date).liquidationExpenses += item.amount;
          totalLiquidationExpenses += item.amount;
        });
      });

    let totalDirectOperationsExpenses = 0;
    operationsExpenses
      .filter((expense) => expense.status === 'active')
      .forEach((expense) => {
        if (!expense.expenseDate) return;
        getDailyTotal(expense.expenseDate).directOperationsExpenses += expense.amount;
        totalDirectOperationsExpenses += expense.amount;
      });

    const totalOperationsExpenses = totalLiquidationExpenses + totalDirectOperationsExpenses;
    const totalOperationsFunding = totalRegistration + totalCouncilFunds;

    return {
      dailyTotals: [...dailyTotals.values()].sort((a, b) => b.date.localeCompare(a.date)),
      totalRegistration,
      totalCouncilFunds,
      totalOperationsFunding,
      totalDonationFunds,
      totalDonations,
      totalLiquidationExpenses,
      totalDirectOperationsExpenses,
      totalOperationsExpenses,
    };
  }, [registrationPayments, externalFunds, liquidations, donations, operationsExpenses]);

  const handleCreateExpense = async (event) => {
    event.preventDefault();
    if (savingExpense) return;
    const amount = Number(expenseForm.amount);
    if (!expenseForm.expenseDate || !expenseForm.description.trim() || !Number.isFinite(amount) || amount <= 0) {
      return notify('Enter an expense date, description, and amount greater than zero.', 'error');
    }

    setSavingExpense(true);
    try {
      const savedExpense = await createOperationsExpense({
        ...expenseForm,
        description: expenseForm.description.trim(),
        referenceNumber: expenseForm.referenceNumber.trim(),
        amount,
      });
      setExpenseForm(emptyExpenseForm());
      await onAudit(
        'CREATE_OPERATIONS_EXPENSE',
        `Recorded operations expense of ${formatPHP(amount)}: ${expenseForm.description.trim()}${expenseForm.referenceNumber.trim() ? ` (Reference: ${expenseForm.referenceNumber.trim()})` : ''}`,
      );
      try {
        await onRefresh();
      } catch (error) {
        console.error('Operations expense was saved, but workspace refresh failed:', error);
        return notify(`Expense ${savedExpense.id} was saved, but the report could not refresh: ${error.message}`, 'error');
      }
      notify('Operations expense recorded.');
    } catch (error) {
      console.error('Unable to record operations expense:', error);
      notify(`Operations expense was not recorded: ${error.message}`, 'error');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleVoidExpense = async (expense) => {
    if (!canVoidExpenses || expense.status !== 'active' || voidingExpenseId) return;
    const reason = window.prompt('Enter the reason for voiding this operations expense:');
    if (reason === null) return;
    if (!reason.trim()) return notify('A reason is required to void an operations expense.', 'error');
    if (!window.confirm(`Void the ${formatPHP(expense.amount)} expense "${expense.description}"?`)) return;

    setVoidingExpenseId(expense.id);
    try {
      await voidOperationsExpense(expense.id, reason);
      await onAudit(
        'VOID_OPERATIONS_EXPENSE',
        `Voided operations expense of ${formatPHP(expense.amount)}: ${expense.description}. Reason: ${reason.trim()}`,
      );
      try {
        await onRefresh();
      } catch (error) {
        console.error('Operations expense was voided, but workspace refresh failed:', error);
        return notify(`Expense was voided, but the report could not refresh: ${error.message}`, 'error');
      }
      notify('Operations expense voided and excluded from totals.');
    } catch (error) {
      console.error('Unable to void operations expense:', error);
      notify(`Operations expense was not voided: ${error.message}`, 'error');
    } finally {
      setVoidingExpenseId('');
    }
  };

  const sortedExpenses = [...operationsExpenses].sort((a, b) => (
    b.expenseDate.localeCompare(a.expenseDate)
  ));

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-bold text-slate-800">Daily Financial Activity</h2>
          <p className="mt-1 text-xs text-slate-500">
            Participant bank collections and Council Funds are pooled as operations funding. Actual direct expenses and verified cash-advance liquidation expenses are reported as operations expenses. Donation funds remain separate.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3 text-right">Participant Bank Collections</th>
                <th className="px-5 py-3 text-right">Council Funds</th>
                <th className="px-5 py-3 text-right">Pooled Operations Funding</th>
                <th className="px-5 py-3 text-right">Donation Funds</th>
                <th className="px-5 py-3 text-right">Monetary Donations</th>
                <th className="px-5 py-3 text-right">Operations Expenses</th>
                <th className="px-5 py-3 text-right">Net Operations Activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.dailyTotals.length ? report.dailyTotals.map((row) => {
                const pooledFunding = row.registration + row.councilFunds;
                const operationsExpenses = row.directOperationsExpenses + row.liquidationExpenses;
                return (
                  <tr key={row.date}>
                    <td className="px-5 py-3 font-medium">{formatReportDate(row.date)}</td>
                    <td className="px-5 py-3 text-right font-mono">{formatPHP(row.registration)}</td>
                    <td className="px-5 py-3 text-right font-mono">{formatPHP(row.councilFunds)}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold">{formatPHP(pooledFunding)}</td>
                    <td className="px-5 py-3 text-right font-mono">{formatPHP(row.donationFunds)}</td>
                    <td className="px-5 py-3 text-right font-mono">{formatPHP(row.donations)}</td>
                    <td className="px-5 py-3 text-right font-mono">{formatPHP(operationsExpenses)}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold">
                      {formatPHP(pooledFunding - operationsExpenses)}
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan="8" className="px-5 py-8 text-center text-slate-500">
                    No participant collections, funds, donations, or operations expenses recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold">
              <tr>
                <td className="px-5 py-3">All Dates</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalRegistration)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalCouncilFunds)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalOperationsFunding)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalDonationFunds)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalDonations)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalOperationsExpenses)}</td>
                <td className="px-5 py-3 text-right font-mono">
                  {formatPHP(report.totalOperationsFunding - report.totalOperationsExpenses)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-bold text-slate-800">Direct Operations Expenses</h2>
          <p className="mt-1 text-xs text-slate-500">
            Record actual spending from the pooled participant collections and Council Funds. Do not enter a bank withdrawal by itself as an expense; record the amount actually spent. Verified cash-advance expenses are included separately in the report above.
          </p>
        </div>

        {canCreateExpenses && (
          <form onSubmit={handleCreateExpense} className="grid gap-3 border-b border-slate-200 bg-slate-50 p-5 md:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              Expense Date
              <input
                type="date"
                required
                value={expenseForm.expenseDate}
                onChange={(event) => setExpenseForm((current) => ({ ...current, expenseDate: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Amount
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={expenseForm.amount}
                onChange={(event) => setExpenseForm((current) => ({ ...current, amount: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                placeholder="0.00"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Description
              <input
                type="text"
                maxLength="500"
                required
                value={expenseForm.description}
                onChange={(event) => setExpenseForm((current) => ({ ...current, description: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                placeholder="What was purchased or paid?"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Receipt / Reference <span className="font-normal text-slate-400">(optional)</span>
              <input
                type="text"
                maxLength="200"
                value={expenseForm.referenceNumber}
                onChange={(event) => setExpenseForm((current) => ({ ...current, referenceNumber: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                placeholder="Receipt or bank reference"
              />
            </label>
            <div className="md:col-span-2 md:text-right">
              <button
                type="submit"
                disabled={savingExpense}
                className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingExpense ? 'Saving...' : 'Record Operations Expense'}
              </button>
            </div>
          </form>
        )}

        {isLocked && (
          <p className="border-b border-slate-200 bg-amber-50 px-5 py-3 text-sm text-amber-800">
            The Jamboree is archived; new operations expenses are locked.
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Description</th>
                <th className="px-5 py-3">Receipt / Reference</th>
                <th className="px-5 py-3 text-right">Amount</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedExpenses.length ? sortedExpenses.map((expense) => (
                <tr key={expense.id} className={expense.status === 'voided' ? 'bg-slate-50 text-slate-500' : ''}>
                  <td className="whitespace-nowrap px-5 py-3">{formatReportDate(expense.expenseDate)}</td>
                  <td className="px-5 py-3 font-medium">{expense.description}</td>
                  <td className="px-5 py-3">{expense.referenceNumber || '—'}</td>
                  <td className="whitespace-nowrap px-5 py-3 text-right font-mono">{formatPHP(expense.amount)}</td>
                  <td className="px-5 py-3">{expense.status === 'active' ? 'Active' : `Voided${expense.voidReason ? ` — ${expense.voidReason}` : ''}`}</td>
                  <td className="px-5 py-3">
                    {canVoidExpenses && expense.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleVoidExpense(expense)}
                        disabled={Boolean(voidingExpenseId)}
                        className="rounded border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {voidingExpenseId === expense.id ? 'Voiding...' : 'Void'}
                      </button>
                    )}
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan="6" className="px-5 py-8 text-center text-slate-500">
                    No direct operations expenses recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
