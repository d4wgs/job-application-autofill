// Workday application forms (*.myworkdayjobs.com, *.myworkdaysite.com).
//
// Built from real pages saved in test/fixtures/workday/ (see meta.json there for
// what was observed). Workday draws its own widgets instead of plain form fields:
//   dropdown  a button that opens a list of options at the end of the page
//   prompt    a search box with a pop-up list ("How did you hear", School, Field of study);
//             some lists are categories that open a sub-list
//   date      separate Month and Year boxes
//   radio     ordinary radio buttons (Yes / No questions)
// This file knows how to read, set and check each of them. Matching and the
// safety decisions stay in the shared engine.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  JAH.adapters = JAH.adapters || {};

  const PAGE = '[data-automation-id="applyFlowPage"]';
  const FIELD = '[data-automation-id^="formField-"]';
  const PLACEHOLDER = /^[\s\-–—]*((please )?(select|choose)( one| an option| a value| an answer)?)?[\s.…*\-–—]*(required)?$/i;

  const sleep = (ms) => JAH.sleep(ms);
  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const norm = (text) => JAH.engine.normalize(text);

  const waitFor = (check, timeout = 3000) => JAH.waitFor(check, timeout);

  const pageOf = (document) => document.querySelector(PAGE);

  // Workday puts pop-up lists at the end of the page, outside the form.
  const outside = (selector) => {
    const page = pageOf(document);
    return [...document.querySelectorAll(selector)].filter((node) => !page || !page.contains(node));
  };

  const onWorkday = (location) =>
    /(^|\.)(myworkdayjobs|myworkdaysite)\.com$/.test(location.hostname);

  // ---------- writing values like a person would ----------

  const nativeSetter = (element) =>
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
      "value"
    ).set;

  function type(element, value) {
    JAH.focus(element);
    nativeSetter(element).call(element, value);
    element.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
  }

  function leave(element) {
    element.dispatchEvent(new Event("change", { bubbles: true }));
    element.blur();
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  function pressEnter(element) {
    const init = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    element.dispatchEvent(new KeyboardEvent("keydown", init));
    element.dispatchEvent(new KeyboardEvent("keypress", { ...init, charCode: 13 }));
    element.dispatchEvent(new KeyboardEvent("keyup", init));
  }

  function pressEscape(element) {
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
  }

  // ---------- reading the form ----------

  // "Work-Experience-2-panel" -> which repeated block a field sits in.
  function blockOf(container) {
    const panel = container.closest('[role="group"][aria-labelledby$="-panel"]');
    if (!panel) return blockByName(container);
    const name = panel.getAttribute("aria-labelledby");
    const section = /^Work-Experience-/.test(name) ? "experience"
      : /^Education-/.test(name) ? "education"
      : /^Languages-/.test(name) ? "language" : "";
    if (!section) return blockByName(container);
    const siblings = [...pageOf(document).querySelectorAll('[role="group"][aria-labelledby$="-panel"]')].filter(
      (node) => node.getAttribute("aria-labelledby").startsWith(name.replace(/\d+-panel$/, ""))
    );
    return { section, index: siblings.indexOf(panel), panel };
  }

  // Employers name the block differently (one employer: "Language 1", not "Languages 1"), but the
  // fields are always "language-54--...", with one number for each block.
  const BLOCK = /^(workExperience|education|language)-\d+(?=--)/;
  const blockName = (container) => BLOCK.exec(container.getAttribute("data-fkit-id") || container.querySelector("[id*=\"--\"]")?.id || "");
  function blockByName(container) {
    const found = blockName(container);
    if (!found) return null;
    const names = [...new Set([...pageOf(document).querySelectorAll(FIELD)].map(blockName).filter((one) => one && one[1] === found[1]).map((one) => one[0]))];
    let panel = container;
    const others = (node) => [...node.querySelectorAll(FIELD)].some((field) => blockName(field)?.[0] !== found[0]);
    while (panel.parentElement && panel.parentElement !== pageOf(document) && !others(panel.parentElement)) panel = panel.parentElement;
    return { section: found[1] === "workExperience" ? "experience" : found[1], index: names.indexOf(found[0]), panel };
  }

  // The part after "--" in data-fkit-id, e.g. "workExperience-5--jobTitle" -> "jobTitle".
  const partOf = (container) => (container.getAttribute("data-fkit-id") || "").split("--").pop();

  const EXPERIENCE_PARTS = {
    jobTitle: "jobTitle", companyName: "company", location: "location",
    currentlyWorkHere: "current", startDate: "startDate", endDate: "endDate", roleDescription: "description",
  };
  const EDUCATION_PARTS = {
    school: "school", degree: "degree", fieldOfStudy: "major", gradeAverage: "gpa",
    firstYearAttended: "startDate", lastYearAttended: "graduationDate",
  };

  // Seen live (Citi): Language is "language", the fluent box is "native", and the
  // Reading / Speaking / Writing dropdowns have coded names, so those go by label.
  function languagePart(part, label) {
    if (part === "language") return "language";
    if (part === "native") return "fluent";
    // Prudential: "Reading Proficiency". Another employer: Comprehension and Overall too.
    const found = JAH.choices.languagePart(label);
    return found === "language" ? "" : found;
  }

  function labelOf(container) {
    const node = container.querySelector(":scope legend, :scope label");
    return JAH.dom.cleanLabel(JAH.dom.textOf(node));
  }

  function sectionTitle(container) {
    const group = container.closest('[role="group"][aria-labelledby]');
    const heading = group && document.getElementById(group.getAttribute("aria-labelledby"));
    return heading ? JAH.dom.textOf(heading) : "";
  }

  function kindOf(container) {
    if (container.querySelector('[data-automation-id="multiSelectContainer"]')) return "prompt";
    if (container.querySelector('button[aria-haspopup="listbox"]')) return "dropdown";
    if (container.querySelector('[data-automation-id="dateInputWrapper"]')) return "date";
    if (container.querySelector('input[type="radio"]')) return "radio";
    // Seen live (Race/Ethnicity, "select all that apply"): one field, several checkboxes.
    if (container.querySelectorAll('input[type="checkbox"]').length > 1) return "checkboxes";
    if (container.querySelector('input[type="checkbox"]')) return "checkbox";
    if (container.querySelector("textarea")) return "textarea";
    if (container.querySelector('input[type="text"], input:not([type])')) return "text";
    return "";
  }

  function controlOf(container, kind) {
    switch (kind) {
      case "prompt": return container.querySelector('[data-automation-id="multiSelectContainer"] input');
      case "dropdown": return container.querySelector('button[aria-haspopup="listbox"]');
      case "date": return container.querySelector('[data-automation-id="dateInputWrapper"]');
      case "radio": return container.querySelector('input[type="radio"]');
      case "checkbox":
      case "checkboxes": return container.querySelector('input[type="checkbox"]');
      case "textarea": return container.querySelector("textarea");
      default: return container.querySelector('input[type="text"], input:not([type])');
    }
  }

  const pills = (field) =>
    [...field.container.querySelectorAll('[data-automation-id="selectedItemList"] li')].map((li) => tidy(li.textContent));

  const radios = (field) => [...field.container.querySelectorAll('input[type="radio"]')];
  const boxes = (field) => [...field.container.querySelectorAll('input[type="checkbox"]')];
  // "Asian (United States of America)" also answers to "Asian".
  const boxNames = (input) => {
    const text = tidy([...input.labels].map((label) => label.textContent).join(" "));
    // "Asian (Not Hispanic or Latino)" says more than "Asian".
    return [norm(text), norm(text.replace(/\s*\((?![^)]*\bnot hispanic)[^)]*\)\s*$/i, ""))];
  };
  // Your answer may list several choices, separated by ";" or new lines.
  function pickBoxes(field, wanted) {
    const parts = String(wanted[0] || "").split(/;|\n/).map(norm).filter(Boolean);
    if (!parts.length) return null;
    const chosen = [];
    for (const part of parts) {
      // One answer: any spelling of it. Several: as you wrote them.
      const spellings = parts.length === 1 ? [part, ...wanted.map(norm)] : [part];
      const matches = spellings.map((name) => boxes(field).filter((input) => boxNames(input).includes(name))).find((found) => found.length) || [];
      if (matches.length !== 1) return null;
      chosen.push(boxNames(matches[0])[0]);
    }
    return chosen;
  }
  const radioLabel = (input) => tidy([...input.labels].map((label) => label.textContent).join(" "));

  function dateParts(field) {
    const box = field.element;
    return {
      month: box.querySelector('[data-automation-id="dateSectionMonth-input"]'),
      day: box.querySelector('[data-automation-id="dateSectionDay-input"]'),
      dayShown: box.querySelector('[data-automation-id="dateSectionDay-display"]'),
      year: box.querySelector('[data-automation-id="dateSectionYear-input"]'),
      monthShown: box.querySelector('[data-automation-id="dateSectionMonth-display"]'),
      yearShown: box.querySelector('[data-automation-id="dateSectionYear-display"]'),
    };
  }

  function isFilled(field) {
    const element = refresh(field).element;
    switch (field.kind) {
      case "prompt": return pills(field).length > 0;
      case "dropdown": return !PLACEHOLDER.test(tidy(element.textContent));
      case "radio": return radios(field).some((input) => input.checked);
      case "checkbox": return element.checked;
      case "checkboxes": return boxes(field).some((input) => input.checked);
      case "date": {
        const { yearShown, year } = dateParts(field);
        return /\d{4}/.test(tidy(yearShown?.textContent) || year?.value || "");
      }
      case "file":
        // Workday lists an uploaded file next to the box and empties the box itself.
        return JAH.dom.isFilled(element) ||
          Boolean(element.closest('[data-automation-id="attachments-FileUpload"]')?.querySelector('[data-automation-id="file-upload-item"]'));
      default: return element.value.trim() !== "";
    }
  }

  const isLocked = (element) =>
    element.matches(":disabled") || element.readOnly === true || element.getAttribute("aria-disabled") === "true";

  function describe(container, headings) {
    const kind = kindOf(container);
    const element = kind && controlOf(container, kind);
    if (!element) return null;

    const label = labelOf(container) || "Unlabeled field";
    const part = partOf(container);
    const block = blockOf(container);
    const field = {
      element, container, kind,
      fkit: container.getAttribute("data-fkit-id") || "",
      type: { prompt: "select", dropdown: "select", radio: "select", checkboxes: "select", date: "month", textarea: "textarea", checkbox: "checkbox" }[kind]
        || (part === "phoneNumber" ? "tel" : "text"),
      sources: { autocomplete: "", label, aria: "", name: element.getAttribute("name") || "", id: element.id || "", placeholder: "" },
      group: sectionTitle(container),
      label: label.slice(0, 160),
      description: "",
      heading: JAH.dom.headingBefore(container, headings),
      required: Boolean(container.querySelector("abbr")) || element.getAttribute("aria-required") === "true",
      maxLength: element.maxLength > 0 ? element.maxLength : 0,
      formIndex: 0,
      locked: isLocked(element),
      filled: false,
    };

    if (kind === "radio") field.options = radios(field); // shown when the queue asks you
    if (kind === "checkboxes") field.options = boxes(field);

    // Repeated blocks: the field's place decides what it is, not its label.
    if (block?.section === "experience" && EXPERIENCE_PARTS[part]) {
      field.presetKey = `experience.${block.index}.${EXPERIENCE_PARTS[part]}`;
      field.label = `Work Experience ${block.index + 1}: ${field.label}`;
    } else if (block?.section === "education" && EDUCATION_PARTS[part]) {
      field.label = `Education ${block.index + 1}: ${field.label}`;
      if (block.index === 0) field.presetKey = `education.${EDUCATION_PARTS[part]}`;
      else field.review = "Only one school is saved in settings. Fill this block yourself.";
    } else if (block?.section === "language") {
      const which = languagePart(part, label);
      if (which) {
        field.presetKey = `language.${block.index}.${which}`;
        field.label = `Language ${block.index + 1}: ${field.label}`;
      }
    }
    // This adapter can tick a single checkbox (used for consent boxes when you allow it).
    if (kind === "checkbox") field.canTick = true;
    if (kind === "date") {
      const { month, day } = dateParts(field);
      field.yearOnly = !month;
      if (day) field.type = "date"; // a full date: only you can answer it
    }
    field.filled = isFilled(field);
    return field;
  }

  // Seen live: Workday replaces a box with a new copy once you leave it (and after
  // a selection). Before every read or write, find the field again by its Workday
  // field name, so the copy that is really on the page is used.
  function refresh(field) {
    if (field.element.isConnected && field.container?.isConnected) return field;
    if (!field.fkit) return field;
    const container = [...document.querySelectorAll(FIELD)].find((node) => node.getAttribute("data-fkit-id") === field.fkit);
    if (!container) return field;
    const element = field.kind === "file"
      ? container.querySelector('input[type="file"]')
      : controlOf(container, field.kind);
    if (element) {
      field.container = container;
      field.element = element;
    }
    return field;
  }

  // ---------- choosing from lists ----------

  // The open dropdown list, if any.
  const openList = () =>
    outside('[role="listbox"]').find((list) => list.querySelector('[role="option"]') && !list.closest('[data-automation-id="activeListContainer"]'));

  async function openDropdown(button) {
    // A list still open may belong to another dropdown: close it, never choose from it.
    if (openList()) {
      await closeLists(button);
      if (openList()) return null;
    }
    button.click();
    return waitFor(openList, 2500);
  }

  const listsClosed = () => !openList() && !outside('[data-automation-id="promptOption"]').length;

  // Seen live: Escape closes a dropdown list but not a search/category list.
  // A press outside the list (on the job title heading) closes both.
  function pressOutside() {
    const page = pageOf(document);
    const spot = document.querySelector('[data-automation-id="jobTitleHeading"]') || page?.querySelector("h2, h3");
    if (!spot) return;
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const Kind = type.startsWith("pointer") ? PointerEvent : MouseEvent;
      spot.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  async function closeLists(element) {
    pressEscape(element);
    if (await waitFor(listsClosed, 400)) return;
    pressOutside();
    await waitFor(listsClosed, 1500);
  }

  const optionText = (option) => tidy(option.textContent);

  function pickExact(options, wanted) {
    // Your own spelling first: a list may hold both "Bachelor of Science" and "Bachelor's Degree".
    for (const target of wanted.map(norm)) {
      const matches = options.filter((option) => norm(optionText(option)) === target);
      if (matches.length) return matches.length === 1 ? matches[0] : null;
    }
    const texts = options.map(optionText);
    return options[JAH.questions.choose(texts)] || options[JAH.choices.choose(texts)] || null;
  }

  async function dropdownChoice(field, wanted) {
    const list = (await openDropdown(field.element)) || (await openDropdown(refresh(field).element));
    if (!list) throw Object.assign(new Error("The list did not open. Choose it yourself."), { review: true });
    const read = () => [...(openList() || list).querySelectorAll('[role="option"]')].filter(
      (option) => option.getAttribute("aria-disabled") !== "true"
    );
    const options = read();
    let match = pickExact(options, wanted);
    // A long list may still be loading, and the better option may be in the part to come.
    const isSure = match && wanted.some((text) => norm(text) === norm(optionText(match)));
    if (!isSure && (await waitFor(() => read().length !== options.length, 1200))) {
      await sleep(200);
      match = pickExact(read(), wanted);
    }
    const text = match ? optionText(match) : null;
    await closeLists(field.element);
    return text;
  }

  // Options in an open prompt list. A category opens a sub-list; a real choice holds a radio or checkbox.
  const promptItems = () =>
    outside('[data-automation-id="promptOption"]').map((node) => ({
      node,
      text: tidy(node.textContent),
      leaf: Boolean(node.closest('[role="option"]')?.querySelector('input[type="radio"], input[type="checkbox"]')),
    }));

  // What to type into a search box: "United States of America (+1)" -> "United States of America".
  // A full name rather than a code: "Illinois", not "IL"; "United States", not "U S A".
  const searchTerm = (choices) => {
    const terms = choices.map((text) => tidy(String(text).replace(/\(?\+\d+\)?/g, "").replace(/[()]/g, " "))).filter(Boolean);
    return terms.find((text) => text.length > 3) || terms.pop() || "";
  };

  // choices: the saved value and its safe alternative spellings.
  async function choosePrompt(field, choices) {
    const input = field.element;
    const targets = new Set(choices.map(norm));
    const findLeaf = () => promptItems().find((item) => item.leaf && targets.has(norm(item.text)));

    input.click();
    JAH.focus(input);
    await sleep(400);

    // 1. Search: seen live to work for School and "How did you hear about us?".
    type(input, searchTerm(choices));
    await sleep(700);
    pressEnter(input);
    let leaf = await waitFor(findLeaf, 3000);

    // 2. Categories, in case a list ignores the search.
    if (!leaf) {
      type(input, "");
      await sleep(300);
      if (!promptItems().some((item) => !item.leaf)) {
        await closeLists(input);
        input.click();
        await waitFor(() => promptItems().length, 2000);
      }
      const categories = promptItems().filter((item) => !item.leaf).map((item) => item.text);
      for (const name of categories.slice(0, 40)) {
        const category = promptItems().find((item) => !item.leaf && item.text === name);
        if (!category) continue;
        category.node.click();
        leaf = await waitFor(findLeaf, 1500);
        if (leaf) break;
        const back = outside('[data-automation-id="backButton"]')[0];
        if (!back) break;
        back.click();
        await waitFor(() => promptItems().some((item) => !item.leaf), 1500);
      }
    }

    if (!leaf) {
      type(input, "");
      await closeLists(input);
      leave(input);
      const error = new Error("No option in this list matches your saved value. Choose it yourself.");
      error.review = true;
      throw error;
    }
    leaf.node.click();
    await waitFor(() => pills(refresh(field)).length, 2000);
    await closeLists(refresh(field).element);
  }

  // ---------- dates ----------

  async function fillDate(field, value) {
    const [year, month, day] = value.split("-");
    const parts = dateParts(field);
    if (field.yearOnly) {
      type(parts.year, year);
      leave(parts.year);
      return;
    }
    // Workday moves to the year box by itself after the month. Leaving the
    // month box straight away loses the month, so it is not blurred here.
    type(parts.month, month);
    await sleep(300);
    if (parts.day && day) {
      type(parts.day, day);
      await sleep(300);
    }
    type(parts.year, year);
    await sleep(100);
    leave(parts.year);
  }

  function dateMatches(field, value) {
    const [year, month, day] = value.split("-");
    const { dayShown, day: dayBox, monthShown, yearShown, month: monthBox, year: yearBox } = dateParts(field);
    const shownYear = tidy(yearShown?.textContent) || yearBox?.value || "";
    if (shownYear !== year) return false;
    if (field.yearOnly) return true;
    if (day && Number(tidy(dayShown?.textContent) || dayBox?.value || "") !== Number(day)) return false;
    const shownMonth = tidy(monthShown?.textContent) || monthBox?.value || "";
    return Number(shownMonth) === Number(month);
  }

  // ---------- the adapter ----------

  JAH.adapters.workday = {
    id: "workday",
    name: "Workday",

    // For content/account.js and content/stage.js.
    onWorkday,
    write(element, value) {
      type(element, value);
      leave(element);
    },

    matches(document, location) {
      return onWorkday(location) && Boolean(pageOf(document));
    },

    findFields(document) {
      const page = pageOf(document);
      if (!page) return [];
      const headings = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6")];
      const fields = [];
      for (const container of page.querySelectorAll(FIELD)) {
        if (!JAH.dom.isVisible(container)) continue;
        const field = describe(container, headings);
        if (field) fields.push(field);
      }
      // Resume boxes are plain (hidden) file inputs; the shared reader handles them.
      for (const field of JAH.dom.findFields(page)) {
        if (field.type !== "file") continue;
        const holder = field.element.closest(FIELD);
        const file = { ...field, kind: "file", container: holder || field.element.parentElement, fkit: holder?.getAttribute("data-fkit-id") || "" };
        file.filled = isFilled(file);
        fields.push(file);
      }
      return fields;
    },

    isFillable(field) {
      refresh(field);
      return field.element.isConnected && !isLocked(field.element) &&
        (field.kind === "file" ? JAH.dom.isFillable(field.element) : JAH.dom.isVisible(field.container));
    },

    isFilled,

    // What a field already holds, to compare with your profile ("" when it cannot be read as one value).
    currentText(field) {
      refresh(field);
      switch (field.kind) {
        case "text":
        case "textarea": return String(field.element.value || "").trim();
        case "dropdown": {
          const shown = tidy(field.element.textContent);
          return PLACEHOLDER.test(shown) ? "" : shown;
        }
        case "prompt": {
          const chosen = pills(field);
          return chosen.length === 1 ? chosen[0] : "";
        }
        default: return "";
      }
    },

    // Returns the exact option text to choose, or null when nothing matches.
    async findOption(field, wanted) {
      refresh(field);
      if (field.kind === "dropdown") return dropdownChoice(field, wanted);
      if (field.kind === "checkboxes") return pickBoxes(field, wanted);
      if (field.kind === "radio") {
        const targets = wanted.map(norm);
        const byLabel = radios(field).filter((input) => targets.includes(norm(radioLabel(input))));
        if (byLabel.length) return byLabel.length === 1 ? radioLabel(byLabel[0]) : null;
        // "Yes, I am authorized to work in the U.S."
        const names = radios(field).map(radioLabel);
        return names[JAH.questions.choose(names)] ?? null;
      }
      // Prompt lists are searched while filling, for any of the safe spellings.
      if (field.kind === "prompt") return wanted;
      return wanted[0];
    },

    // Opens a list only to read its options, for a question the queue page asks you.
    async readChoices(field) {
      refresh(field);
      if (field.kind === "dropdown") {
        const list = await openDropdown(field.element);
        if (!list) return [];
        await sleep(400);
        const texts = [...(openList() || list).querySelectorAll('[role="option"]')]
          .filter((option) => option.getAttribute("aria-disabled") !== "true").map(optionText);
        await closeLists(field.element);
        return texts;
      }
      if (field.kind !== "prompt") return [];
      field.element.click();
      await waitFor(() => promptItems().length, 2000);
      const items = promptItems();
      await closeLists(field.element);
      return items.every((item) => item.leaf) ? items.map((item) => item.text) : [];
    },

    async fill(field, value) {
      refresh(field);
      switch (field.kind) {
        case "dropdown": {
          const list = await openDropdown(field.element);
          // Exactly the option found before, once the list has loaded that far again.
          const option = list && (await waitFor(() => {
            const same = [...(openList() || list).querySelectorAll('[role="option"]')].filter((item) => norm(optionText(item)) === norm(value));
            return same.length === 1 ? same[0] : null;
          }, 1500));
          if (!option) {
            if (list) await closeLists(field.element);
            throw new Error("The option disappeared.");
          }
          option.click();
          await waitFor(() => !openList(), 1500);
          return;
        }
        case "radio": {
          const input = radios(field).find((item) => norm(radioLabel(item)) === norm(value));
          if (input && !input.checked) input.click();
          return;
        }
        case "checkbox":
          if (!field.element.checked) field.element.click();
          return;
        case "checkboxes":
          for (const name of value) {
            const input = boxes(field).find((box) => boxNames(box)[0] === name);
            if (input && !input.checked) input.click();
          }
          return;
        case "prompt":
          return choosePrompt(field, value);
        case "date":
          return fillDate(field, value);
        case "file":
          return JAH.dom.setFile(field.element, value);
        default:
          type(field.element, value);
          leave(field.element);
      }
    },

    async verify(field, value) {
      refresh(field);
      switch (field.kind) {
        case "dropdown": return norm(field.element.textContent) === norm(value);
        case "radio": return radios(field).some((input) => input.checked && norm(radioLabel(input)) === norm(value));
        case "checkbox": return field.element.checked;
        case "checkboxes": {
          return value.every((name) => boxes(field).some((input) => boxNames(input)[0] === name && input.checked));
        }
        case "prompt": {
          const choices = new Set([].concat(value).map(norm));
          return pills(field).some((text) => choices.has(norm(text)));
        }
        case "date": return dateMatches(field, value);
        case "file": return JAH.dom.hasFile(field.element, value);
        default: return JAH.dom.hasValue(field.element, value);
      }
    },

    // A repeated block that already holds another job (or school) is left alone,
    // so a value never lands in the wrong entry.
    blockAllows(field, guard) {
      refresh(field);
      const block = blockOf(field.container);
      if (!block) return true;
      const differs = (selector, wanted) => {
        const input = block.panel.querySelector(selector);
        const current = input ? input.value.trim() : "";
        return current !== "" && norm(current) !== norm(wanted || "");
      };
      if (block.section === "experience") {
        return !differs('[data-fkit-id$="--jobTitle"] input', guard.jobTitle) &&
          !differs('[data-fkit-id$="--companyName"] input', guard.company);
      }
      if (block.section === "language") {
        const button = block.panel.querySelector('[data-fkit-id$="--language"] button[aria-haspopup="listbox"]');
        const shown = tidy(button?.textContent);
        return !shown || PLACEHOLDER.test(shown) || norm(shown) === norm(guard.language || "");
      }
      if (block.section === "education") {
        const school = [...block.panel.querySelectorAll('[data-fkit-id$="--school"] [data-automation-id="selectedItemList"] li')]
          .map((li) => tidy(li.textContent));
        // "Sample University-North Campus" is still "Sample University".
        const saved = norm(guard.school || "");
        return !school.length || school.some((text) => norm(text) === saved || (saved && (norm(text).startsWith(saved + " ") || saved.startsWith(norm(text) + " "))));
      }
      return true;
    },

    // Before reading the page: add Work Experience, Education and Languages blocks
    // until there is one per saved entry. Only the section's own "Add" / "Add Another"
    // button is clicked; blocks are never deleted.
    async prepare(counts) {
      const page = pageOf(document);
      if (!page) return { added: 0, sections: {} };
      const wanted = { experience: ["Work-Experience-section", 30], education: ["Education-section", 1], languages: ["Languages-section", 10] };
      const sections = {};
      let added = 0;
      for (const [name, [headingId, max]] of Object.entries(wanted)) {
        const heading = document.getElementById(headingId) || (name === "languages" &&
          [...page.querySelectorAll('[id$="-section"]')].find((node) => /^languages?( skills| proficiency)?$/i.test(tidy(node.textContent))));
        const section = heading && page.contains(heading) ? heading.closest('[role="group"]') : null;
        const target = Math.min(counts[name] || 0, max);
        if (!section || !target) continue;
        const blocks = () => Math.max(section.querySelectorAll('[role="group"][aria-labelledby$="-panel"]').length,
          new Set([...section.querySelectorAll(FIELD)].map((node) => blockName(node)?.[0]).filter(Boolean)).size);
        let count = 0;
        while (blocks() < target) {
          const buttons = [...section.querySelectorAll('[data-automation-id="add-button"]')].filter(
            (button) => /^add( another)?$/i.test(tidy(button.textContent)) && JAH.dom.isVisible(button)
          );
          const button = buttons.pop();
          if (!button) break;
          const before = blocks();
          button.click();
          if (!(await waitFor(() => blocks() > before, 3000))) break;
          count += 1;
        }
        if (count) sections[name] = count;
        added += count;
      }
      if (added) await sleep(500);
      return { added, sections };
    },

    getJobInfo(document) {
      // No tab-title fallback: on Workday it is often not the job title. A blank
      // is filled from the page's JobPosting description when there is one.
      const title = tidy(document.querySelector('[data-automation-id="jobTitleHeading"], [data-automation-id="jobPostingHeader"]')?.textContent);
      // The first part of the address is the employer's Workday name, e.g. "citi".
      const tenant = location.hostname.split(".")[0];
      const company = /^[a-z]+$/i.test(tenant) ? tenant.charAt(0).toUpperCase() + tenant.slice(1) : "";
      return { title, company };
    },
  };
})();
