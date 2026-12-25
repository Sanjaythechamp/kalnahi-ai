'use client';

import { useEffect, useState } from 'react';
import { budgetPaise, readUsage, saveSpend, usageChange, type Totals } from '../lib/usage';

const money = (paise: number) =>
  (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });

export function Usage({ account }: { account?: string }) {
  return <Tracker key={account || 'local'} account={account} />;
}

function Tracker({ account }: { account?: string }) {
  const [totals, update] = useState<Totals>();
  const [amount, edit] = useState('');
  const [error, report] = useState('');
  useEffect(() => {
    function refresh() {
      try {
        update(readUsage(account));
      } catch {
        report('Usage data is unavailable in this browser.');
      }
    }
    refresh();
    window.addEventListener(usageChange, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(usageChange, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [account]);

  const spent = totals?.spentPaise;
  return (
    <section className="stack">
      <h3>Sarvam usage · ₹500 budget</h3>
      {totals && (
        <>
          <small>
            Successful requests on this browser · {totals.plan} plans · {totals.transcribe} transcripts ·{' '}
            {totals.speak} spoken replies · {totals.document} document submissions · {totals.connect} key
            checks
          </small>
          <div aria-live="polite" className={spent !== undefined && spent >= budgetPaise ? 'error' : 'info'}>
            {spent === undefined
              ? 'No spending recorded yet.'
              : money(spent) +
                ' recorded · ' +
                (spent > budgetPaise
                  ? money(spent - budgetPaise) + ' over budget'
                  : money(budgetPaise - spent) + ' left')}
          </div>
          <small>
            Enter the total from your Sarvam account. This browser tracks it manually. Requests can continue
            above the budget.
          </small>
          <label className="field">
            Total spent (₹)
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              placeholder="0.00"
              onChange={(event) => {
                edit(event.target.value);
                report('');
              }}
            />
          </label>
          <button
            className="secondary"
            type="button"
            disabled={!amount.trim()}
            onClick={() => {
              try {
                if (!saveSpend(account, amount))
                  return report('Enter a positive amount or zero, e.g. 25.50.');
                report('');
                edit('');
              } catch {
                report('This browser could not save the amount.');
              }
            }}
          >
            Update total
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
