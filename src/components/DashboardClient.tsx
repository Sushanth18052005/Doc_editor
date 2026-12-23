'use client';

import { FileUp, Paperclip, Plus, Search, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { formatShortDate } from '@/lib/format';
import type { DocumentListResult, DocumentSummary, ImportPreview, User } from '@/lib/types';

import { AccountMenu } from './AccountMenu';
import { Avatar } from './Avatar';
import { Brand } from './BrandMark';
import { Spinner } from './Feedback';
import { ImportDialog } from './ImportDialog';
import { RemoveDialog } from './RemoveDialog';

type Filter = 'all' | 'owned' | 'shared';

const REFRESH_MS = 5_000;
const ACCESS_LABELS = { owner: 'Owner', editor: 'Can edit', viewer: 'View only', none: 'No access' } as const;

function matches(doc: DocumentSummary, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return !needle || [doc.title, doc.excerpt, doc.owner.name].some((value) => value.toLowerCase().includes(needle));
}

interface RowActions {
  selected: Set<string>;
  onSelect: (id: string, range: boolean) => void;
  onRemove: (doc: DocumentSummary) => void;
}

function DocumentRow({ doc, selected, onSelect, onRemove }: { doc: DocumentSummary } & RowActions) {
  const names = doc.present.map((person) => person.name.split(' ')[0]);
  return (
    <li className={selected.has(doc.id) ? 'doc-item doc-item--selected' : 'doc-item'}>
      <input
        type="checkbox"
        className="doc-check"
        checked={selected.has(doc.id)}
        // Shift+click selects everything in between.
        onClick={(event) => onSelect(doc.id, event.shiftKey)}
        onChange={() => {}}
        aria-label={`Select ${doc.title}`}
      />
      <Link href={`/documents/${doc.id}`} className="doc-row">
        <span className="doc-row-main">
          <span className="doc-row-title">{doc.title}</span>
          <span className="doc-row-excerpt">{doc.excerpt || 'Nothing written yet'}</span>
        </span>
        <span className="doc-row-present">
          {doc.present.length > 0 ? (
            <>
              {doc.present.slice(0, 3).map((person) => (
                <Avatar key={person.id} name={person.name} color={person.color} size="xs" />
              ))}
              <span>{names.length === 1 ? `${names[0]} is in here` : `${names.length} people in here`}</span>
            </>
          ) : null}
          {doc.attachmentCount > 0 ? (
            <span className="doc-row-files" title={`${doc.attachmentCount} attached`}>
              <Paperclip size={14} aria-hidden="true" />
              <span className="sr-only">Files attached: </span>
              {doc.attachmentCount}
            </span>
          ) : null}
        </span>
        <span className="doc-row-owner">
          {doc.access === 'owner'
            ? doc.collaboratorCount > 0
              ? `Shared with ${doc.collaboratorCount}`
              : 'Only you'
            : doc.owner.name}
        </span>
        <span className={`access access--${doc.access}`}>{ACCESS_LABELS[doc.access]}</span>
        <time className="doc-row-date" dateTime={doc.updatedAt}>
          {formatShortDate(doc.updatedAt)}
        </time>
      </Link>
      <button
        type="button"
        className="icon-btn icon-btn--danger doc-remove"
        onClick={() => onRemove(doc)}
        aria-label={doc.access === 'owner' ? `Delete ${doc.title}` : `Remove ${doc.title} from your list`}
        title={doc.access === 'owner' ? 'Delete' : 'Remove from your list'}
      >
        {doc.access === 'owner' ? <Trash2 size={17} /> : <X size={18} />}
      </button>
    </li>
  );
}

function DocumentSection({
  title,
  docs,
  empty,
  ...actions
}: { title: string; docs: DocumentSummary[]; empty: string } & RowActions) {
  return (
    <section className="doc-section" aria-label={title}>
      <h2>{title}</h2>
      {docs.length > 0 ? (
        <ul className="doc-list">
          {docs.map((doc) => (
            <DocumentRow key={doc.id} doc={doc} {...actions} />
          ))}
        </ul>
      ) : (
        <p className="doc-empty">{empty}</p>
      )}
    </section>
  );
}

export function DashboardClient({
  user,
  accounts,
  initialDocs,
}: {
  user: User;
  accounts: User[];
  initialDocs: DocumentListResult;
}) {
  const router = useRouter();
  const [docs, setDocs] = useState(initialDocs);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<DocumentSummary[] | null>(null);
  const lastSelected = useRef<string | null>(null);

  // Keeps the list and "who's in here" current, including after the browser's Back button.
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      const response = await fetch('/api/documents').catch(() => null);
      if (!response?.ok) return;
      const next = (await response.json()) as DocumentListResult;
      if (active) setDocs(next);
    };
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    const onVisible = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const create = useCallback(
    async (input: { title: string; contentHtml?: string; pageStyle?: ImportPreview['pageStyle'] }) => {
      const response = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = (await response.json().catch(() => null)) as { document?: { id: string }; error?: string } | null;
      if (!response.ok || !data?.document) throw new Error(data?.error ?? 'The document could not be created. Try again.');
      router.push(`/documents/${data.document.id}`);
    },
    [router],
  );

  async function createBlank() {
    setCreating(true);
    setError(null);
    try {
      await create({ title: 'Untitled document' });
    } catch (createError) {
      setError(
        createError instanceof TypeError || !(createError instanceof Error)
          ? 'The document could not be created. Check your connection and try again.'
          : createError.message,
      );
      setCreating(false);
    }
  }

  const importFile = (preview: ImportPreview) => create({ title: preview.title, contentHtml: preview.html, pageStyle: preview.pageStyle });

  const searching = query.trim() !== '';
  const owned = docs.owned.filter((doc) => matches(doc, query));
  const shared = docs.shared.filter((doc) => matches(doc, query));
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: docs.owned.length + docs.shared.length },
    { id: 'owned', label: 'Yours', count: docs.owned.length },
    { id: 'shared', label: 'Shared with you', count: docs.shared.length },
  ];

  const visible = [...(filter === 'shared' ? [] : owned), ...(filter === 'owned' ? [] : shared)];
  const chosen = visible.filter((doc) => selected.has(doc.id));

  function select(id: string, range: boolean) {
    const from = visible.findIndex((doc) => doc.id === lastSelected.current);
    const to = visible.findIndex((doc) => doc.id === id);
    const ids =
      range && from >= 0 ? visible.slice(Math.min(from, to), Math.max(from, to) + 1).map((doc) => doc.id) : [id];
    const add = !selected.has(id);
    lastSelected.current = id;
    setSelected((current) => {
      const next = new Set(current);
      ids.forEach((item) => (add ? next.add(item) : next.delete(item)));
      return next;
    });
  }

  function handleRemoved(ids: string[]) {
    const gone = new Set(ids);
    const keep = (doc: DocumentSummary) => !gone.has(doc.id);
    setDocs((current) => ({ owned: current.owned.filter(keep), shared: current.shared.filter(keep) }));
    setSelected((current) => new Set([...current].filter((id) => !gone.has(id))));
  }

  const actions: RowActions = { selected, onSelect: select, onRemove: (doc) => setRemoving([doc]) };

  return (
    <div className="dash">
      <header className="dash-head">
        <Brand />
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search documents"
            aria-label="Search documents"
          />
        </div>
        <AccountMenu user={user} accounts={accounts} />
      </header>
      <main className="dash-body">
        <div className="dash-top">
          <h1 className="dash-title">Documents</h1>
          <div className="button-row">
            <button type="button" className="btn btn--quiet" onClick={() => setImportOpen(true)}>
              <FileUp size={18} aria-hidden="true" />
              Import file
            </button>
            <button type="button" className="btn btn--primary" onClick={() => void createBlank()} disabled={creating}>
              {creating ? <Spinner size={16} /> : <Plus size={18} aria-hidden="true" />}
              New document
            </button>
          </div>
        </div>
        <div className="filters" role="group" aria-label="Filter documents">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              className="filter"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              <span>{item.label}</span> {item.count}
            </button>
          ))}
        </div>
        {error ? (
          <div className="alert alert--error" role="alert">
            {error}
          </div>
        ) : null}
        {filter !== 'shared' ? (
          <DocumentSection
            title="Your documents"
            docs={owned}
            {...actions}
            empty={searching ? 'None of your documents match.' : 'Start a new document, or import a Word, Markdown or text file.'}
          />
        ) : null}
        {filter !== 'owned' ? (
          <DocumentSection
            title="Shared with you"
            docs={shared}
            {...actions}
            empty={searching ? 'No shared documents match.' : 'Documents other people share with you will show up here.'}
          />
        ) : null}
      </main>
      {chosen.length > 0 ? (
        <div className="selection-bar" role="region" aria-label="Selected documents">
          <strong aria-live="polite">{chosen.length} selected</strong>
          <button type="button" className="btn btn--sm" onClick={() => setSelected(new Set(visible.map((doc) => doc.id)))}>
            Select all
          </button>
          <button type="button" className="btn btn--sm" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <button type="button" className="btn btn--sm btn--marker" onClick={() => setRemoving(chosen)}>
            <Trash2 size={16} aria-hidden="true" />
            {chosen.every((doc) => doc.access !== 'owner') ? 'Remove from list' : 'Delete'}
          </button>
        </div>
      ) : null}
      {removing ? <RemoveDialog docs={removing} onRemoved={handleRemoved} onClose={() => setRemoving(null)} /> : null}
      {importOpen ? (
        <ImportDialog mode="create" onClose={() => setImportOpen(false)} onConfirm={importFile} />
      ) : null}
    </div>
  );
}
