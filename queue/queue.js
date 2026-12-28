// The application queue: opens your links in tabs, fills each step, and says which need you.
//
// With "Press Apply and Next for me" on, a step with nothing left to answer is moved on by
// content/advance.js, which also creates accounts and signs in when that switch is on. Submit is
// never pressed. content/stage.js
// tells it when a tab reaches a new step; lib/filler.js does the filling, as in the popup.
// Everything runs in this page, so filling stops when the page is closed and picks up again
// when it is reopened.

(function () {
  "use strict";

  const { storage, filler, queueLinks, sheet } = globalThis.JAH;
  const $ = (id) => document.getElementById(id);

  const NO_FORM_MS = 45000;
  const SLOW_MS = 20000; // a page with no form after this no longer holds up the waiting links
  const MOVE_MS = 35000; // how long a page may take to show its next step
  const MAX_PRESSES = 30; // per application, so that a page that goes in circles stops
  const STATES = {
    waiting: "Waiting",
    opening: "Opening",
    filling: "Filling",
    you: "Needs you",
    ready: "Ready to submit",
    submitted: "Submitted",
    done: "Submitted and closed",
    closed: "Tab closed",
  };

  // { id, url, site, roleId, tabId, fromTab, documentId, done, state, step, title, note, ask, loginHost }
  // inTab: what only you can answer, in the tab. canSkip: the page has a next step to try without an answer.
  // later: what to come back to before you submit. aside: you set it aside. told, skip: for the next fill only.
  // slow: no form yet after SLOW_MS, so it does not count toward "Fill at the same time".
  // creates, signIns: account buttons pressed for you, so that nothing is tried over and over.
  // done: the last step filled in each document (page or frame). ask: "access" or "login", a button in the list.
  // questions: what you can answer in the list. blank: optional questions left empty on earlier steps.
  // complete: a one-page form has nothing required left. hadForm, sent: a form was seen, you pressed Submit.
  // job, listing: what the pages said about the job. sheet: "", "working", "done" or "error"; sheetNote says the rest.
  const FRESH = {
    job: null, listing: null, sheet: "", sheetNote: "",
    tabId: null, fromTab: null, documentId: "", done: {}, seen: null, step: "", note: "", ask: "", loginHost: "",
    questions: [], blank: [], complete: false, noteBefore: "", hadForm: false, sent: false, presses: 0,
    inTab: [], canSkip: false, later: [], aside: false, told: null, skip: false, reloaded: false, slow: false, creates: 0, signIns: 0,
  };
  const norm = (text) => JAH.engine.normalize(text);
  const fresh = () => ({ ...FRESH, done: {}, questions: [], blank: [], inTab: [], later: [] });
  let items = [];
  const running = new Map(); // item id -> the newest step seen while a fill is going on
  const attaching = new Set(); // item ids
  const attachAgain = new Set(); // asked for again meanwhile

  const noAccess = new Set(); // item ids: the tab moved to a site Chrome has not allowed

  // Waits that keep their time while this page is hidden (see timer.js).
  const timer = new Worker("timer.js");
  const timed = new Map();
  let timers = 0;
  timer.onmessage = ({ data: id }) => { timed.get(id)?.(); timed.delete(id); };
  const after = (ms, action) => { timers += 1; timed.set(timers, action); timer.postMessage({ id: timers, ms }); };
  const sleep = (ms) => new Promise((resolve) => { after(ms, resolve); });

  const isOver = (item) => item.state === "closed" || item.state === "done";
  const byTab = (tabId) => items.find((item) => item.tabId === tabId && !isOver(item));
  const needsYou = (item) => item.state === "you" || item.state === "ready";
  const save = () => chrome.storage.session.set({ queue: items });

  function element(tag, properties, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  }

  function showStatus(message, isError) {
    $("status").textContent = message;
    $("status").classList.toggle("error", Boolean(isError));
    $("status").classList.toggle("visible", Boolean(message));
    // It covers part of the list, so good news goes away by itself.
    if (message && !isError) after(6000, () => { if ($("status").textContent === message) showStatus(""); });
  }

  // ---------- the list ----------

  function row(item) {
    const button = (text, action) => {
      const node = element("button", { type: "button", textContent: text });
      node.addEventListener("click", () => Promise.resolve(action()).catch((error) => showStatus(error.message, true)));
      return node;
    };
    const buttons = [];
    if (item.state === "closed") buttons.push(button("Open again", () => reopen(item)));
    else if (item.tabId && item.state !== "done") buttons.push(button("Go to tab", () => goTo(item)));
    if (item.ask === "access") buttons.push(button("Allow access", () => allowAccess(item)));
    if (item.ask === "login") buttons.push(button("Fill my login", () => { item.loginHost = item.seen.host; return fillAgain(item); }));
    else if (needsYou(item) && item.seen && item.seen.stage !== "start") buttons.push(button("Fill again", () => fillAgain(item)));
    if (item.sheet === "error") buttons.push(button("Try the sheet again", () => record(item, true)));
    if (item.state === "closed" && item.sent && !item.sheet && sheetOn) buttons.push(button("I submitted it: add to my sheet", () => record(item, true)));
    if (item.canSkip && item.state === "you") buttons.push(button("Skip this step for now", () => skip(item)));
    if (needsYou(item)) buttons.push(button(item.aside ? "Bring back" : "Come back later", () => change(item, { aside: !item.aside })));
    if (!running.has(item.id) && item.state !== "opening") buttons.push(button("Remove", () => remove(item)));

    return element("li", { className: item.state },
      element("span", { className: "state", textContent: item.aside && needsYou(item) ? `${STATES[item.state]}, set aside` : STATES[item.state] }),
      element("span", { className: "about" },
        element("strong", { textContent: item.title || item.url }),
        element("span", { className: "hint", textContent: [item.site, item.step].filter(Boolean).join(" · ") }),
        ...(item.note ? [element("span", { textContent: item.note })] : []),
        ...(item.state === "you" && item.inTab.length ? [element("span", { textContent: `Only in the tab: ${item.inTab.join("; ")}` })] : []),
        ...(item.sheetNote ? [element("span", { className: "hint", textContent: item.sheetNote })] : [])),
      element("span", { className: "buttons" }, ...buttons),
      ...(item.state === "you" && item.questions.length ? [questionForm(item)] : []));
  }

  // One question: its box, and its full wording when a shorter one is shown.
  function questionBox(asked) {
    const choices = asked.choices.map((text) => element("option", { value: text, textContent: text }));
    const box = choices.length
      ? element("select", { multiple: asked.multi }, ...(asked.multi ? [] : [element("option", { value: "", textContent: "Choose" })]), ...choices)
      : element("input", { type: asked.input || "text", maxLength: asked.saveTo ? 500 : 20000, autocomplete: "off", placeholder: asked.hint || "" });
    const brief = JAH.questions.short(asked.question);
    const hint = [asked.multi && choices.length ? "Hold Ctrl to choose several." : "", asked.direct ? "Used for this application only." : ""].filter(Boolean).join(" ");
    const node = element("div", {}, element("label", {}, brief, box),
      ...(hint ? [element("span", { className: "hint", textContent: hint })] : []),
      ...(brief !== asked.question ? [element("details", {}, element("summary", { textContent: "Full question" }), asked.question)] : []));
    const value = () => (box.multiple ? [...box.selectedOptions].map((option) => option.value).join("; ") : box.value.trim());
    return { asked, node, value };
  }

  // Questions the extension could not answer. What you type is saved, so other applications use it too,
  // except where only this site's own wording or this one application is meant (direct).
  function questionForm(item) {
    const form = element("form", { className: "questions" });
    const boxes = item.questions.map((asked) => {
      const box = questionBox(asked);
      form.append(box.node);
      return box;
    });
    form.append(element("button", { type: "submit", textContent: "Fill these in and continue" }));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const given = boxes.filter(({ value }) => value());
      if (!given.length) return showStatus("Type at least one answer first.", true);
      saveAnswers(item, given.map(({ asked, value }) => ({ ...asked, answer: value() }))).catch((error) => showStatus(error.message, true));
    });
    return form;
  }

  async function saveAnswers(item, answers) {
    const kept = answers.filter((entry) => !entry.direct);
    const told = Object.fromEntries(answers.filter((entry) => entry.direct).map(({ question, answer }) => [norm(question), answer]));
    for (const { question, saveTo, flip, answer: given } of kept) {
      // "Are you NOT authorized?" answered No is saved as Yes.
      const yes = JAH.questions.truth("", given);
      if (flip && yes === null) throw new Error("Answer that one with Yes or No, or answer it in the tab.");
      const answer = flip ? (yes ? "No" : "Yes") : given;
      const [section, key] = saveTo.split(".");
      if (section === "sensitive") await storage.setSensitiveField(key, answer);
      else if (section === "profile") await storage.setProfileField(key, answer);
      else await storage.saveAnswer(item.roleId, question, answer);
    }
    if (kept.length) showStatus(`Saved ${kept.length === 1 ? "your answer" : `${kept.length} answers`}. You can change saved answers in settings.`);
    // Other applications that wait for the same answer carry on too, unless you are typing in them.
    const names = new Set(kept.map((entry) => `${entry.saveTo || item.roleId}|${norm(entry.question)}`));
    const typed = (other) => [...(drawn.get(other.id)?.node.querySelectorAll(".questions input, .questions select") || [])].some((box) => box.value);
    for (const other of items) {
      if (other === item || other.state !== "you" || running.has(other.id) || typed(other)) continue;
      if (other.questions.some((entry) => !entry.direct && names.has(`${entry.saveTo || other.roleId}|${norm(entry.question)}`))) {
        fillAgain(other).catch((error) => showStatus(error.message, true));
      }
    }
    item.told = told;
    await fillAgain(item);
  }

  // Your own press: tries the page's Next with something still unanswered. The page decides.
  async function skip(item) {
    if (running.has(item.id)) return;
    item.skip = true;
    await fillAgain(item);
  }

  // Only rows that changed are drawn again, so an answer you are typing in another row stays.
  const drawn = new Map(); // item id -> { look, node }
  function renderList() {
    const list = $("list");
    for (const [id, { node }] of drawn) {
      if (!items.some((item) => item.id === id)) { node.remove(); drawn.delete(id); }
    }
    for (const item of items) {
      const look = JSON.stringify([item.state, item.title, item.site, item.step, item.note, item.ask, item.sheet, item.sheetNote, item.sent, sheetOn, item.tabId, item.questions, item.inTab, item.canSkip, item.aside, item.seen?.stage, running.has(item.id)]);
      const old = drawn.get(item.id);
      if (old?.look === look) continue;
      const node = row(item);
      if (old) old.node.replaceWith(node);
      else list.append(node);
      drawn.set(item.id, { look, node });
    }
  }

  function render() {
    const count = (test) => items.filter(test).length;
    const waiting = count((item) => needsYou(item) && !item.aside);
    const aside = count((item) => needsYou(item) && item.aside);
    const busy = count((item) => ["waiting", "opening", "filling"].includes(item.state));
    const sent = count((item) => item.state === "submitted" || item.state === "done");
    $("summary").textContent = items.length
      ? `${waiting} ${waiting === 1 ? "needs" : "need"} you, ${aside ? `${aside} set aside, ` : ""}${busy} still working, ${sent} submitted, ${items.length} in the list.`
      : "Nothing here yet.";
    $("next").hidden = !waiting && !aside;
    $("clear").hidden = !count(isOver);
    renderList();
    chrome.action.setBadgeText({ text: waiting ? String(waiting) : "" }).catch(() => {});
  }

  async function change(item, values) {
    Object.assign(item, values);
    render();
    await save();
  }

  // ---------- your Google Sheet ----------

  let sheetOn = false;
  async function readSheet() {
    const { connected, name } = await sheet.get();
    sheetOn = connected;
    $("sheet-info").textContent = connected
      ? `Submitted applications are added to "${name}" by themselves. Ones you remove or close before submitting are not.`
      : "Connect your Google Sheet in settings to have submitted applications added to it.";
    render();
  }

  // Reads the listing while it is on screen. Workday keeps it on another page: see listingOf().
  async function noteListing(item) {
    if (sheetOn && !item.listing) item.listing = await sheet.readListing(item.tabId).catch(() => null);
  }

  // After you submitted a Workday application: opens the job's own page in the background, reads it, closes it.
  async function listingOf(item) {
    const url = sheet.linkOf(item.url);
    if (item.listing || item.site !== "Workday" || !url || url === item.url) return item.listing;
    let tab = null;
    try {
      tab = await chrome.tabs.create({ url, active: false });
      for (let tries = 0; tries < 12; tries += 1) {
        await sleep(1500);
        const found = await sheet.readListing(tab.id);
        if (found) return found;
      }
    } catch { /* the row is added without it */ } finally {
      if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
    }
    return null;
  }

  // Adds one application that the site confirmed (or that you say you submitted) to the sheet, once.
  async function record(item, asked) {
    if (!sheetOn || item.sheet === "done" || (item.sheet && !asked)) return;
    await change(item, { sheet: "working", sheetNote: "Adding to your Google Sheet..." });
    let answer;
    try {
      const listing = await listingOf(item);
      const { url, roleId, job } = item;
      item.listing = listing;
      answer = await sheet.add(item.id, await sheet.rowFor({
        url, roleId, title: job?.title || listing?.title, company: listing?.company || job?.company, score: listing?.score,
      }));
    } catch (error) {
      answer = { error: error.message };
    }
    await change(item, { sheet: !answer || answer.error ? "error" : "done", sheetNote: sheet.describe(answer) });
  }

  // Rows that could not be sent earlier.
  async function sendWaiting() {
    if (!sheetOn || !(await sheet.waiting()).length) return;
    const answers = await sheet.send();
    for (const item of items) {
      const answer = answers.get(item.id);
      if (answer) await change(item, { sheet: answer.error ? "error" : "done", sheetNote: sheet.describe(answer) });
    }
    const failed = [...answers.values()].find((answer) => answer.error);
    showStatus(failed ? sheet.describe(failed) : `Added ${answers.size} waiting ${answers.size === 1 ? "application" : "applications"} to your Google Sheet.`, failed);
  }

  // ---------- tabs ----------

  async function goTo(item) {
    const tab = await chrome.tabs.update(item.tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    // Straight to the first box that only you can answer.
    if (item.state === "you" && item.inTab.length && item.seen) await inPage(item, item.seen, "show", item.inTab[0]).catch(() => {});
  }

  async function remove(item) {
    items = items.filter((other) => other !== item); // the tab itself stays open
    render();
    await save();
  }

  async function reopen(item) {
    await change(item, { ...fresh(), state: "waiting" });
    pump();
  }

  // Opens waiting links, up to the number you chose. One that waits for you is not counted.
  function pump() {
    const limit = Number($("at-once").value);
    for (;;) {
      const busy = items.filter((item) => (item.state === "opening" && !item.slow) || item.state === "filling").length;
      const item = items.find((other) => other.state === "waiting");
      if (!item || busy >= limit) return;
      open(item);
    }
  }

  async function open(item) {
    item.state = "opening";
    render();
    try {
      const tab = await chrome.tabs.create({ url: item.url, active: false });
      await change(item, { tabId: tab.id });
      // The tab can finish loading before its id was saved.
      const now = await chrome.tabs.get(tab.id);
      if (now.status === "complete") attach(item);
    } catch (error) {
      await change(item, { state: "closed", note: error.message });
      return pump();
    }
    watchForForm(item);
  }

  function watchForForm(item) {
    // "Open again" starts a new watch: the old one must not touch the new tab.
    const turn = item.watch = (item.watch || 0) + 1;
    after(SLOW_MS, () => {
      if (item.watch === turn && item.state === "opening" && items.includes(item)) { item.slow = true; pump(); }
    });
    after(NO_FORM_MS, async () => {
      const waiting = () => item.watch === turn && item.state === "opening" && items.includes(item);
      if (!waiting()) return;
      if (await hiddenFrame(item)) {
        if (!waiting()) return;
        await change(item, ACCESS);
        tellYou(item);
        return pump();
      }
      if (!waiting()) return;
      if (!item.reloaded && !item.hadForm) {
        // Pages opened behind others sometimes never finish drawing. One fresh start before asking you.
        item.reloaded = true;
        chrome.tabs.reload(item.tabId).catch(() => {});
        watchForForm(item);
        return;
      }
      change(item, { state: "you", note: "No form appeared. The job may be closed, you may have applied already, or the site wants something first. Open the tab to look." });
      tellYou(item);
      pump();
    });
  }

  // A form in a frame from a site Chrome has not allowed yet cannot be seen at all.
  async function hiddenFrame(item) {
    if (await chrome.permissions.contains({ origins: ["https://*/*"] }).catch(() => true)) return false;
    const [found] = await chrome.scripting.executeScript({ target: { tabId: item.tabId }, func: () => globalThis.JAH?.dom?.crossOriginFrames(document).length }).catch(() => []);
    return Boolean(found?.result);
  }

  const ACCESS = { state: "you", ask: "access", questions: [], note: "This application moved to a site Chrome has not allowed yet. Allow access fills it here, " +
    "and lets the extension work on every https site. Or open the tab and use the popup." };

  // Puts the step watcher in the page and its frames (iCIMS and others keep the form in a frame).
  // Done once per document: injecting again in the middle of a fill would disturb it.
  async function attach(item) {
    if (attaching.has(item.id)) { attachAgain.add(item.id); return; }
    attaching.add(item.id);
    try {
      const target = { tabId: item.tabId, allFrames: true };
      const probes = await chrome.scripting.executeScript({ target, func: () => Boolean(globalThis.JAH?.stage) });
      const main = probes.find((probe) => probe.frameId === 0);
      if (main) newDocument(item, main.documentId);
      const missing = probes.filter((probe) => !probe.result).map((probe) => probe.documentId);
      if (missing.length) {
        await chrome.scripting.executeScript({
          target: { tabId: item.tabId, documentIds: missing },
          files: [...filler.CONTENT_FILES, "content/account.js", "content/advance.js", "content/stage.js"],
        });
      }
      // Starting over only repeats the current step, and `done` stops a second fill.
      await chrome.scripting.executeScript({ target, func: (seen) => { globalThis.JAH?.stage?.watch(JAH.stage.report, seen); }, args: [{ form: item.hadForm, submit: item.sent }] });
    } catch (error) {
      const refused = /cannot access/i.test(error.message);
      if (refused && running.has(item.id)) noAccess.add(item.id); // move() is waiting for the next page
      if (running.has(item.id) || isOver(item) || item.state === "submitted" || !items.includes(item)) return;
      if (refused) {
        await change(item, ACCESS);
        tellYou(item);
        pump();
      } else if (item.state === "opening") {
        await change(item, { state: "you", note: "This page could not be read. Open the tab and use the popup there." });
        pump();
      }
    } finally {
      attaching.delete(item.id);
      if (attachAgain.delete(item.id) && !isOver(item)) attach(item);
    }
  }

  // A new page in the tab: nothing on it has been filled yet.
  function newDocument(item, documentId) {
    if (item.documentId !== documentId) Object.assign(item, { documentId, done: {}, complete: false });
  }

  // The site a tab moved to is hidden from extensions without access to it, so it cannot be named here.
  async function allowAccess(item) {
    const allowed = await chrome.permissions.request({ origins: ["https://*/*"] });
    if (!allowed) return;
    for (const other of items.filter((one) => one.ask === "access")) {
      await change(other, { state: "opening", ask: "", note: "" });
      watchForForm(other);
      attach(other);
    }
  }

  // ---------- filling ----------

  function onStage(message, sender, reply) {
    // A hidden tab asks this page to time a wait for it.
    if (message?.type === "jah-timer" && sender.id === chrome.runtime.id && sender.tab && byTab(sender.tab.id)) {
      after(Math.min(Number(message.ms) || 0, 60000), () => reply(true));
      return true; // the reply comes later
    }
    if (message?.type !== "jah-stage" || sender.id !== chrome.runtime.id || !sender.tab) return;
    const item = byTab(sender.tab.id);
    if (!item || item.state === "submitted") return;
    if (message.stage === "submit-pressed") { item.sent = true; save(); return; }
    if (message.stage === "complete" || message.stage === "incomplete") { onComplete(item, message.stage === "complete"); return; }
    if (message.stage === "frame") { attach(item); return; } // a frame has just loaded
    if (sender.frameId === 0) newDocument(item, sender.documentId);
    const stage = String(message.stage);
    // "Press Apply" counts only from the page itself, and not beside a form that was already found.
    let host = "";
    try { host = new URL(sender.origin || sender.url).hostname; } catch { /* unknown: the login is not filled unasked */ }
    // iCIMS keeps the whole job page in a frame.
    const own = sender.frameId === 0 || queueLinks.known(host) || item.url.startsWith(`https://${host}/`);
    // The same page that held the form now shows Apply: that is told to you, not pressed (see fillStep).
    const sameForm = item.hadForm && sender.documentId === item.seen?.document;
    if (stage === "start" && !sameForm && (!own || (running.has(item.id) && running.get(item.id).stage !== "start") || Object.values(item.done).some((key) => key !== "start"))) return;
    const seen = { stage, key: String(message.key), step: String(message.step).slice(0, 100), more: Boolean(message.more), document: sender.documentId, host };
    if (message.title && (sender.frameId === 0 || !item.title)) item.title = String(message.title).slice(0, 200);
    if (message.job?.title && (sender.frameId === 0 || !item.job)) item.job = { title: String(message.job.title).slice(0, 500), company: String(message.job.company || "").slice(0, 500) };
    if (stage === "form" || stage === "review") item.hadForm = true;
    item.complete = false;
    if (running.has(item.id)) running.set(item.id, seen);
    else step(item, seen);
  }

  // You filled the last required box of a one-page form, or emptied one again.
  const ONLY_SUBMIT = "Everything required is filled. Check every answer, then submit it yourself.";
  function onComplete(item, complete) {
    item.complete = complete;
    if (running.has(item.id)) return;
    if (complete && item.state === "you" && !item.ask && item.seen?.stage === "form") change(item, { state: "ready", noteBefore: item.note, note: ONLY_SUBMIT + (item.held ? ` Check this one first: ${item.held}.` : "") + leftOver(item) });
    else if (!complete && item.state === "ready" && item.noteBefore) change(item, { state: "you", note: item.noteBefore, noteBefore: "" });
  }

  const sameStep = (a, b) => a.key === b.key && a.document === b.document;
  const count = (list, ...states) => list.filter((entry) => states.includes(entry.status)).length;

  // Runs one of content/advance.js's functions in the page or frame that holds the step.
  async function inPage(item, seen, name, value = null) {
    const [done] = await chrome.scripting.executeScript({
      target: { tabId: item.tabId, documentIds: [seen.document] },
      func: (name, value) => globalThis.JAH?.advance?.[name](value),
      args: [name, value],
    });
    return done?.result;
  }

  // Some Apply buttons open a pop-up, which Chrome blocks when nobody clicked: it opens in this tab instead.
  const openHere = (item, seen) => chrome.scripting.executeScript({
    target: { tabId: item.tabId, documentIds: [seen.document] },
    world: "MAIN",
    func: () => {
      const old = window.open;
      window.open = (url, ...rest) => {
        const to = url && new URL(url, location.href);
        if (to?.protocol !== "https:") return old.call(window, url, ...rest);
        location.assign(to.href);
        return window;
      };
      setTimeout(() => { window.open = old; }, 10000);
    },
  }).catch(() => {});

  // Up to four tries: a page can show its button before the button works, or open a menu first.
  async function pressApply(item, seen) {
    let went = "none";
    for (let tries = 0; tries < 4; tries += 1) {
      await openHere(item, seen);
      went = await move(item, seen, "apply", null, 9000);
      if (went === "moved" || went === "access") return went;
      if (went === "none") await sleep(2000);
      if (isOver(item) || !items.includes(item) || !sameStep(running.get(item.id), seen)) return "moved";
    }
    return went;
  }

  // ---------- accounts ----------

  // Sites where an account was made or used: only decides whether Sign In or Create Account is tried first.
  const HOSTS = "accountHosts";
  const hasAccount = async (host) => Boolean(((await chrome.storage.local.get(HOSTS))[HOSTS] || {})[host]);
  async function rememberAccount(host) {
    const hosts = (await chrome.storage.local.get(HOSTS))[HOSTS] || {};
    await chrome.storage.local.set({ [HOSTS]: { ...hosts, [host]: true } });
  }

  // Goes from Sign In to Create Account or back.
  const switchTo = async (item, seen, kind) => (await move(item, seen, "other", kind, 12000)) === "moved";

  // Presses the filled account form's button. Returns what to do next, or null when you have to press it.
  async function enter(item, seen) {
    const kind = seen.stage;
    const MOVED = { state: "you", note: "" };
    const pageSays = (went) => `The page says: ${went.errors.join(" ")}`.slice(0, 500);
    if (await inPage(item, seen, "notice") && item.creates) return { state: "you", note: "The site wants you to confirm your email first. Open the message it sent you, then come back and press Fill again." };
    if (kind === "account" && item.creates) return null;
    if (kind === "signin" && item.signIns && !item.creates) return (await switchTo(item, seen, "account")) ? MOVED : null;
    if (kind === "signin" && item.signIns > 1) return null;

    const consent = Boolean((await storage.getData()).preferences?.tickConsent);
    let went = await move(item, seen, "enter", { kind, consent });
    for (let wait = 0; went === "off" && wait < 3; wait += 1) { await sleep(1000); went = await move(item, seen, "enter", { kind, consent }); }
    if (went === "captcha") return { state: "you", note: "Everything is filled, but the site shows a robot check. Do that one yourself, then press its button." };
    if (went === "binding") return { state: "you", note: "Everything is filled. Creating the account also agrees to terms: read them, then press the button yourself." };
    if (went === "access") return ACCESS;
    if (went === "none" || went === "off") return null;
    if (kind === "account") item.creates += 1;
    if (kind === "signin") item.signIns += 1;
    if (went === "moved") {
      if (kind !== "email") await rememberAccount(seen.host);
      return MOVED;
    }
    if (!went.errors) return { state: "you", note: "I pressed the button, but the page did not move on. Open the tab to look." };
    const text = went.errors.join(" ");
    if (kind === "account" && /\b(already|exists?|in use|registered|taken)\b/i.test(text) && (await switchTo(item, seen, "signin"))) return MOVED;
    // No account here yet, most likely. A locked or unconfirmed one needs you, and so does any other message.
    if (kind === "signin" && /\b(incorrect|invalid|wrong|not (found|valid|recogni[sz]ed|registered)|no account|exist|match|unable|credentials|password|user ?name|email)\b/i.test(text) && !item.creates && !/\b(lock|locked|verif\w*|disabled|inactive|too many|expired)\b/i.test(text) && (await switchTo(item, seen, "account"))) return MOVED;
    return { state: "you", note: pageSays(went) };
  }

  // Presses Apply or Next ("apply", "next") and waits for what comes after it.
  // Returns "moved", "access", "still" (nothing happened), what advance.js answered, or { errors }.
  async function move(item, seen, name, value = null, limit = MOVE_MS) {
    if (item.presses >= MAX_PRESSES) return "none";
    const before = (await inPage(item, seen, "errors")) || [];
    noAccess.delete(item.id);
    const pressed = await inPage(item, seen, name, value);
    if (pressed !== "pressed") return pressed || "none";
    item.presses += 1;
    const end = Date.now() + limit;
    while (Date.now() < end) {
      await sleep(300);
      if (isOver(item) || !items.includes(item) || !sameStep(running.get(item.id), seen)) return "moved";
      if (noAccess.delete(item.id)) return "access";
      // The page can be on its way out: then there is nothing to read.
      const errors = ((await inPage(item, seen, "errors").catch(() => null)) || []).filter((text) => !before.includes(text));
      if (errors.length) {
        // "Saved" and the like can look like a complaint while the page is already moving on.
        await sleep(1200);
        if (isOver(item) || !items.includes(item) || !sameStep(running.get(item.id), seen)) return "moved";
        return { errors };
      }
    }
    // Nothing new was said, but the page was already complaining: that is the reason.
    return before.length ? { errors: before } : "still";
  }

  // What stops a step from being moved on: a required box that is empty, one the page refuses, or a
  // resume that is not in. The rest is noted, for you to come back to before you submit.
  const unsettled = (entry) => entry.status === "failed" || entry.status === "review";
  const blocks = (entry) => entry.stop || (unsettled(entry) && entry.required && entry.empty);
  const toCheck = (entry) => !entry.old && (entry.status === "failed" || (entry.status === "review" && (entry.required || !entry.empty)));
  const questionsIn = (list) => list.filter((entry) => entry.ask).slice(0, 12).map((entry) => entry.ask);
  const inTabOnly = (list) => [...new Set(list.filter((entry) => !entry.ask).map((entry) => entry.label))].slice(0, 6);
  const waitingFor = (list) => ({ questions: questionsIn(list), inTab: inTabOnly(list) });
  const names = (list) => list.slice(0, 8).map((text) => JAH.questions.short(text)).join("; ");
  const leftOver = (item) => (item.later.length ? ` Come back to: ${names(item.later)}.` : "") + (item.blank.length ? ` Optional questions left empty: ${names(item.blank)}.` : "");

  // Fills the step. A box that failed is tried once more: pages behind others can be slow to react.
  async function fillPage(item, told) {
    const more = { told: told || {}, ask: true };
    const report = await filler.autofill(item.tabId, item.roleId, more);
    let filled = count(report.items, "filled");
    if (!report.items.some((entry) => blocks(entry) && (entry.status === "failed" || /did not open/.test(entry.reason)))) return { ...report, filled };
    await sleep(1500);
    const again = await filler.autofill(item.tabId, item.roleId, more);
    filled += count(again.items, "filled");
    return { ...again, filled };
  }

  // Fills one step, moves on when it is complete and you allow it, or says what is left for you.
  async function fillStep(item, seen) {
    const { told, skip } = item;
    Object.assign(item, { told: null, skip: false });
    if (seen.stage === "submitted") {
      return { state: "submitted", note: seen.more ? "The site says you already applied for this job." : "The site confirmed it. You can close the tab." };
    }
    if (seen.stage === "review") {
      return { state: "ready", note: "This is the last page. Check every answer, then submit it yourself." + leftOver(item) };
    }
    if (["start", "form"].includes(seen.stage) && item.site !== "Workday") await noteListing(item);
    if (seen.stage === "start" && (item.hadForm || item.sent)) {
      return { state: "you", note: "An Apply button is showing after the form was filled. It may send the application, so check the page and press it yourself." };
    }
    if (seen.stage === "start") {
      const went = $("auto").checked ? await pressApply(item, seen) : "none";
      if (went === "moved") return { state: "you", note: "" };
      if (went === "access") return ACCESS;
      return { state: "you", note: "Open the tab and press Apply. The form fills by itself when it appears." };
    }
    const workday = item.site === "Workday";
    let login = "";
    let done = []; // labels the login step already dealt with
    if (["account", "signin", "email"].includes(seen.stage)) {
      // Off the known hiring platforms, you look at the site before your password goes in.
      if (seen.stage !== "email" && !(seen.host && (queueLinks.known(seen.host) || item.loginHost === seen.host))) {
        return { state: "you", ask: "login", note: `${seen.host || "This site"} asks for a login. Check that it is the employer's real site, then press Fill my login.` };
      }
      const byMe = $("login").checked && !seen.more;
      // An account you already have here: straight to Sign In.
      if (byMe && seen.stage === "account" && !item.creates && !item.signIns && (await hasAccount(seen.host)) && (await switchTo(item, seen, "signin"))) return { state: "you", note: "" };
      const press = seen.stage === "account" ? "Create Account" : seen.stage === "signin" ? "Sign In" : "Next";
      const { items: boxes } = await filler.fillAccount(item.tabId, seen.host);
      const left = boxes.filter((box) => box.status === "review" || box.status === "failed");
      login = left.length
        ? `${left.map((box) => `${box.label}: ${box.reason}`).join(" ")} Then press ${press}.`
        : `${seen.stage === "email" ? "Email" : "Login"} filled. Press ${press}.`;
      done = boxes.map((box) => box.label);
      // A box that only signs you up for messages stays empty and holds nothing up.
      if (byMe && left.every((box) => box.optional)) {
        const outcome = await enter(item, seen);
        if (outcome) return outcome;
      }
      if (!seen.more) return { state: "you", note: login };
      login = login.replace(/ ?(Then p|P)ress [^.]*\.$/, " "); // more boxes on the same page come first
    }
    const report = await fillPage(item, told);
    if (!item.title) item.title = [report.job.title, report.job.company].filter(Boolean).join(" at ");
    if (!item.job && report.job.title) item.job = report.job;
    const rest = report.items.filter((entry) => !done.includes(entry.label));
    if (seen.stage === "form") {
      const resume = await inPage(item, seen, "resumeButton").catch(() => "");
      if (resume) rest.push({ label: resume, required: true, status: "review", empty: true, stop: true, reason: "This site opens the file box only when you press its button." });
    }
    // A resume that is not in, or a value the page refuses: never "ready" by itself.
    item.held = names(rest.filter((entry) => entry.stop).map((entry) => entry.label));
    const left = count(rest, "review", "failed");
    if (seen.stage === "form") {
      const outcome = await finish(item, seen, rest, skip);
      if (outcome) return outcome;
    }
    const stuck = rest.filter((entry) => blocks(entry) || (entry.required && entry.ask));
    const canSkip = seen.stage === "form" && $("auto").checked && stuck.length > 0 && Boolean(await inPage(item, seen, "canMove").catch(() => false));
    const press = workday ? "press Save and Continue" : "press the page's own button to go on or submit";
    return { state: "you", ...waitingFor(stuck), canSkip, note: `${login}Filled ${report.filled}. ` +
      (left ? `${left} ${left === 1 ? "needs" : "need"} your attention (the popup lists them), then ${press}.` : `Check it, then ${press}.`) };
  }

  // After filling a form step: moves on, or finds that only Submit is left. Null when the step waits for you.
  async function finish(item, seen, first, skip) {
    if (await inPage(item, seen, "finished")) {
      if (first.some((entry) => entry.stop)) return null;
      const look = first.filter(toCheck).length;
      return { state: "ready", note: ONLY_SUBMIT + leftOver(item) + (look ? ` Look closely at ${look} of them: the popup says why.` : "") };
    }
    if (!$("auto").checked) return null;
    let list = first;
    for (let tries = 0; ; tries += 1) {
      if (list.some(blocks) && !skip) return null;
      let went = await move(item, seen, "next");
      // Some pages switch Next on only a moment after the last box.
      for (let wait = 0; went === "off" && wait < 3; wait += 1) { await sleep(1500); went = await move(item, seen, "next"); }
      if (went === "moved" || went === "access") {
        for (const entry of list.filter((one) => unsettled(one) && !one.old)) {
          const to = toCheck(entry) ? item.later : item.blank;
          if (!to.includes(entry.label)) to.push(entry.label);
        }
        return went === "moved" ? { state: "you", note: "" } : ACCESS;
      }
      const maybe = waitingFor(list.filter((entry) => blocks(entry) || entry.invalid || (unsettled(entry) && entry.empty && entry.ask)));
      if (skip) return { state: "you", ...maybe, note: `This step cannot be skipped: the page does not go on without an answer. ${went.errors ? `It says: ${went.errors.join(" ")}` : ""}`.trim().slice(0, 600) };
      if (went === "off") return { state: "you", ...maybe, note: "The page keeps its Next button switched off. Something on it is still missing. If none of the questions here is it, open the tab to look." };
      if (went === "binding") return { state: "you", note: "Going on from here also submits or agrees to something. Read it, then press the button yourself." };
      if (went === "still") return { state: "you", ...maybe, note: "I pressed Next, but the page did not move on. Open the tab to look." };
      if (!went.errors) return null;
      // The page found a mistake: fill again once, which also tries the other formats of a phone, ZIP or link.
      const again = await fillPage(item);
      if (!tries && again.filled) { list = again.items; continue; }
      // The boxes it marked. When it marked none, everything still empty could be the one.
      const marked = again.items.filter((entry) => blocks(entry) || entry.invalid);
      return { state: "you", ...waitingFor(marked.length ? marked : again.items.filter((entry) => unsettled(entry) && entry.empty && entry.ask)), note: `The page says: ${went.errors.join(" ")}`.slice(0, 600) };
    }
  }

  async function step(item, first) {
    // The same step again, on the same page: already done.
    if (item.done[first.document] === first.key) {
      if (item.state === "opening" || item.state === "filling") await change(item, { state: first.stage === "review" ? "ready" : first.stage === "submitted" ? "submitted" : "you" });
      return pump();
    }
    let seen = first;
    let outcome;
    running.set(item.id, seen);
    try {
      for (;;) {
        await change(item, { state: "filling", step: seen.step, note: "", ask: "", questions: [], inTab: [], canSkip: false, aside: false, noteBefore: "", seen });
        try {
          outcome = await fillStep(item, seen);
        } catch (error) {
          outcome = { state: "you", note: error.message || "Something went wrong. Open the tab to look." };
        }
        item.done[seen.document] = seen.key;
        // You may have moved on while it was filling: then the new step is next.
        const newest = running.get(item.id);
        if (sameStep(newest, seen) || item.done[newest.document] === newest.key) break;
        seen = newest;
      }
    } finally {
      running.delete(item.id);
    }
    if (isOver(item) || !items.includes(item)) return pump();
    if (outcome.state === "you" && !outcome.ask && !item.held && item.complete && seen.stage === "form") outcome = { state: "ready", noteBefore: outcome.note, note: ONLY_SUBMIT + leftOver(item) };
    await change(item, outcome);
    if (outcome.state !== "submitted") tellYou(item);
    // "You already applied", without a Submit from you here, is an older application.
    else if (!seen.more || item.sent) record(item);
    pump();
  }

  async function fillAgain(item) {
    if (running.has(item.id)) return;
    delete item.done[item.seen.document];
    Object.assign(item, { creates: 0, signIns: 0 });
    await step(item, item.seen);
  }

  // Brings a tab forward only when you are looking at this page, never while you type elsewhere,
  // and not for something you can answer here.
  function tellYou(item) {
    if (item.questions.length || item.aside) return;
    const typing = document.activeElement?.closest("#list") && document.activeElement.matches("input, select");
    if (!typing && $("jump").checked && document.visibilityState === "visible" && document.hasFocus() && !$("links").value.trim()) {
      goTo(item).catch(() => {});
    }
  }

  // ---------- starting ----------

  async function start() {
    const { links, skipped } = queueLinks.read($("links").value);
    $("skipped").replaceChildren(...skipped.map((item) => element("li", { textContent: `Skipped ${item.text}: ${item.problem}.` })));
    if (!links.length) throw new Error("No links to fill. Paste at least one job link.");
    if (!$("role").value) throw new Error("Create a role profile in settings first.");

    // The sites in these links only. Must be the first thing awaited after the click, or Chrome refuses to ask.
    const allowed = await chrome.permissions.request({ origins: [...new Set(links.map((link) => link.access))] });
    if (!allowed) throw new Error("Chrome access was not allowed, so nothing was opened.");

    // Added to the end. Nothing already in the list is touched, and a job you submitted is not opened again.
    const listed = new Set(items.filter((item) => item.state !== "closed").map((item) => item.url));
    const added = links.filter((link) => !listed.has(link.url));
    items.push(...added.map(({ url, site }) => ({
      ...fresh(), id: storage.newId(), url, site, roleId: $("role").value, state: "waiting", title: "",
    })));
    $("links").value = "";
    showStatus(`Added ${added.length} to the queue.${added.length < links.length ? " Links already in the list were left out." : ""}`);
    render();
    await save();
    pump();
  }

  async function renderRoles() {
    const data = await storage.getData();
    const chosen = $("role").value || data.activeRoleProfileId;
    $("role").replaceChildren(...data.roleProfiles.map((role) => element("option", { value: role.id, textContent: role.name })));
    if (data.roleProfiles.some((role) => role.id === chosen)) $("role").value = chosen;
  }

  // Picks up the list after this page was closed or refreshed.
  async function restore() {
    items = ((await chrome.storage.session.get("queue")).queue || []).map((item) => ({ ...fresh(), ...item }));
    for (const item of items) {
      if (item.state === "waiting" || isOver(item)) continue;
      const tab = item.tabId ? await chrome.tabs.get(item.tabId).catch(() => null) : null;
      if (!tab) Object.assign(item, closing(item));
      else if (item.state === "submitted") continue;
      else {
        // Interrupted in the middle: starts over, and is given up on like a new one if no form shows.
        if (item.state === "filling") item.state = "opening";
        if (item.state === "opening") watchForForm(item);
        if (tab.status === "complete") attach(item);
      }
    }
    render();
    await save();
    pump();
    // The page was closed while a row was being put together.
    for (const item of items.filter((one) => one.sheet === "working")) record(item, true);
    sendWaiting().catch((error) => showStatus(error.message, true));
  }

  function closing(item) {
    if (item.state === "submitted") return { state: "done", questions: [] };
    return { state: "closed", questions: [], note: item.sent ? "You pressed Submit, but no confirmation was seen before the tab closed. Check your email." : "" };
  }

  async function begin() {
    $("auto").checked = localStorage.getItem("queueAuto") !== "off";
    $("login").checked = localStorage.getItem("queueLogin") !== "off";
    $("login").addEventListener("change", () => localStorage.setItem("queueLogin", $("login").checked ? "on" : "off"));
    $("jump").checked = localStorage.getItem("queueJump") === "on";
    $("jump").addEventListener("change", () => localStorage.setItem("queueJump", $("jump").checked ? "on" : "off"));
    $("auto").addEventListener("change", () => localStorage.setItem("queueAuto", $("auto").checked ? "on" : "off"));
    const tab = await chrome.tabs.getCurrent();
    await chrome.storage.session.set({ queueTabId: tab.id });
    chrome.runtime.onMessage.addListener(onStage);
    chrome.tabs.onUpdated.addListener((tabId, info) => {
      const item = info.status === "complete" && byTab(tabId);
      if (item) attach(item);
    });
    // "Apply" often opens the form in a new tab: follow it there.
    chrome.tabs.onCreated.addListener((tab) => {
      const item = tab.openerTabId && byTab(tab.openerTabId);
      if (item && item.seen?.stage === "start") change(item, { tabId: tab.id, fromTab: item.tabId, documentId: "", done: {} });
    });
    chrome.tabs.onRemoved.addListener((tabId) => {
      const item = byTab(tabId);
      if (item?.fromTab && item.state !== "submitted" && !item.sent) change(item, { tabId: item.fromTab, fromTab: null, documentId: "", done: {} }).then(() => attach(item));
      else if (item) change(item, closing(item)).then(pump);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.roleProfiles) renderRoles();
      if (area === "local" && changes.sheet) readSheet().then(sendWaiting).catch((error) => showStatus(error.message, true));
    });
    addEventListener("pagehide", () => chrome.action.setBadgeText({ text: "" }));

    $("start").addEventListener("click", async () => {
      $("start").disabled = true;
      try {
        await start();
      } catch (error) {
        showStatus(error.message || "Something went wrong.", true);
      } finally {
        $("start").disabled = false;
      }
    });
    $("next").addEventListener("click", () => {
      const now = items.filter((other) => !other.aside);
      const item = now.find((other) => other.state === "you") || now.find(needsYou) || items.find(needsYou);
      if (item) goTo(item).catch((error) => showStatus(error.message, true));
    });
    $("clear").addEventListener("click", () => {
      items = items.filter((item) => !isOver(item));
      render();
      save();
    });
    $("at-once").addEventListener("change", pump);
    $("open-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
    await renderRoles();
    await readSheet();
    await restore();
  }

  // Only one queue page may work at a time. Holding the lock also stops Chrome freezing it.
  navigator.locks.request("jah-queue", { ifAvailable: true }, (lock) => {
    if (!lock) {
      $("already-open").hidden = false;
      $("add").hidden = true;
      return undefined;
    }
    begin().catch((error) => showStatus(error.message, true));
    return new Promise(() => {}); // until the page closes
  });
})();
