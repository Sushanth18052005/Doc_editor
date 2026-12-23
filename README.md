# Ajaia Docs

A small document editor for teams. Several people can write in the same document at once and see each other's cursors.

**Live demo:** https://doc-editor-black.vercel.app

## Run it locally

You need Node.js 20.9 or newer. No account or paid service is required.

```bash
npm install
npm run dev
```

Open http://localhost:3000. A SQLite database with sample documents is created at `data/ajaia.db` on first run. Delete that file to start over.

For a production build, run `npm run build` and then `npm start`.

## Demo accounts

Sign-in is simulated. Pick a person on the first screen; there are no passwords.

| Person | Useful for testing |
|---|---|
| Maya Chen | Owns "Q1 Launch Brief", shared with Arun and Sofia |
| Arun Patel | Can edit "Q1 Launch Brief" |
| Sofia Reyes | Can only read "Q1 Launch Brief" |
| Jordan Lee | Has no access to it until Maya shares it |

**To see live editing:** open "Q1 Launch Brief" as Maya. In a different browser or a private window, open it as Arun. Two tabs in the same browser share one sign-in, so they show the same person.

## What works

- **Writing:** fonts, sizes, colors, headings, bold, italic, underline, strikethrough, highlight, alignment, lists, quotes, code, links, tables and pictures. Changes save automatically.
- **Working together:** live edits, named cursors, who's here, who's typing, and undo that only affects your own changes. The document list shows who is inside each document.
- **Files:** import `.txt`, `.md` and `.docx` (up to 3 MB) as a new document or into an existing one. Word files keep their fonts, sizes, colors, spacing, lists, tables, pictures and page margins. Attach PDF, image, TXT, MD, DOCX, CSV, XLSX or ZIP files (up to 4 MB).
- **Sharing:** the owner chooses who can edit or only read. Changes apply to people who already have the document open.
- **Reading and links:** switch between Editing and Viewing. Ctrl+click opens a link while editing.
- **Managing documents:** select several (Shift+click for a range) and delete them together. Documents shared with you can be taken off your list.
- **Outline and history:** jump between headings, and restore earlier versions.
- **Export:** Markdown, or PDF through the print dialog.

## Known limits

- Word import leaves out headers, footers, footnotes, text boxes, shapes, equations and multi-column layout, and says so in the preview.
- Pages scroll continuously. Page breaks set in the Word file are shown, but text does not flow onto new pages by itself.
- Fonts appear only if the reader's device has them. Otherwise a similar font is used.
- Live changes usually arrive in about half a second, because the app checks for updates instead of holding a connection open.
- Offline typing is kept while the tab stays open, but not if it is closed before reconnecting.
- A document can hold about 1 MB of text and formatting, not counting pictures.

## Tests

```bash
npm test                              # access rules, import, live merging
npx playwright install chromium       # once
npm run test:e2e                      # full flows in a real browser, including two people editing
npm run lint && npm run typecheck
```

Tests use their own temporary databases.

## Deploy to Vercel

Vercel does not keep local files, so it needs a hosted database. [Turso](https://turso.tech) has a free plan and uses the same SQLite format.

1. Create a Turso database, and copy its URL and token.
2. Import this project into Vercel.
3. Add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` as environment variables, then deploy.

`vercel.json` runs the app in Mumbai (`bom1`), next to the demo database. Change it to the region closest to yours, because every save makes several database calls.

Tables and sample data are created on the first visit. A `Dockerfile` is included for hosts with a persistent disk; it keeps its database in the `/data` volume.
