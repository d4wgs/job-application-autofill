// Field audit: a read-only look at every control on the page, for finding the
// input styles the extension does not handle yet.
//
// It never types, clicks, opens a list or adds a block. It reports:
//   fields     what the extension found, how it would fill each one, and what it decided
//   uncovered  things that look like inputs but were NOT found (the gaps to work on)
// No values are copied: only whether a box has one. Snippets have values and
// typed text removed.
//
// Injected files can run more than once, so everything stays inside this function.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const MAX_UNCOVERED = 80;
  const MAX_OPTIONS = 25;
  const SNIPPET_LENGTH = 700;

  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();

  // Anything that may be a form control, native or drawn by the site.
  const LOOKS_LIKE_INPUT = [
    "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image])",
    "select", "textarea", "[contenteditable]:not([contenteditable=false])",
    '[role="textbox"]', '[role="combobox"]', '[role="listbox"]', '[role="radio"]', '[role="radiogroup"]',
    '[role="checkbox"]', '[role="switch"]', '[role="slider"]', '[role="spinbutton"]', '[role="searchbox"]',
    "[aria-haspopup]:not(a)",
  ].join(",");

  // Class names and test ids that sites use for controls they draw themselves.
  const WIDGET_HINT = /(date-?picker|datepicker|calendar|drop-?zone|dropzone|file-?upload|uploader|multi-?select|tag-?input|chips?-?input|typeahead|autocomplete|combobox|select2|selectize|chosen-container|react-select|ant-select|mat-select|mui-?select|v-select|slider|rating|stars?-?rating|phone-?input|intl-tel|signature)/i;

  // A guess at what kind of widget an uncovered element is. Only for grouping the report.
  function guessPattern(element) {
    const role = element.getAttribute("role") || "";
    const type = element instanceof HTMLInputElement ? element.type : "";
    const hints = [
      element.className && typeof element.className === "string" ? element.className : "",
      element.id, element.getAttribute("name"), element.getAttribute("placeholder"),
      element.getAttribute("data-automation-id"), element.getAttribute("data-testid"),
      element.getAttribute("aria-label"),
    ].join(" ");
    if (["date", "time", "datetime-local", "week", "month"].includes(type)) return "native date or time box";
    if (/date|calendar|\b(mm|dd)\s*\/|yyyy/i.test(hints)) return "date picker";
    if (type === "file" || /drop-?zone|upload|attach|drag/i.test(hints)) return "file upload";
    if (type === "range" || role === "slider") return "slider";
    if (role === "switch") return "toggle switch";
    if (role === "spinbutton") return "number spinner";
    if (/rating|stars?\b/i.test(hints)) return "rating";
    if (type === "tel" || /phone|intl-tel|country-?code|dial/i.test(hints)) return "phone number";
    if (/multi|tag|chip/i.test(hints) || element.getAttribute("aria-multiselectable") === "true") return "multi-select or tags";
    if (/signature/i.test(hints)) return "signature";
    if (role === "combobox" || role === "listbox" || element.hasAttribute("aria-haspopup") || /select|dropdown|typeahead|autocomplete/i.test(hints)) {
      return "custom dropdown";
    }
    if (role === "radio" || role === "radiogroup" || type === "radio") return "radio buttons";
    if (role === "checkbox" || type === "checkbox") return "checkbox";
    if (element.isContentEditable || role === "textbox" || element instanceof HTMLTextAreaElement) return "text editor";
    if (type === "search" || role === "searchbox") return "search box";
    if (element instanceof HTMLInputElement) return "text box";
    return "unknown";
  }

  // The attributes that say how a control works. Never value-like attributes.
  const KEPT_ATTRIBUTES = [
    "type", "role", "name", "id", "autocomplete", "placeholder", "multiple", "readonly", "disabled", "required",
    "aria-haspopup", "aria-autocomplete", "aria-expanded", "aria-multiselectable", "aria-required", "aria-readonly",
    "aria-controls", "aria-owns", "aria-label", "aria-labelledby", "contenteditable", "accept", "maxlength",
    "data-automation-id", "data-testid", "data-qa", "data-ui",
  ];

  function attributesOf(element) {
    const out = { tag: element.tagName.toLowerCase() };
    for (const name of KEPT_ATTRIBUTES) {
      if (element.hasAttribute(name)) out[name] = tidy(element.getAttribute(name)).slice(0, 120);
    }
    if (typeof element.className === "string" && element.className.trim()) out.class = tidy(element.className).slice(0, 200);
    if (element.getRootNode() instanceof ShadowRoot) out.inShadowRoot = true;
    return out;
  }

  // The element's markup, for building a test widget. Values, typed text and links are removed.
  function snippetOf(element) {
    let copy;
    try {
      copy = element.cloneNode(true);
    } catch {
      return "";
    }
    const strip = (node) => {
      for (const name of ["value", "data-value", "aria-valuetext", "href", "src", "srcset", "style", "action"]) node.removeAttribute?.(name);
      const editable = node.getAttribute?.("contenteditable");
      if ((editable !== null && editable !== undefined && editable !== "false") || node.tagName === "TEXTAREA") node.textContent = "…";
    };
    strip(copy);
    copy.querySelectorAll("*").forEach(strip);
    copy.querySelectorAll("script, style, svg, img, iframe, noscript").forEach((node) => node.replaceWith(document.createTextNode("")));
    let html = copy.outerHTML.replace(/\s+/g, " ");
    // Text between tags is kept short: enough to see an option list, not a filled answer.
    html = html.replace(/>([^<]{60,})</g, (_, text) => `>${text.slice(0, 57)}…<`);
    return html.length > SNIPPET_LENGTH ? html.slice(0, SNIPPET_LENGTH) + "…" : html;
  }

  // A label for an element the extension did not find, from the usual places.
  function guessLabel(element) {
    const labels = element.labels ? [...element.labels].map((label) => JAH.dom.textOf(label)).join(" ") : "";
    const byIds = (attribute) => (element.getAttribute(attribute) || "").split(/\s+/).filter(Boolean)
      .map((id) => JAH.dom.textOf(element.getRootNode().getElementById?.(id) || document.getElementById(id))).join(" ");
    const found = tidy(labels) || tidy(element.getAttribute("aria-label")) || tidy(byIds("aria-labelledby")) ||
      tidy(element.getAttribute("placeholder")) || tidy(element.getAttribute("title"));
    if (found) return found.slice(0, 160);
    // The nearest text before it inside its container.
    for (let node = element.parentElement, depth = 0; node && depth < 4; node = node.parentElement, depth += 1) {
      const text = JAH.dom.textOf(node);
      if (text) return text.slice(0, 160);
    }
    return "";
  }

  function optionNames(field) {
    if (field.element instanceof HTMLSelectElement) {
      return [...field.element.options].map((option) => tidy(option.textContent)).slice(0, MAX_OPTIONS);
    }
    if (Array.isArray(field.options)) {
      return field.options.map((node) => JAH.controls.optionLabel(node)).slice(0, MAX_OPTIONS);
    }
    return [];
  }

  // What the ATS seems to be, from the address only. For grouping reports.
  const PLATFORMS = [
    [/myworkdayjobs\.com|myworkday\.com|workday\.com/, "Workday"],
    [/greenhouse\.io/, "Greenhouse"], [/lever\.co/, "Lever"], [/icims\.com/, "iCIMS"],
    [/successfactors\.|sapsf\.|jobs\.sap\.com/, "SAP SuccessFactors"], [/zohorecruit\./, "Zoho Recruit"],
    [/breezy\.hr/, "Breezy HR"], [/applytojob\.com|jazzhr\.com|jazz\.co/, "JazzHR"], [/pinpointhq\.com/, "Pinpoint"],
    [/bamboohr\.com/, "BambooHR"], [/ashbyhq\.com/, "Ashby"], [/smartrecruiters\.com/, "SmartRecruiters"],
    [/workable\.com/, "Workable"], [/oraclecloud\.com|taleo\.net/, "Oracle / Taleo"], [/jobvite\.com/, "Jobvite"],
    [/ultipro\.com|ukg\.com/, "UKG"], [/paylocity\.com/, "Paylocity"], [/adp\.com/, "ADP"], [/rippling\.com/, "Rippling"],
  ];
  const platformOf = (host) => (PLATFORMS.find(([pattern]) => pattern.test(host)) || [, "Other / company site"])[1];

  function audit() {
    const adapter = JAH.engine.pickAdapter();
    const fields = adapter.findFields(document);

    // Every element the extension already handles, so the sweep can skip them.
    const covered = [];
    for (const field of fields) {
      covered.push(field.element);
      if (field.container) covered.push(field.container);
      if (Array.isArray(field.options)) covered.push(...field.options);
    }
    const isCovered = (element) => covered.some((node) => node === element || node.contains(element) || element.contains(node));

    const found = fields.map((field, index) => {
      let decision = JAH.engine.classify(field);
      // A box that already holds something is only compared during Autofill, never filled.
      if (decision.prefilled) decision = { status: "skipped", reason: "Already has a value.", key: decision.key };
      return {
        index,
        label: field.label,
        kind: field.kind,
        type: field.type,
        required: Boolean(field.required),
        locked: Boolean(field.locked),
        hasValue: Boolean(field.filled),
        heading: tidy(field.heading).slice(0, 120),
        matchedBy: Object.fromEntries(Object.entries(field.sources || {}).filter(([, text]) => text).map(([name, text]) => [name, tidy(text).slice(0, 160)])),
        options: optionNames(field),
        widget: attributesOf(field.container || field.element),
        status: decision.status,
        reason: decision.reason || "",
        key: decision.key || null,
        // plan() in the popup needs these to say what it would fill.
        ...JAH.engine.factsFor(field, decision),
        ...decision,
        maxLength: field.maxLength,
        formIndex: field.formIndex,
      };
    });

    const uncovered = [];
    const seen = new Set();
    const candidates = JAH.controls.deepAll(document, LOOKS_LIKE_INPUT);
    // Site-drawn widgets with a telling class name but no ARIA role.
    for (const node of JAH.controls.deepAll(document, "div, span, button, ul")) {
      const name = typeof node.className === "string" ? node.className : "";
      if (WIDGET_HINT.test(name) || WIDGET_HINT.test(node.getAttribute("data-automation-id") || "")) candidates.push(node);
    }
    for (const element of candidates) {
      if (uncovered.length >= MAX_UNCOVERED) break;
      if (seen.has(element) || isCovered(element)) continue;
      // Skip parts of something already listed (the box inside a widget, say).
      if ([...seen].some((node) => node.contains(element))) continue;
      const file = element instanceof HTMLInputElement && element.type === "file";
      if (!JAH.dom.isVisible(element) && !file) continue;
      seen.add(element);
      uncovered.push({
        label: guessLabel(element),
        pattern: guessPattern(element),
        visible: JAH.dom.isVisible(element),
        widget: attributesOf(element),
        snippet: snippetOf(element),
      });
    }

    return {
      origin: location.origin,
      // The address without its query: query strings can carry sign-in tokens.
      page: location.origin + location.pathname,
      title: tidy(document.title).slice(0, 200),
      platform: platformOf(location.hostname),
      adapterId: adapter.id,
      adapterName: adapter.name || adapter.id,
      isTop: window === window.top,
      blockedFrames: JAH.dom.crossOriginFrames(document),
      fields: found,
      uncovered,
    };
  }

  JAH.audit = { audit };
})();
