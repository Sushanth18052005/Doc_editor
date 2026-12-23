'use client';

import { Link2, Unlink } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { Modal } from '../Modal';

function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(value)) return `https://${value}`;
  return null;
}

export function LinkDialog({
  initialText,
  initialUrl,
  hasExistingLink,
  onApply,
  onRemove,
  onClose,
}: {
  initialText: string;
  initialUrl: string;
  hasExistingLink: boolean;
  onApply: (text: string, url: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const [url, setUrl] = useState(initialUrl);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedText = text.trim();
    if (!trimmedText) {
      setError('Add the text you want people to click.');
      return;
    }
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError('Enter a valid web address (for example, example.com) or an email address.');
      return;
    }
    onApply(trimmedText, normalized);
  }

  return (
    <Modal
      title={hasExistingLink ? 'Edit link' : 'Add link'}
      description="Use a web address or an email address."
      onClose={onClose}
      size="sm"
      footer={
        <>
          {hasExistingLink ? (
            <button type="button" className="btn btn--quiet" onClick={onRemove}>
              <Unlink size={15} aria-hidden="true" />
              Remove link
            </button>
          ) : null}
          <button type="button" className="btn btn--quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="link-dialog-form" className="btn btn--primary">
            <Link2 size={15} aria-hidden="true" />
            {hasExistingLink ? 'Update link' : 'Add link'}
          </button>
        </>
      }
    >
      <form id="link-dialog-form" className="form-stack" onSubmit={handleSubmit}>
        {error ? (
          <div className="alert alert--error" role="alert">
            {error}
          </div>
        ) : null}
        <div className="field">
          <label className="field-label" htmlFor="link-text">
            Text
          </label>
          <input
            id="link-text"
            type="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Link text"
            maxLength={200}
            data-autofocus
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="link-url">
            Destination
          </label>
          <input
            id="link-url"
            type="text"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com"
            inputMode="url"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
      </form>
    </Modal>
  );
}
