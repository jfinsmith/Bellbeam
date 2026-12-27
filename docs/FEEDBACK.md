# Bug reports and feature requests

The bug icon in Bellbeam's toolbar (also Help → Report a Bug or Request a Feature…) takes a picture of the window and opens a short form. The person must choose **Bug** or **Feature** and describe it; name, email and the picture are optional. App version, system version and recent error messages are added automatically and can be viewed before sending.

Reports are emailed to the maintainer by a small Google Apps Script, `feedback/Code.gs`, that runs in the maintainer's own Google account. No email address, password or key is in the app or this repository, and people sending reports need no account.

## Set it up (once, about five minutes)

1. Sign in to the Google account that should receive the reports and open <https://script.google.com>. Click **New project** and name it "Bellbeam feedback".
2. Delete what is in the editor, paste in all of [`feedback/Code.gs`](../feedback/Code.gs), and save.
3. In the function menu at the top choose **testEmail** and click **Run**. Google asks for permission: click **Review permissions** and choose your account. Google warns that it has not verified the app, because you just wrote it: click **Advanced**, then **Go to Bellbeam feedback**, then **Allow**. A test email should arrive.
4. Click **Deploy → New deployment**. Click the gear and choose **Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Click **Deploy** and copy the **Web app URL**, which ends in `/exec`.
5. Open that URL in a browser. It should say "Bellbeam feedback is running."
6. Put the URL in `src/feedbackconfig.ts` and publish a new version.

"Anyone" lets the app deliver a report without a Google sign-in. All the address can do is send a report to you.

## Good to know

- Reports arrive with the subject `[Bellbeam Bug] …` or `[Bellbeam Feature] …`, so a mail filter can sort them. If the person left an email address, Reply goes to them.
- A report that cannot be sent (no connection, for example) is kept on that computer and retried every ten minutes and at each launch. A retry is never emailed twice.
- At most 30 reports an hour are accepted. Google also limits how many emails a script may send per day. Reports over either limit wait and are retried.
- To change the script later, use **Deploy → Manage deployments → Edit → New version**. That keeps the same URL; a new deployment would create a different one.
- In the browser version (iPad, iPhone) the picture is the current sheet, because a web page cannot photograph the screen. A real screenshot can be added with "Use a different picture…".
