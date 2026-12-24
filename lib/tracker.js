// Turning tracker entries into a CSV file for Excel, Google Sheets or Numbers.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // A spreadsheet treats a cell starting with = + - @ (or a tab or line break)
  // as a formula, which a malicious page title could abuse. Such cells get a
  // leading apostrophe so they are always shown as plain text.
  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  // The day on your own clock: a job saved in the evening is not dated tomorrow.
  function day(iso) {
    const at = new Date(iso || NaN);
    if (Number.isNaN(at.getTime())) return String(iso || "").slice(0, 10);
    const two = (number) => String(number).padStart(2, "0");
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  }

  const COLUMNS = [
    ["Date saved", (entry) => day(entry.dateSaved)],
    ["Company", (entry) => entry.company],
    ["Job title", (entry) => entry.jobTitle],
    ["URL", (entry) => entry.url],
    ["Status", (entry) => entry.status],
    ["Role profile", (entry) => entry.roleProfileName],
    ["Resume", (entry) => entry.resumeFilename],
    [
      "Answers used (filled by the extension)",
      (entry) => entry.answersUsed.map((item) => `${item.label}: ${item.value}`).join("\n"),
    ],
    ["Notes", (entry) => entry.notes],
    ["Status history", (entry) => (entry.history || []).map((step) => `${day(step.at)} ${step.status}`).join("; ")],
  ];

  function toCsv(entries) {
    const rows = [COLUMNS.map(([name]) => csvCell(name)).join(",")];
    for (const entry of entries) rows.push(COLUMNS.map(([, read]) => csvCell(read(entry))).join(","));
    // The invisible first character tells Excel the file is UTF-8.
    return "﻿" + rows.join("\r\n") + "\r\n";
  }

  JAH.tracker = { csvCell, toCsv };
})();
