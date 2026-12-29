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

  const { storage, filler, queueLinks, sheet, applied } = globalThis.JAH;
  const $ = (id) => document.getElementById(id);

  const NO_FORM_MS = 45000;
  const SLOW_MS = 20000; // a page with no form after this no longer holds up the waiting links
  const MOVE_MS = 35000; // how long a page may take to show its next step
  const MAX_PRESSES = 30; // per application, so that a page that goes in circles stops
  const STATES = {
    held: "Not started",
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
  // access: the site Chrome is asked for. before: what the "applied before" check says; repeat: stop for it;
  // anyway: you said go on. looked: what was compared last. steps, filled: shown as progress. counted: the last step counted.
  // wasSent: you pressed Submit on an earlier try.
  const FRESH = {
    wasSent: false, before: "", repeat: false, anyway: false, looked: "", steps: 0, filled: 0, counted: "",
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

  // ---------- pause ----------
  // Paused: no tab is opened, no step is filled and no button is pressed. What is being typed at that moment is finished.
  let paused = false;
  let gates = [];
  const gate = () => (paused ? new Promise((resolve) => { gates.push(resolve); }) : Promise.resolve());
  function setPaused(on) {
    paused = on;
    localStorage.setItem("queuePaused", on ? "on" : "off");
    render();
    if (on) return;
    const waiting = gates;
    gates = [];
    waiting.forEach((go) => go());
    pump();
  }
  const isHalted = (item) => paused && ["waiting", "opening", "filling"].includes(item.state);

  const isOver = (item) => item.state === "closed" || item.state === "done";
  const byTab = (tabId) => items.find((item) => item.tabId === tabId && !isOver(item));
  const needsYou = (item) => item.state === "you" || item.state === "ready";
  // Kept when Chrome closes. An answer for one application only (`told`) stays in memory.
  const save = () => chrome.storage.local.set({ queue: items.map((item) => ({ ...item, told: null })) });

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

  const resumeName = (role) => `${role.resume?.filename || "No resume"} (${role.name})`;

  // Which resume, and with it which profile's answers. Only before the application is opened.
  function resumePicker(item) {
    const box = element("select", {}, ...roles.map((role) => element("option", { value: role.id, textContent: resumeName(role) })));
    box.value = roles.some((role) => role.id === item.roleId) ? item.roleId : $("role").value;
    box.addEventListener("change", () => change(item, { roleId: box.value }).catch((error) => showStatus(error.message, true)));
    return element("label", {}, "Resume", box);
  }

  // "Step 2 of 7: My Information · 12 filled · 3 left for you"
  function progress(item) {
    if (item.state === "held" || item.state === "waiting") return [];
    const at = item.seen?.stage === "form" && item.steps ? `Step ${item.seen.of || item.steps}: ${item.step}` : item.step;
    const left = item.state === "you" ? item.questions.length + item.inTab.length : 0;
    return [at, item.filled ? `${item.filled} filled` : "", left ? `${left} left for you` : ""];
  }

  function row(item) {
    const button = (text, action) => {
      const node = element("button", { type: "button", textContent: text });
      node.addEventListener("click", () => Promise.resolve(action()).catch((error) => showStatus(error.message, true)));
      return node;
    };
    const buttons = [];
    const role = roles.find((one) => one.id === item.roleId);
    const canPick = roles.length > 0 && ["held", "waiting", "closed"].includes(item.state);
    if (item.state === "held") buttons.push(button(item.repeat ? "Apply anyway" : "Start", () => startThese([item])));
    if (item.ask === "repeat") buttons.push(button("Apply anyway", () => { item.anyway = true; return fillAgain(item); }));
    if (item.state === "closed") buttons.push(button("Open again", () => reopen(item)));
    else if (item.tabId && item.state !== "done") buttons.push(button("Go to tab", () => goTo(item)));
    if (item.ask === "access") buttons.push(button("Allow access", () => allowAccess(item)));
    if (item.ask === "login") buttons.push(button("Fill my login", () => { item.loginHost = item.seen.host; return fillAgain(item, true); }));
    else if (needsYou(item) && item.ask !== "repeat" && item.seen && item.seen.stage !== "start") buttons.push(button("Fill again", () => fillAgain(item, true)));
    if (item.sheet === "error") buttons.push(button("Try the sheet again", () => record(item, true)));
    if (item.state === "closed" && item.sent && !item.sheet && sheetOn) buttons.push(button("I submitted it: add to my sheet", () => record(item, true)));
    if (item.canSkip && item.state === "you") buttons.push(button("Skip this step for now", () => skip(item)));
    if (needsYou(item)) buttons.push(button(item.aside ? "Bring back" : "Come back later", () => change(item, { aside: !item.aside })));
    if (paused || (!running.has(item.id) && item.state !== "opening")) buttons.push(button("Remove", () => remove(item)));

    const node = element("li", { className: item.state },
      element("span", { className: "state", textContent: isHalted(item) ? "Paused" : item.aside && needsYou(item) ? `${STATES[item.state]}, set aside` : STATES[item.state] }),
      element("span", { className: "about" },
        element("strong", { textContent: titleOf(item) }),
        element("span", { className: "hint", textContent: [item.site, typeof item.listing?.score === "number" ? `Score ${item.listing.score}` : "", !canPick && role ? resumeName(role) : "", ...progress(item)].filter(Boolean).join(" · ") }),
        ...(item.before ? [element("span", { className: item.repeat ? "before" : "", textContent: item.before })] : []),
        ...(item.note ? [element("span", { textContent: item.note })] : []),
        ...(item.state === "you" && item.inTab.length ? [element("span", { textContent: `Only in the tab: ${item.inTab.join("; ")}` })] : []),
        ...(item.sheetNote ? [element("span", { className: "hint", textContent: item.sheetNote })] : []),
        ...(canPick ? [resumePicker(item)] : [])),
      element("span", { className: "buttons" }, ...buttons),
      ...(item.state === "you" && item.questions.length ? [folded(item, questionForm(item))] : []));
    node.dataset.url = item.url;
    return node;
  }

  // More than a few questions stay folded away until you want them.
  function folded(item, form) {
    const many = item.questions.length;
    return element("details", { className: "asks", open: many <= 3 }, element("summary", { textContent: `${many} ${many === 1 ? "question" : "questions"} only you can answer` }), form);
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
    // One setting answers every wording of its question.
    const nameOf = (entry, roleId) => entry.saveTo || `${roleId}|${norm(entry.question)}`;
    const names = new Set(kept.map((entry) => nameOf(entry, item.roleId)));
    for (const other of items) {
      if (other === item || other.state !== "you" || running.has(other.id) || typed(other)) continue;
      if (other.questions.some((entry) => !entry.direct && names.has(nameOf(entry, other.roleId)))) {
        fillAgain(other).catch((error) => showStatus(error.message, true));
      }
    }
    item.told = told;
    renderOnce().catch((error) => showStatus(error.message, true));
    await fillAgain(item);
  }
  const typed = (item) => [...(drawn.get(item.id)?.node.querySelectorAll(".questions input, .questions select") || [])].some((box) => box.value);

  // ---------- questions every employer asks: answered once ----------

  const ONCE = [
    ["profile.previouslyEmployed", "Have you worked for the company before?"],
    ["profile.referred", "Were you referred by someone who works there?"],
    ["profile.relatives", "Do you have relatives working there?"],
    ["profile.nonCompete", "Are you bound by a non-compete or similar agreement?"],
    ["profile.meetsMinimum", "Do you meet the job's minimum qualifications?"],
    ["profile.onsite", "Can you work on site or hybrid?"],
    ["profile.relocate", "Are you willing to relocate?"],
    ["profile.travel", "Are you willing to travel?"],
    ["profile.contactEmployer", "May they contact your current employer?"],
    ["profile.contactAtWork", "May they contact you at your current workplace?"],
    ["profile.futureContact", "May they contact you about other jobs?"],
    ["profile.aiOptOut", "Do you want to opt out of AI in hiring?"],
    ["profile.discharged", "Ever fired, discharged or asked to resign from a job?"],
    ["profile.excluded", "Ever excluded, suspended, sanctioned or investigated by Medicare, Medicaid or another federal program?"],
    ["sensitive.essentialFunctions", "Can you perform the essential functions of the job, with or without accommodation?"],
    ["sensitive.workAuthorized", "Are you legally authorized to work in the U.S.?"],
    ["sensitive.sponsorship", "Do you need visa sponsorship, now or in the future?"],
    ["sensitive.over18", "Are you at least 18?"],
    ["sensitive.workVerification", "Can you show proof of identity and work authorization?"],
    ["sensitive.backgroundCheck", "Are you willing to have a background check?"],
    ["sensitive.drugScreen", "Are you willing to take a drug test?"],
    ["profile.howHeard", "How did you hear about the job?", "e.g. LinkedIn"],
    ["profile.professionalLicense", "Professional license: state, number, expiration", "N/A if you have none"],
    ["profile.references", "Two professional references", "Name, job, address, phone, email; then the second"],
  ];

  // Shows the ones without an answer. Nothing is chosen for you.
  async function renderOnce() {
    const data = await storage.getData();
    const open = ONCE.filter(([path]) => { const [section, key] = path.split("."); return !String(data[section][key] || "").trim(); });
    $("once").hidden = !open.length;
    $("once-heading").textContent = `Answer ${open.length} common ${open.length === 1 ? "question" : "questions"} once, so the queue stops asking`;
    const old = new Map([...$("once-form").querySelectorAll("[name]")].map((box) => [box.name, box.value]));
    $("once-form").replaceChildren(...open.map(([path, text, hint]) => {
      const box = hint ? element("input", { type: "text", maxLength: 500, autocomplete: "off", placeholder: hint })
        : element("select", {}, element("option", { value: "", textContent: "Choose" }), ...["Yes", "No"].map((word) => element("option", { value: word, textContent: word })));
      box.name = path;
      box.value = old.get(path) || "";
      return element("label", {}, text, box);
    }), element("button", { type: "submit", textContent: "Save these answers" }));
  }

  async function saveOnce() {
    const given = [...$("once-form").querySelectorAll("[name]")].filter((box) => box.value.trim());
    if (!given.length) throw new Error("Choose at least one answer first.");
    for (const box of given) {
      const [section, key] = box.name.split(".");
      await (section === "sensitive" ? storage.setSensitiveField : storage.setProfileField)(key, box.value.trim());
    }
    showStatus(`Saved ${given.length === 1 ? "your answer" : `${given.length} answers`}.`);
    await renderOnce();
    // Applications that wait for an answer try again, unless you are typing in them.
    await atOnce((item) => item.state === "you" && !item.aside && !item.ask && item.questions.length > 0 && !running.has(item.id) && !typed(item), fillAgain);
  }

  // Your own press: tries the page's Next with something still unanswered. The page decides.
  async function skip(item) {
    if (running.has(item.id)) return;
    item.skip = true;
    await fillAgain(item);
  }

  // Only rows that changed are drawn again, so an answer you are typing in another row stays.
  const drawn = new Map(); // item id -> { look, node }
  // What needs you is on top.
  const ORDER = { you: 0, ready: 1, filling: 2, opening: 2, waiting: 3, held: 4, submitted: 6, closed: 7, done: 8 };
  const place = (item) => (item.aside && needsYou(item) ? 5 : ORDER[item.state]);

  function sortList() {
    // Moving a row takes the cursor out of it: wait until you are done there.
    if ($("list").contains(document.activeElement) && document.activeElement.matches("input, select, textarea")) return;
    if ($("list").matches(":hover")) return; // nor move a button away from under your mouse
    let next = $("list").firstElementChild;
    for (const item of [...items].sort((a, b) => place(a) - place(b))) {
      const { node } = drawn.get(item.id);
      if (node === next) next = next.nextElementSibling;
      else $("list").insertBefore(node, next);
    }
  }

  function renderList() {
    const list = $("list");
    for (const [id, { node }] of drawn) {
      if (!items.some((item) => item.id === id)) { node.remove(); drawn.delete(id); }
    }
    for (const item of items) {
      const look = JSON.stringify([isHalted(item), paused, rolesLook, item.before, item.repeat, item.steps, item.filled, item.seen?.of, item.listing?.score, item.state, titleOf(item), item.site, item.step, item.note, item.ask, item.sheet, item.sheetNote, item.sent, sheetOn, item.tabId, item.questions, item.inTab, item.canSkip, item.aside, item.seen?.stage, running.has(item.id)]);
      const old = drawn.get(item.id);
      if (old?.look === look) continue;
      const node = row(item);
      if (old) old.node.replaceWith(node);
      else list.append(node);
      drawn.set(item.id, { look, node });
    }
    sortList();
  }

  function render() {
    const count = (test) => items.filter(test).length;
    const waiting = count((item) => needsYou(item) && !item.aside);
    const aside = count((item) => needsYou(item) && item.aside);
    const busy = count((item) => ["waiting", "opening", "filling"].includes(item.state));
    const sent = count((item) => item.state === "submitted" || item.state === "done");
    const held = count((item) => item.state === "held");
    const ready = count(canStart);
    const jammed = count(isStuck);
    $("pause").hidden = !items.length;
    $("pause").textContent = paused ? "Resume" : "Pause";
    $("pause").classList.toggle("paused", paused);
    $("summary").textContent = items.length
      ? `${paused ? "Paused. " : ""}${waiting} ${waiting === 1 ? "needs" : "need"} you, ${aside ? `${aside} set aside, ` : ""}${held ? `${held} not started, ` : ""}${busy} ${paused ? "on hold" : "still working"}, ${sent} submitted, ${items.length} in the list.`
      : "Nothing here yet.";
    $("next").hidden = !waiting && !aside;
    $("go").hidden = !ready;
    $("go").textContent = `Start filling (${ready})`;
    $("retry").hidden = !jammed;
    $("retry").textContent = `Retry all stuck (${jammed})`;
    $("clear").hidden = !count(isOver);
    renderList();
    chrome.action.setBadgeText({ text: waiting ? String(waiting) : "" }).catch(() => {});
  }

  async function change(item, values) {
    Object.assign(item, values);
    render();
    await save();
  }

  // ---------- applied before ----------

  // Not started yet: compares each with your sheet, tracker and the rest of this list.
  async function checkHeld(maxAge) {
    if (!items.some((item) => item.state === "held")) return;
    const { records, problem } = await applied.load({ queue: items, maxAge });
    for (const item of items.filter((one) => one.state === "held" && !one.anyway && !one.wasSent)) {
      const hit = applied.find(jobOf(item), records);
      Object.assign(item, { before: applied.describe(hit), repeat: applied.isRepeat(hit) });
    }
    $("sheet-problem").textContent = problem ? `Your sheet could not be checked for earlier applications. ${problem}` : "";
    render();
    await save();
  }
  const titleOf = (item) => item.title || [item.listing?.title, item.listing?.company].filter(Boolean).join(" at ") || item.url;
  const jobOf = (item) => ({ id: item.id, url: item.url, title: item.job?.title, company: item.listing?.company || item.job?.company }); // Workday pages name it in short
  const checkAgain = (maxAge) => checkHeld(maxAge).catch((error) => showStatus(error.message, true));

  const REPEAT = { state: "you", ask: "repeat", note: "Stopped here. Press Apply anyway to go on, or remove it." };

  // Started: a pasted link shows its title only once the page is open. An outcome when you applied before.
  async function appliedBefore(item) {
    if (item.anyway || item.sent) return null;
    const look = JSON.stringify(jobOf(item));
    if (item.looked === look) return item.repeat ? REPEAT : null; // another step does not get past it
    let hit;
    try {
      hit = applied.find(jobOf(item), (await applied.load({ queue: items, maxAge: 600000 })).records);
    } catch {
      return null; // the check failing never stops an application
    }
    Object.assign(item, { looked: look, before: applied.describe(hit), repeat: applied.isRepeat(hit) });
    return item.repeat ? REPEAT : null;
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

  // What is known about the job stays; everything about the old tab goes.
  const again = (item, state, note = "") => ({
    ...fresh(), state, note, job: item.job, listing: item.listing, later: item.later, before: item.before, repeat: item.repeat, anyway: item.anyway,
    creates: item.creates, wasSent: item.sent || item.wasSent, // one new account per application, also after starting over
  });

  // One you may have submitted waits for a second word from you.
  const reopen = (item) => (item.sent
    ? change(item, { ...again(item, "held"), repeat: true, anyway: false, before: "You pressed Submit on this one earlier, but no confirmation was seen. Check your email before applying again." })
    : startThese([item]));

  // ---------- starting and retrying ----------

  const canStart = (item) => item.state === "held" && !item.repeat;

  // Your press. Asking Chrome for the sites must come first, or it refuses to ask.
  async function startThese(list) {
    if (!list.length) return;
    if (!roles.length) throw new Error("Create a role profile in settings first.");
    const allowed = await chrome.permissions.request({ origins: [...new Set(list.map((item) => item.access).filter(Boolean))] });
    if (!allowed) throw new Error("Chrome access was not allowed, so nothing was opened.");
    for (const item of list) {
      if (!items.includes(item) || !["held", "closed"].includes(item.state)) continue; // pressed twice
      Object.assign(item, again(item, "waiting"), { anyway: item.anyway || item.repeat });
      if (!roles.some((role) => role.id === item.roleId)) item.roleId = $("role").value; // that profile was deleted
    }
    render();
    await save();
    if (paused) showStatus("The queue is paused. Press Resume to start these.");
    pump();
  }

  // Waits for you, but not for an answer, a permission or a login that was refused: worth another try.
  const isStuck = (item) => item.state === "you" && !item.aside && !item.ask && !item.questions.length && !running.has(item.id) &&
    !((item.creates || item.signIns) && ["account", "signin"].includes(item.seen?.stage)) && !(item.seen?.stage === "start" && (item.hadForm || item.sent));

  async function retry(item) {
    const there = item.seen && (await chrome.scripting.executeScript({ target: { tabId: item.tabId, documentIds: [item.seen.document] }, func: () => true }).catch(() => []))[0]?.result;
    if (there) return fillAgain(item);
    // Nothing was recognised, or that page is gone: load it again, but never over something you typed there.
    const typed = await chrome.scripting.executeScript({
      target: { tabId: item.tabId, allFrames: true },
      func: () => [...document.querySelectorAll("input:not([type=hidden]), textarea")].some((box) => box.value !== box.defaultValue || box.checked !== box.defaultChecked),
    }).catch(() => []);
    if (typed.some((frame) => frame.result)) throw new Error("Not retried, because something is typed in that page and reloading would clear it. Open the tab to look.");
    await change(item, { state: "opening", note: "", seen: null, slow: false, reloaded: false });
    await chrome.tabs.reload(item.tabId);
    watchForForm(item);
  }

  // As many at once as you chose, like the first time.
  async function atOnce(test, action) {
    const list = items.filter(test);
    const work = async () => {
      for (let item = list.shift(); item; item = list.shift()) {
        await gate();
        if (!items.includes(item) || !test(item)) continue;
        await action(item).catch((error) => change(item, { state: "you", note: error.message }));
      }
    };
    await Promise.all(Array.from({ length: Number($("at-once").value) }, work));
  }
  const retryAll = () => atOnce(isStuck, retry);

  // Opens waiting links, up to the number you chose. One that waits for you is not counted.
  function pump() {
    if (paused) return;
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
      // Chrome's memory saver would throw the half-filled form away.
      chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {});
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
      if (paused) { watchForForm(item); return; } // the time starts again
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
    const of = /^\d{1,2} of \d{1,2}$/.test(message.of) ? message.of : "";
    const seen = { of, stage, key: String(message.key), step: String(message.step).slice(0, 100), more: Boolean(message.more), document: sender.documentId, host };
    if (message.title && (sender.frameId === 0 || !item.title)) item.title = String(message.title).slice(0, 200);
    if (message.job?.title && (sender.frameId === 0 || !item.job)) item.job = { title: String(message.job.title).slice(0, 500), company: String(message.job.company || item.job?.company || "").slice(0, 500) };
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
      await gate();
      if (isOver(item) || !items.includes(item)) return "moved";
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
    await gate();
    if (isOver(item) || !items.includes(item) || !sameStep(running.get(item.id), seen)) return "moved";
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
    await gate();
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
    if (seen.stage === "form" && item.counted !== `${seen.document} ${seen.key}`) Object.assign(item, { steps: item.steps + 1, counted: `${seen.document} ${seen.key}` });
    const repeat = await appliedBefore(item);
    if (repeat) return repeat;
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
      if (byMe && seen.stage === "account" && !item.signIns && (await hasAccount(seen.host)) && (await switchTo(item, seen, "signin"))) return { state: "you", note: "" };
      const press = seen.stage === "account" ? "Create Account" : seen.stage === "signin" ? "Sign In" : "Next";
      const trusted = queueLinks.known(seen.host) || item.loginHost === seen.host;
      const { items: boxes } = await filler.fillAccount(item.tabId, seen.host, !trusted);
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
    item.filled += report.filled;
    if (!item.title) item.title = [report.job.title, report.job.company].filter(Boolean).join(" at ");
    if (!item.job && report.job.title) {
      item.job = report.job;
      const late = await appliedBefore(item); // the page named the job only now
      if (late) return late;
    }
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
        if (paused) {
          await gate();
          if (isOver(item) || !items.includes(item)) break;
          seen = running.get(item.id); // you may have moved on meanwhile
        }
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

  // fresh: you asked for it yourself, so an account button may be pressed once more.
  async function fillAgain(item, fresh = false) {
    if (running.has(item.id)) return;
    delete item.done[item.seen.document];
    Object.assign(item, { presses: 0 }, fresh ? { creates: 0, signIns: 0 } : {});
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

    // Added to the end. Nothing already in the list is touched, and a job you submitted is not opened again.
    const listed = new Set(items.filter((item) => item.state !== "closed").map((item) => item.url));
    const added = links.filter((link) => !listed.has(link.url));
    items.push(...added.map(({ url, site, access }) => ({
      ...fresh(), id: storage.newId(), url, site, access, roleId: $("role").value, state: "held", title: "",
    })));
    $("links").value = "";
    showStatus(`Added ${added.length} to the queue.${added.length < links.length ? " Links already in the list were left out." : ""}`);
    render();
    await save();
    await checkAgain();
  }

  // Jobs added in the Review tab, with what the review already knows.
  const takeInbox = () => applied.receive(async (jobs) => {
    const listed = new Set(items.filter((item) => item.state !== "closed").map((item) => item.url));
    for (const { url, site, access, roleId, job, listing } of jobs) {
      if (listed.has(url)) continue;
      listed.add(url);
      items.push({ ...fresh(), id: storage.newId(), url, site, access, roleId, job, listing, state: "held", title: [job?.title, job?.company].filter(Boolean).join(" at ") });
    }
    render();
    await save();
  }).then(() => checkAgain());

  let roles = [];
  let rolesLook = "";
  async function renderRoles() {
    const data = await storage.getData();
    const chosen = $("role").value || data.activeRoleProfileId;
    $("role").replaceChildren(...data.roleProfiles.map((role) => element("option", { value: role.id, textContent: resumeName(role) })));
    roles = data.roleProfiles;
    rolesLook = JSON.stringify(roles.map((role) => [role.id, resumeName(role)]));
    if (data.roleProfiles.some((role) => role.id === chosen)) $("role").value = chosen;
    render();
  }

  // Picks up the list after this page was closed or refreshed.
  async function restore() {
    const { queue } = await chrome.storage.local.get("queue");
    items = (Array.isArray(queue) ? queue : []).filter((item) => item?.id && item.url && STATES[item.state]).map((item) => ({ ...fresh(), ...item }));
    // Session storage is emptied when Chrome closes, and then the tab numbers mean nothing any more. Reloading
    // the extension empties it too, but leaves the tabs open: those are carried on with.
    if (!(await chrome.storage.session.get("queueAlive")).queueAlive) {
      items = items.filter((item) => item.state !== "done" || item.sheet !== "done");
      for (const item of items) if (!(await stillOpen(item))) afterRestart(item);
      await chrome.storage.session.set({ queueAlive: true });
    }
    for (const item of items) {
      if (["held", "waiting"].includes(item.state) || isOver(item)) continue;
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

  async function stillOpen(item) {
    const tab = item.tabId ? await chrome.tabs.get(item.tabId).catch(() => null) : null;
    try {
      const { hostname } = new URL(tab.url);
      return hostname === new URL(item.url).hostname || hostname === item.seen?.host;
    } catch {
      return false;
    }
  }

  // You decide when each one opens again.
  function afterRestart(item) {
    if (item.state === "held" || isOver(item)) return;
    if (item.state === "submitted" || item.sent) Object.assign(item, closing(item), { tabId: null, fromTab: null });
    else Object.assign(item, again(item, "held", item.state === "waiting" ? "" : `Chrome was closed${item.step ? ` at "${item.step}"` : " while this was open"}. Starting it opens the application again: the site may have kept what was saved.`));
  }

  function closing(item) {
    if (item.state === "submitted") return { state: "done", questions: [] };
    return { state: "closed", questions: [], note: item.sent ? "You pressed Submit, but no confirmation was seen before the tab closed. Check your email." : "" };
  }

  async function begin() {
    $("start").disabled = true; // until the saved list is back
    $("auto").checked = localStorage.getItem("queueAuto") !== "off";
    $("login").checked = localStorage.getItem("queueLogin") !== "off";
    $("login").addEventListener("change", () => localStorage.setItem("queueLogin", $("login").checked ? "on" : "off"));
    paused = localStorage.getItem("queuePaused") === "on";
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
      for (const other of items) if (other.fromTab === tabId) other.fromTab = null; // nothing left to go back to
      const item = byTab(tabId);
      if (item?.fromTab && item.state !== "submitted" && !item.sent) change(item, { tabId: item.fromTab, fromTab: null, documentId: "", done: {} }).then(() => attach(item));
      else if (item) change(item, closing(item)).then(pump);
    });
    const onStorage = (changes, area) => {
      if (area === "local" && changes.queue && !changes.queue.newValue) { items = []; render(); } // all data was deleted in settings
      if (area === "local" && changes.roleProfiles) renderRoles();
      if (area === "local" && (changes.profile || changes.sensitive)) renderOnce().catch((error) => showStatus(error.message, true));
      if (area === "local" && changes.queueInbox?.newValue) takeInbox().catch((error) => showStatus(error.message, true));
      if (area === "local" && changes.sheet) {
        checkAgain(0);
        readSheet().then(sendWaiting).catch((error) => showStatus(error.message, true));
      }
    };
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
    const press = (id, action) => $(id).addEventListener("click", () => Promise.resolve(action()).catch((error) => showStatus(error.message, true)));
    press("go", () => startThese(items.filter(canStart)));
    press("retry", retryAll);
    press("pause", () => setPaused(!paused));
    $("once-form").addEventListener("submit", (event) => { event.preventDefault(); saveOnce().catch((error) => showStatus(error.message, true)); });
    // Rows that waited for you to leave a box are moved then.
    $("list").addEventListener("focusout", () => after(200, sortList));
    $("list").addEventListener("mouseleave", sortList);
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
    await renderOnce();
    await readSheet();
    await restore();
    // Only now: saving before the list is back would lose it.
    chrome.storage.onChanged.addListener(onStorage);
    $("start").disabled = false;
    await takeInbox();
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
