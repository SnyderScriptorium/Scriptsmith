# ScriptSmith

ScriptSmith is an offline-first writing studio designed specifically for writers.

## Principles

- Offline-first
- No AI
- No required account
- No required subscription
- Manuscripts remain on the writer's computer unless the writer chooses otherwise
- Real local files, not browser `localStorage`
- Writer-focused tools built on a stable document foundation

## Foundation

The first foundation is a Tauri desktop application with a vanilla HTML/CSS/JavaScript frontend and a Rust desktop layer. Tauri officially supports a JavaScript frontend with a Rust backend and native desktop packaging. The project follows Tauri's standard `src` + `src-tauri` structure.

## What ScriptSmith is today

- Android app (APK) and desktop builds, offline-first
- Writing editor with chapters, characters, worlds, timeline, notes,
  prologue/epilogue, and page layout tools
- Local ScriptSmith JSON document format with native open/save/export
- Optional free account (Supabase): manuscripts and settings sync between
  phone and computer. Sign in on any device and pick up where you left off.
  Every account's work is fully separate and protected by database-level
  Row Level Security. Sync on save, on reconnect, and every 5 minutes.
- Deletions propagate across devices; edit conflicts keep both versions.
- Optional website sync: push/pull chapters to a Snyder Scriptorium
  Manuscript Studio via a sync token from the website admin.
- In-app updater: the app checks snyderscriptorium.com for new builds and
  installs them. CI builds every push to main and publishes the APK to the
  `beta` GitHub release automatically.
- Word and character counts, autosave with a writer-chosen interval
  (30 seconds to 10 minutes), backups, and autosave recovery.

## Development

Install Node.js and Rust/Tauri prerequisites first. Then:

```bash
npm install
npm run tauri dev
```

For a production build:

```bash
npm run tauri build
```

## Roadmap

1. Stabilize the document/editor engine.
2. Add robust project and manuscript storage.
3. Add chapters and scenes.
4. Add writer tools: characters, worldbuilding, timeline, research, plotting.
5. Add version history and backups.
6. Add import/export formats.
7. Add publishing and manuscript formatting tools.

AI is intentionally outside the ScriptSmith product scope.
