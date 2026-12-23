import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { DocumentWorkspace } from '@/components/editor/DocumentWorkspace';
import { getSessionUser, listUsers } from '@/server/auth';
import { getDocumentForUser } from '@/server/documents';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Document | Ajaia Docs',
};

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/documents/${id}`)}`);
  }

  const document = await getDocumentForUser(id, user.id);
  if (!document) {
    notFound();
  }
  const accounts = await listUsers();

  return <DocumentWorkspace initialDocument={document} currentUser={user} accounts={accounts} />;
}
