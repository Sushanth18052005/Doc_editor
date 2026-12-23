# AI workflow note

> Draft based on the project's actual history. Please check it and put it in your own words before submitting.

## Tools

- **Kilo Code with DeepSeek V4.1 Flash** built the first version: database, API, access rules, first interface and first tests.
- **Claude Code (Claude Opus 5.6)** reviewed that version several times. It then fixed the bugs, built live editing, redesigned the interface and extended the tests.

## Where AI sped things up

- Setting up the project, API routes and seed data.
- Independent review: one model checking another's work found problems its own tests missed.
- Recording the walkthrough: a script drove the real app, and a computer voice read the narration.
- Writing two-person browser tests, which are slow to do by hand.

## What was changed or rejected

- **First interface:** replaced. The cream background, serif headings and small capital labels looked like a generic template.
- **Conflict warnings:** replaced with live merging, so nobody has to choose whose text to keep.
- **Account switching:** a change made to satisfy a lint rule left the previous person's documents on screen. The existing test passed because it only checked the name.
- **Import:** "R&D" became `R&amp;D`, link text disappeared, and Word underlining was lost. The first test checked that the underlined words existed, not that they were underlined.
- **Word import:** rewritten after comparing it with a PDF made by Word itself. The first version looked nothing like the original.

## How it was checked

- Unit tests for access rules, import, simultaneous edits and damaged data.
- Browser tests with two signed-in people, run repeatedly. Repeating them showed that Ctrl+Home did not work in the editor.
- An automated accessibility check on the main screens.
- A side-by-side comparison of a real Word file with Word's own PDF of it.
- Manual checks with a dropped connection, and a database created by the earlier version.
