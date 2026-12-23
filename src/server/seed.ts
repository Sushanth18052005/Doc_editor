import type { Client, InStatement } from '@libsql/client';

import { countWords } from '@/lib/format';
import { htmlToPlainText } from '@/lib/sanitize';

export const SEED_USERS = [
  { id: 'usr_maya', name: 'Maya Chen', email: 'maya@ajaia.test', title: 'Product Lead', color: '#C8322B' },
  { id: 'usr_arun', name: 'Arun Patel', email: 'arun@ajaia.test', title: 'Staff Engineer', color: '#1766C2' },
  { id: 'usr_sofia', name: 'Sofia Reyes', email: 'sofia@ajaia.test', title: 'Product Designer', color: '#8436C9' },
  { id: 'usr_jordan', name: 'Jordan Lee', email: 'jordan@ajaia.test', title: 'Operations', color: '#0B7A53' },
] as const;

interface SeedDoc {
  id: string;
  title: string;
  ownerId: string;
  updatedBy: string;
  hoursAgo: number;
  contentHtml: string;
}

const LAUNCH_BRIEF_HTML = `
<p>We are launching <strong>Atlas</strong> — a shared workspace for teams that plan, write, and ship in one place — to a small group of design partners in March.</p>
<h2>Why this launch matters</h2>
<p>The goal is not a big-bang announcement. It is to earn <em>five honest reference customers</em> before we widen access. Every part of this brief should serve that outcome.</p>
<h2>What ships in v1</h2>
<ul>
<li><strong>Docs that stay out of the way</strong> — fast editing, reliable autosave, and clean sharing.</li>
<li><strong>Import from the files teams already use</strong> — Markdown, plain text, and Word documents.</li>
<li><strong>Lightweight access control</strong> — owner, editor, and viewer roles with clear visibility into who can do what.</li>
</ul>
<h2>Launch sequence</h2>
<ol>
<li>Week 1: Invite five design partners and personally onboard each team.</li>
<li>Week 2: Run two guided setup sessions and log every moment of friction.</li>
<li>Week 3: Ship the top three fixes, then publish a short launch note.</li>
</ol>
<blockquote>Success is not how many people sign up. It is how many teams would be disappointed if we took the product away.</blockquote>
<h2>Open questions</h2>
<ul>
<li>Should shared documents show a subtle <u>presence indicator</u> when someone else is viewing? Not in v1.</li>
<li>What is the smallest useful set of export formats? Markdown is in; PDF via print is next.</li>
</ul>
<p><em>Owner: Maya Chen · Last reviewed with Arun and Sofia</em></p>
`.trim();

const SYNC_RFC_HTML = `
<p>This RFC proposes how a document should behave when two people edit it at nearly the same time. It is deliberately <strong>not</strong> a real-time collaboration spec.</p>
<h2>Problem</h2>
<p>Two tabs or two shared editors can hold different copies of the same document. If both save blindly, the last request wins and the other person’s work disappears without warning.</p>
<h2>Proposal: versioned saves</h2>
<p>Each document carries an integer <code>version</code>. A save includes the version the editor last loaded. The server accepts the write only when the versions match, then increments the version.</p>
<ol>
<li>Client loads version 4.</li>
<li>Client edits locally and sends a save with <code>version: 4</code>.</li>
<li>If the stored version is still 4, the save lands as version 5.</li>
<li>If another save already reached version 5, the request returns <strong>409 Conflict</strong> with the latest server copy.</li>
</ol>
<h2>Client behavior on conflict</h2>
<ul>
<li>Pause autosave so the conflict cannot silently overwrite anyone.</li>
<li>Keep the local draft intact and show a calm banner explaining what happened.</li>
<li>Offer two explicit choices: <em>Load latest</em> or <em>Keep my version</em>.</li>
</ul>
<blockquote>Optimistic concurrency is not glamorous, but it turns silent data loss into a decision the user can make.</blockquote>
<h2>Non-goals</h2>
<ul>
<li>Merging character-level edits.</li>
<li>Live cursors or presence.</li>
<li>Offline reconciliation.</li>
</ul>
`.trim();

const ONBOARDING_HTML = `
<p>These are the principles we will use to judge every onboarding screen in the redesign. When a mockup is ambiguous, come back to this list.</p>
<h2>1. One job per screen</h2>
<p>A new teammate should never have to decide between two primary actions. If a screen needs two equally loud buttons, the flow is doing too much.</p>
<h2>2. Show the document, not the machinery</h2>
<p>People arrive to work on a document. Open with a real, editable example rather than an empty shell, a feature tour, or a checklist of settings.</p>
<h2>3. Make access legible</h2>
<ul>
<li>Every document says who owns it and whether it is <strong>shared</strong>.</li>
<li>Viewer and editor states look visibly different, not just disabled.</li>
<li>Sharing happens in one small panel, not a settings maze.</li>
</ul>
<h2>4. Calm defaults</h2>
<p>Autosave should feel boring. A small save status is enough; we do not need celebratory toasts after every paragraph.</p>
<blockquote>Good onboarding is mostly the absence of surprises.</blockquote>
<p><em>Working draft — comments from Maya and Arun are welcome.</em></p>
`.trim();

const PRODUCT_SYNC_HTML = `
<p><strong>Attendees:</strong> Maya, Arun, Sofia, Jordan<br><strong>Absent:</strong> none</p>
<h2>Decisions</h2>
<ul>
<li>March launch stays focused on five design partners. No public waitlist.</li>
<li>Markdown import and export ship in v1; PDF export is print-to-PDF only for now.</li>
<li>Real-time collaboration is explicitly deferred. We will use versioned autosave with conflict recovery.</li>
</ul>
<h2>Open items</h2>
<ol>
<li><strong>Arun</strong> — prototype the conflict banner and measure how often conflicts occur in testing.</li>
<li><strong>Sofia</strong> — finish the shared-document empty state and the read-only viewer banner.</li>
<li><strong>Jordan</strong> — confirm the design-partner shortlist and onboarding calendar.</li>
<li><strong>Maya</strong> — review the launch note outline before Friday.</li>
</ol>
<h2>Notes</h2>
<p>We spent most of the session on the question of what “done” means for this slice. The bar is not feature parity with Google Docs. The bar is that a reviewer can create, format, import, share, and reopen a document without hitting a dead end.</p>
`.trim();

const VENDOR_CHECKLIST_HTML = `
<p>Use this checklist for every new vendor that will handle customer data or team accounts.</p>
<h2>Before signature</h2>
<ul>
<li>Confirm the business owner and the named security contact.</li>
<li>Collect the latest security questionnaire and data processing addendum.</li>
<li>Verify data residency and subprocessors.</li>
</ul>
<h2>During onboarding</h2>
<ul>
<li>Create a shared folder for contracts and access records.</li>
<li>Assign least-privilege access and set a review date.</li>
<li>Record the renewal window in the operations calendar.</li>
</ul>
<h2>First 30 days</h2>
<ol>
<li>Check that the vendor’s first invoice matches the agreed schedule.</li>
<li>Run a short retrospective with the business owner.</li>
<li>Move the vendor from <em>onboarding</em> to <em>active</em>.</li>
</ol>
`.trim();

const SEED_DOCS: SeedDoc[] = [
  {
    id: 'doc_launch_brief',
    title: 'Q1 Launch Brief',
    ownerId: 'usr_maya',
    updatedBy: 'usr_maya',
    hoursAgo: 2,
    contentHtml: LAUNCH_BRIEF_HTML,
  },
  {
    id: 'doc_sync_rfc',
    title: 'Sync Engine RFC',
    ownerId: 'usr_arun',
    updatedBy: 'usr_arun',
    hoursAgo: 26,
    contentHtml: SYNC_RFC_HTML,
  },
  {
    id: 'doc_onboarding',
    title: 'Onboarding Redesign — Principles',
    ownerId: 'usr_sofia',
    updatedBy: 'usr_sofia',
    hoursAgo: 6,
    contentHtml: ONBOARDING_HTML,
  },
  {
    id: 'doc_product_sync',
    title: 'Product Sync — December 18',
    ownerId: 'usr_maya',
    updatedBy: 'usr_arun',
    hoursAgo: 74,
    contentHtml: PRODUCT_SYNC_HTML,
  },
  {
    id: 'doc_vendor_checklist',
    title: 'Vendor Onboarding Checklist',
    ownerId: 'usr_jordan',
    updatedBy: 'usr_jordan',
    hoursAgo: 150,
    contentHtml: VENDOR_CHECKLIST_HTML,
  },
];

const SEED_SHARES = [
  { id: 'shr_launch_arun', documentId: 'doc_launch_brief', userId: 'usr_arun', role: 'editor', daysAgo: 4 },
  { id: 'shr_launch_sofia', documentId: 'doc_launch_brief', userId: 'usr_sofia', role: 'viewer', daysAgo: 3 },
  { id: 'shr_rfc_maya', documentId: 'doc_sync_rfc', userId: 'usr_maya', role: 'editor', daysAgo: 5 },
  { id: 'shr_rfc_sofia', documentId: 'doc_sync_rfc', userId: 'usr_sofia', role: 'viewer', daysAgo: 2 },
  { id: 'shr_onboarding_maya', documentId: 'doc_onboarding', userId: 'usr_maya', role: 'viewer', daysAgo: 2 },
  { id: 'shr_sync_arun', documentId: 'doc_product_sync', userId: 'usr_arun', role: 'editor', daysAgo: 6 },
  { id: 'shr_sync_jordan', documentId: 'doc_product_sync', userId: 'usr_jordan', role: 'editor', daysAgo: 6 },
];

const SEED_ATTACHMENTS = [
  {
    id: 'att_shortlist',
    documentId: 'doc_launch_brief',
    uploadedBy: 'usr_maya',
    filename: 'design-partner-shortlist.txt',
    mimeType: 'text/plain',
    hoursAgo: 5,
    content: [
      'Design partner shortlist — working draft',
      '',
      '1. Northstar Labs — 14 people, docs-heavy product team',
      '2. Fieldnote — 9 people, remote-first editorial team',
      '3. Kite & Co. — 22 people, operations and client handoffs',
      '4. Harbor Health — 11 people, research and compliance notes',
      '5. Morrow Studio — 7 people, project briefs and reviews',
      '',
      'Next step: confirm two primary contacts per team before the March invite.',
    ].join('\n'),
  },
  {
    id: 'att_rollout',
    documentId: 'doc_sync_rfc',
    uploadedBy: 'usr_arun',
    filename: 'rollout-notes.md',
    mimeType: 'text/markdown',
    hoursAgo: 20,
    content: '# Rollout notes\n\n- Ship conflict recovery behind the same autosave path.\n- Instrument 409 responses; do not log document content.\n- Revisit real-time collaboration only after partner interviews.\n',
  },
];

export async function seedDatabase(client: Client): Promise<void> {
  const now = Date.now();
  const statements: InStatement[] = [];

  SEED_USERS.forEach((user, index) => {
    statements.push({
      sql: 'INSERT OR IGNORE INTO users (id, name, email, title, color, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [
        user.id,
        user.name,
        user.email,
        user.title,
        user.color,
        new Date(now - (40 - index) * 86400_000).toISOString(),
      ],
    });
  });

  for (const doc of SEED_DOCS) {
    const plain = htmlToPlainText(doc.contentHtml);
    const wordCount = countWords(plain);
    const updatedAt = new Date(now - doc.hoursAgo * 3600_000).toISOString();
    const createdAt = new Date(now - (doc.hoursAgo + 72) * 3600_000).toISOString();
    statements.push({
      sql: `INSERT OR IGNORE INTO documents
        (id, title, content_html, plain_text, word_count, owner_id, version, created_at, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [doc.id, doc.title, doc.contentHtml, plain, wordCount, doc.ownerId, 1, createdAt, updatedAt, doc.updatedBy],
    });
  }

  for (const share of SEED_SHARES) {
    statements.push({
      sql: 'INSERT OR IGNORE INTO document_shares (id, document_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
      args: [
        share.id,
        share.documentId,
        share.userId,
        share.role,
        new Date(now - share.daysAgo * 86400_000).toISOString(),
      ],
    });
  }

  for (const attachment of SEED_ATTACHMENTS) {
    const bytes = Buffer.from(attachment.content, 'utf8');
    statements.push({
      sql: `INSERT OR IGNORE INTO attachments
        (id, document_id, uploaded_by, filename, mime_type, size_bytes, data, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        attachment.id,
        attachment.documentId,
        attachment.uploadedBy,
        attachment.filename,
        attachment.mimeType,
        bytes.byteLength,
        bytes,
        new Date(now - attachment.hoursAgo * 3600_000).toISOString(),
      ],
    });
  }

  await client.batch(statements, 'write');
}

export const seedCounts = {
  documents: SEED_DOCS.length,
  users: SEED_USERS.length,
};
