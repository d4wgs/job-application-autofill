// "Have I applied for this before?" Compares a job with your Google Sheet, the tracker and the queue.
// find, link and describe are pure. Only used to warn you: it never decides what goes in a form.
// Also holds the jobs sent from the Review tab until the queue page takes them.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // ---------- comparing ----------

  const plain = (text) => String(text || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const SUFFIX = new Set("inc incorporated llc llp lp ltd limited corp corporation co company plc na the and group holdings".split(" "));

  function companyWords(name) {
    const all = plain(name).split(" ").filter(Boolean);
    const main = all.filter((word) => !SUFFIX.has(word));
    return main.length ? main : all;
  }

  // "JP Morgan" = "JPMorgan Chase & Co.", "Acme" = "Acme Corp.": one is the start of the other, in whole words.
  function sameCompany(a, b) {
    const [short, long] = [companyWords(a), companyWords(b)].sort((x, y) => x.join("").length - y.join("").length);
    const start = short.join("");
    if (!start) return false;
    if (start === long.join("")) return true;
    return start.length >= 4 && long.some((word, i) => long.slice(0, i + 1).join("") === start);
  }

  // Without job numbers and what is in brackets.
  const titleWords = (title) => plain(String(title || "").replace(/\([^)]*\)|\[[^\]]*\]/g, " ")).split(" ").filter((word) => word && !/^(r|jr|req)?\d{5,}$/.test(word));

  function compareTitles(a, b) {
    const x = titleWords(a), y = titleWords(b);
    if (!x.length || !y.length) return "";
    if (x.join("") === y.join("")) return "same";
    const [short, long] = [new Set(x), new Set(y)].sort((p, q) => p.size - q.size);
    return short.size >= 2 && [...short].every((word) => long.has(word)) ? "similar" : "";
  }

  // Where a link was found says nothing about the job.
  const TRACKING = /^(utm_.*|gh_src|src|source|ref|referrer|refid|trk.*|tracking.*|lever-.*|fbclid|gclid|jobsource|jobboardsource|iis.*|mode|mobile|width|height|bga|needsredirect|lang|locale)$/i;

  // One job's address in a form that can be compared, or "" when it is not one job's own page.
  function link(address) {
    let url;
    try { url = new URL(address); } catch { return ""; }
    if (!/^https?:$/.test(url.protocol)) return "";
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const greenhouse = url.searchParams.get("gh_jid") || (/(^|\.)greenhouse\.io$/.test(host) && (/\/jobs\/(\d+)/.exec(url.pathname)?.[1] || url.searchParams.get("token")));
    if (greenhouse) return `greenhouse ${greenhouse}`;
    let path = url.pathname.replace(/\/+$/, "");
    if (/\.(myworkdayjobs|myworkdaysite)\.com$/.test(host)) {
      const job = /\/(?:job|details)\/(.+?)(?:\/apply(?:\/.*)?)?$/.exec(path);
      return job ? `${host} ${job[1].split("/").pop().toLowerCase()}` : "";
    }
    path = path.replace(/\/(apply|application)$/i, "");
    const kept = [...url.searchParams].filter(([name]) => !TRACKING.test(name)).map(([name, value]) => `${name.toLowerCase()}=${value}`).sort();
    const hash = /\d/.test(url.hash) ? url.hash.replace(/\/(apply|application)\/?$/i, "") : "";
    return path || kept.length || hash ? `${host}${path.toLowerCase()}?${kept.join("&")}${hash}` : "";
  }

  // A Workday address names the employer in short ("ms", "ntrs"). Close enough for a remark, not to stop you.
  function shortFor(address, company) {
    const short = (/^https:\/\/([\w-]+)\.wd\d+\.myworkdayjobs\.com\//i.exec(address || "") || /\.myworkdaysite\.com\/(?:[a-z]{2}-[a-z]{2}\/)?recruiting\/([\w-]+)\//i.exec(address || ""))?.[1].toLowerCase().replace(/[^a-z0-9]/g, "") || "";
    const name = companyWords(company).join("");
    if (short.length < 2 || short[0] !== name[0]) return false;
    let at = 0;
    for (const letter of name) if (letter === short[at]) at += 1;
    return at === short.length;
  }

  // job: { id, url, title, company }. records: see load(). The closest earlier one, or null:
  // { record, kind: "same" or "similar", other: the link is a different one }
  function find(job, records) {
    const mine = link(job.url);
    let best = null;
    for (const record of records) {
      if (job.id && record.id === job.id) continue;
      const theirs = link(record.link);
      const linked = Boolean(mine) && mine === theirs;
      let titles = "";
      if (!linked && record.company) {
        if (job.company && sameCompany(job.company, record.company)) titles = compareTitles(job.title, record.title);
        else if (shortFor(job.url, record.company) && compareTitles(job.title, record.title) === "same") titles = "similar";
      }
      if (!linked && !titles) continue;
      // Having applied counts most: a saved entry with the same link must not hide it.
      const rank = (record.applied && (linked || titles === "same") ? 16 : 0) + (linked ? 8 : titles === "same" ? 4 : 0) + (record.applied ? 2 : 0) + (record.where === "sheet" ? 1 : 0);
      if (!best || rank > best.rank) best = { rank, record, kind: linked || titles === "same" ? "same" : "similar", other: !linked && Boolean(mine && theirs) };
    }
    if (!best) return null;
    const { record, kind, other } = best;
    return { record, kind, other };
  }

  // Worth stopping for: the same job, and you applied.
  const isRepeat = (hit) => Boolean(hit && hit.kind === "same" && hit.record.applied);

  function describe(hit) {
    if (!hit) return "";
    const { record, kind, other } = hit;
    const where = { sheet: `row ${record.row} of your Google Sheet`, tracker: "your tracker", queue: "the application queue" }[record.where];
    const name = [record.title, record.company].filter(Boolean).join(" at ") || "this job";
    const when = record.date ? ` on ${record.date}` : "";
    const stage = record.stage ? ` Stage: ${record.stage}.` : "";
    if (kind === "similar") return `Similar job: ${record.applied ? `you applied for ${name}${when}` : `${name} is already on your list`} (${where}).${stage}`;
    return (record.applied ? `You already applied for ${name}${when} (${where}).` : `You already started ${name}: it is in ${where}, not marked as applied.`) +
      stage + (other ? " The link is different, so it could be another opening." : "");
  }

  // ---------- what you applied for ----------

  // queue: the queue page's own list, when that page asks. maxAge: how old the sheet's saved copy may be.
  // { records: [{ where, id, title, company, link, applied, date, stage, row }], connected, problem }
  async function load({ queue, maxAge } = {}) {
    const [sheet, data, saved] = await Promise.all([JAH.sheet.rows(maxAge), JAH.storage.getData(), queue ? null : chrome.storage.local.get("queue")]);
    const list = queue || saved.queue || [];
    // A row with a stage but no date was sent too, unless the stage says otherwise.
    const sent = (row) => Boolean(row.date || (row.stage && !/\b(not|to apply|saved?|interested|wish ?list|plan\w*|draft|started|in progress|todo)\b/i.test(row.stage)));
    const day = (time) => { const date = new Date(time); return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(); };
    return {
      connected: sheet.connected,
      problem: sheet.problem,
      records: [
        ...sheet.rows.map((row) => ({ where: "sheet", row: row.row, title: row.role, company: row.company, link: row.link, date: row.date, stage: row.stage, applied: sent(row) })),
        ...data.tracker.map((entry) => ({ where: "tracker", title: entry.jobTitle, company: entry.company, link: entry.url, applied: entry.status !== "Saved", date: "", stage: entry.status === "Saved" ? "" : `${entry.status}, saved ${day(entry.dateSaved)}` })),
        // Not the ones that were never opened. A note on one that is not started says Chrome was closed.
        ...list.filter((item) => !["held", "waiting"].includes(item.state) || item.note)
          .map((item) => ({ where: "queue", id: item.id, title: item.job?.title || "", company: item.listing?.company || item.job?.company || "", link: item.url, applied: Boolean(item.state === "submitted" || item.state === "done" || item.sent || item.wasSent), date: "", stage: "" })),
      ],
    };
  }

  // ---------- from the Review tab to the queue ----------

  const INBOX = "queueInbox";
  const withInbox = (task) => navigator.locks.request("jah-inbox", task);
  const waiting = async () => (await chrome.storage.local.get(INBOX))[INBOX] || [];

  // "added", or "listed" when the queue already has it.
  const send = (job) => withInbox(async () => {
    const list = await waiting();
    const queue = ((await chrome.storage.local.get("queue")).queue || []).filter((item) => item.state !== "closed");
    if ([...list, ...queue].some((other) => other.url === job.url)) return "listed";
    await chrome.storage.local.set({ [INBOX]: [...list, job] });
    return "added";
  });

  // They leave the inbox only after `keep` has saved them.
  const receive = (keep) => withInbox(async () => {
    const list = await waiting();
    if (!list.length) return;
    await keep(list);
    await chrome.storage.local.remove(INBOX);
  });

  JAH.applied = { find, isRepeat, describe, load, link, send, receive };
})();
