// Reading the page (labels, visibility) and writing values into it.
// Page text is only ever read as plain text. Nothing is inserted as HTML.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // Chrome slows timers in hidden tabs, to one a minute after five minutes. In a tab the
  // queue opened (JAH.queued, set by stage.js), the queue page times the wait instead.
  // Returns a function that cancels the wait.
  JAH.later = (action, ms) => {
    let over = false;
    const run = () => { if (over) return; over = true; clearTimeout(timer); action(); };
    const timer = setTimeout(run, ms);
    if (JAH.queued && document.visibilityState === "hidden") {
      chrome.runtime.sendMessage({ type: "jah-timer", ms }).then((reply) => { if (reply) run(); }).catch(() => {});
    }
    return () => { over = true; clearTimeout(timer); };
  };
  JAH.sleep = (ms) => new Promise((resolve) => { JAH.later(resolve, ms); });

  // In a tab that is not in front, focus() moves the focus but Chrome tells the page nothing, and
  // many lists only open when told. So the page is told here.
  JAH.focus = (element) => {
    if (typeof element?.focus !== "function") return;
    const had = element.getRootNode().activeElement === element;
    element.focus({ preventScroll: true });
    if (had || document.hasFocus()) return;
    element.dispatchEvent(new FocusEvent("focus", { composed: true }));
    element.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
  };
  // The page's own timers run about once a second in such a tab, so its lists take longer to appear.
  JAH.patience = (ms) => (document.visibilityState === "hidden" ? ms * 2.5 : ms);

  // The first thing `check` returns that is not empty, or null when it takes too long.
  JAH.waitFor = async (check, timeout) => {
    const end = Date.now() + JAH.patience(timeout);
    for (;;) {
      const found = check();
      if (found) return found;
      if (Date.now() > end) return null;
      await JAH.sleep(100);
    }
  };

  const IGNORED_INPUTS = ["hidden", "submit", "button", "reset", "image", "search"];
  const CONTROLS = [
    "input", "textarea", "select", '[role="combobox"]', '[role="listbox"]',
    '[aria-haspopup="listbox"]', '[contenteditable=""]', '[contenteditable="true"]',
    '[role="radio"]', '[role="checkbox"]',
  ].join(",");

  const isNative = (el) =>
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

  // ---------- visibility ----------

  function isVisible(element) {
    if (!element.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const box = element.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return false;
    // Pushed off the page, a common trick for hidden "honeypot" fields.
    if (box.right + window.scrollX <= 0 || box.bottom + window.scrollY <= 0) return false;
    // Squeezed into a collapsed container.
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflow !== "visible") {
        const outer = node.getBoundingClientRect();
        if (outer.width < 2 || outer.height < 2) return false;
      }
    }
    return true;
  }

  // A file input is usually hidden and replaced by a styled "Attach" button.
  // It counts as owned by a visible control when it sits in a visible group
  // (fieldset or ARIA group) that also holds a visible button or label.
  function visibleOwner(element) {
    const group = element.closest('[role="group"], fieldset');
    if (group && isVisible(group) && [...group.querySelectorAll("button, label")].some((node) => node !== element && isVisible(node))) return group;
    return element.type === "file" ? uploadArea(element) : null;
  }

  // Many sites use no group at all: the closest visible part of the page around the hidden input
  // that has something to press or drop on, and no other box in it.
  const up = (node) => node.parentElement || node.getRootNode().host || null;
  function uploadArea(element) {
    for (let node = up(element), depth = 0; node && node !== document.body && depth < 7; node = up(node), depth += 1) {
      const inside = JAH.controls.deepAll(node, "input, select, textarea");
      if (inside.some((other) => other !== element && other.type !== "hidden" && (other.type === "file" || isVisible(other)))) return null;
      if (!isVisible(node)) continue;
      const press = JAH.controls.deepAll(node, 'button, label, a, [role="button"], spl-button, sdf-button').some(isVisible);
      if ((press || /\b(drop|drag|browse|upload|attach)\b/i.test(node.textContent)) && /[a-z]/i.test(node.textContent)) return node;
    }
    return null;
  }

  // What the part around a file box says, piece by piece: "Resume/CV *", "Upload file", "PDF, max 5 MB".
  function uploadTitles(element) {
    const area = visibleOwner(element);
    if (!area) return [];
    const parts = JAH.controls.deepAll(area, "label, legend, h1, h2, h3, h4, h5, h6, p, span, div, strong, button, a")
      .filter((node) => isVisible(node) && [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim()));
    // A title just above the area belongs to it as well.
    const before = area.previousElementSibling;
    if (before && isVisible(before) && !before.querySelector("input, select, textarea") && !before.matches("input, select, textarea")) parts.unshift(before);
    return parts.map((node) => tidy(node.textContent)).filter((text) => text && text.length < 200).slice(0, 12);
  }

  // The site is still taking in the file.
  function isUploading(element) {
    const area = element.isConnected ? visibleOwner(element) : null;
    if (!area) return false;
    return JAH.controls.deepAll(area, '[role="progressbar"], progress').some(isVisible) || /\b(uploading|processing|parsing|analy[sz]ing)\b/i.test(area.innerText);
  }

  // Checkboxes, radios and file inputs are often hidden behind a styled label.
  function isListable(element) {
    if (isVisible(element)) return true;
    // A role="radio" or role="checkbox" wrapper is the visible part.
    const wrapper = element.parentElement?.closest('[role="radio"], [role="checkbox"]');
    if (wrapper && isVisible(wrapper)) return true;
    const styled = element instanceof HTMLInputElement && ["checkbox", "radio", "file"].includes(element.type);
    if (!styled) return false;
    return [...element.labels].some(isVisible) || (element.type === "file" && Boolean(visibleOwner(element)));
  }

  // A read-only box that opens a list ("select-only combobox", as on Oracle) is still
  // used by clicking it, so it is not locked unless it also says aria-readonly.
  const isLocked = (element) =>
    element.matches(":disabled") ||
    element.getAttribute("aria-disabled") === "true" ||
    element.getAttribute("aria-readonly") === "true" ||
    (element.readOnly === true && !element.matches('[role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="true"]'));

  // Only a hidden FILE input may be filled, and only when a visible control owns it.
  const isFillable = (element) =>
    isNative(element) &&
    !isLocked(element) &&
    (isVisible(element) || (element.type === "file" && Boolean(visibleOwner(element))));

  // A field can belong to a form it is not inside, using the form="..." attribute.
  const formOf = (element) => element.form || element.closest("form");

  // ---------- reading labels ----------

  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();

  // The text of a node without the controls inside it (such as dropdown options).
  function textOf(node) {
    if (!node) return "";
    const copy = node.cloneNode(true);
    copy
      .querySelectorAll('input, select, textarea, button, script, style, [aria-hidden="true"]')
      .forEach((child) => child.remove());
    return tidy(copy.textContent);
  }

  function textOfIds(element, attribute) {
    const ids = (element.getAttribute(attribute) || "").split(/\s+/).filter(Boolean);
    return tidy(ids.map((id) => textOf(element.getRootNode().getElementById(id))).join(" "));
  }

  function cleanLabel(text) {
    return tidy(text.replace(/\((required|optional)\)/gi, "").replace(/[*✱]/g, "")).replace(/\s*:$/, "");
  }

  // Titles of the groups the field sits in: fieldset legends and ARIA groups.
  function groupText(element) {
    const titles = [];
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (node.tagName === "FIELDSET") {
        titles.push(textOf(node.querySelector(":scope > legend")));
      } else if (["group", "radiogroup"].includes(node.getAttribute("role"))) {
        titles.push(node.getAttribute("aria-label") || textOfIds(node, "aria-labelledby"));
      }
    }
    return tidy(titles.join(" "));
  }

  // The closest heading that comes before the field.
  function headingBefore(element, headings) {
    // Inside a shadow root, compare from the component that holds it.
    while (element.getRootNode() instanceof ShadowRoot) element = element.getRootNode().host;
    let found = "";
    for (const heading of headings) {
      // Headings inside other components have no place in this page's order.
      if (heading.getRootNode() !== element.getRootNode()) continue;
      if (!(heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      found = textOf(heading);
    }
    return found;
  }

  // The field's kind (how it is filled) and type (what the engine checks the value against).
  function kindOf(element) {
    if (element instanceof HTMLSelectElement) return element.multiple ? ["custom", "custom"] : ["select", "select"];
    // A box that suggests or lists options: typed into or opened, then an option picked.
    if (element.matches('[role="combobox"], [aria-haspopup="listbox"], [aria-autocomplete="list"], [aria-autocomplete="both"]')) {
      return ["combo", "select"];
    }
    if (element.matches('[role="listbox"]')) return ["custom", "custom"];
    if (element.isContentEditable) return ["rich", "textarea"];
    if (element.matches('[role="checkbox"]')) return ["checkbox", "checkbox"];
    if (element instanceof HTMLTextAreaElement) return ["text", "textarea"];
    if (element instanceof HTMLInputElement) return [element.type === "checkbox" ? "checkbox" : "text", element.type];
    return ["custom", "custom"];
  }

  // The aria-labelledby name, without parts inside the control itself: a list button
  // often names itself "State" plus its current value ("Select one").
  function ariaName(element) {
    const ids = (element.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    const root = element.getRootNode();
    const parts = ids
      .map((id) => (root.getElementById ? root.getElementById(id) : null) || document.getElementById(id))
      .filter((node) => node && (node === element || !element.contains(node)));
    return tidy(parts.map(textOf).join(" "));
  }

  // A list button may name itself "Gender –Select–" or "State New Jersey" (BambooHR):
  // the label plus what it shows now. Only the label part is kept.
  function ownAriaLabel(element, kind) {
    const name = tidy(element.getAttribute("aria-label") || "");
    if (kind !== "combo" || element instanceof HTMLInputElement) return name;
    const shown = textOf(element);
    return shown && name !== shown && name.endsWith(" " + shown) ? tidy(name.slice(0, -shown.length)) : name;
  }

  // A name that only says what to do with the box: "Select", "Choose an option", "Type here".
  const VAGUE = /^(please )?(select|choose|pick)( (one|an?|your|from( the)? list))?( (option|answer|value|item|response)s?)?$|^(text ?box|combo ?box|drop ?down|list ?box|type here|(type|enter|write) (your |an? |the )?(answer|response|text|value)( here)?|your (answer|response))$/i;
  const isVague = (name, kind) => {
    const text = tidy(name.replace(/[^\p{L}\s]+/gu, " "));
    return VAGUE.test(text) || (kind === "combo" && /^search$/i.test(text));
  };

  // The question as plain text above a box that is not tied to it (Rippling). Only text in the closest
  // part of the page that holds this box and no other; empty when that is not clear.
  const NOT_QUESTION = 'script, style, button, h1, h2, [role="option"], [role="listbox"], [role="alert"], [role="status"], [role="log"], [aria-live], [aria-hidden="true"]';
  function questionAbove(element, kind) {
    for (let node = up(element), depth = 0; node && node !== document.body && depth < 10; node = up(node), depth += 1) {
      const others = JAH.controls.deepAll(node, CONTROLS).filter((other) =>
        other !== element && !element.contains(other) && !other.contains(element) && !IGNORED_INPUTS.includes(other.type) && isListable(other));
      if (others.length) return "";
      const words = [];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode;
        if (element.contains(text)) break;
        if (!(text.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        if (text.data.trim() && !text.parentElement.closest(NOT_QUESTION) && isVisible(text.parentElement)) words.push(text.data);
      }
      const found = tidy(words.join(" "));
      if (/\p{L}{2}/u.test(found) && !isVague(found, kind)) return found.length <= 1500 ? found : "";
    }
    return "";
  }

  function describe(element, headings, forms) {
    const [kind, type] = kindOf(element);
    const labels = element.labels ? [...element.labels] : [];
    const sources = {
      autocomplete: element.getAttribute("autocomplete") || "",
      label: cleanLabel(tidy(labels.map(textOf).join(" "))),
      aria: cleanLabel(ariaName(element) || ownAriaLabel(element, kind)),
      name: element.getAttribute("name") || "",
      id: element.id || "",
      placeholder: element.getAttribute("placeholder") || "",
    };
    const group = groupText(element);
    const named = sources.label || sources.aria;
    const vague = Boolean(named) && isVague(named, kind);
    let marked = false; // the question found above ends in *
    if (vague || (!named && !group && type === "select" && !JAH.engine.matchKey(sources).key)) {
      const above = questionAbove(element, kind);
      marked = /[*✱]|\(required\)/i.test(above);
      if (above || vague) Object.assign(sources, { label: cleanLabel(above), aria: "" });
    }
    const around = type === "file" ? uploadTitles(element) : [];
    const display =
      ((type === "radio" || type === "file") && group) ||
      (type === "file" && !sources.label && !sources.aria && around.find((text) => JAH.fieldMap.isResumeTitle(JAH.engine.normalize(text)))) ||
      sources.label || sources.aria || group || (vague && named) || sources.placeholder || sources.name || sources.id ||
      "Unlabeled field";

    return {
      element,
      kind,
      type,
      sources,
      group,
      around,
      label: cleanLabel(display).slice(0, 160) || "Unlabeled field",
      description: textOfIds(element, "aria-describedby"),
      heading: headingBefore(element, headings),
      // Its question could not be found, so nobody can be asked it by name.
      nameless: vague && !sources.label && !group,
      required:
        marked || element.required === true ||
        element.getAttribute("aria-required") === "true" ||
        labels.some((label) => /[*✱]|\(required\)/i.test(label.textContent)) ||
        around.some((text) => /[*✱]|\brequired\b/i.test(text)),
      maxLength: element.maxLength > 0 ? element.maxLength : 0,
      formIndex: forms.indexOf(formOf(element)),
      locked: isLocked(element),
      filled: isNative(element) && isFilled(element),
      // Single checkboxes may be ticked (a consent box when you allow it, or a Yes answer).
      canTick: kind === "checkbox",
    };
  }

  // A question answered by radio buttons, several checkboxes or a Yes/No pair.
  function describeGroup(group, headings, forms) {
    const first = group.options[0];
    const question = cleanLabel(JAH.controls.questionOf(group.container, group.options));
    const required = group.options.some((node) => node.required || node.getAttribute("aria-required") === "true") ||
      group.container.getAttribute("aria-required") === "true" || /[*✱]|\(required\)/i.test(textOf(group.container).slice(0, 400));
    return {
      element: first,
      container: group.container,
      options: group.options,
      kind: group.kind,
      type: "select",
      sources: { autocomplete: "", label: question, aria: "", name: first.getAttribute("name") || "", id: "", placeholder: "" },
      group: question,
      label: question.slice(0, 160) || "Unlabeled question",
      description: "",
      heading: headingBefore(group.container, headings),
      required,
      maxLength: 0,
      formIndex: forms.indexOf(formOf(first)),
      locked: group.options.every(isLocked),
      filled: false,
    };
  }

  // Every field on the page, including those inside open shadow roots.
  function findFields(root) {
    const all = (selector) => JAH.controls.deepAll(root, selector);
    const headings = all("h1, h2, h3, h4, h5, h6");
    const forms = all("form");
    const customParents = [];
    const taken = new Set();
    const fields = [];

    // Yes / No button pairs first: they often hide a checkbox that is not the real control.
    for (const pair of JAH.controls.yesNoPairs(root)) {
      pair.consumed.forEach((node) => taken.add(node));
      if (!pair.options.some(isVisible)) continue;
      fields.push(describeGroup(pair, headings, forms));
    }

    for (const element of all(CONTROLS)) {
      if (taken.has(element)) continue;
      if (element.closest('[role="search"], search')) continue; // the site's own job search, not the form
      if (element instanceof HTMLInputElement && IGNORED_INPUTS.includes(element.type)) continue;
      if (customParents.some((parent) => parent.contains(element))) continue;
      if (element.isContentEditable && element.parentElement?.isContentEditable) continue;

      const group = JAH.controls.choiceGroup(element);
      if (group) {
        group.consumed.forEach((node) => taken.add(node));
        if (!group.options.some(isListable)) continue;
        fields.push(describeGroup(group, headings, forms));
        continue;
      }
      if (!isListable(element)) continue;
      const field = describe(element, headings, forms);
      // The box inside a combo, or the options of a list, are part of that field.
      if (field.kind === "combo" || field.kind === "custom" || field.kind === "rich") customParents.push(element);
      fields.push(field);
    }
    for (const field of fields) field.filled = JAH.controls.isFilled(field);
    return fields;
  }

  // ---------- values ----------

  // "Select...", "Please choose", "— Make a Selection —" (iCIMS), "No Selection" (SuccessFactors), or only dashes.
  const PLACEHOLDER_OPTION = /^[\s\-–—.]*((please )?(select|choose)|make a selection|no selection)\b|^[\s\-–—.]*$/i;

  const FILENAME = /[\p{L}\p{N}_)-]\.(pdf|docx?|txt|rtf|odt)\b/iu;

  // True if a file is attached, even when the page cleared the input and now
  // only shows the file's name next to it.
  function hasAttachment(element) {
    if (element.type !== "file") return false;
    const group = visibleOwner(element) || element.closest('[role="group"], fieldset');
    return element.files.length > 0 || Boolean(group && FILENAME.test(group.textContent));
  }

  // A phone box (not a country-code box) by its type or its own names.
  function isPhoneBox(element) {
    const hints = ["autocomplete", "name", "id", "aria-label", "placeholder"]
      .map((name) => element.getAttribute(name) || "").join(" ");
    if (/code|country/i.test(hints)) return false;
    return element.type === "tel" || /\btel\b|tel-national|phone|mobile|\bcell/i.test(hints);
  }

  // Only a dial code ("+1"), put there by a country picker: the number itself is still missing.
  const DIAL_CODE_ONLY = /^\s*\+\s?\d{1,4}\s*$/;

  function isFilled(element) {
    if (element instanceof HTMLSelectElement) {
      const option = element.options[element.selectedIndex];
      return Boolean(option) && option.value !== "" && !PLACEHOLDER_OPTION.test(tidy(option.text));
    }
    if (element.validity?.badInput) return true; // something typed that is not a valid value
    if (element.type === "file") return hasAttachment(element);
    if (DIAL_CODE_ONLY.test(element.value) && isPhoneBox(element)) return false;
    return element.value.trim() !== "";
  }

  // Returns the text of the one option that matches, or null.
  function findOption(select, wanted) {
    // Your own spelling first: a list may hold both "Bachelor of Science" and "Bachelor's Degree".
    for (const target of new Set(wanted.map(JAH.engine.normalize))) {
      const matches = [...select.options].filter((option) => !option.disabled && JAH.engine.normalize(option.text) === target);
      if (matches.length) return matches.length === 1 ? matches[0].text : null;
    }
    const open = [...select.options].filter((option) => !option.disabled && option.value !== "");
    const texts = open.map((option) => option.text);
    return (open[JAH.questions.choose(texts)] || open[JAH.choices.choose(texts)])?.text ?? null;
  }

  function setValue(element, value) {
    if (element instanceof HTMLSelectElement) {
      element.selectedIndex = [...element.options].findIndex((option) => option.text === value);
    } else {
      // The browser's own setter, so that frameworks such as React notice the change.
      const prototype =
        element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, value);
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    element.dispatchEvent(new FocusEvent("blur"));
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  // file: { name, size, mimeType, bytes: ArrayBuffer }
  function setFile(element, file) {
    const transfer = new DataTransfer();
    transfer.items.add(new File([file.bytes], file.name, { type: file.mimeType }));
    element.files = transfer.files;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // True if the file is attached: the input holds it, or the page shows its name.
  function hasFile(element, file) {
    if (!element.isConnected) return false;
    const held = element.files.length === 1 && element.files[0].name === file.name && element.files[0].size === file.size;
    if (held) return true;
    const group = visibleOwner(element) || element.closest('[role="group"], fieldset');
    return Boolean(group && group.textContent.includes(file.name));
  }

  // The accept="" list of a file input allows this file type (or has no list).
  function acceptsFile(element, file) {
    const accept = element.accept.toLowerCase().split(",").map((item) => item.trim()).filter(Boolean);
    if (!accept.length) return true;
    const extension = "." + file.name.split(".").pop().toLowerCase();
    return accept.some((item) => [extension, extension.slice(1), file.mimeType, "application/*", "*/*", "*", ".*"].includes(item));
  }

  function hasValue(element, value) {
    if (!element.isConnected) return false;
    // Phone boxes often add spaces or brackets, and add or drop a country code. Many
    // (Workday's too) are plain text boxes, known only by their name.
    if (element.type === "tel" || (element instanceof HTMLInputElement && isPhoneBox(element) && /^[\d\s()+.-]+$/.test(value))) {
      return JAH.engine.samePhone(element.value, value);
    }
    if (element instanceof HTMLSelectElement) {
      return element.options[element.selectedIndex]?.text === value;
    }
    const lines = (text) => text.replace(/\r\n?/g, "\n");
    return lines(element.value) === lines(value);
  }

  // The page's own verdict on a value: null when it raises no complaint, else its message
  // ("" when it gives none). Counts aria-invalid="true" and the browser's own checks
  // (pattern, type, length, a page's custom message), but not "this is empty".
  function pageComplaint(element) {
    if (!element?.isConnected || element.type === "file") return null;
    const marked = [element, element.closest?.('[role="combobox"], [role="radiogroup"]')].some((node) => node?.getAttribute("aria-invalid") === "true");
    const validity = element.validity;
    const refused = Boolean(validity) && !validity.valid && !validity.valueMissing;
    if (!marked && !refused) return null;
    const root = element.getRootNode();
    const textOfId = (id) => textOf((root.getElementById ? root.getElementById(id) : null) || document.getElementById(id));
    const ids = (name) => (element.getAttribute(name) || "").split(/\s+/).filter(Boolean);
    const said =
      ids("aria-errormessage").map(textOfId).join(" ") ||
      ids("aria-describedby").filter((id) => /error|invalid/i.test(id)).map(textOfId).join(" ") ||
      // The browser's own messages can quote the value, so they are described instead.
      (validity?.patternMismatch ? "It does not match the format the page asks for"
        : validity?.typeMismatch ? "It is not the kind of value this box expects"
        : validity?.tooLong || validity?.tooShort ? "It is longer or shorter than allowed"
        : validity?.rangeOverflow || validity?.rangeUnderflow || validity?.stepMismatch ? "It is outside the range allowed" : "");
    return tidy(said).slice(0, 160);
  }

  // Embedded frames from other websites. The popup reports any it could not reach.
  function crossOriginFrames(root) {
    const origins = [];
    for (const frame of root.querySelectorAll("iframe, frame")) {
      const box = frame.getBoundingClientRect();
      if (box.width < 50 || box.height < 50 || !isVisible(frame) || frame.contentDocument) continue;
      try {
        const url = new URL(frame.getAttribute("src"), location.href);
        const ignored = JAH.fieldMap.ignoredFrameHosts.some(
          (host) => url.hostname === host || url.hostname.endsWith("." + host)
        );
        if (url.protocol.startsWith("http") && !ignored) origins.push(url.origin);
      } catch {
        // A frame without a usable address has nothing we can report.
      }
    }
    return origins;
  }

  // ---------- job details ----------

  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  const plainText = (value, max) =>
    String(value || "")
      .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
        if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
        const number = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return number > 0 && number < 0x110000 ? String.fromCodePoint(number) : whole;
      })
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);

  // Many job sites describe the posting for search engines in a standard
  // schema.org "JobPosting" block. Returns every such block, as the page wrote it.
  function jobPostings(document) {
    const postings = [];
    const visit = (node, depth) => {
      if (!node || typeof node !== "object" || depth > 6 || postings.length >= 50) return;
      if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1));
      const types = [].concat(node["@type"] || []);
      if (types.some((type) => /(^|[/:])JobPosting$/.test(type))) postings.push(node);
      else if (node["@graph"] || node.mainEntity) visit(node["@graph"] || node.mainEntity, depth + 1);
    };
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        // Line breaks inside a text are not valid there, but some sites leave them in.
        visit(JSON.parse(script.textContent.replace(/[\u0000-\u001f]+/g, " ")), 0);
      } catch {
        // A broken block is skipped.
      }
    }
    return postings;
  }

  // The posting's title and employer, or blanks when there is none, or when the page
  // lists several jobs (a careers list is not one job).
  function jobPosting(document) {
    const postings = jobPostings(document);
    if (postings.length !== 1) return { company: "", title: "" };
    const [posting] = postings;
    const employer = posting.hiringOrganization;
    return {
      title: plainText(typeof posting.title === "string" ? posting.title : "", 300),
      company: plainText(typeof employer === "string" ? employer : employer?.name, 300),
    };
  }

  // What most adapters do: text goes in as a value, a file object is attached.
  // Every kind of field (see controls.js) is filled and checked the same way on any site.
  const fillField = (field, value) => JAH.controls.fill(field, value);
  const verifyField = (field, value) => JAH.controls.verify(field, value);

  JAH.dom = { isUploading,
    findFields, isVisible, isFillable, isFilled, findOption, setValue, setFile, textOf, cleanLabel,
    hasValue, hasFile, acceptsFile, crossOriginFrames, fillField, verifyField, jobPosting, jobPostings, plainText,
    isLocked, isListableOption: isListable, headingBefore, pageComplaint,
  };
})();
