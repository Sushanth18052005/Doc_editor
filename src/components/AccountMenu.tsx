'use client';

import { ChevronDown, LogOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { User } from '@/lib/types';

import { Avatar } from './Avatar';
import { Spinner } from './Feedback';

export function AccountMenu({
  user,
  accounts,
  beforeLeave,
  compact = false,
}: {
  user: User;
  accounts: User[];
  /** Saves pending work. Leaving is cancelled when it returns false. */
  beforeLeave?: () => Promise<boolean>;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !containerRef.current?.contains(event.target as Node)
      ) {
        setOpen(false);
        setError(null);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  async function leave(id: string, path: string, body?: { userId: string }) {
    setBusyId(id);
    setError(null);
    try {
      if (beforeLeave && !(await beforeLeave())) {
        throw new Error('Your last changes aren’t saved yet. Try again when you’re back online.');
      }
      const response = await fetch(body ? '/api/auth/login' : '/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      if (!response.ok) throw new Error('That didn’t go through. Try again.');
      // A full page load, so nothing from the previous account stays in memory.
      window.location.assign(path);
    } catch (leaveError) {
      setError(
        leaveError instanceof TypeError || !(leaveError instanceof Error)
          ? 'You seem to be offline. Try again when you’re connected.'
          : leaveError.message,
      );
      setBusyId(null);
    }
  }

  return (
    <div className="menu-anchor" ref={containerRef}>
      <button
        type="button"
        className="account-trigger"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? `Account menu for ${user.name}` : undefined}
      >
        <Avatar name={user.name} color={user.color} size="md" />
        {compact ? null : <span className="account-name">{user.name}</span>}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open ? (
        <div className="menu menu--account" role="menu" aria-label="Account menu">
          <p className="menu-note">
            Signed in as <strong>{user.name}</strong>. Switch to:
          </p>
          {accounts
            .filter((account) => account.id !== user.id)
            .map((account) => (
              <button
                key={account.id}
                type="button"
                role="menuitem"
                className="menu-item account-option"
                onClick={() => void leave(account.id, '/', { userId: account.id })}
                disabled={busyId !== null}
              >
                <Avatar name={account.name} color={account.color} size="sm" />
                {account.name}
                {busyId === account.id ? <Spinner size={14} /> : null}
              </button>
            ))}
          <button
            type="button"
            role="menuitem"
            className="menu-item account-signout"
            onClick={() => void leave('signout', '/login')}
            disabled={busyId !== null}
          >
            <LogOut size={17} aria-hidden="true" />
            Sign out
          </button>
          {error ? (
            <p className="menu-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
