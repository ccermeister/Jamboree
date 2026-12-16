import React, { useMemo, useState } from 'react';
import { Plus, Search, ShieldAlert, Trash2, UserCheck } from 'lucide-react';

function normalizeName(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export default function SafeFromHarm({ names, onAdd, onDelete }) {
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const filteredNames = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query
      ? names.filter((entry) => entry.fullName.toLocaleLowerCase().includes(query))
      : names;
  }, [names, search]);

  const addName = async (event) => {
    event.preventDefault();
    const fullName = name.trim().replace(/\s+/g, ' ');
    if (!fullName) return setNotice({ type: 'error', text: 'Enter a full name.' });
    if (fullName.length > 160) return setNotice({ type: 'error', text: 'Name must be 160 characters or fewer.' });
    if (names.some((entry) => normalizeName(entry.fullName) === normalizeName(fullName))) {
      return setNotice({ type: 'warning', text: 'This name is already on the Safe From Harm roster.' });
    }

    setBusy(true);
    setNotice(null);
    try {
      await onAdd(fullName);
      setName('');
      setNotice({
        type: 'success',
        text: `${fullName} was added. They will be flagged in staff and service team rosters and shown with a warning in participant rosters and ID lookup. They may still participate.`,
      });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Unable to add the name.' });
    } finally {
      setBusy(false);
    }
  };

  const deleteName = async (id) => {
    setBusy(true);
    setNotice(null);
    try {
      await onDelete(id);
      setNotice({ type: 'success', text: 'Name removed from the Safe From Harm roster.' });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Unable to remove the name.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5">
      <header>
        <h2 className="text-lg font-bold text-slate-900">Safe From Harm</h2>
        <p className="mt-1 text-sm text-slate-500">
          Names on this roster are flagged in staff and service team records and shown with a warning in participant rosters and ID lookup. They may still participate.
        </p>
      </header>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <form onSubmit={addName} className="flex flex-col gap-3 sm:flex-row">
          <label className="flex-1 text-sm font-medium text-slate-700">
            Full name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
              placeholder="Enter full name"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 self-end rounded-lg bg-[#115E34] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            Add name
          </button>
        </form>

        {notice && (
          <p role={notice.type === 'error' ? 'alert' : 'status'} className={`mt-4 rounded-lg p-3 text-sm ${
            notice.type === 'error'
              ? 'border border-rose-200 bg-rose-50 text-rose-800'
              : notice.type === 'warning'
                ? 'border border-amber-200 bg-amber-50 text-amber-900'
                : 'border border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}>
            {notice.text}
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-slate-900">Flagged names</h3>
            <p className="mt-0.5 text-sm text-slate-500">{names.length} name{names.length === 1 ? '' : 's'}</p>
          </div>
          <label className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search names"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </label>
        </div>
        {filteredNames.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <UserCheck className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm text-slate-500">{names.length === 0 ? 'No names have been added.' : 'No matching names.'}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredNames.map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
                  <span className="break-words font-medium text-slate-900">{entry.fullName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => deleteName(entry.id)}
                  disabled={busy}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
