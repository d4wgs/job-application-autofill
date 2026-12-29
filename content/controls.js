// Shared controls: how to read, set and check every kind of form control, on any site.
//
// Job sites draw many of their fields themselves instead of using plain HTML ones.
// The patterns below were read from live application forms (Greenhouse, Lever,
// Ashby, Workable, SmartRecruiters) and follow the standard ARIA roles, so they
// also cover sites built the same way (Oracle, iCIMS, SuccessFactors and others):
//
//   text      <input>, <textarea>
//   select    native <select>
//   combo     a box with role="combobox" (or aria-haspopup="listbox"): either a text
//             box that suggests options as you type (Greenhouse, Ashby, Oracle address
//             boxes), or a button that opens a list (SmartRecruiters). Options are
//             role="option" items in a list that appears when it is opened.
//   radio     radio buttons, native or role="radio" (Lever, Workable)
//   boxes     several checkboxes answering one question (Lever languages)
//   checkbox  one checkbox
//   choice    a Yes / No pair of buttons (Ashby)
//   rich      a rich-text editor (contenteditable), filled like a text box
//
// Only these are ever clicked: a field's own control, an option in the list it
// opened, or one of its own answer buttons. Never Submit, Next, Apply and so on.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const sleep = (ms) => JAH.sleep(ms);
  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const norm = (text) => JAH.engine.normalize(text);

  const waitFor = (check, timeout = 2500) => JAH.waitFor(check, timeout);

  // querySelectorAll that also looks inside open shadow roots (SmartRecruiters
  // draws every field inside one).
  function deepAll(root, selector) {
    const out = [...root.querySelectorAll(selector)];
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot) out.push(...deepAll(node.shadowRoot, selector));
    }
    return out;
  }

  const byId = (element, id) =>
    (element.getRootNode().getElementById ? element.getRootNode().getElementById(id) : null) || document.getElementById(id);

  // ---------- acting like a person ----------

  // Words on buttons that must never be pressed.
  const FORBIDDEN = /\b(submit|apply|next|continue|save|send|finish|review|delete|remove|upload|sign ?in|log ?in|register|create account|withdraw|back|cancel)\b/i;

  function safeToPress(element) {
    const role = element.getAttribute("role") || "";
    if (["option", "radio", "checkbox", "combobox", "menuitemradio", "treeitem"].includes(role)) return true;
    if (element instanceof HTMLInputElement && ["radio", "checkbox", "text", "search", "email", "tel"].includes(element.type)) return true;
    if (element.matches('[type="submit"], [type="reset"], [type="image"]')) return false;
    return !FORBIDDEN.test(tidy(element.textContent) + " " + (element.getAttribute("aria-label") || ""));
  }

  // A full mouse click, so that libraries listening for hover, mousedown or click all react.
  const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';

  // Clicks like a mouse does. The events go to whatever is drawn at the middle of the
  // element (often an inner label), and focus moves only if the page allows it: list
  // options usually cancel mousedown so the text box keeps focus and the list stays open.
  function press(element) {
    if (!safeToPress(element)) throw new Error("Refused to press a button that may submit or navigate.");
    click(element);
  }

  // The click itself, without the check. Only press() above and content/advance.js use it.
  function click(element) {
    element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    const box = element.getBoundingClientRect();
    const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    const root = element.getRootNode();
    const hit = root.elementFromPoint?.(at.clientX, at.clientY);
    const target = hit && element.contains(hit) ? hit : element;
    const base = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, ...at, screenX: at.clientX, screenY: at.clientY };
    const down = { ...base, buttons: 1, detail: 1 };
    const pointer = (init) => ({ ...init, pointerId: 1, pointerType: "mouse", isPrimary: true, width: 1, height: 1, pressure: init.buttons ? 0.5 : 0 });
    target.dispatchEvent(new PointerEvent("pointerover", pointer(base)));
    target.dispatchEvent(new PointerEvent("pointerenter", { ...pointer(base), bubbles: false }));
    target.dispatchEvent(new MouseEvent("mouseover", base));
    target.dispatchEvent(new MouseEvent("mouseenter", { ...base, bubbles: false }));
    target.dispatchEvent(new PointerEvent("pointermove", pointer(base)));
    target.dispatchEvent(new MouseEvent("mousemove", base));
    const pointerDown = target.dispatchEvent(new PointerEvent("pointerdown", pointer(down)));
    const mouseDown = pointerDown && target.dispatchEvent(new MouseEvent("mousedown", down));
    if (mouseDown) {
      const focusable = target.closest(FOCUSABLE) || (element.matches(FOCUSABLE) ? element : null);
      if (focusable) JAH.focus(focusable);
    }
    target.dispatchEvent(new PointerEvent("pointerup", pointer({ ...base, detail: 1 })));
    target.dispatchEvent(new MouseEvent("mouseup", { ...base, detail: 1 }));
    // A full click event (detail 1), as a mouse sends; it also ticks boxes and follows labels.
    target.dispatchEvent(new MouseEvent("click", { ...base, detail: 1 }));
  }

  const nativeSetter = (element) =>
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
      "value"
    ).set;

  function key(element, name, code, keyCode) {
    const init = { key: name, code, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true, view: window };
    element.dispatchEvent(new KeyboardEvent("keydown", init));
    if (name === "Enter") element.dispatchEvent(new KeyboardEvent("keypress", { ...init, charCode: 13 }));
    element.dispatchEvent(new KeyboardEvent("keyup", init));
  }

  // The option the keyboard is on: named by aria-activedescendant, or marked as
  // focused/highlighted by the list itself.
  const HIGHLIGHT = /(^|[\s_-])(is-?)?(focus(ed)?|highlight(ed)?|active|hover(ed)?|current|cursor)([\s_-]|$)/i;
  function onOption(input, option) {
    const active = input.getAttribute("aria-activedescendant");
    if (active) return active === option.id;
    const marked = (node) => node.getAttribute?.("aria-selected") === "true" || HIGHLIGHT.test(typeof node.className === "string" ? node.className : "");
    return marked(option) || [...option.querySelectorAll("*")].some(marked);
  }

  // Types into a box the way a keyboard would, so search-as-you-type lists react.
  function typeText(input, text) {
    JAH.focus(input);
    nativeSetter(input).call(input, text);
    input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: text, inputType: "insertText" }));
    const last = text.slice(-1);
    if (last) {
      const init = { key: last, bubbles: true, composed: true };
      input.dispatchEvent(new KeyboardEvent("keydown", init));
      input.dispatchEvent(new KeyboardEvent("keyup", init));
    }
  }

  function leave(element) {
    element.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    if (typeof element.blur === "function") element.blur();
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
  }

  const pressEscape = (element) => key(element, "Escape", "Escape", 27);

  // ---------- reading choice groups ----------

  const isRadio = (node) => (node instanceof HTMLInputElement && node.type === "radio") || node.getAttribute("role") === "radio";
  const isCheckbox = (node) =>
    (node instanceof HTMLInputElement && node.type === "checkbox") || node.getAttribute("role") === "checkbox";

  // The visible words of one option (radio, checkbox or button).
  function optionLabel(node) {
    if (node.getAttribute("aria-label")) return tidy(node.getAttribute("aria-label"));
    if (node.getAttribute("aria-labelledby")) {
      const text = node.getAttribute("aria-labelledby").split(/\s+/).map((id) => JAH.dom.textOf(byId(node, id))).join(" ");
      if (tidy(text)) return tidy(text);
    }
    if (node.labels && node.labels.length) return tidy([...node.labels].map((label) => JAH.dom.textOf(label)).join(" "));
    if (!(node instanceof HTMLInputElement)) return tidy(node.textContent);
    // <label><input> Yes</label> without for=, or text right after the box.
    const wrap = node.closest("label");
    if (wrap) return JAH.dom.textOf(wrap);
    return tidy(node.nextSibling?.textContent || node.parentElement?.textContent || "");
  }

  // The question a group of options answers: the fieldset legend or ARIA group
  // name, or else the nearest text above the options that is not an option label.
  const FIELD_CONTROLS = 'input:not([type="hidden"]), select, textarea, [role="combobox"], [role="radio"], [role="checkbox"], [contenteditable="true"]';

  function questionOf(container, options) {
    // Another question's radio buttons or checkboxes: that part of the page is not only about this one.
    const isOther = (node) =>
      node instanceof HTMLInputElement && node.type === options[0].type && !options.includes(node);
    const isShared = (part) => ["radio", "checkbox"].includes(options[0].type) && [...part.querySelectorAll("input")].some(isOther);
    if (isShared(container)) return "";
    const named = container.closest?.('fieldset, [role="radiogroup"], [role="group"]');
    if (named && options.every((option) => named.contains(option)) && !isShared(named)) {
      const title = named.tagName === "FIELDSET"
        ? JAH.dom.textOf(named.querySelector(":scope > legend"))
        : named.getAttribute("aria-label") ||
          tidy((named.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => JAH.dom.textOf(byId(named, id))).join(" "));
      if (tidy(title)) return tidy(title);
    }
    const labels = new Set(options.map((option) => norm(optionLabel(option))));
    const optionIds = new Set(options.map((option) => option.id).filter(Boolean));
    for (let node = container, depth = 0; node && depth < 6; node = node.parentElement, depth += 1) {
      if (!options.every((option) => node.contains(option))) continue;
      // Gone too far up: this part of the page holds other questions too.
      const others = [...node.querySelectorAll(FIELD_CONTROLS)].filter((other) => !container.contains(other));
      if (others.length) break;
      const copy = node.cloneNode(true);
      // Drop the options and their own labels; what is left is the question.
      copy.querySelectorAll("label").forEach((label) => {
        const target = label.getAttribute("for");
        if ((target && optionIds.has(target)) || label.querySelector('input, [role="radio"], [role="checkbox"]') || (!target && labels.has(norm(label.textContent)))) {
          label.remove();
        }
      });
      copy.querySelectorAll('input, select, textarea, button, [role="radio"], [role="checkbox"], [role="option"], script, style, [aria-hidden="true"]')
        .forEach((child) => child.remove());
      let text = tidy(copy.textContent);
      for (const label of labels) if (label && norm(text) === label) text = "";
      if (text) return text.slice(0, 400);
    }
    return "";
  }

  // Radio buttons or checkboxes that belong together, found from one of them.
  function choiceGroup(element) {
    if (!isRadio(element) && !isCheckbox(element)) return null;
    const radio = isRadio(element);
    const same = (node) => (radio ? isRadio(node) : isCheckbox(node));
    const root = element.getRootNode();
    const holder = element.closest('fieldset, [role="radiogroup"], [role="group"]');
    let options;
    if (element instanceof HTMLInputElement && element.name) {
      const form = element.form;
      options = [...root.querySelectorAll(`input[type="${element.type}"]`)]
        .filter((node) => node.name === element.name && node.form === form);
    } else if (holder) {
      options = [...holder.querySelectorAll(radio ? 'input[type="radio"], [role="radio"]' : 'input[type="checkbox"], [role="checkbox"]')];
    } else {
      options = [element];
    }
    // A role="radio" wrapper around a native radio counts once: keep the native ones.
    const natives = options.filter((node) => node instanceof HTMLInputElement);
    const drawn = options;
    if (natives.length && natives.length < options.length) options = natives;
    if (!radio && options.length === 1) return null; // one checkbox: not a group
    // Everything of this kind in the same fieldset. If it holds a second question's
    // buttons too, only this question's own are taken, so the other is still found.
    const kin = holder
      ? [...holder.querySelectorAll(radio ? 'input[type="radio"], [role="radio"]' : 'input[type="checkbox"], [role="checkbox"]')]
      : [];
    const alone = kin.every((node) => !(node instanceof HTMLInputElement) || options.includes(node));
    const mine = alone ? kin : kin.filter((node) => options.some((option) => node.contains(option) || option.contains(node)));
    const container = holder && alone ? holder : commonParent(options);
    return { kind: radio ? "radio" : "boxes", options: options.filter(same), consumed: [...new Set([...drawn, ...options, ...mine])], container };
  }

  function commonParent(nodes) {
    let node = nodes[0].parentElement;
    while (node && !nodes.every((other) => node.contains(other))) node = node.parentElement;
    return node || nodes[0].parentElement;
  }

  // Yes / No answered with two buttons (Ashby), often over a hidden checkbox.
  function yesNoPairs(root) {
    const pairs = [];
    const seen = new Set();
    for (const button of deepAll(root, 'button, [role="button"]')) {
      const parent = button.parentElement;
      if (!parent || seen.has(parent)) continue;
      const buttons = [...parent.children].filter((node) => node.matches('button, [role="button"]'));
      const words = buttons.map((node) => norm(node.textContent)).sort().join("|");
      if (buttons.length !== 2 || words !== "no|yes") continue;
      if (buttons.some((node) => node.matches('[type="submit"]'))) continue;
      seen.add(parent);
      // The answer may be kept in a hidden checkbox beside the buttons (Ashby).
      let container = parent;
      const outer = parent.parentElement;
      if (outer && outer.querySelectorAll('button, [role="button"]').length === 2 &&
          outer.querySelectorAll('input[type="checkbox"]').length === 1 && !parent.querySelector("input")) {
        container = outer;
      }
      const consumed = [...buttons, ...container.querySelectorAll("input")];
      pairs.push({ kind: "choice", options: buttons, consumed, container });
    }
    return pairs;
  }

  const looksSelected = (node) =>
    node.getAttribute("aria-pressed") === "true" ||
    node.getAttribute("aria-checked") === "true" ||
    node.getAttribute("aria-selected") === "true" ||
    /(^|[\s_-])(is-?)?(active|selected|checked|pressed|on)([\s_-]|$)/i.test(typeof node.className === "string" ? node.className : "");

  const isChecked = (node) =>
    node instanceof HTMLInputElement ? node.checked : node.getAttribute("aria-checked") === "true";

  // ---------- matching option text ----------

  // The one option that matches one of the wanted spellings, or null.
  // Exact words first; then an option that starts with the answer ("Yes, I am
  // authorized..." for "Yes"); then, for free text such as a city, one that
  // contains every word of it.
  // exact: a list such as country or school, where a longer option is something else.
  // Only a note in brackets, a code beside the name ("IL - Illinois") or the word
  // "degree" may be added.
  function matchOption(items, wanted, loose, exact) {
    const texts = items.map((item) => norm(item.text));
    const targets = [...new Set(wanted.map(norm).filter(Boolean))];
    const pick = (test, among = targets) => {
      const hits = items.filter((item, i) => among.some((target) => test(texts[i], target, item)));
      return hits.length === 1 ? hits[0] : null;
    };
    // Your own spelling first: a list may hold both "United States" and "United States of America".
    for (const target of targets) {
      const same = pick((text) => text === target);
      if (same) return same;
    }
    const meant = JAH.choices.choose(items.map((item) => item.text));
    if (meant >= 0) return items[meant];
    if (exact) {
      return pick((text, target, item) =>
        norm(String(item.text).replace(/\s*\([^()]*\)\s*$/, "")) === target ||
        text === `${target} degree` || targets.some((other) => other !== target && text === `${target} ${other}`));
    }
    // "Yes, I am authorized" for Yes, but not "Yes, but I will need sponsorship".
    if (JAH.questions.now.says) return items[JAH.questions.choose(items.map((item) => item.text))] || null;
    if (targets.some((target) => /^(yes|no)$/.test(target)) && items.some((item) => !JAH.questions.allows(item.text))) return null;
    // "Springfield" alone must not pick Springfield, Missouri when you saved Springfield, IL.
    // Nor "Asian (Not Hispanic or Latino)" for "Asian", unless that is your answer too (engine.js: race).
    const hedged = (text) => /\bnot hispanic\b/.test(text) && !targets.some((target) => target.includes("not hispanic"));
    const among = loose ? targets.filter((target) => !targets.some((other) => other.startsWith(target + " "))) : targets;
    return (
      pick((text, target) => text.startsWith(target + " ") && !hedged(text), among) ||
      (loose ? pick((text, target) => target.split(" ").every((word) => ` ${text} `.includes(` ${word} `)) && !hedged(text), among) : null)
    );
  }

  // ---------- combo boxes ----------

  // The box you type in, if the combo has one.
  function comboInput(field) {
    const element = field.element;
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element;
    return element.querySelector?.('input:not([type="hidden"])') || null;
  }

  const editable = (input) =>
    Boolean(input) && !input.readOnly && !input.disabled && input.getAttribute("aria-readonly") !== "true";

  // Options in the list this combo controls, or else any list now open on the page.
  const OPTION = '[role="option"], [id^="react-select-"][id*="-option-"]';
  const visibleOptions = () => deepAll(document, OPTION).filter((option) => JAH.dom.isVisible(option));

  // Options in the list this combo controls, or else options that appeared after it
  // was opened (`before` holds those already showing, such as another widget's list).
  function popupOptions(field, before) {
    const element = field.element;
    const ids = [element, comboInput(field), element.closest?.('[role="combobox"]')]
      .filter(Boolean)
      .flatMap((node) => `${node.getAttribute("aria-controls") || ""} ${node.getAttribute("aria-owns") || ""}`.split(/\s+/))
      .filter(Boolean);
    const lists = [...new Set(ids)].map((id) => byId(element, id)).filter(Boolean);
    let options = lists.flatMap((list) => deepAll(list, OPTION));
    if (!options.length) options = deepAll(document, OPTION).filter((option) => !before?.has(option));
    return [...new Set(options)].filter(
      (option) => JAH.dom.isVisible(option) && option.getAttribute("aria-disabled") !== "true"
    );
  }

  const SHOWN_VALUE = '[class*="single-value" i], [class*="singleValue"], [class*="multi-value__label" i], [class*="selected-value" i]';

  // The selected value drawn beside the box (react-select), looking only as far up as
  // the part of the page that holds this one field.
  function shownValue(field, selector = SHOWN_VALUE) {
    const input = comboInput(field);
    const own = input || field.element;
    let node = own.parentElement;
    for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
      const controls = [...node.querySelectorAll(FIELD_CONTROLS)].filter((other) => other !== own && other !== field.element);
      if (controls.length) return null;
      const value = node.querySelector(selector);
      if (value) return value;
    }
    return null;
  }

  // What the combo shows now: its text, typed value and the selected value next to it.
  function comboShows(field) {
    const input = comboInput(field);
    const parts = [input?.value || ""];
    if (!(field.element instanceof HTMLInputElement)) parts.push(field.element.textContent);
    // Selected values are often drawn beside the box (react-select).
    parts.push(shownValue(field)?.textContent || "");
    return tidy(parts.join(" "));
  }

  // True when the combo shows `text` as its chosen value. Typed text alone counts only
  // for free-text boxes, or when the list has closed and the box holds the option exactly.
  function comboHolds(field, text) {
    const wanted = norm(text);
    if (!wanted) return false;
    const input = comboInput(field);
    const value = shownValue(field);
    if (value) return norm(value.textContent).includes(wanted);
    if (!(field.element instanceof HTMLInputElement) && norm(field.element.textContent).includes(wanted)) return true;
    if (!input) return false;
    if (field.freeText) {
      // A suggestion may be stored shorter than it is shown ("10001" from "10001 New York, NY").
      const has = norm(input.value);
      return Boolean(has) && (has.includes(wanted) || has.includes(norm(field.typed)) || wanted.startsWith(has + " "));
    }
    const open = [field.element, input].some((el) => el.getAttribute("aria-expanded") === "true");
    return !open && norm(input.value) === wanted;
  }

  // Also "–Select–" (BambooHR).
  const PLACEHOLDER = /^[\s\-–—.]*(select|choose|please (select|choose)|select one|select an option|make a selection|no selection|start typing|type to search|search)\b|^[\s\-–—.]*$/i;

  function comboFilled(field) {
    const input = comboInput(field);
    if (input && input.value.trim() && !PLACEHOLDER.test(input.value.trim())) return true;
    if (shownValue(field, SHOWN_VALUE + ', [class*="multi-value" i]')) return true;
    if (!(field.element instanceof HTMLInputElement)) {
      const text = JAH.dom.textOf(field.element);
      return Boolean(text) && !PLACEHOLDER.test(text) && norm(text) !== norm(field.label);
    }
    return false;
  }

  // What to type to search a list: a state's full name rather than its code, and
  // "United States of America" without "(+1)".
  function searchTerm(choices) {
    const clean = choices.map((text) => tidy(String(text).replace(/\(?\+\d+\)?/g, "")));
    return clean.find((text) => text.length > 3) || clean[0] || "";
  }

  async function fillCombo(field, choices, freeText) {
    const input = comboInput(field);
    const typing = editable(input);
    field.typed = freeText ? String(choices[0]) : "";
    const before = new Set(visibleOptions());
    const items = () => popupOptions(field, before).map((node) => ({ node, text: tidy(node.textContent) }));

    if (typing) {
      press(input);
      typeText(input, freeText ? String(choices[0]) : searchTerm(choices));
    } else {
      press(field.element);
    }
    // Lists that load as you type can take a moment.
    let options = await waitFor(() => (items().length ? items() : null), typing ? 2500 : 2000);
    let match = options && matchOption(options, choices, freeText, field.exact);

    // A list without search: try the other spellings by typing them, if we can.
    if (!match && typing && !freeText) {
      for (const other of choices.filter((choice) => choice !== searchTerm(choices)).slice(0, 4)) {
        typeText(input, String(other));
        options = await waitFor(() => (items().length ? items() : null), 1500);
        match = options && matchOption(options, choices, false, field.exact);
        if (match) break;
      }
      // Your wording may hide the right option ("Bachelor of Science" hides "Bachelor's Degree"): read the whole list.
      if (!match) {
        typeText(input, "");
        await sleep(300);
        const all = await waitFor(() => (items().length ? items() : null), 1200);
        if (all) {
          options = all;
          match = matchOption(all, choices, false, field.exact);
        }
      }
    }

    if (match) {
      field.chosen = match.text;
      // Chosen = the box shows it and the list has closed.
      const stillOpen = () =>
        (match.node.isConnected && JAH.dom.isVisible(match.node)) ||
        [field.element, input].some((el) => el?.getAttribute("aria-expanded") === "true");
      const committed = () => comboHolds(field, match.text) && !stillOpen();
      press(match.node);
      await waitFor(committed, 600);
      // Some lists only take the keyboard: move to the option and press Enter.
      const keys = input || field.element;
      if (!committed() && match.node.isConnected && JAH.dom.isVisible(match.node)) {
        JAH.focus(keys);
        const position = options.findIndex((item) => item.node === match.node);
        for (let step = 0; step <= Math.max(position, 0) + 60 && !onOption(keys, match.node); step += 1) {
          key(keys, "ArrowDown", "ArrowDown", 40);
          await sleep(15);
        }
        if (onOption(keys, match.node)) {
          key(keys, "Enter", "Enter", 13);
          await waitFor(committed, 600);
        }
      }
      if (!committed()) {
        // Never leave a half-chosen value behind in a list box.
        if (typing && !freeText) typeText(input, "");
        pressEscape(keys);
        if (input) leave(input);
        const error = new Error(freeText
          ? `"${tidy(input?.value || "")}" was typed, but the page did not take the suggestion "${match.text}". Choose it from the list yourself.`
          : `The page did not take "${match.text}" from the list. Choose it yourself.`);
        error.review = true;
        throw error;
      }
      if (input) leave(input);
      return;
    }

    if (freeText && typing) {
      // A suggestion list we don't need (an address lookup, say): keep what was typed.
      pressEscape(input);
      await sleep(100);
      leave(input);
      field.chosen = String(choices[0]);
      return;
    }

    if (typing) typeText(input, "");
    pressEscape(input || field.element);
    if (input) leave(input);
    const error = new Error(options ? "No option in this list matches your saved value. Choose it yourself." : "The list did not open. Choose it yourself.");
    error.review = true;
    throw error;
  }

  // Opens a list only to read its options, for a question the queue page asks you. Chooses nothing.
  async function readChoices(field) {
    if (field.kind !== "combo") return [];
    const input = comboInput(field);
    const before = new Set(visibleOptions());
    const items = () => popupOptions(field, before).map((node) => tidy(node.textContent)).filter(Boolean);
    press(editable(input) ? input : field.element);
    const texts = (await waitFor(() => (items().length ? items() : null), 2000)) || [];
    pressEscape(input || field.element);
    if (input) leave(input);
    return texts;
  }

  // ---------- the field kinds, together ----------

  function isFillable(field) {
    const element = field.element;
    if (!element.isConnected) return false;
    if (["radio", "boxes", "choice"].includes(field.kind)) {
      return field.options.some((option) => option.isConnected && !JAH.dom.isLocked(option)) &&
        (JAH.dom.isVisible(field.container) || field.options.some((option) => JAH.dom.isVisible(option)));
    }
    if (field.kind === "combo" || field.kind === "rich" || field.kind === "checkbox") {
      return !JAH.dom.isLocked(element) && (JAH.dom.isVisible(element) || JAH.dom.isListableOption(element));
    }
    return JAH.dom.isFillable(element);
  }

  function isFilled(field) {
    switch (field.kind) {
      case "radio":
      case "boxes": return field.options.some(isChecked);
      case "choice":
        return field.options.some(looksSelected) ||
          [...field.container.querySelectorAll('input[type="checkbox"], input[type="radio"]')].some((input) => input.checked);
      case "checkbox": return isChecked(field.element);
      case "combo": return comboFilled(field);
      case "rich": return tidy(field.element.textContent) !== "";
      default:
        // A list drawn without a box (role="listbox"): filled when an option is selected.
        if (typeof field.element.value !== "string") {
          return Boolean(field.element.querySelector?.('[aria-selected="true"], [aria-checked="true"]'));
        }
        return JAH.dom.isFilled(field.element);
    }
  }

  const labels = (field) => field.options.map((node) => ({ node, text: optionLabel(node) }));

  // The option to choose. For radios and buttons it is decided now; for combos the
  // list only exists once opened, so all safe spellings are passed on to fill().
  async function findOption(field, wanted) {
    switch (field.kind) {
      case "select": return JAH.dom.findOption(field.element, wanted);
      case "radio":
      case "choice": {
        const match = matchOption(labels(field), wanted, false, field.exact);
        return match ? match.text : null;
      }
      case "boxes": {
        // Several answers may be listed, separated by ";" or new lines.
        const parts = String(wanted[0] || "").split(/;|\n/).map(tidy).filter(Boolean);
        const chosen = parts.map((part) => matchOption(labels(field), parts.length === 1 ? wanted : [part], false)); // one answer: any spelling of it
        return parts.length && chosen.every(Boolean) ? chosen.map((item) => item.text) : null;
      }
      case "combo": return wanted;
      default: return wanted[0];
    }
  }

  function fillRich(element, value) {
    JAH.focus(element);
    const selection = element.ownerDocument.getSelection();
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    // Rich editors (ProseMirror, Quill, Draft) listen for real text input.
    if (!element.ownerDocument.execCommand("insertText", false, value)) {
      element.textContent = value;
      element.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: value, inputType: "insertText" }));
    }
    leave(element);
  }

  async function fill(field, value) {
    switch (field.kind) {
      case "radio":
      case "choice": {
        const target = labels(field).find((item) => item.text === value);
        if (!target) throw new Error("The option disappeared.");
        if (!isChecked(target.node) && !looksSelected(target.node)) press(target.node);
        return;
      }
      case "boxes":
        for (const text of value) {
          const target = labels(field).find((item) => item.text === text);
          if (target && !isChecked(target.node)) press(target.node);
        }
        return;
      case "checkbox":
        if (!isChecked(field.element)) press(field.element);
        return;
      case "combo":
        return fillCombo(field, [].concat(value), Boolean(field.freeText));
      case "rich":
        return fillRich(field.element, value);
      default:
        return typeof value === "string" ? JAH.dom.setValue(field.element, value) : JAH.dom.setFile(field.element, value);
    }
  }

  async function verify(field, value) {
    switch (field.kind) {
      case "radio":
      case "choice": {
        const target = labels(field).find((item) => item.text === value);
        if (!target) return false;
        if (isChecked(target.node) || looksSelected(target.node)) return true;
        // Ashby: the pressed button changes its look, and a hidden checkbox holds Yes.
        const box = field.container.querySelector('input[type="checkbox"]');
        return Boolean(box) && box.checked === (norm(value) === "yes") && field.options.some(looksSelected);
      }
      case "boxes": {
        const now = labels(field);
        return value.every((name) => now.some((item) => item.text === name && isChecked(item.node)));
      }
      case "checkbox": return isChecked(field.element);
      case "combo": return comboHolds(field, field.chosen || [].concat(value)[0]);
      case "rich": {
        // Editors keep each line in its own paragraph, so the line breaks are not in the text.
        const packed = (text) => norm(text).replace(/ /g, "");
        return packed(field.element.textContent).includes(packed(value).slice(0, 200));
      }
      default:
        return typeof value === "string" ? JAH.dom.hasValue(field.element, value) : JAH.dom.hasFile(field.element, value);
    }
  }

  // What a field already holds, as text, to compare with your profile. Empty when it
  // cannot be read as one value (choice groups, checkboxes, files, lists of several).
  function currentText(field) {
    const element = field.element;
    switch (field.kind) {
      case "select": return tidy(element.options[element.selectedIndex]?.text);
      case "combo": return comboShows(field);
      case "rich": return tidy(element.textContent);
      case "text": return element.type === "file" || element.type === "checkbox" ? "" : String(element.value || "").trim();
      default: return "";
    }
  }

  JAH.controls = {
    deepAll, choiceGroup, yesNoPairs, questionOf, optionLabel, matchOption, currentText,
    isFillable, isFilled, findOption, fill, verify, readChoices, press, click,
  };
})();
