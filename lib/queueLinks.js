// Turns pasted text into the application links the queue can open. Pure: no page, no Chrome.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  const MAX_LINKS = 20;

  const trim = (path) => path.replace(/\/+$/, "");

  // `access` must be listed in manifest.json (host_permissions or optional_host_permissions).
  const SITES = [
    {
      name: "Workday",
      host: /\.(myworkdayjobs|myworkdaysite)\.com$/,
      access: (host) => (/myworkdaysite/.test(host) ? "https://*.myworkdaysite.com/*" : "https://*.myworkdayjobs.com/*"),
      // The job page and any "apply" step of it -> straight to "Apply Manually".
      path: (path) => {
        const job = /^(.*\/(?:job|details)\/.+?)(?:\/apply(?:\/.*)?)?$/.exec(trim(path));
        return job ? `${job[1]}/apply/applyManually` : null;
      },
    },
    {
      name: "Greenhouse", host: /(^|\.)greenhouse\.io$/, access: () => "https://*.greenhouse.io/*", keepQuery: true,
      path: (path) => (/\/jobs\/\d+|\/embed\/job_app/.test(path) ? path : null),
    },
    {
      name: "Lever", host: /^jobs(\.eu)?\.lever\.co$/, access: (host) => `https://${host}/*`,
      path: (path) => { const job = /^(\/[^/]+\/[0-9a-f-]{36})(\/apply)?$/i.exec(trim(path)); return job ? `${job[1]}/apply` : null; },
    },
    {
      name: "Ashby", host: /^jobs\.ashbyhq\.com$/, access: () => "https://jobs.ashbyhq.com/*",
      path: (path) => { const job = /^(\/[^/]+\/[0-9a-f-]{36})(\/application)?$/i.exec(trim(path)); return job ? `${job[1]}/application` : null; },
    },
  ];

  // Other hiring platforms: [name, domain]. Employers get their own part of these domains.
  const PLATFORMS = [
    ["ADP", "adp.com"], ["iCIMS", "icims.com"], ["Oracle", "oraclecloud.com"], ["Taleo", "taleo.net"],
    ["SuccessFactors", "successfactors.com"], ["SuccessFactors", "successfactors.eu"], ["UKG", "ultipro.com"], ["UKG", "ukg.net"],
    ["SmartRecruiters", "smartrecruiters.com"], ["Workable", "workable.com"], ["BambooHR", "bamboohr.com"], ["Jobvite", "jobvite.com"],
    ["Paylocity", "paylocity.com"], ["Dayforce", "dayforcehcm.com"], ["Paycom", "paycomonline.net"], ["BrassRing", "brassring.com"],
    ["Avature", "avature.net"], ["Eightfold", "eightfold.ai"], ["Rippling", "rippling.com"], ["JazzHR", "applytojob.com"],
    ["Breezy", "breezy.hr"], ["Recruitee", "recruitee.com"], ["Teamtailor", "teamtailor.com"], ["Pinpoint", "pinpointhq.com"],
  ];
  // Job boards, not applications: the queue needs the employer's own link.
  const BOARDS = ["linkedin.com", "lnkd.in", "joinhandshake.com", "joinrunway.io", "indeed.com", "glassdoor.com", "ziprecruiter.com", "monster.com", "google.com"];

  const within = (host, domain) => host === domain || host.endsWith("." + domain);

  // A hiring platform this extension knows by name. Your login may be filled there without asking.
  const known = (host) => SITES.some((site) => site.host.test(host)) || PLATFORMS.some(([, domain]) => within(host, domain));

  function readOther(url) {
    const host = url.hostname;
    if (BOARDS.some((domain) => within(host, domain))) return { problem: "a job board. Open it, then copy the employer's own application link" };
    if (!/\.[a-z][a-z0-9-]+$/.test(host)) return { problem: "not a public website" };
    const platform = PLATFORMS.find(([, domain]) => within(host, domain));
    return {
      url: url.href, // some sites keep the job number after "#"
      site: platform ? platform[0] : host.replace(/^www\./, ""),
      access: platform ? `https://*.${platform[1]}/*` : `https://${host}/*`,
    };
  }

  function readLink(text) {
    let url;
    try { url = new URL(text); } catch { return { problem: "not a web address" }; }
    if (url.protocol !== "https:" || url.username || url.password) return { problem: "must start with https://" };
    const site = SITES.find((item) => item.host.test(url.hostname));
    if (!site) return readOther(url);
    const path = site.path(url.pathname);
    if (!path) return { problem: `a ${site.name} page, but not one job's own page` };
    return { url: url.origin + path + (site.keepQuery ? url.search : ""), site: site.name, access: site.access(url.hostname) };
  }

  // { links: [{ url, site, access }], skipped: [{ text, problem }] }
  function read(text) {
    const links = [];
    const skipped = [];
    for (const word of String(text || "").split(/[\s,<>"]+/).filter(Boolean)) {
      const link = readLink(word);
      const problem = link.problem ||
        (links.some((item) => item.url === link.url) ? "listed twice" : links.length >= MAX_LINKS ? `over the limit of ${MAX_LINKS}` : "");
      if (problem) skipped.push({ text: word.slice(0, 200), problem });
      else links.push(link);
    }
    return { links, skipped };
  }

  JAH.queueLinks = { MAX_LINKS, read, known };
})();
