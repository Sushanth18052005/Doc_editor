import type { PageStyle } from './editor/css';

export type ShareRole = 'editor' | 'viewer';

export type AccessLevel = 'owner' | ShareRole | 'none';

export interface User {
  id: string;
  name: string;
  email: string;
  title: string;
  color: string;
}

export interface DocumentSummary {
  id: string;
  title: string;
  excerpt: string;
  owner: User;
  access: AccessLevel;
  /** Other people who have this document open right now. */
  present: Pick<User, 'id' | 'name' | 'color'>[];
  updatedAt: string;
  createdAt: string;
  updatedBy: Pick<User, 'id' | 'name' | 'color'> | null;
  collaboratorCount: number;
  attachmentCount: number;
  wordCount: number;
}

export interface Collaborator {
  userId: string;
  name: string;
  email: string;
  title: string;
  color: string;
  role: AccessLevel;
  shareId: string | null;
  sharedAt: string | null;
}

export interface Attachment {
  id: string;
  documentId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: Pick<User, 'id' | 'name' | 'color'>;
}

export interface DocumentDetail {
  id: string;
  title: string;
  contentHtml: string;
  pageStyle: PageStyle | null;
  owner: User;
  access: AccessLevel;
  version: number;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: Pick<User, 'id' | 'name' | 'color'> | null;
  collaborators: Collaborator[];
  attachments: Attachment[];
}

export interface DocumentListResult {
  owned: DocumentSummary[];
  shared: DocumentSummary[];
}

export interface ImportPreview {
  title: string;
  html: string;
  sourceFilename: string;
  sourceType: 'txt' | 'md' | 'docx';
  pageStyle: PageStyle | null;
  skipped: string[];
  wordCount: number;
}

export interface Peer {
  clientId: number;
  userId: string;
  name: string;
  color: string;
  cursor: Record<string, unknown> | null;
  typing: boolean;
}

export interface SyncResult {
  seq: number;
  /** Base64-encoded Yjs updates. */
  updates: string[];
  peers: Peer[];
  access: AccessLevel;
  title: string;
  pageStyle: PageStyle | null;
  updatedAt: string;
  updatedByName: string | null;
}

export interface DocumentVersion {
  id: string;
  wordCount: number;
  createdAt: string;
  replacedBy: string | null;
}
