# Using Bellbeam with JobTread

This guide walks through every JobTread feature in Bellbeam, in the order you would use them on a job. The same steps are in the app: **JobTread tab → How to use this**.

**The short version:** connect once, open a drawing from a job, mark it up, press ⌘S and it is saved back to the job.

## What Bellbeam does in JobTread

| You do this in Bellbeam | This appears in JobTread |
|---|---|
| Save a linked drawing (⌘S) | A marked-up PDF in the job's **Files**, and optionally each sheet in the job's **Plans** |
| Send a one-off copy / markup report | A PDF in the job's Files |
| Add takeoff to the job budget | One new group in the job's **Budget**, one item per takeoff line |
| Create to-dos from markups | One **To-Do** per markup, pinned on the plan when the sheet is in Plans |
| Add a daily log | A **Daily Log** on the job, with photos if you choose |
| Post a note to the job | A message on the job, visible to your own team only |
| Create an RFI, change request or punch item | The PDF in the job's Files |

Bellbeam only adds. It never edits or deletes what is already in JobTread, with two narrow exceptions that you choose: a plan gets a **new version** when you save a sheet again, and Bellbeam removes **its own previous save** of a drawing if you picked "Replace my previous save".

Information also comes back from JobTread: job and file lists, your units, cost codes and cost types, catalog prices, and whether to-dos are done.

## 1. Connect (once per computer)

1. In JobTread, click your profile, choose **Grants**, and create a grant. Copy the key. JobTread shows it once, and it stops working after three months without use.
2. In Bellbeam, open the **JobTread** tab on the right and click **Connect to JobTread**.
3. Paste the key and click OK.
4. If you belong to more than one company, choose it under **Company**.

The key is stored encrypted on your Mac. macOS may ask for your Mac login password the first time Bellbeam reads it after an update; choose **Always Allow**.

Bellbeam can do whatever that JobTread user is allowed to do. If JobTread refuses something, Bellbeam shows JobTread's message; it is usually a permission that user does not have.

To disconnect, click **Disconnect from JobTread** at the bottom of the tab. This removes the key from the computer.

## 2. Open a drawing from a job

1. In the JobTread tab, type part of the job name, job number or customer name in the search box.
2. Click the job.
3. Click one of its PDFs.

The drawing opens in its own tab, linked to that job. The tab's panel now shows **This document's job**.

**Already have the PDF on your Mac?** Open it the normal way, find the job in the JobTread tab, click the job, then click **Link the open document to this job**.

The link is saved inside the drawing, so reopening it later remembers the job.

## 3. Save back to the job

Press **⌘S**.

The first time, Bellbeam asks four things:

| Question | What to choose |
|---|---|
| **File name in JobTread** | Defaults to the drawing's name plus "(marked up)" |
| **Folder in the job** | Any folder the job already has, or none |
| **Show it in JobTread under** | **Files only**, or **Files and Plans** (see section 4) |
| **When you save again** | **Replace my previous save** keeps one current copy. **Keep every save as a separate version** adds v2, v3… and removes nothing |

After that, ⌘S saves straight to the job with no questions. To change the answers later, click **Options…** in the JobTread tab.

Good to know:

- JobTread cannot overwrite a file, so every save uploads a new copy. With "Replace", Bellbeam uploads the new copy first and only then removes the copy it saved before.
- The original drawing you opened is never changed or removed.
- The saved copy keeps its markups editable. Open it from JobTread again and carry on.
- **Save As (⇧⌘S)** always makes a copy on your Mac.
- To make ⌘S save to your Mac for a linked drawing, click **Save to this computer instead**.

## 4. Put sheets in the job's Plans

Choose **Files and Plans** when saving (or under **Options…**).

- Each sheet becomes a plan in the job's **Plans** area.
- Plans are named by sheet number (A-101, S-201…) when Bellbeam can read it from the title block; otherwise by the file name and page number.
- The scale you set in Bellbeam is sent with each plan.
- Saving again adds a **new version** to the same plans. JobTread keeps the earlier versions.
- If the job already has a plan with the same name, Bellbeam adds a version to that plan and does not create a duplicate.

Tip: set the scale and check the sheet numbers (Pages tab → **Link sheets** reads them) before the first save, so the plans are named and scaled correctly.

## 5. Price the takeoff from your JobTread catalog

1. Measure and count on the drawing as usual.
2. Give each item the **same name as the catalog item** in JobTread. That name is the markup's **Subject**: select the markup and edit Subject in Properties, or set Subject under "Defaults for new markups" before you draw.
3. In the JobTread tab, click **Price the takeoff from the JobTread catalog**.

Bellbeam fills in the unit cost for every item whose name matches a catalog item exactly, and lists the ones that did not match so you can rename them and click again. See the result under **Markups → Takeoff & estimate**.

## 6. Add the takeoff to the job budget

1. Click **Add takeoff to the job budget…**.
2. Tick the items to send. Only things you measured or counted are ticked to begin with.
3. On each line, check the name, the JobTread unit and the unit cost.
4. Optionally choose one **Cost code** and **Cost type** for all lines. Leave them on the first choice to use each catalog item's own code and type.
5. Click **Add to job budget**.

JobTread gets one new group named "Takeoff – drawing – date" with one item per line. Items priced from the catalog stay linked to their catalog item and keep its selling price. Nothing already in the budget is changed. If the group is not what you wanted, delete it in JobTread.

## 7. Turn markups into to-dos

1. In the **Markups** list at the bottom, type a filter so only the markups you want are listed. For a punch list, type `punch`.
2. In the JobTread tab, click **Create to-dos from markups…**.
3. Check the list and confirm.

Each listed markup becomes one to-do on the job. The description carries the sheet, the markup's text, status and comments. If that sheet is in the job's Plans (section 4), the to-do is also pinned on the plan at the markup's location.

Markups remember their to-do, so clicking again only sends new ones. To-dos are created unassigned and nobody is notified; assign them in JobTread.

**Getting status back:** click **Update to-do status from JobTread**. Markups whose to-do is finished become **Completed**; ones under way become **In Progress**.

## 8. Daily logs

1. Click **Add a daily log…**.
2. Check the date. The notes start with a list of today's markups; edit as needed.
3. Choose whether to attach the photos on today's markups (up to 20).
4. Click **Add daily log**.

Photos are added to a markup in Properties → Photos, or in Field mode when you drop a punch pin.

## 9. Notes, reports and documents

- **Post a note to the job…** adds a message to the job that only your own team can see. Select a markup first and the note starts from its text and sheet.
- **Send markup report to the job's files…** builds a PDF report of the markups in the Markups list (filter first) and puts it in the job's files.
- **Send a one-off copy to the job's files…** sends the drawing once without changing where ⌘S saves.
- **RFIs, change requests, punch items:** select a markup, and under **Create document** in Properties click RFI, COR, PUNCH, FWO or NCR. For a linked drawing the form asks where to put the PDF: the job's files, your Mac, or both.

## 10. Ask Claude

In the Claude tab you can type things like "find the Smith kitchen job in JobTread and open the floor plan". Claude can search your jobs, list a job's PDFs and open one. Claude cannot send anything to JobTread; that is always done by you from the JobTread tab.

## A typical day

1. Open the job's drawing from the JobTread tab.
2. Set the scale, measure and count, naming subjects as in your catalog.
3. **Price the takeoff from the JobTread catalog**, then **Add takeoff to the job budget**.
4. Walk the job in Field mode, dropping punch pins with photos.
5. Filter the list to `punch`, **Create to-dos from markups**, and **Add a daily log** with the photos.
6. Press ⌘S. The marked-up set and its plans are on the job.
7. Later, **Update to-do status from JobTread** and re-save.

## If something goes wrong

| Message | What it means |
|---|---|
| "Supplied key is invalid or expired" | Create a new grant in JobTread and connect again |
| "You don't have permission to …" / "Insufficient permission …" | The JobTread user behind the grant is not allowed to do that. Ask a JobTread admin |
| "That job is not available to this grant key" | The job was removed or belongs to another company |
| "Connect to JobTread in the JobTread tab …" on ⌘S | Bellbeam is not connected. Connect, or use Save As for a local copy |
| "The file is saved, but the Plans area was not fully updated" | The file is safely on the job and nothing was removed. Save again to retry the plans |
| "The earlier copy could not be removed" | Both copies are on the job. Delete the older one in JobTread if you want |
| "… did not confirm …" | JobTread accepted the request but Bellbeam could not verify the result. Look at the job in JobTread before trying again, to avoid duplicates |
| "No catalog item is named exactly: …" | Rename the markup's Subject to match the catalog item's name |

## Limits

- Changes made in JobTread do not flow back into Bellbeam, apart from to-do status and catalog prices when you ask for them.
- Catalog matching is by exact name.
- Only the 100 newest PDFs of a job are listed.
- To-do pins assume JobTread measures plan positions in PDF points from the top-left of the sheet. If pins land in the wrong place, report it.
- Not covered: estimates, invoices and other JobTread documents, time entries, schedules, selections, customers and vendors.
