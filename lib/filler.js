// Runs the filler in a tab. Shared by the popup (the page you are on) and the application
// queue (tabs it opened), so both behave the same. Extension pages only, never a web page.

(function () {
  "use strict";

  const JAH = globalThis.JAH;
  const { storage, engine } = JAH;

  // Loaded into the page in this order. Add new adapter files here.
  const CONTENT_FILES = [
    "lib/fieldMap.js",
    "lib/questions.js",
    "lib/choices.js",
    "content/dom.js",
    "content/controls.js",
    "content/adapters/greenhouse.js",
    "content/adapters/workday.js",
    "content/adapters/paylocity.js",
    "content/adapters/generic.js",
    "content/engine.js",
    "content/audit.js",
  ];

  const resultsKey = (tabId) => `results:${tabId}`;

  // Company and title from the frame most likely to know them (a platform form first).
  function bestJob(frames) {
    const known = (frame) => frame.result?.job && (frame.result.job.company || frame.result.job.title);
    const specific = frames.find((frame) => known(frame) && frame.result.adapterId !== "generic");
    const found = specific || frames.find(known);
    return found ? { company: found.result.job.company || "", title: found.result.job.title || "" } : { company: "", title: "" };
  }

  // The resume as plain text (base64), the only form that can travel to a page frame.
  async function readResume(role) {
    const record = await storage.getResume(role.resume.id);
    if (!record) return null;
    return { name: record.filename, mimeType: record.mimeType, base64: storage.bytesToBase64(record.bytes) };
  }

  async function fillFrame(tabId, frame, data, role, told) {
    const scan = frame.result;
    const planned = engine.plan(scan.fields, data, role, told);
    const results = planned.results;
    let fills = planned.fills;
    const fromAnswer = new Map(planned.fills.filter((item) => item.fromAnswer).map((item) => [item.index, item.value]));

    const describe = (index) => {
      const { label, required } = scan.fields[index];
      return { index, label, required };
    };

    // The resume goes only to a frame that has a resume box, and only if its file exists.
    let files;
    if (fills.some((item) => item.upload)) {
      const resume = await readResume(role);
      if (resume) {
        files = { resume };
      } else {
        for (const item of fills.filter((fill) => fill.upload)) {
          results.push({
            ...describe(item.index),
            status: "review",
            look: true,
            stop: true,
            reason: "The resume file is missing. Add it again in settings.",
          });
        }
        fills = fills.filter((item) => !item.upload);
      }
    }
    if (!fills.length) return { results, used: [] };

    try {
      // Only this frame receives values, and only the ones it is about to use.
      const [response] = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [frame.documentId] },
        func: (scanId, items, resumeFiles) => globalThis.JAH.engine.fill(scanId, items, resumeFiles),
        args: [scan.scanId, fills.map(({ fromAnswer: _, ...item }) => item), files || null],
      });
      if (!Array.isArray(response?.result)) throw new Error("No result");
      const filled = response.result.map((item) => ({ ...describe(item.index), ...item }));
      // Saved answers that really went into the page, kept for the tracker.
      const used = filled
        .filter((item) => item.status === "filled" && fromAnswer.has(item.index))
        .map((item) => ({ label: item.label, value: fromAnswer.get(item.index) }));
      return { results: results.concat(filled), used };
    } catch {
      return {
        results: results.concat(
          fills.map(({ index }) => ({
            ...describe(index),
            status: "failed",
            reason: "The page changed or blocked filling. Check this field.",
          }))
        ),
        used: [],
      };
    }
  }

  // A question for the queue page to ask you: { question, choices, saveTo, flip, direct, input, multi, hint }.
  // direct: your answer is used for this application only, not saved.
  function askFor(field, result) {
    if (result.status === "filled" || (result.status === "skipped" && !field.invalid)) return null;
    const { question, saveTo, flip } = result;
    const { input = "text", multi = false, hint = "" } = field.ask || {};
    const choices = [result.choices, field.ask?.choices, field.choices].find((list) => list?.length) || [];
    if (question) return { question, choices, saveTo: saveTo || "", flip: Boolean(flip), direct: false, input, multi, hint };
    return field.ask ? { question: field.ask.question, choices, saveTo: "", flip: false, direct: true, input, multi, hint } : null;
  }

  // Reads the options of required lists that have to be opened first, so that you can pick one.
  async function addChoices(tabId, frame, asked) {
    const closed = asked.filter(({ field, ask }) => field.type === "select" && !ask.choices.length && (field.required || field.invalid)).slice(0, 12);
    if (!closed.length) return;
    try {
      const [done] = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [frame.documentId] },
        func: (scanId, indexes) => globalThis.JAH.engine.peek(scanId, indexes),
        args: [frame.result.scanId, closed.map(({ field }) => field.index)],
      });
      for (const { field, ask } of closed) ask.choices = done?.result?.[field.index] || [];
    } catch { /* asked without its options */ }
  }

  // Fills one tab with one role profile. Saves the report for that tab and returns it.
  // From the queue: told, answers you typed there for this application; ask, prepare its questions.
  async function autofill(tabId, roleId, { told = {}, ask: asking = false } = {}) {
    const key = resultsKey(tabId);
    await chrome.storage.session.remove(key);
    const data = await storage.getData();
    const role = data.roleProfiles.find((item) => item.id === roleId);
    if (!role) throw new Error("Choose a role profile first.");

    // Blank entries at the end of a list get no block on the page.
    const filledUpTo = (list, keys) => (list || []).reduce((last, entry, i) => (keys.some((name) => String(entry[name] || "").trim()) ? i + 1 : last), 0);

    const target = { tabId, allFrames: true };
    let frames;
    let prepared = [];
    try {
      await chrome.scripting.executeScript({ target, files: CONTENT_FILES });
      // Workday: add Work Experience / Education / Languages blocks for your saved entries.
      prepared = await chrome.scripting.executeScript({
        target,
        func: (counts) => globalThis.JAH?.engine?.prepare(counts),
        args: [{
          experience: filledUpTo(data.experience, ["jobTitle", "company"]),
          education: data.education.school.trim() ? 1 : 0,
          languages: filledUpTo(data.languages, ["language"]),
        }],
      });
      frames = await chrome.scripting.executeScript({
        target,
        func: () => globalThis.JAH?.engine?.scan(),
      });
    } catch {
      throw new Error("Chrome does not let extensions work on this page.");
    }

    const scanned = frames.filter((frame) => frame.result);
    if (!scanned.length) throw new Error("This page could not be read. Refresh it and try again.");

    // If a platform adapter found its form, fill only that. Fields elsewhere on the
    // page (a newsletter box on an employer's site, say) are left alone.
    const hasFields = (frame) => frame.result.fields.length > 0;
    const specific = scanned.filter((frame) => frame.result.adapterId !== "generic" && hasFields(frame));
    const targets = specific.length ? specific : scanned;
    const ignored = scanned.filter((frame) => !targets.includes(frame) && hasFields(frame));

    const items = [];
    const answersUsed = [];
    for (const frame of targets) {
      const { results, used } = await fillFrame(tabId, frame, data, role, told);
      const asked = [];
      for (const result of results) {
        const { index, label, required, status, reason, look, stop, old } = result;
        const field = frame.result.fields[index] || {};
        const ask = asking ? askFor(field, result) : null;
        if (ask) asked.push({ field, ask });
        items.push({ label, required, status, reason, empty: !field.filled && !look, ...(stop && { stop }), ...(old && { old }), ...(field.invalid && status !== "filled" && { invalid: true }), ...(ask && { ask }) });
      }
      if (asking) await addChoices(tabId, frame, asked);
      answersUsed.push(...used);
    }

    const reached = new Set(scanned.map((frame) => frame.result.origin));
    const blocked = new Set(
      scanned.flatMap((frame) => frame.result.blockedFrames).filter((origin) => !reached.has(origin))
    );
    const notes = [...blocked].map(
      (origin) => `An embedded frame from ${origin} could not be reached. Fill its fields yourself.`
    );
    if (ignored.length) {
      const names = [...new Set(specific.map((frame) => frame.result.adapterName))].join(" and ");
      notes.push(`A ${names} form was found, so other fields on this page were left alone.`);
    }
    const addedBy = { experience: 0, education: 0, languages: 0 };
    for (const frame of prepared) {
      for (const [name, count] of Object.entries(frame.result?.sections || {})) addedBy[name] = (addedBy[name] || 0) + count;
    }
    const titles = { experience: "Work Experience", education: "Education", languages: "Languages" };
    for (const [name, count] of Object.entries(addedBy)) {
      if (count) notes.push(`Added ${count} ${titles[name]} ${count === 1 ? "block" : "blocks"} for your saved entries. Check them, and delete any you do not need.`);
    }
    if (frames.length > scanned.length) notes.push("Part of this page could not be read.");

    const top = scanned.find((frame) => frame.frameId === 0);
    const report = {
      time: Date.now(),
      url: top?.result.url,
      documentIds: scanned.map((frame) => frame.documentId),
      roleName: role.name,
      resumeFilename: role.resume?.filename || "",
      answersUsed,
      job: bestJob(targets.concat(top ? [top] : [])),
      adapters: [...new Set(targets.map((frame) => frame.result.adapterName))],
      items,
      notes,
    };
    await chrome.storage.session.set({ [key]: report });
    return report;
  }

  // Fills a Create Account or Sign In form with your saved login. Presses nothing.
  // The password goes to one frame only, and only once content/account.js has recognised the form
  // and allowed the address. It checks both again, inside the page, right before filling.
  // host: from the queue, the only site that may receive the login.
  // emailOnly: a site you have not approved yet, which may ask for an email but gets no password.
  async function fillAccount(tabId, host = "", emailOnly = false) {
    const login = await storage.getLogin();
    const data = await storage.getData();
    const target = { tabId, allFrames: true };
    let frames;
    try {
      await chrome.scripting.executeScript({ target, files: [...CONTENT_FILES, "content/account.js"] });
      frames = await chrome.scripting.executeScript({ target, func: () => globalThis.JAH?.account?.look() });
    } catch {
      throw new Error("Chrome does not let extensions work on this page.");
    }
    const found = frames.filter((frame) => frame.result?.kind);
    if (found.length > 1) throw new Error("This page has more than one account form. Fill it yourself.");
    if (!found.length) {
      const reason = frames.map((frame) => frame.result?.reason).find(Boolean);
      throw new Error(reason || "No Create Account or Sign In form was found on this page. If it is there, part of the page may come from another website.");
    }
    if (emailOnly && found[0].result.kind !== "email") throw new Error("The page changed and now asks for a password. Check that it is the employer's real site, then press Fill again.");
    if (!login.password && found[0].result.kind !== "email") throw new Error("Add your password under Job account login in settings first.");
    const { firstName, lastName, phone, email } = data.profile;
    const values = { email: login.email || email, firstName, lastName, phone, tickConsent: data.preferences.tickConsent, host };
    // An email-only page does not get the password at all.
    if (found[0].result.kind !== "email") values.password = login.password;
    const [done] = await chrome.scripting.executeScript({
      target: { tabId, documentIds: [found[0].documentId] },
      func: (login) => JAH.account.fill(login),
      args: [values],
    });
    if (!done?.result?.kind) throw new Error(done?.result?.reason || "The account form changed. Try again.");
    return done.result;
  }

  JAH.filler = { CONTENT_FILES, resultsKey, bestJob, autofill, fillAccount };
})();
