// The Excel copy of the tracker: Downloads\Job Applications\job-tracker.xlsx.
//
// Built by hand (no library): an .xlsx file is a zip of a few XML files. Every
// value is written as text, never as a formula, so a page title can't run as one.
// After every tracker change the whole file is written again, replacing the old one.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const FILENAME = "Job Applications/job-tracker.xlsx";
  const STATUS_KEY = "excelStatus"; // { ok, at, error } in chrome.storage.local, not backed up
  const CELL_MAX = 32767; // Excel's limit per cell

  // ---------- zip (stored, no compression) ----------

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zip(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const DOS_DATE = 0x21; // 1980-01-01; the date inside the zip doesn't matter

    for (const [name, text] of files) {
      const nameBytes = encoder.encode(name);
      const data = encoder.encode(text);
      const crc = crc32(data);

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true); // version needed
      local.setUint16(6, 0x0800, true); // names are UTF-8
      local.setUint16(8, 0, true); // stored
      local.setUint16(10, 0, true);
      local.setUint16(12, DOS_DATE, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(10, 0, true);
      entry.setUint16(12, 0, true);
      entry.setUint16(14, DOS_DATE, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, data.length, true);
      entry.setUint32(24, data.length, true);
      entry.setUint16(28, nameBytes.length, true);
      entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), nameBytes);

      offset += 30 + nameBytes.length + data.length;
    }

    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of all) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  // ---------- spreadsheet ----------

  // Text XML can hold: control characters and lone surrogates removed, then escaped.
  function xmlText(value) {
    return String(value ?? "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
      .slice(0, CELL_MAX)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // The day on your own clock: a job saved in the evening is not dated tomorrow.
  function day(iso) {
    const at = new Date(iso || NaN);
    if (Number.isNaN(at.getTime())) return String(iso || "").slice(0, 10);
    const two = (number) => String(number).padStart(2, "0");
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  }
  const isWebAddress = (url) => /^https?:\/\/[^\s]+$/i.test(url || "");

  // [header, width, read(entry)]
  const COLUMNS = [
    ["Date saved", 12, (entry) => day(entry.dateSaved)],
    ["Company", 24, (entry) => entry.company],
    ["Job title", 34, (entry) => entry.jobTitle],
    ["Status", 13, (entry) => entry.status],
    ["Job URL", 40, (entry) => entry.url],
    ["Role profile", 20, (entry) => entry.roleProfileName],
    ["Resume", 24, (entry) => entry.resumeFilename],
    ["Notes", 40, (entry) => entry.notes],
    ["Answers used (filled by the extension)", 60,
      (entry) => (entry.answersUsed || []).map((item) => `${item.label}: ${item.value}`).join("\n")],
    ["Status history", 30, (entry) => (entry.history || []).map((step) => `${day(step.at)} ${step.status}`).join("\n")],
    ["Last updated", 12, (entry) => day(entry.updatedAt || entry.dateSaved)],
  ];
  const URL_COLUMN = COLUMNS.findIndex(([name]) => name === "Job URL");

  function columnName(index) {
    let name = "";
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
  }

  // Newest first, like the settings page.
  function sheetXml(entries) {
    const lastColumn = columnName(COLUMNS.length - 1);
    const cell = (ref, text, style) =>
      `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`;

    const rows = [
      `<row r="1">${COLUMNS.map(([name], i) => cell(`${columnName(i)}1`, name, 1)).join("")}</row>`,
    ];
    const links = [];
    entries.forEach((entry, index) => {
      const r = index + 2;
      rows.push(`<row r="${r}">${COLUMNS.map(([, , read], i) => cell(`${columnName(i)}${r}`, read(entry), 2)).join("")}</row>`);
      if (isWebAddress(entry.url)) links.push({ ref: `${columnName(URL_COLUMN)}${r}`, url: entry.url });
    });

    const last = entries.length + 1;
    const xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<dimension ref="A1:${lastColumn}${last}"/>` +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      `<cols>${COLUMNS.map(([, width], i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>` +
      `<sheetData>${rows.join("")}</sheetData>` +
      `<autoFilter ref="A1:${lastColumn}${last}"/>` +
      (links.length ? `<hyperlinks>${links.map((link, i) => `<hyperlink ref="${link.ref}" r:id="rIdLink${i + 1}"/>`).join("")}</hyperlinks>` : "") +
      "</worksheet>";

    const rels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      links
        .map((link, i) =>
          `<Relationship Id="rIdLink${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" ` +
          `Target="${xmlText(link.url)}" TargetMode="External"/>`)
        .join("") +
      "</Relationships>";
    return { xml, rels };
  }

  const STYLES =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1" applyNumberFormat="1">' +
    '<alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>";

  function buildXlsx(tracker) {
    const entries = [...tracker].sort((a, b) => String(b.dateSaved).localeCompare(String(a.dateSaved)));
    const sheet = sheetXml(entries);
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    return zip([
      ["[Content_Types].xml",
        head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        "</Types>"],
      ["_rels/.rels",
        head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml",
        head + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">` +
        '<sheets><sheet name="Applications" sheetId="1" r:id="rId1"/></sheets>' +
        '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">' +
        `Applications!$A$1:$${columnName(COLUMNS.length - 1)}$${entries.length + 1}</definedName></definedNames></workbook>`],
      ["xl/_rels/workbook.xml.rels",
        head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", STYLES],
      ["xl/worksheets/sheet1.xml", sheet.xml],
      ["xl/worksheets/_rels/sheet1.xml.rels", sheet.rels],
    ]);
  }

  // ---------- writing the file ----------

  function base64(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Waits for Chrome to finish writing. Excel locks a file it has open, so the
  // write fails until you close it.
  async function waitForDownload(id) {
    for (let waited = 0; waited < 15000; waited += 200) {
      const [item] = await chrome.downloads.search({ id });
      if (item?.state === "complete") return { ok: true };
      if (item?.state === "interrupted") return { ok: false, reason: item.error || "interrupted" };
      await sleep(200);
    }
    return { ok: false, reason: "timed out" };
  }

  function explain(reason) {
    if (/ACCESS_DENIED|FILE_FAILED|TRANSIENT|BLOCKED|IN_USE/i.test(reason)) {
      return "Could not update the Excel file. If it is open in Excel, close it; it updates on your next save, or click Update Excel file now in settings.";
    }
    return `Could not update the Excel file (${reason}).`;
  }

  // Writes the tracker to Downloads\Job Applications\job-tracker.xlsx.
  // Returns { ok, skipped?, error? } and never throws: the tracker itself is already saved.
  async function sync({ force = false } = {}) {
    try {
      const data = await JAH.storage.getData();
      if (!force && data.preferences.excelFile === false) return { ok: true, skipped: true };
      if (!chrome.downloads) throw new Error("The downloads permission is missing. Reload the extension.");
      const url = "data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64," + base64(buildXlsx(data.tracker));
      const id = await chrome.downloads.download({ url, filename: FILENAME, conflictAction: "overwrite", saveAs: false });
      const done = await waitForDownload(id);
      // The file stays; this only keeps Chrome's download list tidy.
      // Awaited: the popup may close straight after, which would drop the call.
      if (done.ok) await chrome.downloads.erase({ id }).catch(() => {});
      const status = done.ok
        ? { ok: true, at: new Date().toISOString(), error: "" }
        : { ok: false, at: new Date().toISOString(), error: explain(done.reason) };
      await chrome.storage.local.set({ [STATUS_KEY]: status });
      return status;
    } catch (error) {
      const status = { ok: false, at: new Date().toISOString(), error: error.message || String(error) };
      await chrome.storage.local.set({ [STATUS_KEY]: status }).catch(() => {});
      return status;
    }
  }

  async function lastStatus() {
    return (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY] || null;
  }

  JAH.excel = { FILENAME, STATUS_KEY, buildXlsx, sync, lastStatus, xmlText, crc32 };
})();
