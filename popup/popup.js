// The popup: pick a role profile, run autofill, show what happened.
// Nothing is injected into a page until you click "Autofill this page".

(function () {
  "use strict";

  const JAH = globalThis.JAH;
  const { storage, engine } = JAH;
  const { CONTENT_FILES, resultsKey, bestJob } = JAH.filler;
  const $ = (id) => document.getElementById(id);

  const STATUSES = {
    failed: "Failed",
    review: "Needs review",
    filled: "Filled",
    skipped: "Skipped",
  };

  // The last autofill report for the page in this tab, if it is still the same page.
  let currentReport = null;

  async function activeTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  function element(tag, properties, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  }

  function showMessage(text, isError) {
    $("message").textContent = text;
    $("message").classList.toggle("error", Boolean(isError));
    $("message").hidden = !text;
  }

  // ---------- role profile picker ----------

  async function renderRoles() {
    const data = await storage.getData();
    const roles = data.roleProfiles;
    $("no-roles").hidden = roles.length > 0;
    $("controls").hidden = roles.length === 0;
    if (!roles.length) return;

    const role = roles.find((item) => item.id === data.activeRoleProfileId) || roles[0];
    $("role-select").replaceChildren(
      ...roles.map((item) => element("option", { value: item.id, textContent: item.name }))
    );
    $("role-select").value = role.id;
    $("resume-name").textContent = role.resume ? `Resume: ${role.resume.filename}` : "Resume: none added";
  }

  // ---------- results ----------

  function renderResults(report) {
    $("results").hidden = !report;
    if (!report) return;

    const time = new Date(report.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const by = report.adapters?.length ? ` Used: ${report.adapters.join(", ")}.` : "";
    $("results-about").textContent = `Last run at ${time} with "${report.roleName}".${by}`;

    const counts = Object.entries(STATUSES).map(
      ([status, name]) => `${name}: ${report.items.filter((item) => item.status === status).length}`
    );
    $("summary").textContent = report.items.length ? counts.join(" · ") : "No form fields were found.";

    $("frame-notes").replaceChildren(
      ...report.notes.map((note) => element("li", { textContent: note }))
    );

    const order = Object.keys(STATUSES);
    const sorted = [...report.items].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    $("result-list").replaceChildren(
      ...sorted.map((item) =>
        element(
          "li",
          { className: item.status },
          element("span", { className: "chip", textContent: STATUSES[item.status] }),
          element("strong", { textContent: item.label + (item.required ? " (required)" : "") }),
          element("span", { className: "reason", textContent: item.reason })
        )
      )
    );
  }

  // Saved results are shown only if the tab still holds the same page(s).
  async function showSavedResults() {
    const tab = await activeTab();
    const key = resultsKey(tab.id);
    const report = (await chrome.storage.session.get(key))[key];
    if (!report) return;

    let current = [];
    try {
      current = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => location.href,
      });
    } catch {
      // The tab now shows a page we cannot look at, so the results are stale.
    }
    const top = current.find((frame) => frame.frameId === 0);
    const ids = new Set(current.map((frame) => frame.documentId));
    const samePage = top?.result === report.url && report.documentIds.every((id) => ids.has(id));

    if (samePage) {
      currentReport = report;
      renderResults(report);
    } else {
      await chrome.storage.session.remove(key);
    }
  }

  // ---------- autofill ----------

  // The work itself is in lib/filler.js, shared with the application queue.
  async function autofill() {
    const tab = await activeTab();
    currentReport = null;
    renderResults(null);
    currentReport = await JAH.filler.autofill(tab.id, $("role-select").value);
    renderResults(currentReport);
  }

  // The job you just filled, if you applied for it before.
  async function warnIfApplied() {
    const report = currentReport;
    if (!report?.job?.title && !report?.url) return;
    const { records } = await JAH.applied.load({ maxAge: 600000 });
    const hit = JAH.applied.find({ url: report.url, title: report.job?.title, company: report.job?.company }, records);
    if (JAH.applied.isRepeat(hit) && currentReport === report) showMessage(JAH.applied.describe(hit), true);
  }

  async function fillAccount() {
    const { kind, items } = await JAH.filler.fillAccount((await activeTab()).id);
    const left = items.filter((item) => item.status === "review" || item.status === "failed");
    const button = kind === "account" ? "Create Account" : kind === "email" ? "Next" : "Sign In";
    return left.length
      ? left.map((item) => `${item.label}: ${item.reason}`).join(" ")
      : `Filled. Check it, then press ${button} yourself.`;
  }

  // ---------- field audit ----------

  // Reasons that mean "this kind of control is not handled yet", as opposed to
  // "handled, but your profile has no answer".
  const UNSUPPORTED = /not supported|Unsupported field type|takes several choices|no question text/i;

  const AUDIT_FIELDS = ["label", "kind", "type", "required", "locked", "hasValue", "heading", "matchedBy", "options", "widget"];

  // A read-only report of every control on the page and what Autofill would do with
  // it, saved as a JSON file. Nothing is typed, clicked or added. No profile values
  // go into the file: only "would fill" and which profile field it would use.
  async function fieldAudit() {
    const tab = await activeTab();
    const data = await storage.getData();
    const role = data.roleProfiles.find((item) => item.id === $("role-select").value);

    const target = { tabId: tab.id, allFrames: true };
    let frames;
    try {
      await chrome.scripting.executeScript({ target, files: CONTENT_FILES });
      frames = await chrome.scripting.executeScript({ target, func: () => globalThis.JAH?.audit?.audit() });
    } catch {
      throw new Error("Chrome does not let extensions work on this page.");
    }
    const scanned = frames.filter((frame) => frame.result);
    if (!scanned.length) throw new Error("This page could not be read. Refresh it and try again.");

    const reports = scanned.map((frame) => {
      const audit = frame.result;
      const { fills, results } = engine.plan(audit.fields, data, role);
      const outcome = new Map(results.map((item) => [item.index, { outcome: item.status, reason: item.reason }]));
      for (const fill of fills) {
        outcome.set(fill.index, { outcome: "would fill", reason: fill.upload ? "Resume upload" : "", profileField: fill.key || null });
      }
      const fields = audit.fields.map((field) => ({
        ...Object.fromEntries(AUDIT_FIELDS.map((name) => [name, field[name]])),
        ...(outcome.get(field.index) || { outcome: field.status, reason: field.reason || "" }),
        ...(field.status === "review" && UNSUPPORTED.test(field.reason || "") && { notHandledYet: true }),
      }));
      return {
        page: audit.page,
        title: audit.title,
        platform: audit.platform,
        filler: audit.adapterName,
        isTop: audit.isTop,
        blockedFrames: audit.blockedFrames,
        fields,
        uncovered: audit.uncovered,
      };
    });

    const allFields = reports.flatMap((report) => report.fields);
    const allUncovered = reports.flatMap((report) => report.uncovered);
    const count = (list, test) => list.filter(test).length;
    const byPattern = {};
    for (const item of allUncovered) byPattern[item.pattern] = (byPattern[item.pattern] || 0) + 1;
    const top = reports.find((report) => report.isTop) || reports[0];

    const report = {
      about: "Field audit from Job Application Autofill. Read-only: nothing was filled or clicked, and no profile values are included.",
      nextStep: "Give this file to your coding assistant: 'uncovered' and fields marked notHandledYet are the input styles to add (a stand-in in test/widgets.html, then a handler in content/controls.js).",
      extensionVersion: chrome.runtime.getManifest().version,
      createdAt: new Date().toISOString(),
      page: top.page,
      title: top.title,
      platform: top.platform,
      roleProfile: role?.name || "",
      summary: {
        fieldsFound: allFields.length,
        wouldFill: count(allFields, (field) => field.outcome === "would fill"),
        needsReview: count(allFields, (field) => field.outcome === "review"),
        skipped: count(allFields, (field) => field.outcome === "skipped"),
        notHandledYet: count(allFields, (field) => field.notHandledYet),
        uncovered: allUncovered.length,
        uncoveredByPattern: byPattern,
        fieldKinds: allFields.reduce((kinds, field) => ({ ...kinds, [field.kind]: (kinds[field.kind] || 0) + 1 }), {}),
        unreachableFrames: [...new Set(reports.flatMap((item) => item.blockedFrames))],
      },
      frames: reports,
    };

    const host = (() => { try { return new URL(top.page).hostname; } catch { return "page"; } })();
    const stamp = report.createdAt.slice(0, 16).replace(/[:T]/g, "-");
    const safe = (text) => text.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "page";
    const filename = `Job Applications/Field audits/${safe(top.platform)}_${safe(host)}_${stamp}.json`;
    const url = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(report, null, 2));
    await chrome.downloads.download({ url, filename, conflictAction: "uniquify", saveAs: false });
    return { report, filename };
  }

  // ---------- save to tracker ----------

  const isWebAddress = (url) => /^https?:\/\/[^\s]+$/i.test(url || "");

  // Company and title when Autofill was not used. Only reads the page.
  async function readJobInfo(tab) {
    try {
      const target = { tabId: tab.id, allFrames: true };
      await chrome.scripting.executeScript({ target, files: CONTENT_FILES });
      const frames = await chrome.scripting.executeScript({
        target,
        func: () => globalThis.JAH?.engine?.jobInfo(),
      });
      return bestJob(frames);
    } catch {
      // A page Chrome keeps extensions out of: you type the details yourself.
      return { company: "", title: "" };
    }
  }

  const sameText = (a, b) => Boolean(a) && Boolean(b) && a.trim().toLowerCase() === b.trim().toLowerCase();

  // An entry for the same job: the same address, or the same company and title
  // (Workday's address can change from step to step).
  function findSaved(tracker, url, job) {
    return (
      (url && tracker.find((entry) => entry.url === url)) ||
      tracker.find((entry) => sameText(entry.company, job.company) && sameText(entry.jobTitle, job.title)) ||
      null
    );
  }

  const describe = (entry) =>
    [entry.jobTitle, entry.company].filter(Boolean).join(" at ") || "this job";

  // One click: read the page, save the job, update the Excel file.
  async function saveToTracker() {
    const tab = await activeTab();
    const data = await storage.getData();
    const role = data.roleProfiles.find((item) => item.id === $("role-select").value);
    const report = currentReport;

    const job = report ? report.job || { company: "", title: "" } : await readJobInfo(tab);
    const pageUrl = report?.url || tab.url || "";
    const url = isWebAddress(pageUrl) ? pageUrl : "";

    const earlier = findSaved(data.tracker, url, job);
    if (earlier) {
      const day = new Date(earlier.dateSaved).toLocaleDateString();
      openEditor(earlier, `Already in your tracker: saved ${day}, status ${earlier.status}. Nothing new was added.`);
      return;
    }

    // Nothing on the page names the job: use the tab title for now and ask you to check it.
    const missing = !job.company || !job.title;
    const title = job.title || (!job.company ? String(tab.title || "").trim().slice(0, 500) || "Untitled job" : "");
    const id = await storage.addTrackerEntry({
      company: job.company,
      jobTitle: title,
      url,
      status: "Saved",
      roleProfileName: report ? report.roleName : role?.name || "",
      resumeFilename: report ? report.resumeFilename : role?.resume?.filename || "",
      answersUsed: report?.answersUsed || [],
    });
    const saved = (await storage.getData()).tracker.find((entry) => entry.id === id);
    showMessage(`Saved ${describe(saved)} to your tracker. Updating the Excel file...`);
    const excel = await JAH.excel.sync();
    const excelNote = excel.skipped ? "" : excel.ok ? " Excel file updated." : ` ${excel.error}`;
    showMessage(`Saved ${describe(saved)} to your tracker.${excelNote}`, !excel.ok);
    if (missing) {
      openEditor(saved, "The page didn't show the company or job title. Check them below and click Save changes.");
    } else {
      editingId = saved.id;
      $("edit-saved").hidden = false;
    }
  }

  // For an application filled from this popup. The queue adds its own.
  async function addToSheet() {
    const { sheet } = JAH;
    const tab = await activeTab();
    const listing = await sheet.readListing(tab.id);
    const job = currentReport?.job?.title ? currentReport.job : await readJobInfo(tab);
    const title = job.title || listing?.title;
    if (!title) throw new Error("This page does not name the job. Click this on the job's page or its form, or add it to your sheet yourself.");
    const url = currentReport?.url || tab.url || "";
    const row = await sheet.rowFor({ title, company: listing?.company || job.company, url, roleId: $("role-select").value, score: listing?.score });
    const answer = await sheet.add(storage.newId(), row);
    showMessage(sheet.describe(answer), !answer || Boolean(answer.error));
  }

  let editingId = null;

  // The saved entry, ready to correct. Closing it keeps the entry as it is.
  function openEditor(entry, notice) {
    editingId = entry.id;
    $("track-duplicate").textContent = notice || "";
    $("track-duplicate").hidden = !notice;
    $("track-company").value = entry.company;
    $("track-title").value = entry.jobTitle;
    $("track-url").value = entry.url;
    $("track-status").value = entry.status;
    $("track-notes").value = entry.notes;
    const answers = entry.answersUsed || [];
    $("track-role").textContent = `Role profile: ${entry.roleProfileName || "none"} · Resume: ${entry.resumeFilename || "none"}`;
    $("track-answers").hidden = answers.length === 0;
    $("track-answers-count").textContent = `Answers used (${answers.length})`;
    $("track-answer-list").replaceChildren(
      ...answers.map((item) =>
        element("li", {}, element("strong", { textContent: item.label }), element("span", { textContent: item.value }))
      )
    );
    $("tracker-form").hidden = false;
    $("save-to-tracker").hidden = true;
    $("edit-saved").hidden = true;
    $("track-company").focus();
  }

  function closeTrackerForm() {
    $("tracker-form").hidden = true;
    $("save-to-tracker").hidden = false;
  }

  async function saveTrackerChanges() {
    await storage.updateTrackerEntry(editingId, {
      company: $("track-company").value,
      jobTitle: $("track-title").value,
      url: $("track-url").value,
      status: $("track-status").value,
      notes: $("track-notes").value,
    });
    closeTrackerForm();
    showMessage("Tracker entry saved. Updating the Excel file...");
    const excel = await JAH.excel.sync();
    showMessage(`Tracker entry saved.${excel.skipped ? "" : excel.ok ? " Excel file updated." : ` ${excel.error}`}`, !excel.ok);
  }

  // ---------- application queue ----------

  // The queue is a full page. Go to it when it is already open, or open it.
  async function openQueue() {
    const { queueTabId } = await chrome.storage.session.get("queueTabId");
    try {
      if (!queueTabId) throw new Error("Not open");
      const tab = await chrome.tabs.update(queueTabId, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      await chrome.tabs.create({ url: chrome.runtime.getURL("queue/queue.html") });
    }
    window.close();
  }

  // ---------- events ----------

  $("autofill").addEventListener("click", async () => {
    $("autofill").disabled = true;
    showMessage("Filling...");
    try {
      await autofill();
      showMessage("");
      warnIfApplied().catch(() => {}); // a warning only: the filling is done
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
    } finally {
      $("autofill").disabled = false;
    }
  });

  $("fill-account").addEventListener("click", async () => {
    $("fill-account").disabled = true;
    showMessage("Filling the account form...");
    try {
      showMessage(await fillAccount());
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
    } finally {
      $("fill-account").disabled = false;
    }
  });

  $("open-queue").addEventListener("click", () =>
    openQueue().catch((error) => showMessage(error.message || "The queue could not be opened.", true))
  );

  $("audit").addEventListener("click", async () => {
    $("audit").disabled = true;
    showMessage("Auditing this page...");
    try {
      const { report, filename } = await fieldAudit();
      const s = report.summary;
      showMessage(
        `Audit saved to Downloads\\${filename.replace(/\//g, "\\")}. ` +
        `Found ${s.fieldsFound} fields: ${s.wouldFill} would fill, ${s.needsReview} need review, ${s.notHandledYet} of a kind not handled yet. ` +
        `${s.uncovered} other ${s.uncovered === 1 ? "control was" : "controls were"} not recognized. Nothing was filled.`
      );
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
    } finally {
      $("audit").disabled = false;
    }
  });

  $("role-select").addEventListener("change", async () => {
    try {
      await storage.setActiveRoleProfile($("role-select").value);
      await renderRoles();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  $("add-to-sheet").addEventListener("click", async () => {
    $("add-to-sheet").disabled = true;
    showMessage("Adding to your Google Sheet...");
    try {
      await addToSheet();
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
    } finally {
      $("add-to-sheet").disabled = false;
    }
  });
  JAH.sheet.get().then(({ connected }) => { $("add-to-sheet").hidden = !connected; });

  $("save-to-tracker").addEventListener("click", async () => {
    $("save-to-tracker").disabled = true;
    showMessage("");
    try {
      await saveToTracker();
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
    } finally {
      $("save-to-tracker").disabled = false;
    }
  });

  $("tracker-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await saveTrackerChanges();
    } catch (error) {
      showMessage(error.message || "Could not save.", true);
    }
  });

  $("track-cancel").addEventListener("click", closeTrackerForm);

  $("edit-saved").addEventListener("click", async () => {
    try {
      const entry = (await storage.getData()).tracker.find((item) => item.id === editingId);
      if (!entry) throw new Error("That tracker entry no longer exists.");
      openEditor(entry);
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  $("open-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

  $("track-status").replaceChildren(
    ...storage.STATUSES.map((status) => element("option", { value: status, textContent: status }))
  );

  const ready = renderRoles()
    .then(showSavedResults)
    .catch((error) => showMessage(error.message, true));

  // For popup/review.js. `ready` settles once any saved Autofill results are shown.
  JAH.popup = { CONTENT_FILES, activeTab, openQueue, element, ready, hasResults: () => Boolean(currentReport) };
})();
