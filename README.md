<p align="center">
  <a href="https://stagistic.com">
    <img src="apps/marketing/public/favicon.svg" alt="Stagistic logo" width="96" height="96">
  </a>
</p>

<h1 align="center">Stagistic Editor</h1>

<h3 align="center">A free, open-source script editor built for theatre and musicals</h3>

<p align="center">
  <a href="https://editor.stagistic.app"><b>Open the editor</b></a> ·
  <a href="https://stagistic.com/download"><b>Download for Mac</b></a> ·
  <a href="https://stagistic.com">Website</a> ·
  <a href="https://stagistic.com/editor/syntax">Stagistic Syntax</a> ·
  <a href="LICENSE">MIT licence</a>
</p>

---

Your play is not a screenplay with the camera removed. Most script software is built for film: `INT./EXT.`, shots and cuts. Stagistic Editor is built around the way theatre actually works — acts, scenes, characters, stage directions, lyrics and music cues — and exports a correctly formatted, print-ready PDF.

It runs in your browser (the Web app) or as the **Mac app** (Apple silicon, macOS 15 or later; [download](https://stagistic.com/download), [docs](https://docs.stagistic.com/mac-app/)). It needs no account and stores your scripts locally: in your browser, or on your Mac.

<p align="center">
  <img src="docs/images/mac-app.webp" alt="Stagistic Editor Mac app with the structure panel and a musical number with lyrics" width="100%">
</p>

# Features

### Playwriting structure

- **Dedicated blocks** for acts, scene headings, character cues, dialogue, stage directions, lyrics and notes — each with its own formatting and behaviour
- **Stage directions** inline within dialogue or as standalone blocks, with tagged characters
- **Live outline** of acts and scenes — jump to any scene, reorder scenes, group them into acts, collapse scenes
- **Automatic numbering** of scenes and musical numbers

### Characters

- **Character catalogue** built directly from your script
- **Colours and highlighting** of each character's appearances
- **Groups and ensembles**, alternate names, safe renaming across the whole script
- **Simultaneous dialogue** for two or more characters speaking together
- **Vocal ranges** and linking several characters to one actor

### Musical theatre

- **Lyrics** as a first-class block type, toggled against dialogue with a shortcut
- **Music catalogue** of songs and instrumentals
- **Music cues** placed in the script, with the covered passage highlighted up to the end of the number
- **Score PDFs** attached to individual musical numbers

### Writing flow

- **Configurable formatting** — page format, title page, headers and footers, and per-block indentation, alignment, emphasis and casing
- **Keyboard shortcuts** and a configurable "next block" flow
- **Comments** — discussion threads anchored to text or whole blocks, shown in the margin or beside the script
- **Search** within the script

### Export

- **Print-ready PDF** with a live preview
- **Integrated score export** — script and attached score PDFs merged into one document with continuous page numbering
- **Contents and character list** options (scenes, musical numbers, character ordering)

### Your data

- **Local-first** — scripts live in your browser or, in the Mac app, on your Mac, with automatic backups; no account or sign-in
- **Backups** — download a `.stagistic` (script) or `.stepkg` (script + metadata + assets) file and import it again at any time
- **Open format** — [Stagistic Syntax](https://stagistic.com/editor/syntax), a readable plain-text format for plays and musicals

# Roadmap

- **Cloud sync** — optional and free; today the Web app and the Mac app keep separate libraries
- **Mobile and tablet support** — the editor currently needs a screen at least 1000 px wide
- **Production apps** — tools for directors, stage managers and production teams, working from the same script

# Development

Requirements: **Node.js ≥ 24.12**, **pnpm ≥ 11**. Tasks run through [moon](https://moonrepo.dev).

```bash
pnpm install
moon run web:dev        # editor app
moon run marketing:dev  # stagistic.com website
```

Checks:

```bash
moon run root:typecheck
moon run root:lint
moon run root:test
moon run <project>:test-browser   # app-core, app-routes, editor, ui, web
```

Dead-code analysis (`.fallowrc.json`) is run manually with `npx fallow`; it is not part of lint.

### Repository layout

| Path                                       | Contents                                      |
| ------------------------------------------ | --------------------------------------------- |
| `apps/web`                                 | The editor app (editor.stagistic.app)         |
| `apps/marketing`                           | The website (stagistic.com), built with Astro |
| `apps/docs`                                | The documentation (docs.stagistic.com)        |
| `apps/desktop`                             | The Mac app (Tauri)                           |
| `packages/editor`                          | The script editor (Tiptap / ProseMirror)      |
| `packages/script`                          | Script document model and Stagistic Syntax    |
| `packages/script-pagination`               | Page layout of the script                     |
| `packages/export`                          | PDF export                                    |
| `packages/stepkg`                          | `.stepkg` package format                      |
| `packages/db`                              | Local database (PGlite + Drizzle)             |
| `packages/app-core`, `packages/app-routes` | App state and screens                         |
| `packages/ui`                              | Shared UI components and design tokens        |

### Releases

Every Release ships the Web app and the Mac app together. Steps from `release-prepare` to a published Mac app (signing, tag, smoke test, go-live): [docs/releasing/runbook.md](docs/releasing/runbook.md). Credentials: [docs/releasing/credentials.md](docs/releasing/credentials.md).

# Contributing

Bug reports, ideas and pull requests are welcome. Please open an [issue](https://github.com/littlewall/stagistic/issues) first for larger changes.

# About

Stagistic is made by [Milan Zítka](https://github.com/littlewall) — a software developer with more than 15 years of experience and an author of musicals. I built it for my own writing, and I'm offering it free to the whole theatre community, because the ability to write for the stage shouldn't depend on paying for basic software.

# Licence

[MIT](LICENSE)

<sub>Stagistic is an independent project and is not affiliated with, sponsored by, or endorsed by Final Draft or any other script software. All product names are property of their respective owners.</sub>
