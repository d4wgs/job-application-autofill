// TEST ONLY. Makes the saved Workday pages (test/fixtures/workday/) behave like the
// real ones did when they were inspected on 2026-12-02 (see meta.json "observed").
// It is a stand-in, not Workday's code: passing here does not prove a live form works.
(() => {
  "use strict";
  const SIM = window.__SIM; // option lists, injected by the test server
  const page = document.querySelector('[data-automation-id="applyFlowPage"]');
  const log = (window.__simLog = []);
  let popup = null;
  let promptField = null;

  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    node.append(...kids);
    return node;
  };

  function closePopup() {
    if (popup) popup.remove();
    popup = null;
    promptField = null;
  }

  // ---------- dropdown buttons ----------

  function openDropdown(button) {
    closePopup();
    const name = button.getAttribute("name");
    // Seen live: Reading / Speaking / Writing buttons have coded names.
    const names = SIM.lists[name] || (button.closest('[aria-labelledby^="Languages-"]') ? SIM.lists.proficiency : SIM.lists.yesno);
    const list = el("ul", { role: "listbox", tabindex: "-1" },
      el("li", { role: "option", "aria-disabled": "true", id: "select-one" }, el("div", {}, "Select One")),
      ...names.map((name, i) => el("li", { role: "option", id: "opt-" + i }, el("div", {}, name))));
    popup = el("div", { "data-behavior-click-outside-close": "topmost", "data-kind": "dropdown" }, el("div", {}, list));
    popup.__button = button;
    document.body.append(popup);
    button.setAttribute("aria-expanded", "true");
  }

  // ---------- prompt (search / category) lists ----------

  function promptItem(text, leaf) {
    const inner = leaf
      ? [el("div", {}, el("input", { type: "radio", "data-automation-id": "radioBtn", tabindex: "-1" })), el("div", { "data-automation-id": "promptOption" }, text)]
      : [el("div", { "data-automation-id": "promptOption" }, text), el("div", {}, el("span", {}))];
    return el("div", { "data-automation-id": "menuItem", role: "option", "aria-label": text + " not checked" },
      el("div", { "data-automation-id": "promptLeafNode" }, ...inner));
  }

  function showPrompt(field, items, withBack) {
    closePopup();
    const header = withBack ? [el("div", { "data-automation-id": "multiSelectHeader" }, el("span", { "data-automation-id": "backButton" }))] : [];
    const body = items.length ? items.map(([text, leaf]) => promptItem(text, leaf)) : [el("div", {}, "No Items.")];
    popup = el("div", { "data-behavior-click-outside-close": "topmost", "data-kind": "prompt" },
      el("div", { "data-automation-id": "responsiveMonikerPrompt" }, ...header,
        el("div", { "data-automation-id": "activeListContainer", role: "listbox" }, el("div", { role: "presentation" }, ...body))));
    promptField = field;
    document.body.append(popup);
  }

  const promptName = (input) => input.id.split("--").pop();

  function promptOpen(input) {
    const name = promptName(input);
    const categories = SIM.categories[name];
    if (categories) showPrompt(input, Object.keys(categories).map((text) => [text, false]), false);
  }

  function promptSearch(input) {
    const name = promptName(input);
    // Seen live (second look): typing "LinkedIn" + Enter in the category list does search.
    const pool = SIM.search[name] || (SIM.categories[name] && Object.values(SIM.categories[name]).flat());
    if (!pool) return;
    const word = input.value.trim().toLowerCase();
    showPrompt(input, pool.filter((text) => text.toLowerCase().includes(word)).map((text) => [text, true]), false);
  }

  function choose(input, text) {
    const box = input.closest('[data-automation-id="multiSelectContainer"]');
    const list = box.querySelector('[data-automation-id="selectedItemList"]');
    list.replaceChildren(el("li", {}, el("div", {}, text)));
    box.querySelector('[data-automation-id="promptAriaInstruction"]').textContent = "1 item selected, " + text;
    input.value = "";
    closePopup();
  }

  // ---------- clicks ----------

  document.addEventListener("click", (event) => {
    const target = event.target;
    log.push("click:" + (target.getAttribute?.("data-automation-id") || target.tagName));

    const button = target.closest?.('button[aria-haspopup="listbox"]');
    if (button && page.contains(button)) return openDropdown(button);

    if (popup && popup.contains(target)) {
      if (popup.dataset.kind === "dropdown") {
        const option = target.closest('[role="option"]');
        if (option && option.getAttribute("aria-disabled") !== "true") {
          const chosen = option.textContent.trim();
          popup.__button.textContent = chosen;
          popup.__button.setAttribute("aria-label", chosen);
          closePopup();
        }
        return;
      }
      const field = promptField;
      if (target.closest('[data-automation-id="backButton"]')) return promptOpen(field);
      const item = target.closest('[data-automation-id="menuItem"]');
      if (!item) return;
      const text = item.querySelector('[data-automation-id="promptOption"]').textContent.trim();
      if (item.querySelector('input[type="radio"]')) return choose(field, text);
      const leaves = SIM.categories[promptName(field)][text] || [];
      return showPrompt(field, leaves.map((leaf) => [leaf, true]), true);
    }

    const promptInput = target.closest?.('[data-automation-id="multiSelectContainer"] input');
    if (promptInput) return promptOpen(promptInput);

    const add = target.closest?.('[data-automation-id="add-button"]');
    if (add) return addBlock(add);

    if (popup) closePopup();
  }, true);

  document.addEventListener("keydown", (event) => {
    // Seen live: Escape closes a dropdown list but not a search/category list.
    if (event.key === "Escape" && popup?.dataset.kind === "dropdown") closePopup();
    if (event.key === "Enter" && event.target.closest?.('[data-automation-id="multiSelectContainer"]')) promptSearch(event.target);
  }, true);

  // ---------- dates ----------

  document.addEventListener("input", (event) => {
    const input = event.target;
    const id = input.getAttribute("data-automation-id");
    if (id === "dateSectionMonth-input" || id === "dateSectionYear-input") {
      const shown = input.parentElement.querySelector('[data-automation-id$="-display"]');
      shown.textContent = id === "dateSectionMonth-input" ? input.value.padStart(2, "0") : input.value;
      if (id === "dateSectionMonth-input") {
        // Seen live: focus moves to the year box by itself.
        input.closest('[data-automation-id="dateInputWrapper"]').querySelector('[data-automation-id="dateSectionYear-input"]')?.focus();
      }
    }
  }, true);

  // Seen live: blurring the month box straight after typing lost the month.
  // The stand-in models that as: a "change" event on the month box clears it.
  document.addEventListener("change", (event) => {
    const input = event.target;
    if (input.getAttribute("data-automation-id") === "dateSectionMonth-input") {
      input.value = "";
      input.parentElement.querySelector('[data-automation-id$="-display"]').textContent = "MM";
    }
    if (input.id && input.id.endsWith("--currentlyWorkHere")) {
      const panel = input.closest('[role="group"][aria-labelledby$="-panel"]');
      const end = panel.querySelector('[data-fkit-id$="--endDate"]');
      if (input.checked && end) { panel.__end = end; end.remove(); }
    }
  }, true);

  // Seen live: after you leave a changed text box, Workday swaps it for a new copy.
  document.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    if (!["text", "textarea"].includes(input.type) || input.closest('[data-automation-id="multiSelectContainer"], [data-automation-id="dateInputWrapper"]')) return;
    if (!input.closest('[data-automation-id^="formField-"]')) return;
    setTimeout(() => {
      if (!input.isConnected) return;
      const copy = input.cloneNode(true);
      copy.value = input.value;
      input.replaceWith(copy);
      log.push("replaced:" + input.id);
    }, 30);
  }, true);

  // ---------- Add Another ----------

  let nextId = 900;
  // An empty section (only an "Add" button, as seen live) gets a block from a template:
  // the section's own first block, or a saved Languages block (languages-section.html).
  const templates = {};
  document.querySelectorAll('[role="group"][aria-labelledby$="-section"]').forEach((section) => {
    const first = section.querySelector('[role="group"][aria-labelledby$="-panel"]');
    if (first) templates[section.getAttribute("aria-labelledby")] = first.cloneNode(true);
  });
  for (const [name, html] of Object.entries(SIM.templates || {})) {
    if (templates[name]) continue;
    const holder = document.createElement("template");
    holder.innerHTML = html; // test fixture text only
    templates[name] = holder.content.querySelector('[role="group"][aria-labelledby$="-panel"]');
  }

  function addBlock(button) {
    const section = button.closest('[role="group"]');
    const panels = section.querySelectorAll('[role="group"][aria-labelledby$="-panel"]');
    const last = panels[panels.length - 1] || templates[section.getAttribute("aria-labelledby")];
    if (!last) return;
    const copy = last.cloneNode(true);
    const number = panels.length + 1;
    const id = nextId++;
    copy.innerHTML = copy.innerHTML.replace(/(workExperience|education|language)-\d+--/g, `$1-${id}--`);
    const label = copy.getAttribute("aria-labelledby").replace(/\d+-panel$/, number + "-panel");
    copy.setAttribute("aria-labelledby", label);
    const heading = copy.querySelector("h5");
    heading.id = label;
    heading.textContent = heading.textContent.replace(/\d+$/, String(number));
    copy.querySelectorAll("input, textarea").forEach((input) => { input.value = ""; input.checked = false; });
    copy.querySelectorAll('[data-automation-id="selectedItemList"]').forEach((list) => list.replaceChildren());
    copy.querySelectorAll('button[aria-haspopup="listbox"]').forEach((b) => { b.textContent = "Select One"; b.setAttribute("aria-label", "Select One Required"); });
    if (panels.length) {
      last.after(copy);
    } else {
      let holder = button;
      while (holder.parentElement !== section) holder = holder.parentElement;
      holder.before(copy);
      button.textContent = "Add Another";
    }
    resetDates(copy);
  }

  // ---------- start state ----------

  function resetDates(root) {
    root.querySelectorAll('[data-automation-id="dateSectionMonth-display"]').forEach((node) => (node.textContent = "MM"));
    root.querySelectorAll('[data-automation-id="dateSectionYear-display"]').forEach((node) => (node.textContent = "YYYY"));
  }
  resetDates(document);
  document.querySelectorAll("textarea").forEach((area) => (area.value = ""));

  // ?blocks=1 keeps only the first work experience block (to test "Add").
  const keep = Number(new URLSearchParams(location.search).get("blocks"));
  if (keep) {
    const section = document.getElementById("Work-Experience-section")?.closest('[role="group"]');
    [...(section?.querySelectorAll('[role="group"][aria-labelledby$="-panel"]') || [])].slice(keep).forEach((panel) => panel.remove());
  }
  // ?edu=0 removes the Education block, leaving only "Add" (as seen live).
  if (new URLSearchParams(location.search).get("edu") === "0") {
    const section = document.getElementById("Education-section")?.closest('[role="group"]');
    section?.querySelectorAll('[role="group"][aria-labelledby$="-panel"]').forEach((panel) => panel.remove());
    const add = section?.querySelector('[data-automation-id="add-button"]');
    if (add) add.textContent = "Add";
  }
  // ?consent=1 adds two MADE-UP boxes (not from a saved page): a terms box and a
  // text-message sign-up, to test the "Tick terms and consent boxes" switch.
  if (new URLSearchParams(location.search).get("consent") === "1") {
    const box = (id, text) => el("div", { "data-automation-id": "formField-" + id, "data-fkit-id": "madeUp--" + id },
      el("label", { for: "madeUp--" + id }, text),
      el("div", {}, el("input", { type: "checkbox", id: "madeUp--" + id, "aria-checked": "false", value: "on" })));
    page.querySelector('[data-automation-id="pageFooter"]').before(
      box("terms", "I agree to the Terms and Conditions"),
      box("sms", "I agree to receive text messages about my application"));
  }
  // ?uploaded=0 removes the "already uploaded" resume line.
  if (new URLSearchParams(location.search).get("uploaded") === "0") {
    document.querySelectorAll('[data-automation-id="file-upload-item"]').forEach((node) => node.remove());
  }
})();
