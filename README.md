<p align="center"><img src="assets/logo.svg" width="120" alt="Bellbeam logo"/></p>

# Bellbeam

PDF markup, takeoff and live collaboration for general contractors on macOS, with Claude built in.

![Bellbeam](docs/app-0.2.png)

## Run it

```bash
npm install
```

```bash
npm start
```

`npm start` builds and opens the desktop app. `npm run dev` serves the same UI in a browser for development, and `npm run dist` produces a `.dmg` in `release/` (run it on a Mac). Every push to `main` also builds an unsigned `.dmg` through GitHub Actions; download it from the run's artifacts.

## What it does

| Area | Details |
|---|---|
| Viewer | Multi-page PDFs, zoom to cursor (⌘-scroll / pinch), fit width/page, pan (Space or H), drag-and-drop open |
| Markup | Pen, highlighter, line, arrow, rectangle, ellipse, polygon, polyline, revision cloud, text, callout, note, 14 review stamps, eraser |
| Measure | Calibrate from a known dimension, architectural / engineering / metric scale presets, per-page scales, length, polylength, area (with perimeter), volume, angle, count |
| Symbols | 317 searchable symbols in 17 trade categories |
| Find similar | Box one drawn symbol and Bellbeam finds every matching one across the set (any 90° rotation) and marks them for the takeoff |
| Takeoff & estimate | Totals by subject, unit costs per subject, extended costs and an estimate total; CSV export |
| Budget | Original budget, change-order log (pending / approved / rejected), revised budget and pending exposure |
| Revision compare | Load an older revision as a reference; changed areas are clouded and overlaid (green = added, red = removed) |
| Sheet links | Reads sheet numbers from title blocks and hyperlinks every cross-reference; links are saved as real PDF links |
| Documents | Turn any markup into a numbered RFI, change order request, punch item, field work order or NCR PDF with a snapshot of the location and field photos |
| Reference documents | Keep spec books and old revisions beside the set for Claude to read and cross-check |
| Markups list | Sortable, filterable table of every markup with measurement, status, author and date; CSV export |
| Editing | Select, multi-select, marquee, move, vertex handles, nudge, copy/paste, duplicate, undo/redo, status workflow |
| Files | Save draws markups into the PDF so any viewer shows them, and keeps them editable when reopened in Bellbeam. Work is also autosaved on the device and can be resumed after a crash |
| Claude | In-app chat panel, plus a connector so Claude Desktop can drive the app |
| Collaboration | Live sessions through a relay you host: shared PDF, markups, scales, costs and cursors |
| Field mode | Big-button touch layout for iPad and iPhone in the browser: punch pins with trade, description, dictation and photos |

### Symbol catalog

Electrical (power, switches, lighting), low voltage & security, fire alarm, fire protection, plumbing (fixtures, valves & piping), HVAC, architectural, structural, site & civil, site logistics & safety, punch & QA, document control, and arrows. Search matches names, trade abbreviations and synonyms ("gfi", "rtu", "piv", "outlet"), and every placed symbol is counted by name in the markups list. The catalog is `src/symbols.ts`; adding a symbol is one line.

### Claude

Open the Claude tab, add an Anthropic API key (stored encrypted on the Mac, never exposed to the page), and ask in plain language:

- "Auto-takeoff: count every receptacle across the set and mark each one"
- "Compare against the older revision and tell me what changed, by trade"
- "Cross-check the spec reference against the drawing notes and cloud conflicts"
- "Draft an RFI for the selected markup and save it"

Claude works through the tools in `src/assistant.ts` (view pages, read and search text, place markups and symbols, visual search, revision compare, documents, unit costs, change orders, sheet links). Results that come from reading an image are estimates; Claude marks each item so they can be checked.

### Claude Desktop

With Bellbeam running, Claude Desktop can use the same tools. Add this to Claude Desktop's MCP configuration, with the path to your clone:

```json
{ "mcpServers": { "bellbeam": { "command": "node", "args": ["/path/to/Bellbeam/mcp/server.mjs"] } } }
```

The connector talks to the app over a localhost-only port protected by a per-launch token in `~/.bellbeam/bridge.json`.

### Live sessions and field devices

```bash
npm run build && npm run relay
```

The relay syncs sessions and also serves the app, so an iPad or iPhone on the same network can open `http://<that-machine>:8787/` and join with the session code. Use "Add to Home Screen" to install it. The relay keeps sessions in memory only and has no accounts or access control yet, so run it on a trusted network. Offline caching and dictation need the relay to be reached over HTTPS (put it behind a reverse proxy with a certificate); photos, markups and on-device autosave work over plain HTTP.

## Tests

```bash
npm run build && npm test
```

Drives the built app in Chromium: drawing and measuring, symbol search, Claude's tools, visual search, revision compare, costs, documents, PDF links, save/reopen, autosave recovery, a two-window live session and a touch-tablet punch item. `node test/mcp.cjs` launches the desktop app and exercises the Claude Desktop connector. Both need `playwright` installed.

## Layout

```
electron/      desktop shell (window, menus, file dialogs, Claude API calls, Claude Desktop bridge)
mcp/           Claude Desktop connector
server/        session relay
src/           the app: viewer.ts, draw.ts, symbols.ts, geometry.ts, analysis.ts, exportpdf.ts, paperwork.ts, assistant.ts, collab.ts, main.ts
test/          end-to-end smoke test
```

## Known gaps

- Markups are drawn into page content rather than written as native PDF annotations, so other apps show them but cannot edit them individually. Saved files carry a copy of the original PDF so Bellbeam can.
- No OCR, so text search, sheet links and spec reading need PDFs with real text; scanned sheets only work through Claude looking at the image.
- Find similar and revision compare work on pixels. Symbols at odd angles or scales are missed, and revisions must be the same sheet size and not shifted.
- Field mode is a web app, not a native iOS app; there is no background sync while offline, only on-device autosave.
- No page thumbnails yet.
- The `.dmg` is unsigned; macOS will ask you to right-click → Open the first time.
- Bellbeam is an independent project and is not affiliated with Bluebeam, Inc.
