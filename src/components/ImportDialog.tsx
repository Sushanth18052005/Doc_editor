'use client';

import { FileText, UploadCloud, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';

import { pageStyleSheet } from '@/lib/editor/css';
import { IMPORT_ACCEPT, SUPPORTED_IMPORT_LABEL, LIMITS } from '@/lib/constants';
import { formatBytes } from '@/lib/format';
import type { ImportPreview } from '@/lib/types';

import { Spinner } from './Feedback';
import { Modal } from './Modal';

const ALLOWED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'];

export function ImportDialog({
  mode,
  onClose,
  onConfirm,
}: {
  mode: 'create' | 'replace';
  onClose: () => void;
  onConfirm: (preview: ImportPreview) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function processFile(selected: File) {
    setError(null);
    const lower = selected.name.toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setError(`Unsupported import type. Use ${SUPPORTED_IMPORT_LABEL}.`);
      return;
    }
    if (selected.size === 0) {
      setError('That file is empty.');
      return;
    }
    if (selected.size > LIMITS.importMaxBytes) {
      setError('File is larger than the 3 MB import limit.');
      return;
    }
    setFile(selected);
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', selected);
      const response = await fetch('/api/import', { method: 'POST', body: form });
      const data = (await response.json().catch(() => null)) as
        | (ImportPreview & { error?: string })
        | null;
      if (!response.ok || !data || data.html === undefined) {
        throw new Error(data?.error ?? 'We could not read that file.');
      }
      setPreview({
        title: data.title,
        html: data.html,
        sourceFilename: data.sourceFilename,
        sourceType: data.sourceType,
        wordCount: data.wordCount,
        pageStyle: data.pageStyle,
        skipped: data.skipped,
      });
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'We could not read that file.');
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) void processFile(dropped);
  }

  async function handleConfirm() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(preview);
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : 'Could not finish the import.');
      setBusy(false);
    }
  }

  function resetSelection() {
    setPreview(null);
    setFile(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <Modal
      title={mode === 'create' ? 'Import a file' : 'Import into this draft'}
      description={
        mode === 'create'
          ? `Turn a ${SUPPORTED_IMPORT_LABEL} file into an editable document. `
          : `Bring the text from a ${SUPPORTED_IMPORT_LABEL} file into this document. It replaces the text for everyone. The current text is kept in version history.`
      }
      onClose={onClose}
      closeDisabled={busy}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn--quiet" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {preview ? (
            <>
              <button type="button" className="btn btn--quiet" onClick={resetSelection} disabled={busy}>
                Choose another
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void handleConfirm()}
                disabled={busy}
              >
                {busy ? <Spinner size={16} /> : null}
                {busy ? 'Working…' : mode === 'create' ? 'Create document' : 'Replace draft'}
              </button>
            </>
          ) : null}
        </>
      }
    >
      {error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : null}

      {!preview ? (
        <>
          <input
            ref={inputRef}
            id="import-file-input"
            type="file"
            accept={IMPORT_ACCEPT}
            aria-label="Choose file to import"
            className="sr-only"
            onChange={(event) => {
              const selected = event.target.files?.[0];
              if (selected) void processFile(selected);
            }}
            disabled={busy}
          />
          <div
            className={`dropzone ${dragging ? 'dropzone--active' : ''} ${busy ? 'dropzone--busy' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <div className="dropzone-icon">
              {busy ? <Spinner size={24} /> : <UploadCloud size={26} aria-hidden="true" />}
            </div>
            <p className="dropzone-title">
              {busy ? 'Reading your file…' : 'Drop a file here, or choose one from your computer'}
            </p>
            <p className="dropzone-help">
              {SUPPORTED_IMPORT_LABEL}, up to 3 MB. Headings, lists, tables, links, underlining and pictures in Word files are
              kept, along with Word fonts, colors, spacing and margins.
            </p>
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
            >
              Choose file
            </button>
          </div>

          {file && busy ? (
            <div className="import-uploading">
              <FileText size={16} aria-hidden="true" />
              <span>{file.name}</span>
              <span className="muted">{formatBytes(file.size)}</span>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="import-file-row">
            <span className="file-ext-badge">{preview.sourceType.toUpperCase()}</span>
            <div className="import-file-copy">
              <strong>{preview.title}</strong>
              <span>
                {preview.sourceFilename}, {preview.wordCount.toLocaleString()} words
              </span>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={resetSelection}
              aria-label="Remove selected file"
              disabled={busy}
            >
              <X size={16} />
            </button>
          </div>
          {preview.skipped.length > 0 ? (
            <p className="field-help">Not included from this file: {preview.skipped.join(', ')}.</p>
          ) : null}
          <div className="import-preview-frame">
            <div className="import-preview-label">Preview</div>
            {preview.pageStyle ? <style>{pageStyleSheet(preview.pageStyle, '.preview-paper')}</style> : null}
            <div className={`import-preview ${preview.pageStyle ? 'paper preview-paper' : ''}`}>
              <div className="doc-prose" dangerouslySetInnerHTML={{ __html: preview.html }} />
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
