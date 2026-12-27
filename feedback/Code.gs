/**
 * Bellbeam feedback receiver (Google Apps Script).
 * Runs in the maintainer's own Google account and emails each bug report or feature request to that account.
 * The address is never written here or in the app: it is whichever account deploys this script.
 * Setup steps: docs/FEEDBACK.md
 */
var MAX_PER_HOUR = 30; // stops a flood of junk from filling the inbox or using up Gmail's daily sending limit

function doGet() { return ContentService.createTextOutput('Bellbeam feedback is running.'); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var r = JSON.parse(e.postData.contents);
    var kind = r.kind === 'bug' ? 'Bug' : r.kind === 'feature' ? 'Feature' : '';
    var text = clean(r.text, 8000);
    if (r.app !== 'bellbeam' || !kind || !text || !/^[a-z0-9-]{8,40}$/.test(String(r.id))) return reply({ ok: false, error: 'invalid report' });

    var props = PropertiesService.getScriptProperties();
    var seen = JSON.parse(props.getProperty('seen') || '[]');
    if (seen.indexOf(r.id) >= 0) return reply({ ok: true, duplicate: true }); // a retry of something already delivered
    var hour = 'h' + Math.floor(Date.now() / 3600000), cache = CacheService.getScriptCache(), n = Number(cache.get(hour) || 0);
    if (n >= MAX_PER_HOUR) return reply({ ok: false, error: 'busy, try later' });

    var name = clean(r.name, 80), email = clean(r.email, 120), hasEmail = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email);
    var details = clean(r.details, 4000), when = clean(r.at, 40);
    var firstLine = text.split('\n')[0], subject = '[Bellbeam ' + kind + '] ' + (firstLine.length > 80 ? firstLine.slice(0, 77) + '...' : firstLine);
    var from = (name || 'Someone who left no name') + (hasEmail ? ' <' + email + '>' : ' (no email given)');
    var mail = {
      to: Session.getEffectiveUser().getEmail(), subject: subject, name: 'Bellbeam feedback',
      body: kind.toUpperCase() + '\nFrom: ' + from + '\nWritten: ' + when + '\n\n' + text + '\n\n---\n' + details,
      htmlBody: '<p><b style="color:' + (kind === 'Bug' ? '#b91c1c' : '#1d4ed8') + '">' + kind.toUpperCase() + '</b><br>From: ' + esc(from) + '<br>Written: ' + esc(when) + '</p>' +
        '<p style="white-space:pre-wrap;font-size:15px">' + esc(text) + '</p>'
    };
    if (hasEmail) mail.replyTo = email;
    var img = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+\/=]+)$/.exec(String(r.screenshot || ''));
    if (img && img[2].length < 12000000) {
      var blob = Utilities.newBlob(Utilities.base64Decode(img[2]), 'image/' + img[1], 'bellbeam-screenshot.' + (img[1] === 'png' ? 'png' : 'jpg'));
      mail.inlineImages = { shot: blob };
      mail.attachments = [blob];
      mail.htmlBody += '<p><img src="cid:shot" style="max-width:100%;border:1px solid #ccc"></p>';
    }
    mail.htmlBody += '<pre style="color:#555;font-size:12px;white-space:pre-wrap">' + esc(details) + '</pre>';
    MailApp.sendEmail(mail);

    cache.put(hour, String(n + 1), 3600);
    seen.push(r.id); props.setProperty('seen', JSON.stringify(seen.slice(-200)));
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err).slice(0, 200) });
  } finally { lock.releaseLock(); }
}

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clean(s, max) { return String(s == null ? '' : s).replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/** Run this once from the editor (choose testEmail, then Run) to grant permission and check that mail arrives. */
function testEmail() { MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: '[Bellbeam] Feedback is set up', body: 'Bug reports and feature requests from Bellbeam will arrive in this inbox.' }); }
