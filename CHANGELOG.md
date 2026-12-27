# Changelog

The section for the version in `package.json` becomes the release notes users see in the update popup.

## 1.5.0
- Report a bug or request a feature: click the bug icon in the toolbar (or Help → Report a Bug or Request a Feature…). Bellbeam takes a picture of its window, you choose Bug or Feature and describe it, and it goes straight to the developer. You can leave the picture out, and add your email if you want a reply.
- Reports written without a connection are kept and sent later.

## 1.4.0
More JobTread, plus a step-by-step guide (JobTread tab → How to use this)
- Save to the job's Plans: choose "Files and Plans" when saving and each sheet becomes a plan, named by sheet number and carrying its scale. Saving again adds a new version to the same plans.
- Price the takeoff from your JobTread catalog: items named like a catalog item get its unit cost, and stay linked to it when added to the job budget.
- To-dos created from markups are pinned on the job's plan at the markup's location, and "Update to-do status from JobTread" marks finished ones Completed.
- Add a daily log with notes and the day's field photos.
- Post a note to the job for your own team.
- RFIs, change requests and punch items can be put straight into the job's files.

## 1.3.1
- The macOS keychain password prompt no longer appears every time Bellbeam opens. It now appears only if you have saved a Claude or JobTread key, and only at the moment that key is first used (opening the JobTread tab, saving to a job, or sending a message to Claude).
- Bellbeam now opens filling the screen.
- The toolbar fits on one row on a 1440-wide window: Scale and Hide markups are more compact, and Keyboard shortcuts moved into the ⚙ menu and the Help menu.

## 1.3.0
- Fixed: saving or sending to JobTread failed with "JobTread did not return an upload address". Saving a drawing to its job, sending a copy or a report, adding takeoff to the budget and creating to-dos now complete and confirm properly.
- New: after each update, Bellbeam shows a short "What's new" note the first time it opens. You can reopen it from Help → What's New.

## 1.2.0
- Save to JobTread: on a drawing linked to a JobTread job, Save (⌘S) now saves the marked-up PDF into the job's files. The first save asks for the file name, folder, and whether later saves replace your previous save or are kept as numbered versions; after that, ⌘S just saves. Save As still makes a copy on this computer.
- Drawings opened from JobTread save back to their job by default. The original drawing in JobTread is never changed or removed.
- Circle tool (O): drawn from the centre out and always perfectly round, with diameter and circumference shown. Holding Shift also makes an Ellipse round and a Rectangle square.
- Field mode is back in plain sight: a Field mode button in the toolbar, on the start screen, in the View menu, and on ⇧⌘M. The same button switches back to Desk mode.

## 1.1.0
JobTread integration (new JobTread tab on the right)
- Connect with a JobTread grant key, then search your jobs and open a job's PDF drawings straight into Bellbeam.
- Send the marked-up PDF, or a markup report, back to the job's files, into the folder you choose.
- Add takeoff quantities to the job budget as one new group, with your JobTread units, cost code and cost type.
- Turn markups into JobTread to-dos on the job. Filter the Markups list first to send only punch items or one trade.
- Claude can search your JobTread jobs and open a job's drawings when you ask.
- Bellbeam only ever adds to JobTread. It never changes or deletes what is already there.

## 1.0.0
Speed and sharpness on large drawings
- Zooming in deep on big sheets is now sharp: the part of the sheet you are looking at is drawn at full resolution, up to 1600%.
- Large sets use far less memory: pages you have scrolled past release their images.
- Zoom stays locked on the spot under the pointer, and each mouse-wheel click zooms by a steady step. New preference: let the plain mouse wheel zoom.
- Drawings that do not embed their fonts now display with the correct text.

New tools
- Find text in the whole document (⌘F), with every hit highlighted.
- Snapping: new points snap onto the corners of existing markups, so shapes close and measurements chain exactly. Hold ⌥ to turn it off.
- Legend: a live key of everything counted and measured on a sheet, with totals.
- Markup report: a printable PDF of markups with a snapshot of each location. Filter the list first for a punch list, one trade or one status.
- Right-click menu on markups and on the page: duplicate, copy to all pages, bring forward or back, set status, create an RFI or punch item.
- Comments and replies on any markup.
- "Subject" for new markups, so counts and measurements are filed under your own names (for example "Type A fixture").
- Hide or show all markups, Print, recent files on the start screen, preferences, and a keyboard shortcut sheet.

Reliability
- Bellbeam warns before closing a window with unsaved changes.
- Password-protected PDFs open after asking for the password.
- Saving or exporting now reports a clear message if it cannot finish, instead of failing silently.
- Live sessions: someone who joins while the drawing is still uploading now receives it.
- Claude: a failed or interrupted request no longer breaks the rest of the conversation.
- Highlighter no longer hides the text underneath, on screen or in the saved PDF.
- CSV exports open correctly in Excel, including symbols such as ².
- The toolbar wraps on smaller windows so no buttons are cut off.

## 0.4.0
- Document tabs: opening or dropping a PDF now opens it in its own tab instead of replacing what you had open. Drag tabs to reorder; ⌘W closes a tab.
- Pages sidebar with thumbnails: drag pages to reorder, and rotate, duplicate, delete, or copy a page to a new document.
- Drop a PDF onto the Pages sidebar (or use Insert PDF) to add its pages to the open document.
- Combine tabs joins every open document into one.
- Custom stamps: create your own text stamps (with optional name and date line) or image stamps from a logo, signature or seal. They are saved in Bellbeam and available in every document.
- Crash recovery now restores every open document.

## 0.3.1
- Sidebars can be resized by dragging their edge; tools, symbols and forms reflow to fit the new width.
- Sidebars collapse with a click on the edge handle, by dragging them shut, or with ⌘[ and ⌘].
- The markups list can be dragged taller or shorter.
- Panel sizes are remembered between launches.

## 0.3.0
- Bellbeam now checks for updates on launch and every few hours, and from the app menu: Bellbeam → Check for Updates…
- Updates download and install inside the app, then Bellbeam reopens on the new version.
- Releases include builds for Apple Silicon and Intel Macs.

## 0.2.0
- Find similar, revision compare, costs and budget, RFI and other documents, sheet links, reference documents, field mode, Claude Desktop connector.

## 0.1.0
- First version: PDF markup, measurement, symbol catalog, markups list, Claude panel, live sessions.
