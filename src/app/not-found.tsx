import Link from 'next/link';

import { Brand } from '@/components/BrandMark';

export default function NotFound() {
  return (
    <main className="message-page">
      <Brand />
      <h1>You can&apos;t open this document</h1>
      <p>It may have been deleted, or this account doesn&apos;t have access. If someone sent you the link, ask them to share it with you.</p>
      <Link href="/" className="btn btn--primary">
        Go to your documents
      </Link>
    </main>
  );
}
