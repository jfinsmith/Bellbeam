<p align="center"><img src="assets/logo.svg" width="120" alt="Bellbeam logo"/></p>

# Bellbeam

PDF markup, takeoff and live collaboration for general contractors on macOS, with Claude built in.

![Bellbeam](docs/app-1.0.png)

**Who it is for:** project managers, project engineers and superintendents who review drawings and track issues; estimators doing counts and measured takeoff; and trade contractors and designers answering markups. It runs natively on Mac, works on large drawing sets, and keeps a recovery copy of your work as you go.

## Install on a Mac

1. Open the [latest release](https://github.com/jfinsmith/Bellbeam/releases/latest).
2. Under **Assets**, download the `.dmg` for your Mac:
   - `Bellbeam-<version>-arm64.dmg` for Apple Silicon (M1 or later)
   - `Bellbeam-<version>-x64.dmg` for Intel

   Not sure which? Apple menu → About This Mac. "Chip: Apple M…" means Apple Silicon; "Processor: Intel" means Intel.
3. Open the `.dmg` and drag **Bellbeam** into **Applications**.
4. Open Bellbeam from Applications. Bellbeam is not yet signed with an Apple Developer ID, so macOS blocks the first launch:
   - macOS 15 (Sequoia) and later: click **Done** on the warning, open **System Settings → Privacy & Security**, scroll to the message about Bellbeam and click **Open Anyway**.
   - macOS 14 and earlier: Control-click (right-click) Bellbeam in Applications, choose **Open**, then **Open** again.

   If macOS says the app is damaged, run this once in Terminal and open it again:

   ```bash
   xattr -cr /Applications/Bellbeam.app
   ```

You only do this once. After that, Bellbeam updates itself.

## Updates

Bellbeam checks GitHub for a newer release when it starts and every four hours, and on demand from **Bellbeam → Check for Updates…**. When one is available a popup shows the version and what changed:

1. Click **Update now**. The update downloads inside the app and is checked against the checksum GitHub publishes for it.
2. Click **Restart now**. Bellbeam saves your open work, closes, replaces itself and reopens on the new version. Choose **Resume** on the start screen to pick your drawing back up.

Bellbeam must be in the Applications folder (not run from the `.dmg`) to update itself. If it cannot, the popup offers the download page instead.

### "What's new" after an update

The first time Bellbeam opens after an update it shows a short "What's new" note, which can be reopened from **Help → What's New**. The note is written once per release, during the GitHub build, by Claude Haiku from that version's `CHANGELOG.md` section, so every user sees the same text and nobody needs an API key of their own.

To turn this on, add an Anthropic API key as a repository secret named `ANTHROPIC_API_KEY` (GitHub → the repository → Settings → Secrets and variables → Actions → New repository secret). Without the secret, or if the call fails or returns something unusable, the note is the changelog bullets exactly as written. The build log says which was used.

### Publishing an update (maintainers)

1. Bump `version` in `package.json` and add a `## <version>` section to `CHANGELOG.md`; that section is what users see in the popup.
2. Push to `main`. GitHub Actions builds the Apple Silicon and Intel apps and publishes them as release `v<version>`. Installed copies offer it within four hours, or immediately on next launch.

Pushes that do not change the version build the app but do not publish a release.

## Features

**Documents and pages**
- Tabs for working on several PDFs at once; drag to reorder, ⌘W to close
- Pages sidebar with thumbnails: drag to reorder, rotate, duplicate, delete, or copy a page to a new document; markups follow their pages
- Drop a PDF on the Pages sidebar (or Insert PDF) to add its pages to the open document; drop it on the drawing to open it in a new tab
- Combine tabs joins every open document into one

**Viewing**
- Multi-page PDF sets with zoom to the pointer (⌘-scroll, pinch, or the mouse wheel if you prefer), fit width / fit page, pan
- Sharp at any zoom on large sheets, up to 1600%; pages off screen are released so big sets stay responsive
- Find text across the whole document (⌘F) with highlighted hits
- Password-protected PDFs open after a password prompt
- Hide or show all markups; print through Preview
- Resizable, collapsible sidebars and markups list (drag the edges; ⌘[ and ⌘] toggle); contents reflow to fit
- Sheet index read from title blocks, with automatic hyperlinks between sheets that are saved as real PDF links

**Markup**
- Pen, highlighter, line, arrow, rectangle, ellipse, circle (always perfectly round, with diameter and circumference), polygon, polyline, revision cloud, text, callout, note, eraser; Shift makes a rectangle square or an ellipse round
- 14 review stamps (Approved, Revise & Resubmit, For Construction, As-Built, …)
- Custom stamps saved in the app: your own wording with an optional name/date line, or an image such as a logo, signature or seal
- 317 searchable trade symbols in 17 categories
- Colour, fill, line width, opacity and font size per markup; subject and status workflow
- Select, multi-select, marquee, move, reshape, nudge, copy/paste, duplicate, undo/redo
- Right-click menu: duplicate, copy to all pages, bring forward or back, set status, create an RFI or punch item
- Comments and replies on any markup
- Photos attached to any markup

**Measurement and takeoff**
- Calibrate from a known dimension, or pick an architectural, engineering or metric scale; per-page scales
- Length, polylength, area with perimeter, volume, angle, count
- Points snap to the corners of existing markups so shapes close and measurements chain exactly
- Name what you are counting ("Subject") so the takeoff groups it your way
- Legend: a live key on the sheet of everything counted and measured, with totals
- Find similar: box one drawn symbol and every matching one across the set is found and counted
- Markups list: sortable, filterable, with measurement, status, author and date; CSV export that opens in Excel
- Markup report: a printable PDF of the listed markups with a snapshot of each location (punch lists, RFI logs, review comments)

**Cost and documents**
- Unit costs per takeoff subject, extended costs and estimate total; CSV export
- Budget with change-order log, revised budget and pending exposure
- Numbered RFIs, change order requests, punch items, field work orders and NCRs generated from a markup, with a snapshot of the location and field photos

**Revisions and references**
- Compare against an older revision: changed areas are clouded and overlaid (green added, red removed)
- Keep spec books and old revisions beside the set as reference documents

**JobTread**
- Connect with a grant key; search jobs and open a job's PDF drawings in a tab linked to that job
- Save (⌘S) on a linked drawing saves the marked-up PDF into the job's files
- Send a one-off copy or a markup report to the job's files
- Add takeoff quantities to the job budget as a new group, mapped to your JobTread units, cost code and cost type
- Create JobTread to-dos from markups (punch items, RFIs, review comments), without duplicates

**Claude**
- In-app chat that reads sheets, searches text, places markups and symbols, runs takeoffs, compares revisions, cross-checks specs, drafts documents and prices takeoffs
- Connector so Claude Desktop can drive the running app

**Collaboration and field**
- Live sessions through a relay you host: shared PDF, markups, scales, costs and cursors
- Field mode (toolbar button, View menu or ⇧⌘M): a big-button touch layout for iPad and iPhone in the browser, and for the Mac app; punch pins with trade, description, dictation and photos

**Files and updates**
- Saved PDFs show markups in any viewer and stay editable in Bellbeam; flattened export
- Work is autosaved on the device and can be resumed after a crash or restart; a warning appears before closing with unsaved changes
- Recent files on the start screen and in File → Open Recent
- In-app updates from GitHub Releases, with a short "What's new" note after each update

## Build from source

```bash
npm install
```

```bash
npm start
```

`npm start` builds and opens the desktop app. `npm run dev` serves the same UI in a browser for development, and `npm run dist` produces `.dmg` and `.zip` builds in `release/` (run it on a Mac).

### Symbol catalog

Electrical (power, switches, lighting), low voltage & security, fire alarm, fire protection, plumbing (fixtures, valves & piping), HVAC, architectural, structural, site & civil, site logistics & safety, punch & QA, document control, and arrows. Search matches names, trade abbreviations and synonyms ("gfi", "rtu", "piv", "outlet"), and every placed symbol is counted by name in the markups list. The catalog is `src/symbols.ts`; adding a symbol is one line.

### Claude

Open the Claude tab, add an Anthropic API key (stored encrypted on the Mac, never exposed to the page), and ask in plain language:

- "Auto-takeoff: count every receptacle across the set and mark each one"
- "Compare against the older revision and tell me what changed, by trade"
- "Cross-check the spec reference against the drawing notes and cloud conflicts"
- "Draft an RFI for the selected markup and save it"

Claude works through the tools in `src/assistant.ts` (view pages, read and search text, place markups and symbols, visual search, revision compare, documents, unit costs, change orders, sheet links). Results that come from reading an image are estimates; Claude marks each item so they can be checked.

### JobTread

Bellbeam connects to [JobTread](https://www.jobtread.com) through JobTread's API.

1. In JobTread, open your profile, choose **Grants** and create a grant. Copy the key; JobTread shows it only once, and it expires after three months without use.
2. In Bellbeam, open the **JobTread** tab on the right, click **Connect to JobTread** and paste the key. On the Mac app the key is stored encrypted and is only ever used by the app's background process; the page never sees it again.
3. Search for a job and click one of its PDFs to open it. The tab is now linked to that job. To link a drawing you opened from disk, pick the job and click **Link the open document to this job**. The link is saved with the document.

![JobTread tab](docs/jobtread.png)

**Saving to the job.** On a linked drawing, **Save (⌘S)** saves into the job's files instead of to your Mac. This is the default for drawings opened from JobTread; for a drawing opened from disk, click **Save to JobTread…** in the JobTread tab once. The first save asks for the file name, the folder, and what later saves should do:

- **Replace my previous save** keeps one current marked-up copy on the job. JobTread cannot overwrite a file's contents, so Bellbeam uploads the new copy and then removes the copy it saved before.
- **Keep every save as a separate version** adds `v2`, `v3`, … and removes nothing.

After that, ⌘S saves without asking. The saved copy keeps its markups editable when you open it from JobTread again. The original drawing is never changed or removed, and **Save As** always makes a copy on your Mac. If you would rather ⌘S saved locally for a linked drawing, click **Save to this computer instead**.

With a linked document you can also:

| Action | What it creates in JobTread |
|---|---|
| Send a one-off copy | A new file on the job, in the folder you choose. Editable (markups stay editable in Bellbeam) or flattened |
| Send markup report | A new PDF report file on the job, built from the markups currently shown in the Markups list |
| Add takeoff to the job budget | One new budget group containing an item per takeoff subject you tick, with quantity, unit, unit cost, cost code and cost type. Only measured and counted items are ticked by default |
| Create to-dos from markups | One to-do per listed markup, with the sheet, text, status and comments in its description. Markups remember their to-do, so sending again does not duplicate |

Every action shows what it will create and asks before sending. Bellbeam only adds to JobTread: it never edits existing files, budget items or tasks, and the only thing it ever removes is its own previous save of a drawing when you chose "Replace my previous save". If a budget group or to-do is not what you wanted, remove it in JobTread. What you can do depends on the permissions of the grant's user in JobTread.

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

`node test/smoke.mjs` drives the built app in Chromium: drawing and measuring, symbol search, Claude's tools, visual search, revision compare, costs, documents, PDF links, save/reopen, tabs, page reordering/rotation/insertion, combining documents, custom stamps, deep-zoom sharpness and memory release, find, snapping, legend, comments, reports, password-protected PDFs, markups on rotated sheets, the Claude chat loop with a scripted model, the JobTread flow against a test server that enforces JobTread's published schema, autosave recovery, a two-window live session and a touch-tablet punch item. `node test/whatsnew.mjs` checks the "What's new" writer against a stand-in for the Claude API. `node test/mcp.cjs` launches the desktop app and exercises the Claude Desktop connector, and `node test/update.cjs` runs the updater against a fake release server (popup, checksum rejection, download, swap, relaunch). All need `playwright`; the last two need a display (`xvfb-run -a npm test` on Linux).

## Layout

```
electron/      desktop shell (window, menus, file dialogs, Claude API calls, Claude Desktop bridge, updater)
mcp/           Claude Desktop connector
server/        session relay
src/           the app: jobtread.ts, jtqueries.ts, jobtreadui.ts, viewer.ts, draw.ts, symbols.ts, geometry.ts, analysis.ts, exportpdf.ts, paperwork.ts, assistant.ts, collab.ts, main.ts
test/          end-to-end smoke test
```

## Known gaps

- Markups made in other apps (including Bluebeam) are displayed but cannot be edited, and Bellbeam's own markups are drawn into the page rather than written as PDF annotations, so other apps show them but cannot edit them individually. Saved files carry a copy of the original PDF so Bellbeam can.
- Snapping works on existing markups, not on the lines of the drawing itself.
- One scale per page: sheets with several viewports at different scales need separate calibrations per measurement area, which is not supported yet.
- Password-protected PDFs can be opened and marked up but not saved; ask for an unprotected copy.
- No OCR, so text search, sheet links and spec reading need PDFs with real text; scanned sheets only work through Claude looking at the image.
- Find similar and revision compare work on pixels. Symbols at odd angles or scales are missed, and revisions must be the same sheet size and not shifted.
- Reordering, rotating, inserting or deleting pages cannot be undone with ⌘Z, works one page at a time, and clears sheet links (run Link sheets again). Documents are locked to one tab while a live session is running.
- JobTread: saves and sends go one way. Changes made in JobTread do not flow back into Bellbeam, to-dos are not assigned to anyone, job search may be case-sensitive, and only the 100 newest PDFs of a job are listed. Daily logs, time entries and documents (estimates, invoices) are not covered.
- The session relay has no accounts or access control; run it on a trusted network.
- Field mode is a web app, not a native iOS app; there is no background sync while offline, only on-device autosave.
- Custom stamps and preferences are stored per computer and do not sync.
- Builds are not signed with an Apple Developer ID, so macOS asks for approval on first launch, and updates are verified by checksum and bundle identity rather than by Apple signature. Signing and notarising would remove both limits.
- Bellbeam is an independent project and is not affiliated with Bluebeam, Inc.
