'use client';

import { Check, Copy, Link2, Trash2, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';

import type { AccessLevel, Collaborator, ShareRole, User } from '@/lib/types';

import { Avatar } from '../Avatar';
import { Spinner } from '../Feedback';
import { Modal } from '../Modal';

export function ShareDialog({
  docId,
  ownerName,
  collaborators,
  access,
  currentUser,
  onCollaboratorsChange,
  onClose,
}: {
  docId: string;
  ownerName: string;
  collaborators: Collaborator[];
  access: AccessLevel;
  currentUser: User;
  onCollaboratorsChange: (next: Collaborator[]) => void;
  onClose: () => void;
}) {
  const canManage = access === 'owner';
  const [users, setUsers] = useState<User[] | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [newRole, setNewRole] = useState<ShareRole>('editor');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [shareUrl] = useState(() => (typeof window === 'undefined' ? '' : window.location.href));

  useEffect(() => {
    let active = true;
    fetch('/api/users')
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | { users?: User[]; error?: string }
          | null;
        if (!response.ok || !data?.users) {
          throw new Error(data?.error ?? 'Could not load teammates.');
        }
        if (active) setUsers(data.users);
      })
      .catch((loadError) => {
        if (active) setUsersError(loadError instanceof Error ? loadError.message : 'Could not load teammates.');
      });
    return () => {
      active = false;
    };
  }, []);

  const collaboratorIds = useMemo(() => new Set(collaborators.map((c) => c.userId)), [collaborators]);
  const available = useMemo(
    () => (users ?? []).filter((candidate) => !collaboratorIds.has(candidate.id)),
    [users, collaboratorIds],
  );
  const effectiveSelectedId =
    selectedUserId && available.some((candidate) => candidate.id === selectedUserId)
      ? selectedUserId
      : (available[0]?.id ?? '');

  async function addShare(event: FormEvent) {
    event.preventDefault();
    if (!effectiveSelectedId || busyKey) return;
    setBusyKey('add');
    setError(null);
    setNotice(null);
    try {
      const target = available.find((candidate) => candidate.id === effectiveSelectedId);
      const response = await fetch(`/api/documents/${docId}/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: effectiveSelectedId, role: newRole }),
      });
      const data = (await response.json().catch(() => null)) as
        | { collaborators?: Collaborator[]; error?: string }
        | null;
      if (!response.ok || !data?.collaborators) {
        throw new Error(data?.error ?? 'Could not share the document.');
      }
      onCollaboratorsChange(data.collaborators);
      setNotice(`Shared with ${target?.name ?? 'teammate'} as ${newRole === 'editor' ? 'an editor' : 'a viewer'}.`);
      setSelectedUserId('');
    } catch (shareError) {
      setError(shareError instanceof Error ? shareError.message : 'Could not share the document.');
    } finally {
      setBusyKey(null);
    }
  }

  async function updateRole(collaborator: Collaborator, role: ShareRole) {
    if (busyKey) return;
    setBusyKey(`role:${collaborator.userId}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/documents/${docId}/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: collaborator.userId, role }),
      });
      const data = (await response.json().catch(() => null)) as
        | { collaborators?: Collaborator[]; error?: string }
        | null;
      if (!response.ok || !data?.collaborators) {
        throw new Error(data?.error ?? 'Could not update access.');
      }
      onCollaboratorsChange(data.collaborators);
      setNotice(`${collaborator.name} can now ${role === 'editor' ? 'edit' : 'only view'} this document.`);
    } catch (roleError) {
      setError(roleError instanceof Error ? roleError.message : 'Could not update access.');
    } finally {
      setBusyKey(null);
    }
  }

  async function removeCollaborator(collaborator: Collaborator) {
    if (!collaborator.shareId || busyKey) return;
    setBusyKey(`remove:${collaborator.userId}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/documents/${docId}/shares/${collaborator.shareId}`, {
        method: 'DELETE',
      });
      const data = (await response.json().catch(() => null)) as
        | { collaborators?: Collaborator[]; error?: string }
        | null;
      if (!response.ok || !data?.collaborators) {
        throw new Error(data?.error ?? 'Could not remove access.');
      }
      onCollaboratorsChange(data.collaborators);
      setNotice(`${collaborator.name} no longer has access.`);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Could not remove access.');
    } finally {
      setBusyKey(null);
    }
  }

  async function copyLink() {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(shareUrl || window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(true);
    }
  }

  return (
    <Modal
      title="Share this document"
      description={
        canManage
          ? 'Choose who can edit and who can only read. Changes apply right away, even while they have it open.'
          : `${ownerName} owns this document. Only the owner can change who has access.`
      }
      onClose={onClose}
      size="md"
      footer={
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="share-link-row">
        <div className="share-link-input">
          <Link2 size={15} aria-hidden="true" />
          <input value={shareUrl} readOnly aria-label="Document link" onFocus={(event) => event.target.select()} />
        </div>
        <button type="button" className="btn btn--quiet" onClick={() => void copyLink()}>
          {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <p className="field-help share-link-help">
        {copyError
          ? 'Copy failed in this browser. Select the link and copy it manually.'
          : 'A link only opens the document for teammates who already have access.'}
      </p>

      {canManage ? (
        <form className="share-add" onSubmit={(event) => void addShare(event)}>
          <label className="field-label" htmlFor="share-person">
            Add a teammate
          </label>
          <div className="share-add-row">
            <select
              id="share-person"
              value={effectiveSelectedId}
              onChange={(event) => setSelectedUserId(event.target.value)}
              disabled={!users || available.length === 0 || busyKey !== null}
            >
              {!users && !usersError ? <option value="">Loading teammates…</option> : null}
              {users && available.length === 0 ? <option value="">Everyone already has access</option> : null}
              {available.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}, {candidate.title}
                </option>
              ))}
            </select>
            <select
              aria-label="Access level for new teammate"
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as ShareRole)}
              disabled={busyKey !== null}
            >
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!effectiveSelectedId || busyKey !== null}
            >
              {busyKey === 'add' ? <Spinner size={15} /> : <UserPlus size={16} aria-hidden="true" />}
              Share
            </button>
          </div>
          {usersError ? (
            <p className="field-error" role="alert">
              {usersError}
            </p>
          ) : null}
        </form>
      ) : null}

      <div className="share-people">
        <div className="share-people-head">
          <span className="field-label">People with access</span>
          <span className="count">{collaborators.length}</span>
        </div>
        <ul className="share-list">
          {collaborators.map((collaborator) => {
            const isOwner = collaborator.role === 'owner';
            const isSelf = collaborator.userId === currentUser.id;
            const roleBusy = busyKey === `role:${collaborator.userId}`;
            const removeBusy = busyKey === `remove:${collaborator.userId}`;
            const canRemove = canManage && !isOwner && collaborator.shareId;
            return (
              <li key={collaborator.userId} className="share-person">
                <Avatar name={collaborator.name} color={collaborator.color} size="md" />
                <div className="share-person-copy">
                  <strong>
                    {collaborator.name}
                    {isSelf ? <span className="you-tag">You</span> : null}
                  </strong>
                  <span>
                    {collaborator.email}
                  </span>
                </div>
                <div className="share-person-actions">
                  {isOwner ? (
                    <span className="badge badge--owner">Owner</span>
                  ) : canManage ? (
                    <>
                      <select
                        className="role-select"
                        aria-label={`Access for ${collaborator.name}`}
                        value={collaborator.role}
                        onChange={(event) =>
                          void updateRole(collaborator, event.target.value as ShareRole)
                        }
                        disabled={busyKey !== null}
                      >
                        <option value="editor">Can edit</option>
                        <option value="viewer">Can view</option>
                      </select>
                      {roleBusy ? <Spinner size={14} /> : null}
                      {canRemove ? (
                        <button
                          type="button"
                          className="icon-btn icon-btn--danger"
                          onClick={() => void removeCollaborator(collaborator)}
                          disabled={busyKey !== null}
                          aria-label={`Remove ${collaborator.name}'s access`}
                          title="Remove access"
                        >
                          {removeBusy ? <Spinner size={15} /> : <Trash2 size={16} />}
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <span className={`badge ${collaborator.role === 'editor' ? 'badge--shared' : 'badge--neutral'}`}>
                      {collaborator.role === 'editor' ? 'Can edit' : 'Can view'}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {error ? (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="alert alert--success" role="status">
          <Check size={15} aria-hidden="true" />
          {notice}
        </div>
      ) : null}
    </Modal>
  );
}
