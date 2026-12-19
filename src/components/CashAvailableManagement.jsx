import React from 'react';
import { formatPHP } from '../lib/utils';

export default function CashAvailableManagement({
  entries,
  totalJamboreeFund,
  totalFundsAvailable,
  releasedCashAdvances,
  returnedCashAdvances,
  verifiedCashAdvanceExpenses,
}) {
  const cards = [
    { label: 'Total Jamboree/Kid & Kab Fund', amount: totalJamboreeFund, sign: '' },
    { label: 'Cash Advances Released', amount: releasedCashAdvances, sign: '−' },
    { label: 'Returned Cash', amount: returnedCashAdvances, sign: '+' },
    { label: 'Total Funds Available for Jamboree Operations', amount: totalFundsAvailable, sign: '' },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-xl font-bold text-slate-900">Total Funds Available for Jamboree Operations</h2>
        <p className="mt-1 text-sm text-slate-500">
          Calculated from the Total Jamboree/Kid & Kab Fund, less cash advances released, plus returned cash.
          Verified liquidation expenses are included in the release amount and are not deducted twice.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {cards.map((card, index) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase text-slate-500">{card.label}</div>
            <div className={`mt-2 text-2xl font-bold ${index === 3 ? 'text-emerald-800' : 'text-slate-900'}`}>
              {card.sign}{formatPHP(card.amount)}
            </div>
          </div>
        ))}
      </div>

      {entries.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4">
            <h3 className="font-semibold text-slate-900">Legacy Cash Source History</h3>
            <p className="mt-1 text-sm text-slate-500">
              Kept for audit history only. These entries are not included in Total Funds Available.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date Received</th>
                  <th className="px-4 py-3">Funds From</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((entry) => (
                  <tr key={entry.id} className={entry.status === 'voided' ? 'bg-slate-50 text-slate-500' : ''}>
                    <td className="whitespace-nowrap px-4 py-3">{entry.receivedDate}</td>
                    <td className="px-4 py-3 font-medium">{entry.source}</td>
                    <td className="max-w-xs truncate px-4 py-3" title={entry.notes}>{entry.notes || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatPHP(entry.amount)}</td>
                    <td className="px-4 py-3">{entry.status === 'active' ? 'Legacy' : 'Voided'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="text-xs text-slate-500">
        Verified liquidation expenses: {formatPHP(verifiedCashAdvanceExpenses)} (already deducted when the advances were released).
      </p>
    </div>
  );
}
