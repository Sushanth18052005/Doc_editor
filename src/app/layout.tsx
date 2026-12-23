import type { Metadata, Viewport } from 'next';
import { Literata, Schibsted_Grotesk } from 'next/font/google';
import type { ReactNode } from 'react';

import './globals.css';

const sans = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

// Drawn for long reading on screens, so it is used for document text only.
const reading = Literata({
  subsets: ['latin'],
  variable: '--font-reading',
  style: ['normal', 'italic'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Ajaia Docs',
  description:
    'Write documents together, live.',
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${reading.variable}`}>
      <body>{children}</body>
    </html>
  );
}
