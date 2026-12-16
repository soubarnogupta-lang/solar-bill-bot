/**
 * Solar Bill Bot — remarks collector.
 *
 * Paste this into a Google Sheet's Apps Script editor and deploy it as a
 * Web App. Every remark an agent saves in the tool is appended as a row,
 * and so is their answer to "did this help you close the query?" - the
 * Verdict column says which a row is: helpful, not_helpful, or remark.
 *
 * SETUP (about five minutes, once)
 *  1. Create a Google Sheet. Name it whatever you like.
 *  2. Extensions -> Apps Script. Delete whatever is in the editor.
 *  3. Paste this whole file in and Save.
 *  4. Deploy -> New deployment -> gear icon -> Web app.
 *       Description:      Solar Bill Bot remarks
 *       Execute as:       Me
 *       Who has access:   Anyone            <- must be "Anyone", not
 *                                              "Anyone with Google account";
 *                                              agents are not signed in to
 *                                              Google inside the tool.
 *  5. Authorize when prompted (it is your own script writing to your own
 *     sheet; Google shows an "unverified app" warning — Advanced ->
 *     Go to <project>).
 *  6. Copy the Web app URL. It ends in /exec.
 *  7. Send that URL over and it goes into REMARKS_ENDPOINT, then a redeploy.
 *
 * REDEPLOYING AN EXISTING SHEET (what to do when this file changes)
 *  Deploy -> Manage deployments -> pencil icon -> Version: New version
 *  -> Deploy. This keeps the SAME /exec URL, so REMARKS_ENDPOINT needs
 *  no change and the site needs no rebuild. Do NOT use "New deployment"
 *  for an update: that mints a fresh URL and the tool keeps posting to
 *  the old one, which silently still works, so nothing looks broken
 *  while every new remark lands in the previous deployment.
 *
 * The sheet header row is created automatically on the first remark.
 *
 * NOTE ON WHAT ARRIVES HERE: the bill's figures only. No customer name,
 * no consumer number, no agreement number, and never the PDF itself —
 * the tool reads bills entirely in the agent's browser and never uploads
 * them. See src/engine/remark.js for exactly what is included.
 */

var SHEET_NAME = 'Remarks';

// 'Verdict' is appended at the END on purpose. A sheet is already
// collecting rows under the original headers; inserting a column
// anywhere else would put every existing row's data under the wrong
// heading. sheet_() tops up a short header row, so an existing sheet
// picks the new column up by itself on the next remark.
var HEADERS = [
  'When', 'Remark',
  'Month', 'Circle', 'kW', 'Days',
  'Import', 'Export', 'Generation', 'Billed units', 'Payable',
  'Delta', 'Confidence', 'Headline reason', 'All reasons',
  'Full figures (JSON)',
  'Verdict',
  'Engine', 'DISCOM'
];

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return reply_({ ok: false, error: 'empty body' });
    }
    var data = JSON.parse(e.postData.contents);
    var b = data.bill || {};

    sheet_().appendRow([
      data.at ? new Date(data.at) : new Date(),
      data.remark || '',
      b.month || '',
      b.city || '',
      num_(b.kw), num_(b.days),
      num_(b.imp), num_(b.exp), num_(b.gen),
      num_(b.totalUnits), num_(b.payable),
      num_(b.delta),
      b.confidence || '',
      b.headline || '',
      (b.diagnoses || []).join(', '),
      JSON.stringify(b),
      data.verdict || 'remark',
      b.engine || '',
      b.discom || ''
    ]);

    return reply_({ ok: true });
  } catch (err) {
    // Swallowing this would lose the remark silently. The tool keeps its
    // own copy in the agent's browser either way, so a failure here is
    // recoverable via the tool's "Download all" button.
    return reply_({ ok: false, error: String(err) });
  }
}

/** Lets you confirm the deployment is live by opening the /exec URL. */
function doGet() {
  return reply_({ ok: true, message: 'Solar Bill Bot remarks endpoint is live.' });
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.setColumnWidth(2, 420);   // the remark itself is the column to read
    return sheet;
  }
  // A sheet created before a column was added has a short header row.
  // Fill in only what is missing, and never touch the headings already
  // there - the rows beneath them are aligned to those.
  var width = sheet.getLastColumn();
  if (width < HEADERS.length) {
    var extra = HEADERS.slice(width);
    sheet.getRange(1, width + 1, 1, extra.length)
         .setValues([extra])
         .setFontWeight('bold');
  }
  return sheet;
}

/** Blank rather than 0 for a missing figure, so gaps stay visible. */
function num_(v) {
  return (v === null || v === undefined) ? '' : v;
}

function reply_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
