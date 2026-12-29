// The "Review job" tab: reads the listing on the page when you click, shows its facts and score.
// The page-side script only returns text. Everything is worked out here.

(function () {
  "use strict";

  const { storage, jobReview, jobScore, popup } = globalThis.JAH;
  const { CONTENT_FILES, activeTab, element } = popup;
  const $ = (id) => document.getElementById(id);

  const reviewKey = (tabId) => `review:${tabId}`;
  const NOT_LISTED = "Not listed";

  // ---------- tabs ----------

  const TABS = ["review", "autofill"];

  function showTab(name, focus) {
    for (const tab of TABS) {
      const selected = tab === name;
      $(`tab-${tab}`).setAttribute("aria-selected", String(selected));
      $(`tab-${tab}`).tabIndex = selected ? 0 : -1;
      $(`panel-${tab}`).hidden = !selected;
    }
    if (focus) $(`tab-${name}`).focus();
  }

  for (const tab of TABS) {
    $(`tab-${tab}`).addEventListener("click", () => showTab(tab));
    $(`tab-${tab}`).addEventListener("keydown", (event) => {
      const to = { ArrowLeft: TABS[(TABS.indexOf(tab) + 1) % 2], ArrowRight: TABS[(TABS.indexOf(tab) + 1) % 2], Home: TABS[0], End: TABS[1] }[event.key];
      if (!to) return;
      event.preventDefault();
      showTab(to, true);
    });
  }

  // ---------- showing a review ----------

  function showMessage(text, isError) {
    $("review-message").textContent = text;
    $("review-message").classList.toggle("error", Boolean(isError));
    $("review-message").hidden = !text;
    document.querySelectorAll(".open-frame").forEach((button) => button.remove());
  }

  // The listing may sit in a part of the page that comes from another site, which can only be
  // read once it is open in its own tab.
  function offerFrames(frames) {
    $("review-message").after(...frames.map(({ host, url }) => {
      const button = element("button", { type: "button", className: "open-frame", textContent: `Open the part from ${host}` });
      button.addEventListener("click", () => chrome.tabs.create({ url }));
      return button;
    }));
  }

  function fact(name, values, notes = []) {
    const shown = values.filter(Boolean);
    return [
      element("dt", { textContent: name }),
      element("dd", { className: shown.length ? "" : "missing" },
        ...(shown.length ? shown : [NOT_LISTED]).map((text) => element("span", { textContent: text })),
        ...notes.filter(Boolean).map((text) => element("span", { className: "reason", textContent: text }))),
    ];
  }

  function points(id, name, items) {
    const box = $(id);
    box.hidden = !items.length;
    box.open = false;
    if (name) box.querySelector("summary").textContent = `${name} (${items.length})`;
    box.querySelector("ul").replaceChildren(...items);
  }

  const INTERNSHIPS = {
    Yes: "Internships count towards this",
    No: "Internships do not count",
    "": "Does not say whether internships count",
  };

  function yearsNotes({ years, internships }) {
    const notes = years.others.slice(0, 4).map((item) => `${item.preferred ? "Preferred" : "Also"}: ${item.text}`);
    // Only worth saying when the listing asks for experience at all.
    if (years.min > 0 || years.others.length || internships.value) notes.push(INTERNSHIPS[internships.value]);
    return [...new Set(notes)];
  }

  const notice = ({ text, source }) =>
    element("li", {}, element("strong", { textContent: text }), ...(source ? [element("span", { className: "reason", textContent: source })] : []));

  function renderScore(result) {
    const { score, label, known, total, parts, withInternships, dealbreakers } = result;
    $("review-score").className = score === null ? "" : score >= 75 ? "good" : score >= 50 ? "maybe" : "poor";
    $("review-number").textContent = score === null ? "No score" : String(score);
    $("review-label").textContent = score === null ? "" : `out of 100: ${label}`;

    const sum = `${result.pointsUsed} of ${result.weightUsed} points`;
    $("review-basis").textContent = `Based on ${known} of ${total} parts. ` + (score === null
      ? "A score needs at least two, one of them experience or requirements. See below for what is missing."
      : dealbreakers.length ? `Kept at 20 or below by a dealbreaker (${sum}).`
      : result.unrelated ? `Kept at 30 or below: the work is unlike anything in your background (${sum}).`
      : result.farShort ? `Kept below 50: it asks for over two years more than you have (${sum}).` : `${sum}.`);
    $("review-interns").textContent = withInternships
      ? `With your internships counted (${withInternships.years} ${withInternships.years === 1 ? "year" : "years"}): ${withInternships.score}. The listing does not say if they count.`
      : "";
    $("review-interns").hidden = !withInternships;

    $("review-dealbreakers").replaceChildren(...dealbreakers.map((item) => notice({ ...item, text: `Dealbreaker: ${item.text}` })));
    $("review-dealbreakers").hidden = !dealbreakers.length;

    $("review-why").textContent = score === null ? "What could be scored" : "Why this score";
    $("review-parts").replaceChildren(...parts.map((part) =>
      element("li", {},
        element("span", { className: "part-head" },
          element("span", { textContent: part.name }),
          element("span", { className: part.fit === null ? "unscored" : "", textContent: part.fit === null ? "Not scored" : `${part.points} of ${part.weight}` })),
        ...[part.reason, ...part.details].map((text) => element("span", { textContent: text })))
    ));
  }

  // ---------- applied before, and the queue ----------

  const QUEUE_SCORE = 75; // "Worth applying"
  let shown = null; // { review, score }

  // Your Google Sheet can take a few seconds, so the review is on screen first.
  async function checkApplied(review) {
    const box = $("review-applied");
    box.className = "";
    box.textContent = "Checking whether you applied before...";
    let text, look = "";
    try {
      const { records, connected, problem } = await JAH.applied.load();
      const hit = JAH.applied.find({ url: review.url, title: review.job.title, company: review.job.company }, records);
      look = JAH.applied.isRepeat(hit) ? "repeat" : hit ? "warning" : "";
      const places = connected && !problem ? "your Google Sheet, tracker or queue" : "your tracker or queue";
      text = [JAH.applied.describe(hit) || `Not found in ${places}.`, problem || (connected ? "" : "Connect your Google Sheet in settings to check that too.")].filter(Boolean).join(" ");
    } catch (error) {
      text = `Could not check whether you applied before. ${error.message}`;
      look = "warning";
    }
    if (shown?.review !== review) return; // another listing by now
    box.className = look;
    box.textContent = text;
    if (look === "repeat" && !$("review-add").dataset.done) $("review-add").textContent = "Add to queue anyway";
  }

  // The profile whose name shares the most words with the job title; otherwise the one in use.
  function bestRole(title, data) {
    const words = (text) => new Set(String(text || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
    const wanted = words(title);
    const active = data.roleProfiles.find((role) => role.id === data.activeRoleProfileId) || data.roleProfiles[0];
    const shares = (role) => [...words(role.name)].filter((word) => wanted.has(word)).length;
    return data.roleProfiles.reduce((best, role) => (shares(role) > shares(best) ? role : best), active);
  }

  function renderQueue(review, score, data) {
    shown = { review, score };
    const good = score !== null && score >= QUEUE_SCORE;
    const roles = data.roleProfiles;
    $("review-low").textContent = !roles.length ? "Create a role profile in settings to add jobs to the queue."
      : good ? "" : `Only jobs scoring ${QUEUE_SCORE} or more can be added to the queue from here.`;
    $("review-low").hidden = good && roles.length > 0;
    $("review-pick").hidden = $("review-add").hidden = !good || !roles.length;
    $("review-role").replaceChildren(...roles.map((role) => element("option", { value: role.id, textContent: `${role.resume?.filename || "No resume"} (${role.name})` })));
    if (roles.length) $("review-role").value = bestRole(review.job.title, data).id;
    $("review-role").disabled = false;
    $("review-add").textContent = "Add to queue";
    delete $("review-add").dataset.done;
    checkApplied(review);
  }

  async function addToQueue() {
    if ($("review-add").dataset.done) return popup.openQueue();
    const { review, score } = shown;
    const { links, skipped } = JAH.queueLinks.read(review.url);
    if (!links.length) throw new Error(`This page can't be queued: it is ${skipped[0]?.problem || "not a job link"}.`);
    const { title = "", company = "" } = review.job;
    const answer = await JAH.applied.send({ ...links[0], roleId: $("review-role").value, job: title ? { title, company } : null, listing: { title, company, score } });
    showMessage(answer === "listed" ? "This job is already in the queue." : "Added to the queue. Nothing starts until you press Start filling there.");
    $("review-add").dataset.done = "1";
    $("review-add").textContent = "Open the queue";
    $("review-role").disabled = true;
  }

  $("review-add").addEventListener("click", async () => {
    $("review-add").disabled = true;
    try {
      await addToQueue();
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
    } finally {
      $("review-add").disabled = false;
    }
  });

  // The score is worked out each time from your current preferences, never saved.
  function render(review, data) {
    $("review").hidden = !review;
    if (!review) return;
    const { job } = review;
    const result = jobScore.score(job, data.review, data);

    $("review-title").textContent = job.title || "Job title not listed";
    renderScore(result);
    renderQueue(review, result.score, data);
    const pay = job.salaries.map((salary) => jobReview.salaryText(salary) + (salary.label ? ` (${salary.label})` : ""));
    $("review-facts").replaceChildren(
      ...fact("Company", [job.company]),
      ...fact("Location", job.places),
      ...fact("Work arrangement", [job.arrangement.value], [job.arrangement.alsoSays && `Also says: ${job.arrangement.alsoSays}`]),
      ...fact("Salary", [...new Set(pay)]),
      ...fact("Experience required", [job.years.text], yearsNotes(job))
    );

    const stopped = new Set(result.dealbreakers.map((item) => item.kind));
    const warnings = job.warnings.filter((warning) => !stopped.has(warning.kind));
    if (result.placeWarning) warnings.unshift({ text: result.placeWarning, source: "" });
    $("review-warnings").replaceChildren(...warnings.map(notice));
    $("review-warnings").hidden = !warnings.length;

    const plain = (text) => element("li", { textContent: text });
    points("review-required", "Required", job.qualifications.required.map(plain));
    points("review-preferred", "Preferred", job.qualifications.preferred.map(plain));

    const sources = [
      ["Work arrangement", job.arrangement.source],
      ...job.salaries.map((salary) => ["Salary", salary.source]),
      ["Experience", job.years.source],
      ...job.years.others.map((item) => ["Experience", item.source]),
      ["Internships", job.internships.source],
    ].filter(([, source]) => source);
    const seen = new Set();
    points("review-sources", "", sources
      .filter(([name, source]) => !seen.has(name + source) && seen.add(name + source))
      .map(([name, source]) => element("li", {}, element("strong", { textContent: name }), element("span", { textContent: source }))));

    const time = new Date(review.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    $("review-about").textContent = `Read at ${time} from the ${review.textFrom}. The facts and score come from word rules, so check anything that matters in the listing.`;
  }

  // ---------- reading the page ----------

  const PROBLEMS = {
    list: "This page shows several jobs. Open one job's own page, then click Review this listing.",
    form: "This looks like an application form. Open the job listing first.",
    none: "No job listing was found on this page.",
  };

  async function reviewJob() {
    const tab = await activeTab();
    const key = reviewKey(tab.id);
    await chrome.storage.session.remove(key);
    render(null);
    shown = null;

    const target = { tabId: tab.id, allFrames: true };
    let frames;
    try {
      await chrome.scripting.executeScript({ target, files: [...CONTENT_FILES, "content/jobReader.js"] });
      frames = await chrome.scripting.executeScript({ target, func: () => globalThis.JAH?.jobReader?.read() });
    } catch {
      throw new Error("Chrome does not let extensions work on this page.");
    }
    const read = frames.filter((frame) => frame.result);
    if (!read.length) throw new Error("This page could not be read. Refresh it and try again.");

    // The page itself first; a listing embedded in it (Greenhouse) when the page has none.
    const top = read.find((frame) => frame.frameId === 0);
    const jobs = read.filter((frame) => frame.result.status === "job");
    const found = jobs.find((frame) => frame === top) || jobs.sort((a, b) => b.result.lines.length - a.result.lines.length)[0];
    if (!found) {
      const status = ["list", "form"].find((name) => read.some((frame) => frame.result.status === name)) || "none";
      const frames = status === "list" ? [] : [...new Map(read.flatMap((frame) => frame.result.otherFrames || []).map((frame) => [frame.host, frame])).values()].slice(0, 2);
      const error = new Error(PROBLEMS[status] + (frames.length ? " Part of this page comes from another site. If the listing is in that part, open it in its own tab and review it there." : ""));
      error.frames = frames;
      throw error;
    }

    const review = {
      time: Date.now(),
      url: found.result.url,
      documentId: found.documentId,
      pageTitle: found.result.pageTitle,
      textFrom: found.result.textFrom,
      job: jobReview.parse(found.result),
    };
    await chrome.storage.session.set({ [key]: review });
    render(review, await storage.getData());
  }

  // A saved review is shown again only while the tab still shows the same job. Some
  // sites swap jobs without a new address, so the visible title is compared too.
  async function showSavedReview() {
    const tab = await activeTab();
    const key = reviewKey(tab.id);
    const review = (await chrome.storage.session.get(key))[key];
    if (!review) return false;
    let current = [];
    try {
      current = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => ({ url: location.href, pageTitle: globalThis.JAH?.jobReader?.pageTitle() }),
      });
    } catch {
      // The tab now shows a page we cannot look at, so the review is stale.
    }
    const frame = current.find((item) => item.documentId === review.documentId);
    if (frame?.result?.url === review.url && frame.result.pageTitle === review.pageTitle) {
      render(review, await storage.getData());
      return true;
    }
    await chrome.storage.session.remove(key);
    return false;
  }

  $("review-job").addEventListener("click", async () => {
    $("review-job").disabled = true;
    showMessage("Reading the listing...");
    try {
      await reviewJob();
      showMessage("");
    } catch (error) {
      showMessage(error.message || "Something went wrong.", true);
      if (error.frames) offerFrames(error.frames);
    } finally {
      $("review-job").disabled = false;
    }
  });

  // Review job is the first thing you see, unless this page was filled and has results to show.
  popup.ready
    .then(showSavedReview)
    .then((shown) => { if (!shown && popup.hasResults()) showTab("autofill"); })
    .catch((error) => showMessage(error.message, true));
})();
