'use client';

import type { Editor } from '@tiptap/react';
import { ArrowLeft, FileDown, FileUp, History, MoreVertical, Paperclip, Printer, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { pageStyleSheet } from '@/lib/editor/css';
import { LiveProvider, type SaveState } from '@/lib/editor/live-provider';
import type { Attachment, Collaborator, DocumentDetail, ImportPreview, Peer, User } from '@/lib/types';

import { AccountMenu } from '../AccountMenu';
import { Spinner } from '../Feedback';
import { ImportDialog } from '../ImportDialog';
import { Modal } from '../Modal';
import { EditorPane } from './EditorPane';
import { FilesDrawer } from './FilesDrawer';
import { HistoryDialog } from './HistoryDialog';
import { PeoplePresent } from './PeoplePresent';
import { ShareDialog } from './ShareDialog';

type Mode = 'editing' | 'viewing';
type Panel = 'files' | 'share' | 'import' | 'history' | 'delete' | null;

const SAVE_LABELS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving',
  offline: 'Offline, will retry',
  error: 'Not saved',
};

export function DocumentWorkspace({
  initialDocument,
  currentUser,
  accounts,
}: {
  initialDocument: DocumentDetail;
  currentUser: User;
  accounts: User[];
}) {
  const docId = initialDocument.id;
  const { access, owner } = initialDocument;
  const canEdit = access === 'owner' || access === 'editor';
  const isOwner = access === 'owner';

  const [provider, setProvider] = useState<LiveProvider | null>(null);
  const [synced, setSynced] = useState(false);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [save, setSave] = useState<{ state: SaveState; message?: string }>({ state: 'saved' });
  const [lost, setLost] = useState(false);
  const [title, setTitle] = useState(initialDocument.title);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [words, setWords] = useState(initialDocument.wordCount);
  const [collaborators, setCollaborators] = useState<Collaborator[]>(initialDocument.collaborators);
  const [attachments, setAttachments] = useState<Attachment[]>(initialDocument.attachments);
  const [pageStyle, setPageStyle] = useState(initialDocument.pageStyle);
  const [mode, setMode] = useState<Mode>('editing');
  const [panel, setPanel] = useState<Panel>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const editorRef = useRef<Editor | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** A title typed here that the server doesn't have yet. */
  const pendingTitle = useRef<string | null>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleFocused = useRef(false);

  const saveTitle = useCallback(async (): Promise<boolean> => {
    if (titleTimer.current) clearTimeout(titleTimer.current);
    const next = pendingTitle.current;
    if (next === null) return true;
    const response = await fetch(`/api/documents/${docId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: next }),
      keepalive: true,
    }).catch(() => null);
    if (!response?.ok) {
      setTitleError('The new title is not saved yet.');
      return false;
    }
    if (pendingTitle.current === next) pendingTitle.current = null;
    setTitleError(null);
    return true;
  }, [docId]);

  useEffect(() => {
    const live = new LiveProvider(docId, canEdit, {
      onSaveState: (state, message) => setSave({ state, message }),
      onPeers: setPeers,
      onLostAccess: (reason) => {
        if (reason === 'signed-out') window.location.assign(`/login?next=/documents/${docId}`);
        else setLost(true);
      },
      onSync: (result) => {
        setSynced(true);
        setPageStyle((current) =>
          JSON.stringify(current) === JSON.stringify(result.pageStyle) ? current : result.pageStyle,
        );
        if (result.access !== access) window.location.reload();
        if (pendingTitle.current === null && !titleFocused.current) setTitle(result.title);
      },
    });
    setProvider(live);

    const onPageHide = () => {
      live.sendFinal();
      void saveTitle();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (live.hasUnsavedChanges) event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void live.flush();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('keydown', onKeyDown);
      void saveTitle();
      // Leaving by any route, including the browser's Back button, sends what is still unsaved.
      live.destroy();
      setProvider(null);
      setSynced(false);
    };
  }, [access, canEdit, docId, saveTitle]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menuOpen]);

  const closePanel = useCallback(() => setPanel(null), []);
  const handleReady = useCallback((editor: Editor | null) => {
    editorRef.current = editor;
  }, []);
  const handleImageAdded = useCallback((image: Attachment) => setAttachments((list) => [image, ...list]), []);

  function openPanel(next: Panel) {
    setMenuOpen(false);
    setPanel(next);
  }

  function changeTitle(value: string) {
    setTitle(value);
    pendingTitle.current = value;
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => void saveTitle(), 500);
  }

  function finishTitle() {
    titleFocused.current = false;
    if (!title.trim()) changeTitle('Untitled document');
    void saveTitle();
  }

  async function saveBeforeLeaving(): Promise<boolean> {
    const results = await Promise.all([provider?.flush() ?? true, saveTitle()]);
    return results.every(Boolean);
  }

  /** Replaces the whole text for everyone, after keeping a copy of what was there. */
  async function replaceContent(html: string) {
    const editor = editorRef.current;
    if (!editor || !provider) throw new Error('The document is still loading. Try again in a moment.');
    if (!(await provider.flush())) throw new Error('Your latest changes are not saved yet. Try again when you are online.');
    const response = await fetch(`/api/documents/${docId}/versions`, { method: 'POST' });
    if (!response.ok) throw new Error('A backup copy could not be saved, so nothing was replaced.');
    editor.commands.setContent(html, true);
    setPanel(null);
  }

  async function importIntoDraft(preview: ImportPreview) {
    const response = await fetch(`/api/documents/${docId}/prepare-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html: preview.html, pageStyle: preview.pageStyle }),
    });
    const data = (await response.json().catch(() => null)) as { html?: string; error?: string } | null;
    if (!response.ok || data?.html === undefined) throw new Error(data?.error ?? 'That file could not be imported.');
    await replaceContent(data.html);
  }

  async function deleteDocument() {
    setDeleting(true);
    setDeleteError(null);
    const response = await fetch(`/api/documents/${docId}`, { method: 'DELETE' }).catch(() => null);
    if (!response?.ok) {
      setDeleteError('The document could not be deleted. Check your connection and try again.');
      setDeleting(false);
      return;
    }
    window.location.assign('/');
  }

  if (lost) {
    return (
      <main className="message-page">
        <h1>You can no longer open this document</h1>
        <p>It was deleted, or its owner removed your access.</p>
        <Link href="/" className="btn btn--primary">
          Go to your documents
        </Link>
      </main>
    );
  }

  const editing = canEdit && mode === 'editing';
  const problem = save.state === 'error' || save.state === 'offline' ? (save.message ?? null) : titleError;

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div className="workspace-bar">
          <Link href="/" className="icon-btn" aria-label="Back to documents" title="Back to documents">
            <ArrowLeft size={20} />
          </Link>
          <div className="workspace-title">
            <input
              value={title}
              onChange={(event) => changeTitle(event.target.value)}
              onFocus={() => {
                titleFocused.current = true;
              }}
              onBlur={finishTitle}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              readOnly={!canEdit}
              aria-label="Document title"
              maxLength={160}
              data-testid="doc-title"
            />
            <p className="workspace-meta">
              {canEdit ? (
                <span className={`save save--${save.state}`} data-testid="save-status">
                  {SAVE_LABELS[save.state]}
                </span>
              ) : (
                <span className="save">View only</span>
              )}
              <span>{words.toLocaleString()} words</span>
              {!isOwner ? <span className="wide-only">Shared by {owner.name}</span> : null}
            </p>
          </div>
          <PeoplePresent peers={peers} currentUserId={currentUser.id} />
          <div className="workspace-actions">
            {canEdit ? (
              <select
                className="tool-select mode-select"
                aria-label="Mode"
                value={mode}
                onChange={(event) => setMode(event.target.value as Mode)}
              >
                <option value="editing">Editing</option>
                <option value="viewing">Viewing</option>
              </select>
            ) : null}
            <button type="button" className="btn btn--quiet" onClick={() => openPanel('files')}>
              <Paperclip size={17} aria-hidden="true" />
              <span className="wide-only">Files</span>
              {attachments.length > 0 ? <span className="count">{attachments.length}</span> : null}
            </button>
            <button type="button" className="btn btn--primary" aria-label="Share document" onClick={() => openPanel('share')}>
              Share
            </button>
            <div className="menu-anchor" ref={menuRef}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMenuOpen((value) => !value)}
                aria-label="More document actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <MoreVertical size={20} />
              </button>
              {menuOpen ? (
                <div className="menu" role="menu" aria-label="Document actions">
                  {editing ? (
                    <>
                      <button type="button" role="menuitem" className="menu-item" onClick={() => openPanel('import')}>
                        <FileUp size={17} aria-hidden="true" />
                        Import file into draft
                      </button>
                      <button type="button" role="menuitem" className="menu-item" onClick={() => openPanel('history')}>
                        <History size={17} aria-hidden="true" />
                        Version history
                      </button>
                    </>
                  ) : null}
                  <a
                    role="menuitem"
                    className="menu-item"
                    href={`/api/documents/${docId}/export?format=md`}
                    download
                    onClick={() => setMenuOpen(false)}
                  >
                    <FileDown size={17} aria-hidden="true" />
                    Export as Markdown
                  </a>
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      window.print();
                    }}
                  >
                    <Printer size={17} aria-hidden="true" />
                    Print or save as PDF
                  </button>
                  {isOwner ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item menu-item--danger"
                      onClick={() => openPanel('delete')}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                      Delete document
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <AccountMenu user={currentUser} accounts={accounts} beforeLeave={saveBeforeLeaving} compact />
          </div>
        </div>
      </header>

      {problem ? (
        <div className="strip strip--error" role="alert">
          <span>{problem}</span>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => void saveBeforeLeaving()}>
            Try again
          </button>
        </div>
      ) : null}
      {!canEdit ? (
        <div className="strip viewer-banner" role="status">
          <span>
            You can read this document and download its files. To edit, ask {owner.name} for access.
          </span>
        </div>
      ) : null}

      {pageStyle ? <style>{pageStyleSheet(pageStyle, '.workspace-paper')}</style> : <h1 className="print-title">{title}</h1>}
      <div className={pageStyle ? 'paper workspace-paper' : undefined}>
      {provider && synced ? (
        <EditorPane
          docId={docId}
          provider={provider}
          canEdit={editing}
          currentUser={currentUser}
          onReady={handleReady}
          onWords={setWords}
          onImageAdded={handleImageAdded}
        />
      ) : (
        // The saved text shows at once, before the live connection is ready.
        <>
          {editing ? <div className="toolbar-wrap toolbar-wrap--loading" aria-hidden="true" /> : null}
          <div className="desk" aria-busy="true">
            <div className="outline" />
            <main className="page">
              <div className="doc-prose" dangerouslySetInnerHTML={{ __html: initialDocument.contentHtml }} />
            </main>
          </div>
        </>
      )}

      </div>

      {panel === 'files' ? (
        <FilesDrawer
          docId={docId}
          attachments={attachments}
          access={access}
          currentUser={currentUser}
          onAttachmentsChange={setAttachments}
          onClose={closePanel}
        />
      ) : null}
      {panel === 'share' ? (
        <ShareDialog
          docId={docId}
          ownerName={owner.name}
          collaborators={collaborators}
          access={access}
          currentUser={currentUser}
          onCollaboratorsChange={setCollaborators}
          onClose={closePanel}
        />
      ) : null}
      {panel === 'import' ? <ImportDialog mode="replace" onClose={closePanel} onConfirm={importIntoDraft} /> : null}
      {panel === 'history' ? <HistoryDialog docId={docId} onRestore={replaceContent} onClose={closePanel} /> : null}
      {panel === 'delete' ? (
        <Modal
          title={`Delete “${title.trim() || 'Untitled document'}”?`}
          description="Its files and version history go too, and everyone you shared it with loses access. This can't be undone."
          onClose={closePanel}
          closeDisabled={deleting}
          size="sm"
          footer={
            <>
              <button type="button" className="btn btn--quiet" onClick={closePanel} disabled={deleting}>
                Keep document
              </button>
              <button type="button" className="btn btn--danger" onClick={() => void deleteDocument()} disabled={deleting}>
                {deleting ? <Spinner size={16} /> : null}
                Delete document
              </button>
            </>
          }
        >
          {deleteError ? (
            <div className="alert alert--error" role="alert">
              {deleteError}
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}
