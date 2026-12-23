'use client';

import { useState } from 'react';

import type { DocumentSummary } from '@/lib/types';

import { Spinner } from './Feedback';
import { Modal } from './Modal';

const count = (total: number) => `${total} document${total === 1 ? '' : 's'}`;

/** Owners delete for everyone. Other people only take the document off their own list. */
export function RemoveDialog({
  docs,
  onRemoved,
  onClose,
}: {
  docs: DocumentSummary[];
  onRemoved: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owned = docs.filter((doc) => doc.access === 'owner');
  const shared = docs.filter((doc) => doc.access !== 'owner');
  const label = owned.length > 0 ? 'Delete' : 'Remove';

  async function confirm() {
    setBusy(true);
    setError(null);
    const results = await Promise.all(
      docs.map(async (doc) => {
        const path = doc.access === 'owner' ? '' : '/shares/me';
        const response = await fetch(`/api/documents/${doc.id}${path}`, { method: 'DELETE' }).catch(() => null);
        // Already gone counts as done.
        return response?.ok || response?.status === 404 ? doc.id : null;
      }),
    );
    const done = results.filter((id): id is string => id !== null);
    onRemoved(done);
    if (done.length === docs.length) {
      onClose();
      return;
    }
    setError(`${count(docs.length - done.length)} could not be removed. Check your connection and try again.`);
    setBusy(false);
  }

  return (
    <Modal
      title={docs.length === 1 ? `${label} “${docs[0].title}”?` : `${label} ${count(docs.length)}?`}
      description={[
        owned.length > 0
          ? `${owned.length === docs.length ? 'This' : count(owned.length)} will be deleted for everyone, with its files and version history. This can’t be undone.`
          : '',
        shared.length > 0
          ? `${shared.length === docs.length ? 'It' : count(shared.length)} will only leave your list. The owner keeps it and can share it with you again.`
          : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClose={onClose}
      closeDisabled={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn--quiet" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${owned.length > 0 ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => void confirm()}
            disabled={busy}
          >
            {busy ? <Spinner size={16} /> : null}
            {label}
          </button>
        </>
      }
    >
      {docs.length > 1 ? (
        <ul className="remove-list">
          {docs.map((doc) => (
            <li key={doc.id}>{doc.title}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : null}
    </Modal>
  );
}
