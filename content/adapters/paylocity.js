// Paylocity application forms (recruiting.paylocity.com).
//
// Built from a live form read on 2026-12-10. Matching, filling and the safety
// decisions are shared; this file only covers what Paylocity does differently:
//   labels   a <label> beside the box with no for=, so the shared reader saw "info.firstName"
//   blocks   Work History and Education History, named by ids like workHistory.position.0
//   dates    plain boxes that want MM/YYYY
//   address  each past job has its own address boxes, which are not your address

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  JAH.adapters = JAH.adapters || {};

  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();

  // "workHistory.position.0", or "txt-workHistory-startDate-0" for the date boxes.
  const BLOCK_ID = /^(?:txt-)?(workHistory|educationHistory)[.-](\w+)[.-](\d+)$/;
  const EXPERIENCE_PARTS = {
    companyName: "company", position: "jobTitle", responsibilities: "description",
    startDate: "startDate", endDate: "endDate", currentlyWorkingHere: "current",
  };
  const EDUCATION_PARTS = { name: "school", areaOfStudy: "major" };
  const PAST_ADDRESS = /^public-candidate-(work|education)-history-address-/;

  // The label that sits beside a box inside its own group.
  function labelFor(element) {
    const group = element.closest(".form-group");
    return group?.querySelector(":scope > label") || null;
  }

  function relabel(field) {
    if (field.sources.label || field.sources.aria || field.kind === "radio" || field.kind === "boxes") return;
    const label = labelFor(field.element);
    // The Country and State lists are wrapped in their label, whose first part is its words.
    const words = label || field.element.closest("label")?.querySelector(":scope > span");
    const text = words && JAH.dom.cleanLabel(JAH.dom.textOf(words));
    if (!text) return;
    field.sources.label = text;
    field.label = text.slice(0, 160);
    if (/\(required\)/i.test(words.textContent)) field.required = true;
  }

  function placeInBlock(field) {
    const match = BLOCK_ID.exec(field.element.id || "");
    if (!match) return;
    const [, section, part, position] = match;
    const index = Number(position);
    if (section === "workHistory" && EXPERIENCE_PARTS[part]) {
      field.presetKey = `experience.${index}.${EXPERIENCE_PARTS[part]}`;
      field.label = `Work History ${index + 1}: ${field.label}`;
      if (part === "currentlyWorkingHere") field.canTick = true;
      if (/Date$/.test(part) && field.element.placeholder === "MM/YYYY") field.type = "month";
    } else if (section === "educationHistory" && EDUCATION_PARTS[part]) {
      field.label = `Education History ${index + 1}: ${field.label}`;
      if (index === 0) field.presetKey = `education.${EDUCATION_PARTS[part]}`;
      else field.review = "Only one school is saved in settings. Fill this block yourself.";
    }
  }

  // A saved month is "2024-05"; the box wants "05/2024".
  const isMonthBox = (field) => field.type === "month" && field.element.placeholder === "MM/YYYY";
  const toBox = (value) => String(value).replace(/^(\d{4})-(\d{2})$/, "$2/$1");
  const fromBox = (value) => String(value).replace(/^(\d{1,2})\/(\d{4})$/, (all, month, year) => `${year}-${month.padStart(2, "0")}`);

  // The Country and State lists are Paylocity's own widget. They show "Select a state"
  // where the chosen value goes, open with the Down arrow, and list role="listitem"
  // rows (states by their two letters), so the shared list handling does not fit.
  const isPctyList = (field) => field.element.matches(".pcty-input-select-full-container");
  const shownIn = (field) => {
    const text = tidy(field.element.querySelector(".input-select-input-single-value")?.textContent);
    return /^select\b/i.test(text) ? "" : text;
  };
  const isFilled = (field) => (isPctyList(field) ? Boolean(shownIn(field)) : JAH.controls.isFilled(field));
  const isOneOf = (text, choices) => choices.some((choice) => JAH.engine.normalize(choice) === JAH.engine.normalize(text));

  async function waitFor(check, timeout = 2000) {
    const end = Date.now() + timeout;
    for (;;) {
      const found = check();
      if (found || Date.now() > end) return found;
      await JAH.sleep(100);
    }
  }

  // Nothing is typed into the box: Paylocity may close the list or keep the typed
  // text as the answer. The list is opened and scrolled until the row is drawn.
  async function chooseFromPctyList(field, choices) {
    const input = field.element.querySelector("input");
    const press = (name, code) =>
      input.dispatchEvent(new KeyboardEvent("keydown", { key: name, code: name, keyCode: code, which: code, bubbles: true, cancelable: true }));
    const list = () => document.getElementById(field.element.getAttribute("aria-owns"));
    const rows = () => [...(list()?.querySelectorAll('[role="listitem"]') || [])];
    const row = () => {
      const hits = rows().filter((node) => isOneOf(node.getAttribute("title") || node.textContent, choices));
      return hits.length === 1 ? hits[0] : null;
    };

    JAH.focus(input);
    press("ArrowDown", 40);
    await waitFor(() => rows().length);

    // Only the rows in view exist, so move down the list a screen at a time.
    let match = row();
    const menu = list()?.querySelector(".pcty-input-select__menu-list");
    for (let step = 0; !match && menu && step < 40; step += 1) {
      const before = menu.scrollTop;
      menu.scrollTop += menu.clientHeight || 200;
      if (menu.scrollTop === before) break;
      menu.dispatchEvent(new Event("scroll")); // hidden tabs do not report scrolling, so rows would not be drawn
      match = await waitFor(row, 150);
    }
    if (match) JAH.controls.press(match);
    else press("Escape", 27);
    // The chosen value is drawn only once the box is left.
    input.blur();
    const done = Boolean(await waitFor(() => isOneOf(shownIn(field), choices), match ? 4000 : 0));
    if (!done) {
      const error = new Error("No option in this list matches your saved value. Choose it yourself.");
      error.review = true;
      throw error;
    }
  }

  JAH.adapters.paylocity = {
    id: "paylocity",
    name: "Paylocity",

    matches(document, location) {
      return /(^|\.)paylocity\.com$/.test(location.hostname) && Boolean(document.querySelector('[id="info.firstName"], .form-group'));
    },

    findFields(document) {
      const fields = JAH.dom.findFields(document);
      for (const field of fields) {
        relabel(field);
        field.filled = isFilled(field);
        if (PAST_ADDRESS.test(field.element.id || "")) {
          if (!field.filled) field.review = "This is a past employer's or school's address, not yours. Fill it yourself.";
          continue;
        }
        placeInBlock(field);
      }
      return fields;
    },

    isFilled,
    // Paylocity's lists only exist once opened, so every safe spelling goes on to fill().
    findOption(field, wanted) {
      return isPctyList(field) ? wanted : JAH.controls.findOption(field, wanted);
    },
    fill(field, value) {
      if (isPctyList(field)) return chooseFromPctyList(field, [].concat(value));
      return JAH.dom.fillField(field, isMonthBox(field) ? toBox(value) : value);
    },
    verify(field, value) {
      if (isPctyList(field)) return isOneOf(shownIn(field), [].concat(value));
      return JAH.dom.verifyField(field, isMonthBox(field) ? toBox(value) : value);
    },
    currentText(field) {
      if (isPctyList(field)) return shownIn(field);
      const text = JAH.controls.currentText(field);
      return isMonthBox(field) ? fromBox(tidy(text)) : text;
    },

    // A block that already holds another job or school is left alone.
    blockAllows(field, guard) {
      const block = field.element.closest(".work-history-group, .education-history-group");
      if (!block) return true;
      const differs = (selector, wanted) => {
        const current = tidy(block.querySelector(selector)?.value);
        return current !== "" && JAH.engine.normalize(current) !== JAH.engine.normalize(wanted || "");
      };
      if (block.matches(".work-history-group")) {
        return !differs('[id^="workHistory.position."]', guard.jobTitle) &&
          !differs('[id^="workHistory.companyName."]', guard.company);
      }
      return !differs('[id^="educationHistory.name."]', guard.school);
    },

    getJobInfo() {
      // The engine reads the page's JobPosting description if it has one.
      return { company: "", title: "" };
    },
  };
})();
