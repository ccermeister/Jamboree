import React, { useMemo } from 'react';
import { formatPHP } from '../lib/utils';

function formatReportDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString();
}

export default function FinancialReports({ registrationPayments, externalFunds, liquidations }) {
  const report = useMemo(() => {
    const dailyTotals = new Map();
    const getDailyTotal = (date) => {
      if (!dailyTotals.has(date)) {
        dailyTotals.set(date, { date, registration: 0, externalFunds: 0, cashAdvanceExpenses: 0 });
      }
      return dailyTotals.get(date);
    };

    let totalRegistration = 0;
    registrationPayments.forEach((payment) => {
      if (!payment.date) return;
      getDailyTotal(payment.date).registration += payment.amount;
      totalRegistration += payment.amount;
    });

    let totalExternalFunds = 0;
    externalFunds
      .filter((fund) => fund.status === 'active')
      .forEach((fund) => {
        if (!fund.dateReceived) return;
        getDailyTotal(fund.dateReceived).externalFunds += fund.amount;
        totalExternalFunds += fund.amount;
      });

    let totalCashAdvanceExpenses = 0;
    liquidations
      .filter((liquidation) => liquidation.status === 'Liquidated')
      .forEach((liquidation) => {
        liquidation.items.forEach((item) => {
          if (!item.date) return;
          getDailyTotal(item.date).cashAdvanceExpenses += item.amount;
          totalCashAdvanceExpenses += item.amount;
        });
      });

    return {
      dailyTotals: [...dailyTotals.values()].sort((a, b) => b.date.localeCompare(a.date)),
      totalRegistration,
      totalExternalFunds,
      totalCashAdvanceExpenses,
    };
  }, [registrationPayments, externalFunds, liquidations]);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-5">
        <h2 className="font-bold text-slate-800">Daily Financial Activity</h2>
        <p className="mt-1 text-xs text-slate-500">
          Jamboree payments and Palaro registration collections are grouped by their recorded dates, active external funds by received date, and finalized cash-advance expenses by expense date.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Date</th>
              <th className="px-5 py-3 text-right">Registration Collections</th>
              <th className="px-5 py-3 text-right">External Funds</th>
              <th className="px-5 py-3 text-right">Cash Advance Expenses</th>
              <th className="px-5 py-3 text-right">Net Daily Activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.dailyTotals.length ? report.dailyTotals.map((row) => (
              <tr key={row.date}>
                <td className="px-5 py-3 font-medium">{formatReportDate(row.date)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(row.registration)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(row.externalFunds)}</td>
                <td className="px-5 py-3 text-right font-mono">{formatPHP(row.cashAdvanceExpenses)}</td>
                <td className="px-5 py-3 text-right font-mono font-semibold">
                  {formatPHP(row.registration + row.externalFunds - row.cashAdvanceExpenses)}
                </td>
              </tr>
            )) : (
              <tr>
                <td colSpan="5" className="px-5 py-8 text-center text-slate-500">
                  No registration payments, external funds, or finalized cash-advance expenses recorded yet.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold">
            <tr>
              <td className="px-5 py-3">All Dates</td>
              <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalRegistration)}</td>
              <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalExternalFunds)}</td>
              <td className="px-5 py-3 text-right font-mono">{formatPHP(report.totalCashAdvanceExpenses)}</td>
              <td className="px-5 py-3 text-right font-mono">
                {formatPHP(report.totalRegistration + report.totalExternalFunds - report.totalCashAdvanceExpenses)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
