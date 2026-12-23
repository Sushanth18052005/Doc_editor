'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { User } from '@/lib/types';

import { Avatar } from './Avatar';
import { Spinner } from './Feedback';

export function LoginForm({ accounts, nextPath }: { accounts: User[]; nextPath: string }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(userId: string) {
    if (busyId) return;
    setBusyId(userId);
    setError(null);
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    }).catch(() => null);
    if (!response?.ok) {
      setError('Sign-in didn’t go through. Check your connection and try again.');
      setBusyId(null);
      return;
    }
    router.push(nextPath);
    router.refresh();
  }

  return (
    <div className="login-form">
      <h1>Who’s writing?</h1>
      <p className="login-intro">
        This is a demo team, so there are no passwords. To see live editing, open a second browser or a private window and
        pick someone else.
      </p>
      {error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : null}
      <ul className="people-list">
        {accounts.map((account) => (
          <li key={account.id}>
            <button
              type="button"
              className="person-row account-card"
              style={{ '--person': account.color } as React.CSSProperties}
              onClick={() => void signIn(account.id)}
              disabled={busyId !== null}
            >
              <Avatar name={account.name} color={account.color} size="lg" />
              <span className="person-copy">
                <strong>{account.name}</strong>
                <span>{account.title}</span>
              </span>
              {busyId === account.id ? <Spinner size={18} /> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
