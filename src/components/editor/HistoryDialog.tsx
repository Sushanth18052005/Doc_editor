'use client';

import { useEffect, useState } from 'react';

import type { DocumentVersion } from '@/lib/types';

import { Spinner } from '../Feedback';
import { Modal } from '../Modal';

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function HistoryDialog({
  docId,
  onRestore,
  onClose,
}: {
  docId: string;
  onRestore: (html: string) => Promise<void>;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<DocumentVersion[] | null>(null);
  const [selected, setSelected] = useState<{ id: string; html: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/documents/${docId}/versions`)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = (await response.json()) as { versions: DocumentVersion[] };
        if (active) setVersions(data.versions);
      })
      .catch(() => {
        if (active) setError('Earlier versions could not be loaded. Close this and try again.');
      });
    return () => {
      active = false;
    };
  }, [docId]);

  async function open(id: string) {
    setError(null);
    const response = await fetch(`/api/documents/${docId}/versions/${id}`).catch(() => null);
    if (!response?.ok) {
      setError('That version could not be opened.');
      return;
    }
    setSelected({ id, html: ((await response.json()) as { html: string }).html });
  }

  async function restore() {
    if (!selected) return;
    setBusy(true);
    try {
      await onRestore(selected.html);
    } catch {
      setError('That version could not be restored. Nothing was changed.');
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Version history"
      description="A copy is kept about every 10 minutes while people edit. Restoring one also saves what's there now."
      onClose={onClose}
      closeDisabled={busy}
      size="lg"
      footer={
        <button type="button" className="btn btn--primary" onClick={() => void restore()} disabled={!selected || busy}>
          {busy ? <Spinner size={16} /> : null}
          Restore this version
        </button>
      }
    >
      {error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : null}
      {versions === null && !error ? <Spinner size={20} /> : null}
      {versions?.length === 0 ? (
        <p className="muted">No earlier versions yet. The first is saved when someone changes this document.</p>
      ) : null}
      {versions && versions.length > 0 ? (
        <div className="history">
          <ul className="history-list">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  className={`history-item ${selected?.id === version.id ? 'history-item--selected' : ''}`}
                  aria-pressed={selected?.id === version.id}
                  onClick={() => void open(version.id)}
                >
                  <strong>{formatter.format(new Date(version.createdAt))}</strong>
                  <span>
                    {version.wordCount} words{version.replacedBy ? `, before ${version.replacedBy} edited` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="history-preview">
            {selected ? (
              <div className="doc-prose" dangerouslySetInnerHTML={{ __html: selected.html }} />
            ) : (
              <p className="muted">Choose a version to read it here.</p>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
