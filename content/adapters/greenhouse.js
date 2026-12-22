// Greenhouse application forms, on job-boards.greenhouse.io (or boards.greenhouse.io),
// including forms embedded in an employer's own site as a frame.
//
// Built from real forms saved in test/fixtures/greenhouse/. It stays thin: field
// reading, matching and filling are shared. This file only knows how to recognise
// a Greenhouse application and where its job details are.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  JAH.adapters = JAH.adapters || {};

  const NAME_FIELD = 'input[id*="first_name"], input[name*="first_name"]';

  // The application form is the one that holds the first-name box.
  const applicationForm = (document) => document.querySelector(`form:has(${NAME_FIELD})`);

  const onGreenhouse = (location) =>
    location.hostname === "greenhouse.io" || location.hostname.endsWith(".greenhouse.io");

  JAH.adapters.greenhouse = {
    id: "greenhouse",
    name: "Greenhouse",

    matches(document, location) {
      return onGreenhouse(location) && Boolean(applicationForm(document));
    },

    // Only fields inside the application form: nothing from the job board around it.
    findFields(document) {
      const form = applicationForm(document);
      return JAH.dom.findFields(document).filter((field) => form.contains(field.element));
    },

    fill(field, value) {
      return JAH.dom.fillField(field, value);
    },
    verify(field, value) {
      return JAH.dom.verifyField(field, value);
    },

    // Page titles look like "Job Application for Finance Analyst at Sparkfund".
    getJobInfo(document) {
      const match = /^Job Application for (.+) at (.+)$/.exec(document.title.trim());
      if (match) return { title: match[1].trim(), company: match[2].trim() };
      return { title: document.querySelector("h1")?.textContent.trim() || "", company: "" };
    },
  };
})();
