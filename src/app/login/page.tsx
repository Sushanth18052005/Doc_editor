import { redirect } from 'next/navigation';

import { Brand } from '@/components/BrandMark';
import { LoginForm } from '@/components/LoginForm';
import { safeNextPath } from '@/lib/navigation';
import { getSessionUser, listUsers } from '@/server/auth';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(typeof params.next === 'string' ? params.next : undefined);

  const user = await getSessionUser();
  if (user) redirect(nextPath);

  const accounts = await listUsers();
  const [first, second, third] = accounts;
  const ink = (person?: { color: string }) => ({ '--person': person?.color }) as React.CSSProperties;

  return (
    <main className="login">
      <section className="login-panel">
        <Brand />
        <LoginForm accounts={accounts} nextPath={nextPath} />
      </section>
      <section className="login-desk" aria-hidden="true">
        <div className="login-page">
          <p className="login-doc-title">Q1 Launch Brief</p>
          <p>
            We are launching Atlas
            <span className="caret" style={ink(first)}>
              <span className="caret-flag">{first?.name.split(' ')[0]}</span>
            </span>{' '}
            to a small group of design partners in March.
          </p>
          <p>
            The goal is to earn <mark>five honest reference customers</mark>
            <span className="caret" style={ink(second)}>
              <span className="caret-flag">{second?.name.split(' ')[0]}</span>
            </span>{' '}
            before we widen access.
          </p>
          <p className="login-typing" style={ink(third)}>
            <span>Every part of this should serve that.</span>
          </p>
        </div>
      </section>
    </main>
  );
}
