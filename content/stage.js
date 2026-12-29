// Tells the application queue which step a tab is on. Only injected into tabs the queue opened,
// in the page and in each of its frames, because some sites keep the form in a frame.
// Read-only: it looks at the page and sends { stage, key, step, title, more } when the step changes.
//
//   account / signin   an account form
//   email              a first page that asks only for your email
//   form               a step with something to fill
//   review             the last step: everything is ready for you to check and submit
//   start              a job page with an Apply button
//   complete / incomplete   a one-page form has nothing required left, or has again
//   submit-pressed     you pressed Submit
//   submitted          the site says the application was sent (more: you had applied before)
//   ""                 nothing recognised yet (still loading, a message, a CAPTCHA)

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  const QUIET_MS = 700; // the page must stop changing for this long
  const LIMIT_MS = 4000; // but never wait longer than this
  const AGAIN_MS = 2500; // changes inside web components are not observed, so look now and then as well

  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const id = (name) => `[data-automation-id="${name}"]`;
  const NONE = { stage: "", key: "", step: "" };
  const history = { form: false, submit: false };
  JAH.queued = true; // waits are timed by the queue page while this tab is hidden (see dom.js)

  // ---------- Workday ----------

  // "current step 2 of 7" and "My Information" are two labels in one list item.
  function workdayStep(document) {
    const active = document.querySelector(id("progressBarActiveStep"));
    if (!active) return { name: "", last: false, of: "" };
    const parts = [...active.querySelectorAll("label")].map((label) => tidy(label.textContent));
    const name = tidy((parts.length ? parts.join(" ") : active.textContent).replace(/current step \d+ of \d+/i, ""));
    const count = /current step (\d+) of (\d+)/i.exec(tidy(active.textContent));
    return { name, last: Boolean(count && count[1] === count[2]), of: count ? `${count[1]} of ${count[2]}` : "" };
  }

  function readWorkday(doc) {
    const account = JAH.account.kind(doc);
    if (account) return { stage: account, key: account, step: account === "account" ? "Create Account" : "Sign In" };
    const page = doc.querySelector(id("applyFlowPage"));
    const next = page?.querySelector(id("pageFooterNextButton"));
    const sent = !(next && JAH.dom.isVisible(next)) && readSubmitted(doc, page ? JAH.adapters.workday.findFields(doc).length : 0);
    if (sent) return sent;
    if (!page && [...doc.querySelectorAll(`${id("adventureButton")}, ${id("applyManually")}`)].some(JAH.dom.isVisible)) return { stage: "start", key: "start", step: "Job page" };
    if (!page || !next || !JAH.dom.isVisible(next)) return NONE;
    const { name, last, of } = workdayStep(doc);
    if (/^review$/i.test(name) || (last && /submit/i.test(next.textContent))) return { stage: "review", key: "review", step: name || "Review" };
    return { stage: "form", key: `form:${name}`, step: name || "Application", of };
  }

  // ---------- any other site ----------

  const norm = (text) => JAH.engine.normalize(text);
  const SEARCH = /\b(search|keywords?|radius|distance|sort|filter|language)\b/;
  const APPLY = /^((apply|continue) as (a )?guest|apply without (an )?account|apply (now )?(for|to) .*|apply|apply (now|here|online|today|manually|for .*|to .*|on .*)|start (your |my |an )?application|i m interested|im interested|i am interested)$/;
  const NEXT = /^(next|continue|save (and )?(next|continue)|save (and )?go to .*|submit (my |your )?application|proceed)\b/;
  const SUBMIT = /^(submit|(submit|send) (my |your |the )?application|finish and submit)$/; // not "Apply": that may be the first page
  // What an application asks for. Two different ones, or a file box, make it an application form.
  const ASKS = [/\b(first|last|full|given|family|legal) ?name\b|^name\b/, /\be ?mail\b/, /\b(phone|mobile|telephone)\b/, /\b(address|city|zip|postal)\b/, /\b(resume|cv)\b/, /\blinkedin\b/];

  const known = { names: null, number: 0 }; // the form seen last in this document

  // Leaves out site menus and search boxes, which are on every careers page.
  function formFields(doc) {
    return JAH.dom.findFields(doc).filter((field) =>
      !field.element.closest('header, footer, nav, [role="search"], [role="navigation"]') && field.type !== "password" &&
      !SEARCH.test(norm(`${field.label} ${field.sources.name}`)));
  }

  // A new step: most of the old boxes are gone, or as many new ones came in.
  // One extra question that appears after an answer is still the same step.
  function stepNumber(names) {
    const old = known.names;
    const kept = old ? old.filter((name) => names.includes(name)).length : 0;
    if (!old || kept < old.length / 2 || names.length - kept >= Math.max(3, old.length)) {
      known.number += 1;
      known.names = names;
    }
    return known.number;
  }

  function readAny(doc) {
    const visible = (selector) => JAH.controls.deepAll(doc, selector).filter((node) => JAH.dom.isVisible(node));
    const fields = formFields(doc);

    const { kind, reason, size } = JAH.account.look();
    if (kind || reason) {
      const step = { signin: "Sign In", email: "Your email" }[kind] || "Create Account";
      // `more`: the account boxes are part of a longer form, so the rest is filled too.
      return { stage: kind || "account", key: kind || "account", step, more: fields.filter((field) => field.type !== "checkbox").length > size };
    }

    const buttons = visible('button, a, input[type="submit"], input[type="button"], [role="button"], sdf-button, spl-button')
      .map((node) => norm(node.value || node.textContent.trim() || node.getAttribute("aria-label")));
    const asks = ASKS.filter((ask) => fields.some((field) => ask.test(norm(`${field.label} ${field.sources.name}`)))).length;
    const file = fields.some((field) => field.type === "file");
    const next = buttons.some((text) => NEXT.test(text));
    if (fields.length && ((fields.length > 2 && (asks > 1 || file)) || next)) {
      const names = fields.map((field) => `${field.label}|${field.sources.name || field.sources.id}`);
      return { stage: "form", key: `form:${stepNumber(names)}`, step: "Application form" };
    }
    if (!fields.length && buttons.some((text) => SUBMIT.test(text)) &&
      (known.names || visible("h1, h2, h3").some((node) => /\breview\b/.test(norm(node.textContent))))) {
      return { stage: "review", key: "review", step: "Review" };
    }
    const sent = !buttons.some((text) => SUBMIT.test(text)) && readSubmitted(doc, fields.length);
    if (sent) return sent;
    if (buttons.some((text) => APPLY.test(text))) return { stage: "start", key: "start", step: "Job page" };
    return NONE;
  }

  // ---------- after Submit ----------

  // Not "once your application is submitted, we will...".
  const SENT = /(?<!\b(?:once|after|when|if|until|before|as soon as)\b.{0,40})(\bapplication (has been |was |is |has )(successfully )?(submitted|received|sent)\b|\b(successfully|have) (submitted|completed) (your|the|an|this) application\b|\bthank(s| you) for (applying|submitting|completing your application|your application)\b|\bwe('ve| have) received your application\b|\byou('ve| have) (successfully )?applied\b)/i;
  // Enough only right after you pressed Submit.
  const SENT_SHORT = /^(congratulations|success|thank you|application (submitted|received|complete|completed|sent))[!. ]*$/i;
  // Not "If you have already applied, sign in" or "Have you already applied?".
  const ALREADY = /(?<!\b(?:if|when|once|unless|whether|have|in case)\b.{0,20})\byou('ve| have)? (have )?already (applied|submitted an application)\b/i;

  function readSubmitted(doc, boxes) {
    if (boxes > 2 || !doc.body) return null;
    const lines = doc.body.innerText.split("\n").map(tidy).filter((line) => line && line.length < 400);
    if (lines.some((line) => ALREADY.test(line))) return { stage: "submitted", key: "submitted", step: "Already applied", more: true };
    const sent = (history.form && lines.some((line) => SENT.test(line))) || (history.submit && lines.some((line) => SENT_SHORT.test(line)));
    return sent ? { stage: "submitted", key: "submitted", step: "Submitted" } : null;
  }

  // ---------- both ----------

  function read(doc = document) {
    const workday = JAH.adapters.workday.onWorkday(location) || doc.querySelector(id("applyFlowPage"));
    return workday ? readWorkday(doc) : readAny(doc);
  }

  function about() {
    try {
      const { job } = JAH.engine.jobInfo();
      return { title: [job.title, job.company].filter(Boolean).join(" at ").slice(0, 200), job };
    } catch {
      return { title: "" };
    }
  }

  // Tells `send` about the current step, then about every change of step.
  // seen: { form, submit } is what the queue already knows from earlier pages of this application.
  function watch(send, seen = {}) {
    JAH.stageStop?.();
    history.form = history.form || Boolean(seen.form);
    history.submit = history.submit || Boolean(seen.submit);
    let last = null;
    let complete = false;
    let over = false;
    let pause = AGAIN_MS; // longer while nothing changes: many tabs are open at once
    let firstChange = 0;
    let lastChange = 0;
    const look = () => {
      const now = read();
      // Between two steps a page can show nothing for a moment: that is not a new step.
      if (now.stage && now.key !== last) {
        last = now.key;
        pause = AGAIN_MS;
        if (now.stage === "form" || now.stage === "review") history.form = true;
        send({ ...now, ...about() });
      }
      // You filled the last empty box of a one-page form: only Submit is left.
      const finished = now.stage === "form" && JAH.advance.finished();
      if (finished !== complete) {
        complete = finished;
        send({ ...NONE, stage: complete ? "complete" : "incomplete" });
      }
    };
    // Looks once the page has been quiet for a moment.
    const tick = () => {
      if (over) return;
      const time = Date.now();
      if (time - lastChange < QUIET_MS && time - firstChange < LIMIT_MS) JAH.later(tick, QUIET_MS);
      else { firstChange = 0; look(); }
    };
    const changed = () => {
      lastChange = Date.now();
      if (firstChange) return;
      firstChange = lastChange;
      JAH.later(tick, QUIET_MS);
    };
    const again = () => {
      if (over) return;
      changed();
      if (last === "submitted") return; // changes in the page are still seen
      JAH.later(again, pause);
      pause = Math.min(pause * 1.3, 8000);
    };
    const observer = new MutationObserver(changed);
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    // A form in a frame that loads late: ask the queue to look into it.
    const frameLoaded = ({ target }) => {
      if (target instanceof HTMLIFrameElement && target.offsetWidth > 50 && target.offsetHeight > 50) send({ ...NONE, stage: "frame" });
    };
    // You pressed Submit yourself. Remembered, so that the next page can be read as a confirmation.
    const clicked = (event) => {
      const button = event.isTrusted && event.composedPath().find((node) => node.matches?.('button, input[type="submit"], [role="button"], sdf-button, spl-button'));
      if (!button || !history.form || !JAH.advance.SUBMIT.test(norm(button.value || button.textContent))) return;
      history.submit = true;
      send({ ...NONE, stage: "submit-pressed" });
    };
    document.addEventListener("load", frameLoaded, true);
    document.addEventListener("click", clicked, true);
    JAH.stageStop = () => {
      over = true;
      observer.disconnect();
      document.removeEventListener("load", frameLoaded, true);
      document.removeEventListener("click", clicked, true);
    };
    again();
  }
  // The queue page can be closed at any moment: then nobody is listening, and that is fine.
  const report = (message) => chrome.runtime.sendMessage({ type: "jah-stage", ...message }).catch(() => {});

  JAH.stage = { watch, report };
})();
