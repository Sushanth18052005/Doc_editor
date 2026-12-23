# Architecture note

## What I prioritized

1. **Never losing text.** Everything else in an editor depends on this.
2. **Working together.** Sharing is only convincing if two people can use a document at the same time.
3. **Easy review.** One command to run, no accounts to create, and free hosting.

## Overview

| Part | Choice |
|---|---|
| App | Next.js: pages and API in one project |
| Editor | TipTap |
| Live merging | Yjs |
| Storage | SQLite locally, Turso (hosted SQLite) in production |

Access rules live in `src/lib/access.ts` and are checked on the server for every request. The interface only hides what the server would refuse.

## How live editing works

1. The browser turns each edit into a small Yjs update.
2. `src/lib/editor/live-provider.ts` sends it to `/api/documents/:id/sync`. The same request reports the cursor position and returns everyone else's changes.
3. `src/server/collab.ts` checks access, adds the update to a log, and refreshes the document's HTML copy. Lists, search and export read that copy.

Yjs merges simultaneous edits, so there are no "someone else changed this" warnings. An earlier version used version numbers and asked people to choose whose copy to keep. This replaced it.

Details that matter:

- **Unsent edits stay queued** until the server confirms them. They are also sent when someone leaves the page or switches account.
- **The server converts a document to the live format once.** If two browsers each did it, merging them would duplicate the text.
- **Names on cursors come from the signed-in session,** not from the browser, so nobody can pose as someone else.
- **HTML is cleaned on the server** after every change. Unsafe links and image addresses are also blocked in the editor.

## How Word files keep their look

`src/lib/docx/` reads the file directly and works out each paragraph's final style the way Word does: defaults, then styles, then direct formatting. An earlier version used a library that kept structure but dropped fonts, colors and spacing.

The result is normal document content with a small, checked set of styles (`src/lib/editor/css.ts`), so it stays editable and safe. If a file is too unusual, import falls back to structure only.

## Main tradeoff: short requests instead of WebSockets

The browser checks for changes about every 0.6 seconds when others are present, and every 2.5 seconds when alone. This runs on ordinary serverless hosting with no extra service. The cost is a delay of about half a second and more requests per open document. With many simultaneous editors I would move to WebSockets. Only the provider and the sync route would change.

## What I left out

- **Real sign-in:** simulated accounts make sharing quicker to review.
- **Comments and suggestions:** live editing and version history were more useful for this scope.
- **Separate file storage:** files are kept in the database, which is simple but would not suit heavy use.

## Next 2 to 4 hours

1. Comments attached to selected text.
2. Offline edits that survive closing the tab.
3. Real accounts and invitations by email.
4. Object storage for files and pictures.
