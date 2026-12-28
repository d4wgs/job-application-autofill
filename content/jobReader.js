// Reads a job listing for the popup's "Review job" tab.
// Read-only: it never clicks, types, scrolls or changes anything on the page. It
// returns the listing's own text as plain data. Working out years, salary and so on
// happens in lib/jobReview.js, inside the popup, so your preferences never come here.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // The page being read. Tests point this at a saved listing instead.
  let page = { document, location };

  const MAX_TEXT = 60000;
  const MIN_DESCRIPTION = 200;
  const SKIP = "script, style, noscript, template, svg, form, button, select, textarea, input, iframe";
  const BLOCK = /^(ADDRESS|ARTICLE|BLOCKQUOTE|DD|DIV|DL|DT|FIGURE|H[1-6]|HR|LI|MAIN|OL|P|PRE|SECTION|TABLE|TBODY|TD|TH|THEAD|TR|UL)$/;

  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const plain = (text) => tidy(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const isShown = (element) => element.checkVisibility({ checkVisibilityCSS: true });

  // ---------- text with its lines kept ----------

  // Collects lines: { text, kind } where kind is "heading", "item" or "text".
  function lineCollector() {
    const lines = [];
    let text = "";
    let bold = 0;
    let size = 0;
    return {
      lines,
      add(piece, isBold) {
        if (size >= MAX_TEXT) return;
        text += piece;
        if (isBold) bold += piece.trim().length;
      },
      end(kind) {
        const line = tidy(text).slice(0, MAX_TEXT - size);
        if (line) {
          // A short line that is all bold is used as a heading on most job sites.
          const looksHeading = line.length <= 90 && bold >= line.replace(/[\s:]/g, "").length;
          const bullet = /^[•·▪◦●*–-]\s+/.test(line);
          const type = kind || (bullet ? "item" : looksHeading ? "heading" : "text");
          lines.push({ text: line.replace(/^[•·▪◦●*–-]\s+/, ""), kind: type });
          size += line.length;
        }
        text = "";
        bold = 0;
      },
    };
  }

  // The lines of an element, or of a parsed description. `skip` is what to leave out.
  function linesOf(root, { skip = SKIP, live = true } = {}) {
    const out = lineCollector();
    const visit = (node, kind, isBold) => {
      if (node.nodeType === Node.TEXT_NODE) return out.add(node.nodeValue, isBold);
      if (node.nodeType !== Node.ELEMENT_NODE) return undefined;
      const tag = node.tagName;
      if (tag === "BR") return out.end(kind);
      if (node.matches(skip) || (live && !isShown(node))) return undefined;
      const block = BLOCK.test(tag);
      const mine = /^H[1-6]$/.test(tag) ? "heading" : tag === "LI" ? "item" : kind;
      if (block) out.end(kind);
      const thick = isBold || /^(B|STRONG)$/.test(tag);
      for (const child of (node.shadowRoot || node).childNodes) visit(child, mine, thick);
      if (block) out.end(mine);
      return undefined;
    };
    visit(root, "", false);
    out.end("");
    return out.lines;
  }

  // A description from the page's data block is HTML in a string. DOMParser makes a
  // separate, inert document: nothing in it runs, loads or reaches the page.
  function linesOfHtml(html) {
    let source = String(html || "").slice(0, MAX_TEXT * 4);
    if (!source.trim()) return [];
    try {
      const parse = (text) => new DOMParser().parseFromString(text, "text/html").body;
      let body = parse(source);
      // Some sites escape the HTML twice, so the tags show up as text.
      if (!body.children.length && /<(p|div|ul|li|br)\b/i.test(body.textContent)) body = parse(body.textContent);
      return linesOf(body, { live: false });
    } catch {
      return [{ text: tidy(source.replace(/<[^>]*>/g, " ")).slice(0, MAX_TEXT), kind: "text" }];
    }
  }

  const sizeOf = (lines) => lines.reduce((sum, line) => sum + line.text.length, 0);

  // ---------- where each platform keeps the facts ----------

  const texts = (root, selector) =>
    [...new Set([...root.querySelectorAll(selector)].filter(isShown).map((node) => tidy(node.textContent)).filter(Boolean))];

  const id = (name) => `[data-automation-id="${name}"]`;

  // Workday's address holds the employer's short name, and often the site name spelled
  // out ("Capital_One"). The spelled-out one is used only when it is the same name.
  function workdayCompany() {
    const tenant = page.location.hostname.split(".")[0];
    const spelled = page.location.pathname.split("/").find((part) => /[_-]/.test(part) && part.replace(/[_-]/g, "").toLowerCase() === tenant);
    return spelled ? spelled.replace(/[_-]+/g, " ") : "";
  }

  // Last resort when the page names no employer: the short name in the address.
  function workdayShortName() {
    const tenant = page.location.hostname.split(".")[0];
    const written = page.location.pathname.split("/").find((part) => part.toLowerCase() === tenant);
    return written || (/^[a-z]+$/.test(tenant) ? tenant[0].toUpperCase() + tenant.slice(1) : "");
  }

  const PLATFORMS = [
    {
      name: "Workday",
      matches: () => /\.(myworkdayjobs|myworkdaysite)\.com$/.test(page.location.hostname) || Boolean(page.document.querySelector(id("jobPostingDescription"))),
      // The open job only. Similar jobs and search results sit outside these boxes.
      read() {
        const description = page.document.querySelector(id("jobPostingDescription"));
        const details = page.document.querySelector(id("job-posting-details")) || description?.parentElement;
        return {
          title: texts(page.document, id("jobPostingHeader"))[0] || "",
          company: workdayCompany(),
          locations: details ? texts(details, `${id("locations")} dd`) : [],
          arrangement: details ? texts(details, `${id("remoteType")} dd`)[0] || "" : "",
          lines: description ? linesOf(description) : [],
          isList: !description && page.document.querySelectorAll(id("jobTitle")).length > 1,
        };
      },
      // Workday marks office and hybrid jobs TELECOMMUTE too, so that flag means nothing here.
      trustRemoteFlag: false,
    },
    {
      name: "Greenhouse",
      matches: () => /(^|\.)greenhouse\.io$/.test(page.location.hostname) || Boolean(page.document.querySelector(".job-post-container .job__description")),
      read() {
        const post = page.document.querySelector(".job-post-container, #content");
        const named = /^Job Application for .+ at (.+)$/.exec(tidy(page.document.title));
        return {
          title: texts(page.document, ".job__title h1, h1.app-title")[0] || "",
          company: named ? named[1] : tidy(page.document.querySelector(".image-container img[alt]")?.alt.replace(/\blogo\b/i, "")),
          locations: texts(page.document, ".job__location, #header .location"),
          arrangement: "",
          lines: post ? linesOf(post, { skip: `${SKIP}, .job__header, .job-alert, .image-container, a.link, #application` }) : [],
          isList: !post && page.document.querySelectorAll('.job-post a[href*="/jobs/"], .job a[href*="/jobs/"]').length > 1,
        };
      },
      trustRemoteFlag: true,
    },
  ];

  // ---------- any other site: the main part of the page ----------

  const AROUND = 'nav, footer, aside, header, [role="navigation"], [role="contentinfo"], [role="complementary"], [aria-hidden="true"]';
  const JOB_WORDS = [/qualifications|requirements/i, /responsibilit|what you.{0,6} do|in this role|the role/i, /\bexperience\b/i, /\bapply\b/i];

  function readAnyPage() {
    const mains = [...page.document.querySelectorAll('main, [role="main"]')].filter(isShown);
    const root = mains.length === 1 ? mains[0] : page.document.body;
    if (!root) return { lines: [], isList: false };
    const lines = linesOf(root, { skip: `${SKIP}, ${AROUND}` });
    const text = lines.map((line) => line.text).join("\n");
    const links = new Set([...root.querySelectorAll("a[href]")]
      .map((link) => link.href.split(/[?#]/)[0])
      .filter((href) => /\/(jobs?|careers?|positions?|openings?|requisitions?)\/[^/]+/i.test(href) && href !== page.location.href.split(/[?#]/)[0]));
    return {
      lines: JOB_WORDS.filter((word) => word.test(text)).length >= 3 ? lines : [],
      isList: links.size >= 8,
    };
  }

  // ---------- the page's JobPosting block ----------

  const words = (value) => (typeof value === "string" || typeof value === "number" ? tidy(value) : "");
  const list = (value) => (value == null ? [] : [].concat(value));

  function placeOf(place) {
    if (typeof place === "string") return tidy(place);
    const address = place?.address;
    if (typeof address === "string") return tidy(address);
    const country = words(address?.addressCountry) || words(address?.addressCountry?.name);
    const parts = [words(address?.addressLocality), words(address?.addressRegion)].filter(Boolean);
    return (parts.length ? parts.join(", ") : country) || words(place?.name);
  }

  // "$65,000.00" -> 65000. Anything else that is not one number -> 0.
  const money = (value) => Number(String(value).replace(/[$,\s]/g, "")) || 0;

  // Plain, limited copies of the few facts we use.
  function factsOf(posting) {
    const employer = posting.hiringOrganization;
    const pay = posting.baseSalary;
    const amount = pay && typeof pay === "object" ? pay.value : null;
    const experience = posting.experienceRequirements;
    return {
      title: JAH.dom.plainText(words(posting.title), 300),
      // Workday puts a company number first: "001 The Northern Trust Company".
      company: JAH.dom.plainText(words(typeof employer === "string" ? employer : employer?.name), 300).replace(/^\d{2,}\s+(?=\p{L})/u, ""),
      locations: [...new Set(list(posting.jobLocation).map(placeOf).filter(Boolean))].slice(0, 30),
      remoteFlag: list(posting.jobLocationType).some((type) => /telecommute/i.test(String(type))),
      salary: amount == null ? null : {
        currency: words(pay.currency) || words(amount.currency),
        min: money(amount.minValue ?? amount.value ?? (typeof amount === "object" ? "" : amount)),
        max: money(amount.maxValue ?? amount.value ?? (typeof amount === "object" ? "" : amount)),
        unit: words(amount.unitText) || words(pay.unitText),
      },
      experience: words(experience) || words(experience?.description),
      experienceMonths: Number(experience?.monthsOfExperience) || 0,
      validThrough: words(posting.validThrough),
      lines: linesOfHtml(posting.description),
    };
  }

  // ---------- put together ----------

  const platformOf = () => PLATFORMS.find((platform) => platform.matches());

  // The headings you can see, biggest first: used to tell whether a data block is
  // about the job on screen, and whether a saved review still is.
  function headings() {
    for (const selector of ["h1", "h2", "h3"]) {
      const found = texts(page.document, selector).slice(0, 40);
      if (found.length) return found;
    }
    return [];
  }

  const sameTitle = (a, b) => {
    const [one, two] = [plain(a), plain(b)];
    return Boolean(one) && Boolean(two) && (one === two || ` ${one} `.includes(` ${two} `) || ` ${two} `.includes(` ${one} `));
  };

  function pageTitle() {
    return platformOf()?.read().title || headings()[0] || tidy(page.document.title);
  }

  function read(from) {
    if (from) page = from;
    const platform = platformOf();
    const found = platform ? platform.read() : { title: "", company: "", locations: [], arrangement: "", lines: [], isList: false };
    const all = JAH.dom.jobPostings(page.document);
    const shown = found.title ? [found.title] : headings().concat(tidy(page.document.title));

    // A block about another job is ignored: single-page sites leave old ones behind,
    // and a list of jobs can hold many.
    const matching = all.filter((item) => shown.some((title) => sameTitle(title, words(item.title))));
    const posting = matching.length === 1 ? factsOf(matching[0]) : null;

    let lines = found.lines;
    let textFrom = platform ? `${platform.name} page` : "";
    if (sizeOf(lines) < MIN_DESCRIPTION && posting && sizeOf(posting.lines) >= MIN_DESCRIPTION) {
      lines = posting.lines;
      textFrom = "job data in the page";
    }
    let isList = found.isList || (all.length > 1 && matching.length !== 1);
    if (!platform && sizeOf(lines) < MIN_DESCRIPTION) {
      const any = readAnyPage();
      isList = isList || any.isList;
      if (!isList) {
        lines = any.lines;
        textFrom = "page text";
      }
    }

    const hasJob = sizeOf(lines) >= MIN_DESCRIPTION;
    const hasForm = [...page.document.querySelectorAll("input, textarea, select")].filter((el) => el.type !== "hidden" && isShown(el)).length > 2;
    if (posting) delete posting.lines;
    return {
      status: hasJob ? "job" : isList ? "list" : hasForm ? "form" : "none",
      url: page.location.href,
      pageTitle: pageTitle(),
      platform: platform?.name || "",
      title: found.title || posting?.title || (hasJob ? headings()[0] || "" : ""),
      company: found.company,
      locations: found.locations.slice(0, 30),
      arrangement: found.arrangement,
      trustRemoteFlag: platform ? platform.trustRemoteFlag : true,
      posting,
      staleBlock: all.length > 0 && !matching.length,
      textFrom,
      lines: hasJob ? lines : [],
      fallbackCompany: platform?.name === "Workday" && /\.(myworkdayjobs|myworkdaysite)\.com$/.test(page.location.hostname) ? workdayShortName() : "",
      blockedFrames: JAH.dom.crossOriginFrames(page.document),
    };
  }

  JAH.jobReader = { read, pageTitle, linesOfHtml };
})();
