import { redirect } from 'next/navigation';

import { DashboardClient } from '@/components/DashboardClient';
import { getSessionUser, listUsers } from '@/server/auth';
import { listDocumentsForUser } from '@/server/documents';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  const [accounts, documents] = await Promise.all([listUsers(), listDocumentsForUser(user.id)]);

  // The key resets the page when the account changes, so one person's list never shows for another.
  return <DashboardClient key={user.id} user={user} accounts={accounts} initialDocs={documents} />;
}
