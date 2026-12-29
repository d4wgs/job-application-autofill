// Adds submitted applications to your own Google Sheet. The only file that uses the network, and
// only to the address of a small script you put in that sheet yourself (SCRIPT below). The manifest
// lets extension pages reach Google's script addresses and nothing else.
//
// What is sent: role, company, category, date, source, fit, resume version and the posting link.
// The connection has its own storage key, outside getData(), so it is never in a backup or a form.
// Extension pages only, never a web page.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  const KEY = "sheet";
  const WAITING = "sheetWaiting"; // rows not in the sheet yet, so that nothing is lost while offline
  const ROWS = "sheetRows"; // a copy of role, company, date, stage and link, to compare with
  const TAB = "Tracker_RESET";
  const SOURCE = "Company site";
  const EMPTY = { url: "", key: "", connected: false, name: "", choices: {}, source: SOURCE, resumes: {} };

  // ---------- the script you paste into the sheet ----------

  // Columns are found by their heading, so they can be moved. Only empty cells are ever written.
  const SCRIPT = `/**
 * Adds applications sent by the Job Application Autofill extension, and tells it which are there.
 * @OnlyCurrentDoc
 */
const KEY = "%KEY%";
const TAB = "%TAB%";
const COLUMNS = {
  role: "Role", company: "Company Name", category: "Role Category", date: "Apply Date",
  source: "Source", fit: "Fit", resume: "Resume Version", link: "Posting Link",
};

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const ask = JSON.parse(e.postData.contents);
    if (ask.key !== KEY) throw new Error("The key does not match. Copy the script from settings again.");
    lock.waitLock(20000);
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB);
    if (!sheet) throw new Error("There is no tab called " + TAB + ".");
    const at = columns(sheet);
    const answer = ask.action === "add" ? add(sheet, at, ask.row || {}) : ask.action === "list" ? list(sheet, at) : check(sheet, at);
    SpreadsheetApp.flush();
    return say(Object.assign({ ok: true }, answer));
  } catch (error) {
    return say({ ok: false, error: String((error && error.message) || error) });
  } finally {
    lock.releaseLock();
  }
}

function say(answer) {
  return ContentService.createTextOutput(JSON.stringify(answer)).setMimeType(ContentService.MimeType.JSON);
}

function columns(sheet) {
  const names = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (name) { return String(name).trim(); });
  const at = {};
  Object.keys(COLUMNS).forEach(function (key) { at[key] = names.indexOf(COLUMNS[key]) + 1; });
  ["role", "company", "date"].forEach(function (key) {
    if (!at[key]) throw new Error("The column " + COLUMNS[key] + " was not found in row 1.");
  });
  at.days = names.indexOf("Days Outstanding") + 1;
  at.stage = names.indexOf("Stage") + 1;
  return at;
}

// The choices of a dropdown cell, or null when it is not a dropdown.
function choicesOf(cell) {
  const rule = cell.getDataValidation();
  if (!rule || rule.getCriteriaType() !== SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return null;
  return rule.getCriteriaValues()[0].map(String);
}

function check(sheet, at) {
  const choices = {};
  ["category", "source", "fit", "resume"].forEach(function (key) {
    choices[key] = (at[key] && choicesOf(sheet.getRange(2, at[key]))) || [];
  });
  return { name: SpreadsheetApp.getActiveSpreadsheet().getName(), choices: choices };
}

// The posting address of every row, also when the cell shows a word and links behind it.
function linksIn(sheet, at, all) {
  const cells = at.link && all.length > 1 ? sheet.getRange(2, at.link, all.length - 1, 1) : null;
  const rich = cells ? cells.getRichTextValues() : [];
  const formulas = cells ? cells.getFormulas() : [];
  return all.map(function (line, i) {
    const shown = cells && i ? String(line[at.link - 1]) : "";
    if (!cells || !i || /^https?:/i.test(shown)) return shown;
    const made = /"(https?:[^"]+)"/i.exec(formulas[i - 1][0]);
    return made ? made[1] : (rich[i - 1][0] && rich[i - 1][0].getLinkUrl()) || shown;
  });
}

// The applications in the tab, to warn about one you already applied for. Writes nothing.
function list(sheet, at) {
  const all = sheet.getDataRange().getDisplayValues();
  const links = linksIn(sheet, at, all);
  const rows = [];
  for (let i = 1; i < all.length; i += 1) {
    const cell = function (key) { return at[key] ? String(all[i][at[key] - 1]).slice(0, 500) : ""; };
    if (!cell("role") && !cell("company")) continue;
    rows.push({ row: i + 1, role: cell("role"), company: cell("company"), date: cell("date"), stage: cell("stage"), link: /^https?:/i.test(links[i]) ? links[i].slice(0, 2000) : "" });
  }
  return { rows: rows.slice(-3000) };
}

function plain(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function add(sheet, at, row) {
  if (!row.role && !row.company) throw new Error("The application has no role and no company.");
  const all = sheet.getDataRange().getValues();
  const links = linksIn(sheet, at, all);
  const cell = function (line, key) { return at[key] ? line[at[key] - 1] : ""; };
  let last = 1;
  let target = 0;
  for (let i = 1; i < all.length; i += 1) {
    const line = all[i];
    if (!cell(line, "role") && !cell(line, "company")) continue;
    last = i + 1;
    const link = links[i];
    if (row.link && link === row.link) return { result: "already", row: i + 1 };
    const same = row.role && row.company && plain(cell(line, "role")) === plain(row.role) && plain(cell(line, "company")) === plain(row.company);
    if (!same || link) continue;
    if (cell(line, "date")) return { result: "already", row: i + 1 };
    target = target || i + 1; // you typed the job in, but not the date: the rest is filled in
  }
  const started = Boolean(target);
  target = target || last + 1;
  if (target > sheet.getMaxRows()) sheet.insertRowAfter(sheet.getMaxRows());

  const left = [];
  Object.keys(COLUMNS).forEach(function (key) {
    if (!at[key]) return;
    const box = sheet.getRange(target, at[key]);
    if (box.getValue() !== "") return;
    // A page title must never run as a formula.
    const value = String(row[key] || "").replace(/^[=+@'\\s-]+/, "").slice(0, 2000);
    const choices = choicesOf(box);
    if (!value || (choices && choices.indexOf(value) < 0)) { left.push(COLUMNS[key]); return; }
    box.setValue(value);
    if (key === "date") box.setNumberFormat("m/d/yyyy");
  });
  if (at.days && target > 2 && !sheet.getRange(target, at.days).getFormula()) {
    sheet.getRange(target - 1, at.days).copyTo(sheet.getRange(target, at.days), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
  }
  return { result: started ? "completed" : "added", row: target, left: left };
}
`;

  const script = (key) => SCRIPT.replace("%KEY%", key).replace("%TAB%", TAB);

  // ---------- the connection ----------

  const withLock = (task) => navigator.locks.request("jah-sheet", task);

  async function get() {
    return { ...EMPTY, ...(await chrome.storage.local.get(KEY))[KEY] };
  }

  async function set(values) {
    const next = { ...(await get()), ...values };
    await chrome.storage.local.set({ [KEY]: next });
    return next;
  }

  // Your sheet's script only answers to this key. Made once, on this computer.
  async function key() {
    const saved = await get();
    return saved.key || (await set({ key: crypto.randomUUID() + crypto.randomUUID() })).key;
  }

  const ADDRESS = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;

  async function call(connection, action, row) {
    let response;
    try {
      // Plain text and no cookies: your Google sign-in is not used or sent.
      response = await fetch(connection.url, {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(40000),
        body: JSON.stringify({ key: connection.key, action, row }),
      });
    } catch {
      throw new Error('Your Google Sheet could not be reached. Check your internet connection, and that the script is deployed with access for "Anyone".');
    }
    let answer = null;
    try { answer = await response.json(); } catch { /* a Google error page */ }
    if (!answer) throw new Error("Google did not run the sheet's script. Check that you pasted all of it and deployed it as a web app.");
    if (!answer.ok) throw new Error(`Your Google Sheet says: ${String(answer.error).slice(0, 300)}`);
    return answer;
  }

  // Reads the tab's dropdown choices. Writes nothing.
  async function connect(address) {
    const url = String(address || "").trim();
    if (!ADDRESS.test(url)) throw new Error("Paste the web app address. It starts with https://script.google.com/macros/s/ and ends with /exec.");
    const answer = await call({ url, key: await key() }, "check");
    await chrome.storage.local.remove(ROWS);
    return set({ url, connected: true, name: String(answer.name || "").slice(0, 200), choices: answer.choices || {} });
  }

  async function disconnect() {
    await chrome.storage.local.remove(ROWS);
    return set({ url: "", connected: false, name: "", choices: {} });
  }

  // ---------- what is in the sheet ----------

  const OLD_SCRIPT = "The script in your sheet is an older version that cannot be read back. In settings, under Google Sheet, follow the steps to update it.";
  let failed = null; // { time, message }: a sheet that does not answer is not asked again right away
  let asking = null; // one request at a time, shared by everyone who waits for it

  // Your applications, from the sheet or from the copy kept of it. A sheet that cannot be reached is a
  // `problem`, not an error: the last copy is still worth checking.
  async function rows(maxAge = 60000) {
    const connection = await get();
    if (!connection.connected) return { connected: false, rows: [], problem: "" };
    const saved = (await chrome.storage.local.get(ROWS))[ROWS];
    if (saved && Date.now() - saved.time < maxAge) return { connected: true, rows: saved.rows, problem: "" };
    if (failed && maxAge && Date.now() - failed.time < 60000) return { connected: true, rows: saved?.rows || [], problem: failed.message };
    asking = asking || (async () => {
      const answer = await call(connection, "list");
      if (!Array.isArray(answer.rows)) throw new Error(OLD_SCRIPT);
      const text = (value) => String(value ?? "").trim();
      const found = answer.rows.map((row) => ({ row: Number(row.row) || 0, role: text(row.role), company: text(row.company), date: text(row.date), stage: text(row.stage), link: text(row.link) }));
      await chrome.storage.local.set({ [ROWS]: { time: Date.now(), rows: found } });
      return found;
    })().finally(() => { asking = null; });
    try {
      const found = await asking;
      failed = null;
      return { connected: true, rows: found, problem: "" };
    } catch (error) {
      failed = { time: Date.now(), message: error.message + (saved ? ` Compared with the copy from ${new Date(saved.time).toLocaleString()}.` : "") };
      return { connected: true, rows: saved?.rows || [], problem: failed.message };
    }
  }

  // ---------- working out the columns ----------

  // First match wins, so "Treasury Finance Analyst" is Treasury and "Trading and Portfolio Operations" is Inv. Ops.
  const CATEGORIES = [
    ["Treasury/Cash", /\b(treasury|liquidity|cash (management|operations|analyst|specialist))\b/],
    ["Inv. Ops", /\b(portfolio (operations|administration)|investment (operations|consulting|accounting|administration)|fund (operations|accounting|accountant|administration)|asset servicing|middle office|investor services|collateral|corporate actions)\b/],
    ["Trade/Settlement", /\b(trades?|trading|settlements?|derivatives|clearing)\b/],
    ["Corporate Finance", /\b(finance|financial (analyst|planning|reporting)|fp ?& ?a|revenue operations|accounting|accountant|valuation|corporate development|credit)\b/],
    ["Other", /\b(strategy|rotational|leadership development)\b/],
    ["Inv. Ops", /\boperations\b(?! specialist| manager| coordinator)/],
  ];
  function categoryOf(title) {
    const text = String(title || "").toLowerCase();
    if (!text.trim()) return "";
    return (CATEGORIES.find(([, words]) => words.test(text)) || ["Other"])[0];
  }

  // The job score's own bands: Worth applying, Maybe, Probably skip. No score, no fit.
  const fitOf = (score) => (typeof score !== "number" ? "" : score >= 75 ? "Strong" : score >= 50 ? "Medium" : "Stretch");

  function today(now = new Date()) {
    const two = (number) => String(number).padStart(2, "0");
    return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  }

  // The job's own page, without the application step.
  const linkOf = (url) => (/^https?:\/\/\S+$/i.test(url || "") ? url.replace(/(\.(?:myworkdayjobs|myworkdaysite)\.com\/.+?)\/apply(\/[^?#]*)?(?=$|[?#])/, "$1") : "");

  async function rowFor({ title, company, url, roleId, score }) {
    const saved = await get();
    const text = (value) => String(value || "").replace(/\s+/g, " ").trim().slice(0, 500);
    return {
      role: text(title), company: text(company), category: categoryOf(title), date: today(),
      source: saved.source, fit: fitOf(score), resume: saved.resumes[roleId] || "", link: linkOf(url),
    };
  }

  // ---------- reading the listing, for the company's full name and the fit ----------

  // Null when this page shows no listing. Changes nothing on the page.
  async function readListing(tabId) {
    const target = { tabId, allFrames: true };
    let frames;
    try {
      await chrome.scripting.executeScript({ target, files: [...JAH.filler.CONTENT_FILES, "content/jobReader.js"] });
      frames = await chrome.scripting.executeScript({ target, func: () => globalThis.JAH?.jobReader?.read() });
    } catch {
      return null;
    }
    const jobs = frames.filter((frame) => frame.result?.status === "job");
    const found = jobs.find((frame) => frame.frameId === 0) || jobs[0];
    if (!found) return null;
    const job = JAH.jobReview.parse(found.result);
    const data = await JAH.storage.getData();
    const { score } = JAH.jobScore.score(job, data.review, data);
    return { title: job.title || "", company: job.company || "", score };
  }

  // ---------- sending ----------

  const waiting = async () => (await chrome.storage.local.get(WAITING))[WAITING] || [];

  // Kept first and sent after, so a closed page or a lost connection loses nothing.
  async function add(id, row) {
    if (!row.role && !row.company) throw new Error("The page did not name the job. Add it to your sheet yourself.");
    return (await send({ id, row })).get(id);
  }

  // Sends everything that waits. Returns a Map: id -> { result, row, left } or { error }.
  // Sending one twice is safe: the script finds the same link and adds nothing.
  // more: one to add first, under the same lock, so that another send cannot take it and its answer.
  function send(more = null) {
    return withLock(async () => {
      const rows = await waiting();
      if (more && !rows.some((item) => item.id === more.id)) await chrome.storage.local.set({ [WAITING]: [...rows, more].slice(-500) });
      const done = new Map();
      const connection = await get();
      for (const { id, row } of await waiting()) {
        try {
          if (!connection.connected) throw new Error("Your Google Sheet is not connected.");
          done.set(id, { ...(await call(connection, "add", row)), sent: row });
          await chrome.storage.local.set({ [WAITING]: (await waiting()).filter((item) => item.id !== id) });
          await chrome.storage.local.remove(ROWS); // read again next time
        } catch (error) {
          done.set(id, { error: error.message });
          if (/could not be reached|not connected/.test(error.message)) break; // the rest would fail too
        }
      }
      return done;
    });
  }

  // What to tell you about a row.
  function describe(answer) {
    if (!answer) return "Waiting to be added to your Google Sheet.";
    if (answer.error) return `Not in your Google Sheet yet. ${answer.error}`;
    if (answer.result === "already") return `Already in your Google Sheet (row ${answer.row}), so nothing was added.`;
    const { sent = {}, left = [] } = answer;
    const guessed = [["Role Category", sent.category], ["Fit", sent.fit]].filter(([name, value]) => value && !left.includes(name)).map(([, value]) => value);
    return `${answer.result === "completed" ? "Completed" : "Added to"} your Google Sheet${answer.result === "completed" ? "'s" : ","} row ${answer.row}.` +
      (guessed.length ? ` Worked out for you: ${guessed.join(", ")}.` : "") +
      (left.length ? ` Left empty: ${left.join(", ")}.` : "");
  }

  JAH.sheet = { TAB, SOURCE, script, get, set, key, connect, disconnect, rows, categoryOf, fitOf, today, linkOf, rowFor, readListing, waiting, add, send, describe };
})();
