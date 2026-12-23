'use client';

import Link from 'next/link';

import { Brand } from '@/components/BrandMark';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="message-page">
      <Brand />
      <h1>This page didn&apos;t load</h1>
      <p>Your saved documents are not affected. Try again, or go back to your documents.</p>
      <div className="button-row">
        <button type="button" className="btn btn--primary" onClick={reset}>
          Try again
        </button>
        <Link href="/" className="btn btn--quiet">
          Go to your documents
        </Link>
      </div>
    </main>
  );
}
