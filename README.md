<p align="center"><img src="assets/logo.svg" width="120" alt="Bellbeam logo"/></p>

# Bellbeam

PDF markup, takeoff and live collaboration for general contractors on macOS, with Claude built in.

![Bellbeam](docs/app.png)

## Run it

```bash
npm install
```

```bash
npm start
```

`npm start` builds and opens the desktop app. `npm run dev` serves the same UI in a browser for development, and `npm run dist` produces a `.dmg` in `release/` (run it on a Mac). Every push to `main` also builds an unsigned `.dmg` through GitHub Actions; download it from the run's artifacts.

## What is in 0.1

| Area | Details |
|---|---|
| Viewer | Multi-page PDFs, zoom to cursor (⌘-scroll / pinch), fit width/page, pan (Space or H), drag-and-drop open |
| Markup | Pen, highlighter, line, arrow, rectangle, ellipse, polygon, polyline, revision cloud, text, callout, note, 14 review stamps, eraser |
| Measure | Calibrate from a known dimension, architectural / engineering / metric scale presets, per-page scales, length, polylength, area (with perimeter), volume, angle, count |
| Symbols | 317 searchable symbols in 17 trade categories (see below) |
| Markups list | Sortable, filterable table of every markup with measurement, status, author and date; takeoff totals by subject; CSV export |
| Editing | Select, multi-select, marquee, move, vertex handles, nudge, copy/paste, duplicate, undo/redo, status workflow |
| Files | Save draws markups into the PDF so any viewer shows them, and keeps them editable when reopened in Bellbeam. Export a flattened copy without the editable data |
| Claude | Chat panel that reads sheets, searches text, places markups and symbols, sets scales and totals takeoffs |
| Collaboration | Live sessions through a relay you host: shared PDF, markups, scales and cursors |

### Symbol catalog

Electrical (power, switches, lighting), low voltage & security, fire alarm, fire protection, plumbing (fixtures, valves & piping), HVAC, architectural, structural, site & civil, site logistics & safety, punch & QA, document control, and arrows. Search matches names, trade abbreviations and synonyms ("gfi", "rtu", "piv", "outlet"), and every placed symbol is counted by name in the markups list. The catalog is `src/symbols.ts`; adding a symbol is one line.

### Claude

Open the Claude tab, add an Anthropic API key (stored encrypted on the Mac, never exposed to the page), and ask in plain language: "find every GFCI note and cloud it", "read the title block and set the scale", "build a punch list from the markups". Claude works through tools defined in `src/assistant.ts`: `get_document_info`, `view_page`, `get_page_text`, `find_text`, `list_markups`, `add_markups`, `update_markups`, `delete_markups`, `search_symbols`, `set_scale`, `get_takeoff`, `go_to`. Counts taken from an image are estimates; Claude marks each item so they can be checked.

### Live sessions

```bash
npm run relay
```

Run the relay on a machine everyone can reach, then use the Session tab: one person starts a session with a PDF open, others join with the code and receive the PDF and all markups. The relay keeps sessions in memory only and has no accounts or access control yet, so run it on a trusted network.

## Tests

```bash
npm run build && npm test
```

Drives the built app in Chromium: drawing and measuring with the mouse, symbol search, Claude's tools, save/reopen, undo, and a two-window live session. Needs `playwright` installed.

## Layout

```
electron/      desktop shell (window, menus, file dialogs, Claude API calls)
server/        session relay
src/           the app: viewer.ts, draw.ts, symbols.ts, geometry.ts, exportpdf.ts, assistant.ts, collab.ts, main.ts
test/          end-to-end smoke test
```

## Known gaps

- Markups are drawn into page content rather than written as native PDF annotations, so other apps show them but cannot edit them individually. Saved files carry a copy of the original PDF so Bellbeam can.
- No OCR for scanned sheets, sheet compare/overlay, batch hyperlinks, or page thumbnails yet.
- The `.dmg` is unsigned; macOS will ask you to right-click → Open the first time.
- Bellbeam is an independent project and is not affiliated with Bluebeam, Inc.
