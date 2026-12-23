'use client';

import {
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';

import { ATTACHMENT_ACCEPT, LIMITS, SUPPORTED_ATTACHMENT_LABEL } from '@/lib/constants';
import { fileExtension, formatBytes, formatShortDate } from '@/lib/format';
import type { AccessLevel, Attachment, User } from '@/lib/types';

import { Avatar } from '../Avatar';
import { Spinner } from '../Feedback';

function AttachmentIcon({ filename }: { filename: string }) {
  const ext = fileExtension(filename);
  const props = { size: 18, 'aria-hidden': true as const };
  if (ext === '.zip') return <FileArchive {...props} />;
  if (ext === '.csv' || ext === '.xlsx') return <FileSpreadsheet {...props} />;
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) return <ImageIcon {...props} />;
  return <FileText {...props} />;
}

export function FilesDrawer({
  docId,
  attachments,
  access,
  currentUser,
  onAttachmentsChange,
  onClose,
}: {
  docId: string;
  attachments: Attachment[];
  access: AccessLevel;
  currentUser: User;
  onAttachmentsChange: (next: Attachment[]) => void;
  onClose: () => void;
}) {
  const canUpload = access === 'owner' || access === 'editor';
  const [busy, setBusy] = useState(false);
  const [uploadingName, setUploadingName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [onClose]);

  async function uploadFile(file: File) {
    setError(null);
    setNotice(null);
    if (file.size === 0) {
      setError('That file is empty.');
      return;
    }
    if (file.size > LIMITS.attachmentMaxBytes) {
      setError('File is larger than the 4 MB attachment limit.');
      return;
    }
    setBusy(true);
    setUploadingName(file.name);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch(`/api/documents/${docId}/attachments`, {
        method: 'POST',
        body: form,
      });
      const data = (await response.json().catch(() => null)) as
        | { attachment?: Attachment; error?: string }
        | null;
      if (!response.ok || !data?.attachment) {
        throw new Error(data?.error ?? 'Could not upload the file.');
      }
      onAttachmentsChange([data.attachment, ...attachments]);
      setNotice(`${data.attachment.filename} attached.`);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not upload the file.');
    } finally {
      setBusy(false);
      setUploadingName('');
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy || !canUpload) return;
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) void uploadFile(dropped);
  }

  async function removeFile(attachment: Attachment) {
    if (removingId) return;
    setRemovingId(attachment.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/attachments/${attachment.id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? 'Could not remove the file.');
      }
      onAttachmentsChange(attachments.filter((item) => item.id !== attachment.id));
      setConfirmingId(null);
      setNotice(`${attachment.filename} removed.`);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Could not remove the file.');
    } finally {
      setRemovingId(null);
    }
  }

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        className="files-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="files-drawer-title"
      >
        <div className="drawer-head">
          <div>
            <h2 id="files-drawer-title" className="drawer-title">
              Files <span className="count">{attachments.length}</span>
            </h2>
            <p className="drawer-subtitle">Pictures in the text are listed here too.</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close files panel"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          {canUpload ? (
            <>
              <input
                ref={inputRef}
                type="file"
                accept={ATTACHMENT_ACCEPT}
                aria-label="Upload attachment"
                className="sr-only"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (selected) void uploadFile(selected);
                }}
                disabled={busy}
              />
              <div
                className={`files-drop ${dragging ? 'files-drop--active' : ''} ${busy ? 'files-drop--busy' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!busy) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
              >
                <span className="files-drop-icon">
                  {busy ? <Spinner size={22} /> : <UploadCloud size={24} aria-hidden="true" />}
                </span>
                <div className="files-drop-copy">
                  <strong>{busy ? `Uploading ${uploadingName || 'file'}…` : 'Drop a file here, or upload from your computer'}</strong>
                  <span>
                    {SUPPORTED_ATTACHMENT_LABEL} up to 4 MB.
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn--quiet"
                  onClick={() => inputRef.current?.click()}
                  disabled={busy}
                >
                  <Paperclip size={15} aria-hidden="true" />
                  Upload
                </button>
              </div>
            </>
          ) : (
            <div className="files-readonly-note">
              <Paperclip size={16} aria-hidden="true" />
              <p>You have view-only access. Files can be downloaded, but only owners and editors can change them.</p>
            </div>
          )}

          {error ? (
            <div className="alert alert--error" role="alert">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="alert alert--success" role="status">
              {notice}
            </div>
          ) : null}

          {attachments.length === 0 ? (
            <div className="files-empty">
              <span className="files-empty-icon">
                <Paperclip size={22} aria-hidden="true" />
              </span>
              <h3>No files attached</h3>
              <p>
                {canUpload
                  ? 'Upload a brief, a source file, or a reference image so teammates can find it with the document.'
                  : 'The owner has not attached any files to this document yet.'}
              </p>
            </div>
          ) : (
            <ul className="file-list">
              {attachments.map((attachment) => {
                const canRemove =
                  canUpload && (access === 'owner' || attachment.uploadedBy.id === currentUser.id);
                const confirming = confirmingId === attachment.id;
                const removing = removingId === attachment.id;
                return (
                  <li key={attachment.id} className="file-item">
                    <span className="file-ext-icon">
                      <AttachmentIcon filename={attachment.filename} />
                      <span>{fileExtension(attachment.filename).replace('.', '').toUpperCase() || 'FILE'}</span>
                    </span>
                    <div className="file-copy">
                      <strong title={attachment.filename}>{attachment.filename}</strong>
                      <span>
                        {formatBytes(attachment.sizeBytes)}, {formatShortDate(attachment.createdAt)}
                      </span>
                      <span className="file-uploader">
                        <Avatar name={attachment.uploadedBy.name} color={attachment.uploadedBy.color} size="xs" />
                        {attachment.uploadedBy.name}
                      </span>
                    </div>
                    <div className="file-actions">
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            onClick={() => void removeFile(attachment)}
                            disabled={removing}
                          >
                            {removing ? <Spinner size={13} /> : 'Remove'}
                          </button>
                          <button
                            type="button"
                            className="btn btn--quiet btn--sm"
                            onClick={() => setConfirmingId(null)}
                            disabled={removing}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <a
                            className="icon-btn"
                            href={`/api/attachments/${attachment.id}`}
                            aria-label={`Download ${attachment.filename}`}
                            title="Download file"
                          >
                            <Download size={16} />
                          </a>
                          {canRemove ? (
                            <button
                              type="button"
                              className="icon-btn icon-btn--danger"
                              onClick={() => setConfirmingId(attachment.id)}
                              aria-label={`Remove ${attachment.filename}`}
                              title="Remove file"
                            >
                              <Trash2 size={16} />
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="drawer-foot">
          <p>Only people with access to this document can download its files.</p>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
