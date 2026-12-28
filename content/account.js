// "Create Account" and "Sign In" forms, on any employer's site. The only place a password is ever filled.
//
// Runs only when you click "Fill account form", or for a tab the application queue opened (on a site
// the queue does not know, only after you say so there).
// General layouts seen live, read-only, 2026-12-25: SuccessFactors, ADP (email first), Taleo.
// It only fills the boxes. Pressing the button is content/advance.js, for the queue only.
//
// Workday has its own reader (its layout was seen live). Every other site goes through the general
// one, which fills only a form it is sure about:
//   account   a new password, with or without a "confirm" box
//   signin    one password
//   email     a first page that asks only for your email, then shows the password
// Anything else (change password, a PIN, two forms at once) is left for you, with the reason.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // ---------- where a password may go ----------

  // A real Workday address over https, in the page itself and not in a frame.
  const trusted = (location, isTop) =>
    isTop && location.protocol === "https:" && /\.(myworkdayjobs|myworkdaysite)\.com$/.test(location.hostname);

  // Not employers: accounts of their own (or "sign in with ..." windows) that must never get this password.
  const NEVER = [
    "google.com", "gmail.com", "youtube.com", "microsoftonline.com", "live.com", "login.microsoft.com", "outlook.com",
    "appleid.apple.com", "idmsa.apple.com", "account.apple.com", "icloud.com", "yahoo.com", "aol.com", "proton.me",
    "facebook.com", "instagram.com", "x.com", "twitter.com", "github.com", "amazon.com", "paypal.com",
    "linkedin.com", "joinhandshake.com", "joinrunway.io", "indeed.com", "glassdoor.com", "ziprecruiter.com", "monster.com",
  ];

  // "" when this page may be filled, else the reason it may not.
  function refusal(location, isTop, sameSiteTop) {
    if (location.protocol !== "https:") return "This page is not secure (https), so your password was not filled.";
    if (!isTop && !sameSiteTop) return "This form comes from another website inside the page. Fill it yourself.";
    const site = NEVER.find((host) => location.hostname === host || location.hostname.endsWith("." + host));
    return site ? `Your job account password is never filled on ${site}.` : "";
  }

  // ---------- Workday ----------
  // Layout seen live (Capital One, 2026-12-25): boxes named by data-automation-id "email",
  // "password" and "verifyPassword". A hidden box named "beecatcher" catches robots: never touch it.

  const PAGE = '[data-automation-id="applyFlowPage"], [data-automation-id="signInContent"]';
  const named = (root, name) => [...root.querySelectorAll(`input[data-automation-id="${name}"]`)];

  // The boxes, only when the form is exactly what is expected: one of each, visible.
  function readWorkday(document) {
    const root = document.querySelector(PAGE);
    if (!root) return null;
    const visible = (name) => named(root, name).filter((input) => JAH.dom.isVisible(input));
    const [emails, passwords, verifies] = ["email", "password", "verifyPassword"].map(visible);
    if (emails.length !== 1 || passwords.length !== 1 || verifies.length > 1) return null;
    if (passwords[0].type !== "password" || (verifies[0] && verifies[0].type !== "password")) return null;
    const boxes = [
      { role: "email", label: "Email Address", element: emails[0] },
      { role: "password", label: "Password", element: passwords[0] },
    ];
    if (verifies[0]) boxes.push({ role: "verify", label: "Verify New Password", element: verifies[0] });
    const terms = root.querySelector('input[type="checkbox"][data-automation-id="createAccountCheckbox"]');
    const holder = terms && (terms.closest('[data-automation-id^="formField-"]') || terms.parentElement);
    return {
      kind: verifies.length ? "account" : "signin", boxes,
      terms: terms && JAH.dom.isVisible(holder) ? [{ element: terms, text: holder.textContent }] : [],
    };
  }

  // ---------- any other site ----------

  const norm = (text) => JAH.engine.normalize(text);
  const CONFIRM = /\b(confirm|confirmation|verify|re enter|reenter|re type|retype|repeat|again)\b/;
  const OLD = /\b(current|old|existing|previous|temporary)\b/;
  const CODE = /\b(pin|code|otp|token|passcode|ssn|social security|security (answer|question))\b/;
  const CREATE = /\b(create (an |a |your |my |new )*(account|profile|login|password)|register|registration|sign up|signup|new (user|account|candidate))\b/;
  const ENTER = /\b(sign in|signin|log in|login|log on|logon|returning|welcome back)\b/;
  const LISTS = /\b(newsletter|subscribe|job alerts?|talent (community|network|pool)|stay (connected|in touch)|notify me)\b/;

  // What a box calls itself: its label, or only when it has none, its placeholder, name and id.
  function nameOf(field) {
    const shown = norm(`${field.sources.label} ${field.sources.aria}`);
    if (shown) return shown;
    const { placeholder, name, id } = field.sources;
    return norm(placeholder) || `${JAH.engine.normalizeAttribute(name)} ${JAH.engine.normalizeAttribute(id)}`.trim();
  }
  // Name and id count as well for telling "password" from "password 2".
  const codeName = (field) => `${JAH.engine.normalizeAttribute(field.sources.name)} ${JAH.engine.normalizeAttribute(field.sources.id)}`;

  // ADP and others put each box inside a web component, so the way up leads through its host.
  const above = (node) => node.parentElement || node.getRootNode().host || null;
  function formOf(element) {
    if (element.form) return element.form;
    for (let node = above(element); node; node = above(node)) if (node.tagName === "FORM") return node;
    return null;
  }
  const BUTTONS = 'button, input[type="submit"], input[type="button"], [role="button"], sdf-button, spl-button';

  // The words around a form that say what it is for: its headings and buttons, not its links.
  function purpose(doc, form, element) {
    // Without a form, the closest part of the page that also holds a button.
    let root = form;
    for (let node = above(element); !root && node; node = above(node)) if (node.querySelector(BUTTONS)) root = node;
    root = root || doc;
    const text = (nodes) => nodes.filter((node) => JAH.dom.isVisible(node)).map((node) => node.value || node.textContent).join(" | ");
    const buttons = text(JAH.controls.deepAll(root, BUTTONS));
    const heading = JAH.dom.headingBefore(element, JAH.controls.deepAll(doc, "h1, h2, h3, h4, h5, h6, legend"));
    return { buttons: norm(buttons), heading: norm(heading), all: norm(`${heading} | ${buttons} | ${doc.title}`) };
  }

  const nothing = (reason = "") => ({ kind: "", reason, boxes: [], terms: [] });

  function readForm(doc, form, fields) {
    const texts = fields.filter((field) => field.element instanceof HTMLInputElement && !field.locked);
    const passwords = texts.filter((field) => field.type === "password" && !CODE.test(nameOf(field)));
    if (!passwords.length) return nothing();
    if (passwords.length > 2 || passwords.some((field) => OLD.test(nameOf(field)))) {
      return nothing("This looks like a change-password form. Fill it yourself.");
    }
    const about = purpose(doc, form, passwords[0].element);
    const isNew = (field) => /\bnew-password\b/.test(field.sources.autocomplete);
    let kind;
    if (passwords.length === 2) {
      const [, second] = passwords;
      const repeats = CONFIRM.test(nameOf(second)) || CONFIRM.test(codeName(second)) || /(password|pwd|pass) ?2\b/.test(codeName(second)) || passwords.every(isNew);
      if (!repeats) return nothing("This form has two password boxes, and it is not clear what the second is for. Fill it yourself.");
      kind = "account";
    } else {
      const says = (text) => (CREATE.test(text) && !ENTER.test(text) ? "account" : ENTER.test(text) && !CREATE.test(text) ? "signin" : "");
      kind = isNew(passwords[0]) ? "account" : says(about.buttons) || says(about.heading) || "signin";
    }

    const boxes = [];
    const add = (role, field) => boxes.push({ role, label: field.label, element: field.element, maxLength: field.maxLength });
    const isEmail = (field) => field.type === "email" || /\be ?mail\b/.test(nameOf(field)) || /\bemail\b/.test(field.sources.autocomplete);
    const isUser = (field) => /^(user ?name|user ?id|login( ?(id|name))?|candidate id)$/.test(nameOf(field)) || /\busername\b/.test(field.sources.autocomplete);
    const others = texts.filter((field) => field.type !== "password" && ["text", "email", "tel"].includes(field.type) && field.element.tabIndex >= 0);
    const emails = others.filter(isEmail);
    const firsts = emails.filter((field) => !CONFIRM.test(nameOf(field)));
    if (firsts.length === 1) {
      add("email", firsts[0]);
      emails.filter((field) => field !== firsts[0]).forEach((field) => add("email", field));
    }
    const users = others.filter((field) => !emails.includes(field) && isUser(field));
    if (users.length === 1) add("username", users[0]);
    add("password", passwords[0]);
    if (passwords[1]) add("verify", passwords[1]);
    if (kind === "account") {
      for (const role of ["firstName", "lastName", "phone"]) {
        const found = others.filter((field) => !emails.includes(field) && !users.includes(field) && JAH.engine.matchKey(field.sources).key === role);
        if (found.length === 1) add(role, found[0]);
      }
    }
    const terms = kind !== "account" ? [] : fields
      .filter((field) => field.element instanceof HTMLInputElement && field.element.type === "checkbox")
      .map((field) => ({ element: field.element, text: field.label }));
    return { kind, reason: "", boxes, terms };
  }

  // A first page that asks only for an email (ADP, Oracle and others show the password next).
  function readEmailStep(doc, fields) {
    const emails = fields.filter((field) => field.element instanceof HTMLInputElement && !field.locked && field.element.tabIndex >= 0 &&
      ["text", "email"].includes(field.type) && (field.type === "email" || /\be ?mail\b|^user ?(name|id)$/.test(nameOf(field))));
    if (emails.length !== 1) return nothing();
    const [email] = emails;
    const form = formOf(email.element);
    const beside = fields.filter((field) => formOf(field.element) === form && field !== email && field.type !== "checkbox");
    const about = purpose(doc, form, email.element);
    if (beside.length > 1 || LISTS.test(about.all) || !(CREATE.test(about.all) || ENTER.test(about.all) || /\b(next|continue)\b/.test(about.buttons))) return nothing();
    return { kind: "email", reason: "", boxes: [{ role: "email", label: email.label, element: email.element, maxLength: email.maxLength }], terms: [] };
  }

  function readAny(doc) {
    const fields = JAH.dom.findFields(doc);
    const forms = [...new Set(fields.filter((field) => field.type === "password").map((field) => formOf(field.element)))];
    if (!forms.length) return readEmailStep(doc, fields);
    const found = forms.map((form) => ({ form, ...readForm(doc, form, fields.filter((field) => formOf(field.element) === form)) }));
    const usable = found.filter((item) => item.kind);
    if (usable.length === 1) return usable[0];
    if (!usable.length) return found.find((item) => item.reason) || nothing();
    // "Sign in" beside "Create account": the one you clicked into last.
    const active = doc.activeElement;
    const chosen = usable.find((item) => active && active !== doc.body && item.boxes.some((box) => box.element === active || box.element.getRootNode().activeElement === active));
    return chosen || nothing("This page has both a sign-in and a create-account form. Click into the one you want, then try again.");
  }

  // ---------- both ----------

  const here = (where) => {
    const top = globalThis.top;
    let sameSite = false;
    try { sameSite = top.location.origin === globalThis.location.origin; } catch { /* another website holds this frame */ }
    return {
      doc: where.document || document,
      location: where.location || globalThis.location,
      isTop: where.isTop ?? top === globalThis,
      sameSite: where.sameSite ?? sameSite,
    };
  };

  function find(where = {}) {
    const { doc, location, isTop, sameSite } = here(where);
    if (trusted(location, isTop)) {
      const form = readWorkday(doc);
      if (form) return form;
    }
    const form = readAny(doc);
    const reason = form.kind ? refusal(location, isTop, sameSite) : "";
    return reason ? nothing(reason) : form;
  }

  // What is on this page, without its contents: { kind, reason, size: its boxes, not counting passwords and checkboxes }.
  function look(where) {
    const { kind, reason, boxes } = find(where);
    const size = boxes.filter((box) => box.role !== "password" && box.role !== "verify").length;
    return { kind, reason: reason || "", size };
  }

  // For the step watcher: Workday's forms only.
  const kind = (doc = document) => readWorkday(doc)?.kind || "";

  const TERMS = /\b(agree|terms|privacy|consent|acknowledge|read and)\b/i;
  const MARKETING = /\b(marketing|newsletter|text messages?|sms|promotion\w*|job alerts?|opportunit\w+|talent (community|network)|updates|keep me|remember me|stay signed)\b/i;

  const wait = (ms) => JAH.sleep(ms);

  // login: { email, password, firstName, lastName, phone, tickConsent, host }. With a host, only that site is filled.
  // Returns { kind, reason, items: [{ label, status, reason }] }.
  async function fill(login, where = {}) {
    if (login.host && login.host !== location.hostname) return { kind: "", reason: "The page moved to another site, so nothing was filled.", items: [] };
    const found = find(where);
    if (!found.kind) return { kind: "", reason: found.reason || "", items: [] };

    const values = { ...login, username: login.email, verify: login.password };
    const items = [];
    const written = [];
    // The site can swap a box for a new copy after you leave it.
    const current = (box, index) => (box.element.isConnected ? box.element : find(where).boxes?.[index]?.element);

    for (const [index, box] of found.boxes.entries()) {
      const { label, role } = box;
      const value = values[role];
      const add = (status, reason = "") => items.push({ label, required: true, status, reason });
      const input = current(box, index);
      if (!input) add("review", "This box disappeared. Fill it yourself.");
      else if (!value) add("review", "Not saved in settings. Fill it yourself.");
      else if (box.maxLength && value.length > box.maxLength) add("review", "Your saved value is too long for this box.");
      else if (input.value && input.value !== value) add("review", "Already holds something else. Check it.");
      else if (input.value) add("skipped", "Already has your saved value.");
      else {
        JAH.adapters.workday.write(input, value);
        await wait(150);
        written.push({ box, index, value, add });
      }
    }
    // Checked at the end: a page may clear or complain about one box after another is filled.
    for (const { box, index, value, add } of written) {
      const input = current(box, index);
      const kept = input?.value === value || (box.role === "phone" && input && JAH.engine.samePhone(input.value, value));
      const complaint = kept ? JAH.dom.pageComplaint(input) : null;
      if (!kept) add("failed", "The page did not keep the value. Fill it yourself.");
      else if (complaint !== null) add("review", `Filled, but the page does not accept it${complaint ? `: ${complaint}` : ""}. Check it.`);
      else add("filled", box.role === "username" ? "Your email was used as the username." : "");
    }

    for (const { element, text } of found.terms) {
      if (element.checked || !TERMS.test(text) || MARKETING.test(text)) {
        if (!element.checked && MARKETING.test(text) && TERMS.test(text)) items.push({ label: "Checkbox", required: false, optional: true, status: "review", reason: "It also signs you up for messages. Read it and decide yourself." });
        continue;
      }
      if (login.tickConsent) element.click();
      items.push({ label: "Terms box", required: false,
        status: element.checked ? "filled" : "review",
        reason: element.checked ? "Ticked because your settings allow it." : "Read it and tick it yourself." });
    }
    return { kind: found.kind, reason: "", items };
  }

  // Where the recognised form is, for content/advance.js: its last box.
  const place = () => { const { kind, boxes } = find(); return kind ? { kind, element: boxes[boxes.length - 1].element } : null; };

  JAH.account = { place, kind, look, fill, trusted, refusal };
})();
