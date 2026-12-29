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

  // Some older sites wrap the whole page, listing included, in one <form>.
  const holdsPage = (node) => node.tagName === "FORM" && Boolean(node.querySelector('h1, main, [role="main"]')) &&
    JOB_WORDS.filter((word) => word.test(node.textContent)).length >= 3;

  // The lines of an element, or of a parsed description. `skip` is what to leave out.
  function linesOf(root, { skip = SKIP, live = true } = {}) {
    const out = lineCollector();
    const visit = (node, kind, isBold) => {
      if (node.nodeType === Node.TEXT_NODE) return out.add(node.nodeValue, isBold);
      if (node.nodeType !== Node.ELEMENT_NODE) return undefined;
      const tag = node.tagName;
      if (tag === "BR") return out.end(kind);
      if ((node.matches(skip) && !holdsPage(node)) || (live && !isShown(node))) return undefined;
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
      // Some sites escape the HTML two or three times, so the tags show up as text.
      for (let i = 0; i < 3 && !body.children.length && /(<|&lt;)\/?(p|div|ul|li|br|h\d|strong)\b/i.test(body.textContent); i += 1) body = parse(body.textContent);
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
      matches: () => /(^|\.)greenhouse\.io$/.test(page.location.hostname) || Boolean(page.document.querySelector(".job-post-container .job__description, .job-post .job__description")),
      read() {
        const post = page.document.querySelector(".job-post-container, main.job-post, #content");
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
  const JOB_WORDS = [/qualifications|requirements|what (you.{0,4}ll need|we.{0,6}look)|who you are|about you\b/i, /responsibilit|what you.{0,6} do|in this role|the role|duties|the job\b/i, /\bexperience\b/i, /\bapply\b/i];
  // Headings a single listing has, by kind.
  const PARTS = [
    /^(key |main |your |primary |job )*(responsibilit|duties)|^what you.{0,6} (do|own|be doing)|^(about |in )?(the|this) (role|job|position|opportunity)|^job (description|summary)|^(role|position) (overview|summary)|^how you.{0,6} (make|contribute)|^the opportunity/i,
    /^(\w+ ){0,2}(qualifications?|requirements?)|^what (you.{0,6}(need|bring|have)|we.{0,6}look)|^who you are|^about you\b|^what.{0,3}s required|^the candidate\b|^your (expertise|background|profile)|^(required|preferred|minimum|must)\b|^you (have|are|bring)\b|^skills\b|^(your )?experience\b/i,
    /^(our |the |what we |perks|compensation)?\W{0,3}(benefits|offer|perks)|^compensation|^salary|^pay (range|transparency)|^about (us|the company)/i,
  ];

  const address = (href) => String(href).split(/[?#]/)[0];
  const jobLinks = (root) => new Set([...root.querySelectorAll("a[href]")]
    .map((link) => address(link.href))
    .filter((href) => /\/(jobs?|careers?|positions?|openings?|requisitions?|vacanc(y|ies)|job-detail)\/[^/]+/i.test(href) && href !== address(page.location.href)));
  const MANY = 8;

  // Short visible texts that head a part of a listing: [{ node, kind, text }].
  function partHeadings(root) {
    const found = [];
    for (const node of root.querySelectorAll("h1, h2, h3, h4, h5, h6, strong, b, dt, p, div, span")) {
      const text = node.childElementCount > 2 ? "" : tidy(node.textContent);
      if (!text || text.length > 70 || found.some((item) => item.node.contains(node))) continue;
      const kind = PARTS.findIndex((pattern) => pattern.test(text));
      if (kind >= 0 && !node.closest(AROUND) && isShown(node)) found.push({ node, kind, text: plain(text) });
    }
    return found;
  }

  // One listing beside links to others (a results list, "similar jobs"): the box that holds
  // the listing and not the links. Null when no single listing can be told apart.
  function oneListing(root) {
    const heads = partHeadings(root);
    if (new Set(heads.map((item) => item.kind)).size < 2) return null;
    // "Requirements" twice means two jobs written out on one page.
    const asked = heads.filter((item) => item.kind === 1).map((item) => item.text);
    if (new Set(asked).size !== asked.length) return null;
    let box = heads[0].node;
    while (box && !heads.every((item) => box.contains(item.node))) box = box.parentElement;
    if (!box || jobLinks(box).size >= MANY) return null;
    while (box !== root && box.parentElement && root.contains(box.parentElement) && jobLinks(box.parentElement).size < MANY) box = box.parentElement;
    return box;
  }

  function readAnyPage() {
    const mains = [...page.document.querySelectorAll('main, [role="main"]')].filter(isShown);
    const { body } = page.document;
    if (!body) return { lines: [], isList: false };
    const readIn = (root) => {
      const isMany = jobLinks(root).size >= MANY;
      const box = isMany ? oneListing(root) : root;
      const lines = box ? linesOf(box, { skip: `${SKIP}, ${AROUND}` }) : [];
      // The Apply button itself is not among the lines.
      const text = `${lines.map((line) => line.text).join("\n")}\n${/\bapply\b/i.test(root.textContent) ? "apply" : ""}`;
      return { lines: JOB_WORDS.filter((word) => word.test(text)).length >= 3 ? lines : [], isList: isMany && !box };
    };
    const first = readIn(mains.length === 1 ? mains[0] : body);
    if (mains.length !== 1 || first.isList || sizeOf(first.lines) >= MIN_DESCRIPTION) return first;
    // A main part that holds nothing: the listing is beside it.
    return readIn(body);
  }

  // The place written near the job title, for pages without a data block.
  const STATE = "A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]";
  const PLACE = new RegExp(`^[\\p{Lu}][\\p{L}. '-]{1,40}, ?((${STATE})\\b|[\\p{Lu}][\\p{L} ]{3,30}(,|$))`, "u");
  function placesNear(lines) {
    const clean = (text) => tidy(text).replace(/^(job |primary |work |office )?locations?\s*:?\s*/i, "");
    const usable = (text, max = 120) => text.length > 2 && text.length <= max && /\p{Lu}/u.test(text) && !/[?!]|\b(search|all|filter|select|enter|near|view|any|show|your|our)\b/i.test(text);
    const root = page.document.querySelector('main, [role="main"]') || page.document.body;
    const labelled = [...root.querySelectorAll('[class*="location" i], [id*="location" i], [data-testid*="location" i], [data-field*="location" i]')]
      .filter((node) => !node.closest(`${AROUND.replace("header, ", "")}, form, a[href*="/job"], [class*="similar" i], [class*="related" i], [class*="icon" i]`) && !node.querySelector("input, select, h1, h2") && isShown(node))
      .map((node) => clean(node.textContent)).filter(usable);
    if (labelled.length) return [labelled[0]];
    const said = lines.slice(0, 40).map((line) => /^(?:job |primary |work |office )?locations?\s*:\s*(.{3,120})$/i.exec(line.text)?.[1]).find((text) => text && usable(text));
    if (said) return [tidy(said)];
    const line = lines.slice(0, 8).find(({ text }) => PLACE.test(text) && !/\.\s/.test(text) && usable(text, 300));
    return line ? [line.text] : [];
  }

  // ---------- who the employer is, when the page has no data block ----------

  const BOARDS = /(^|\.)(icims|applytojob|bamboohr|breezy|recruitee|teamtailor|pinpointhq|jobvite|workable|lever|ashbyhq|smartrecruiters|greenhouse|paylocity|paycomonline|ultipro|ukg|adp|oraclecloud|taleo|successfactors|eightfold|phenompeople|rippling|dayforcehcm|jobs2web|csod|avature|freshteam|zohorecruit|personio|jazzhr|recruiting|linkedin|indeed|glassdoor|ziprecruiter|joinhandshake|joinrunway|wellfound|builtin|dice|monster|simplyhired)\./i;
  const SITE_WORDS = /\b(careers?|jobs?|job board|openings|hiring|recruiting|official site|home|application)\b/gi;
  const named = (text) => tidy(tidy(text).replace(SITE_WORDS, " ").replace(/^[\s|·:–—-]+|[\s|·:–—-]+$/g, "")).slice(0, 80);

  function employer(title) {
    const { hostname, pathname, search } = page.location;
    const spaced = (slug) => tidy(slug.replace(/[-_]+/g, " ")).replace(/(^|\s)\p{Ll}/gu, (letter) => letter.toUpperCase());
    const heading = tidy(page.document.title);
    // "Risk Analyst at Example Co", "Example Co - Risk Analyst".
    const at = /\bat ([\p{Lu}\d][^|–—]{1,60})$/u.exec(heading.split(/\s[|–—]\s/)[0]);
    if (at && !BOARDS.test(`${at[1].toLowerCase()}.`)) return named(at[1]);
    const site = named(page.document.querySelector('meta[property="og:site_name"]')?.content);
    const isBoard = BOARDS.test(hostname);
    if (site && !isBoard) return site;
    if (isBoard) {
      const sub = hostname.split(".")[0].replace(/^(careers?|jobs?|uscareers|external)-/, "");
      const slug = /^(www|jobs?|boards?|job-boards|apply|careers?|recruiting\d*|secure\d*|app|my|workforcenow)$/.test(sub)
        ? new URLSearchParams(search).get("for") || (/(lever|ashbyhq|greenhouse|smartrecruiters|workable|jobvite)\./.test(hostname) ? pathname.split("/").filter((part) => part && !/^(embed|jobs?|careers|en|en-us|j)$/i.test(part))[0] : "")
        : sub;
      return slug && !/^\d+$/.test(slug) && slug !== "job_app" ? named(spaced(decodeURIComponent(slug))) : "";
    }
    // "careers.example.com": the name in the address, when the page's title says it too.
    const own = hostname.replace(/^www\./, "").split(".").slice(-2)[0];
    const part = heading.split(/\s[|–—-]\s/).map(named).find((text) => text && plain(text) !== plain(title) && plain(text).replace(/ /g, "").includes(own.replace(/-/g, "")));
    return part || (/^[a-z][a-z-]{2,}$/.test(own) ? spaced(own) : "");
  }
  // ---------- the page's JobPosting block ----------

  const words = (value) => (typeof value === "string" || typeof value === "number" ? tidy(value) : "");
  const list = (value) => (value == null ? [] : [].concat(value));

  // The same facts written into the page's tags instead (SmartRecruiters, older career sites).
  function taggedPosting() {
    const roots = [...page.document.querySelectorAll('[itemtype*="schema.org/JobPosting" i]')];
    if (roots.length !== 1) return [];
    const get = (root, name) => {
      const node = root?.querySelector(`[itemprop="${name}"]`);
      return node ? tidy(node.getAttribute("content") || node.textContent).slice(0, 300) : "";
    };
    const [root] = roots;
    const places = [...root.querySelectorAll('[itemprop="jobLocation"]')].map((place) => {
      const address = Object.fromEntries(["addressLocality", "addressRegion", "addressCountry"].map((name) => [name, get(place, name)]));
      return Object.values(address).some(Boolean) ? { address } : tidy(place.textContent).slice(0, 120);
    });
    const org = root.querySelector('[itemprop="hiringOrganization"]');
    return [{ title: get(root, "title"), hiringOrganization: { name: get(org, "name") || (org && !org.children.length ? get(root, "hiringOrganization") : "") }, jobLocation: places, validThrough: get(root, "validThrough"), description: "" }];
  }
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

  // Headings that name the site or a part of the page, not the job.
  const NOT_A_TITLE = /^((join|work (with|at)|life at|about) .{0,40}|(our |current |open |all |search |job |available )*(careers?|jobs?|openings?|positions?|opportunities|vacancies|roles?)( (at|with) .{1,40})?|(job|position|role) (details?|description|summary|overview|information)|apply( now| for this job)?|overview|description|home|menu|search( results)?|similar jobs|welcome.{0,40})[:.!]?$/i;

  // The headings you can see, biggest first: used to tell whether a data block is
  // about the job on screen, and whether a saved review still is.
  function headings() {
    for (const selector of ["h1", "h2", "h3, h4"]) {
      const found = texts(page.document, selector).filter((text) => text.length <= 200 && !NOT_A_TITLE.test(text)).slice(0, 40);
      if (found.length) return found;
    }
    return [];
  }

  // The job's name on a page we do not know: the heading the page's own title repeats, else the first.
  function shownTitle() {
    // Two levels down too: some sites head every job with the same line.
    const all = [...new Set([...headings(), ...texts(page.document, "h1, h2, h3").slice(0, 40)])].filter((text) => !NOT_A_TITLE.test(text));
    const names = [tidy(page.document.querySelector('meta[property="og:title"]')?.content), tidy(page.document.title)].filter(Boolean);
    return all.find((text) => names.some((name) => ` ${plain(name)} `.includes(` ${plain(text)} `))) || all[0] || "";
  }
  const sameTitle = (a, b) => {
    const [one, two] = [plain(a), plain(b)];
    return Boolean(one) && Boolean(two) && (one === two || ` ${one} `.includes(` ${two} `) || ` ${two} `.includes(` ${one} `));
  };

  function pageTitle() {
    return platformOf()?.read().title || headings()[0] || tidy(page.document.title);
  }

  // Large frames from another site, in case the listing is inside one: [{ host, url }].
  function otherFrames() {
    const found = [];
    for (const frame of page.document.querySelectorAll("iframe[src]")) {
      const box = frame.getBoundingClientRect();
      if (box.width < 300 || box.height < 300 || frame.contentDocument || !isShown(frame)) continue;
      try {
        const url = new URL(frame.getAttribute("src"), page.location.href);
        if (url.protocol === "https:" && !JAH.fieldMap.ignoredFrameHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) found.push({ host: url.hostname, url: url.href });
      } catch {
        // No usable address.
      }
    }
    return found.slice(0, 5);
  }

  function read(from) {
    if (from) page = from;
    const platform = platformOf();
    const found = platform ? platform.read() : { title: "", company: "", locations: [], arrangement: "", lines: [], isList: false };
    const all = JAH.dom.jobPostings(page.document);
    const titleOf = (item) => JAH.dom.plainText(words(item.title), 300);
    const shown = found.title ? [found.title] : headings().concat(tidy(page.document.title));

    // A block about another job is ignored: single-page sites leave old ones behind,
    // and a list of jobs can hold many.
    let matching = all.filter((item) => shown.some((title) => sameTitle(title, titleOf(item))));
    // The same job written twice is one job.
    if (matching.length > 1 && new Set(matching.map((item) => plain(titleOf(item)) + tidy(item.description).slice(0, 200))).size === 1) matching = matching.slice(0, 1);
    const tagged = platform || all.length ? [] : taggedPosting();
    const posting = matching.length === 1 ? factsOf(matching[0]) : tagged.length ? factsOf(tagged[0]) : null;

    let lines = found.lines;
    let textFrom = platform ? `${platform.name} page` : "";
    let isList = found.isList || (all.length > 1 && matching.length !== 1);
    const block = posting && sizeOf(posting.lines) >= MIN_DESCRIPTION ? posting.lines : [];
    if (sizeOf(lines) < MIN_DESCRIPTION) {
      const any = !platform && sizeOf(block) < 1500 ? readAnyPage() : { lines: [], isList: false };
      // Some sites put only the first lines of the job in the block.
      if (block.length && sizeOf(any.lines) < sizeOf(block) * 2) {
        lines = block;
        textFrom = "job data in the page";
      } else {
        isList = isList || any.isList;
        if (!isList && any.lines.length) {
          lines = any.lines;
          textFrom = "page text";
        }
      }
    }

    const hasJob = sizeOf(lines) >= MIN_DESCRIPTION;
    const hasForm = [...page.document.querySelectorAll("input, textarea, select")].filter((el) => el.type !== "hidden" && isShown(el)).length > 2;
    if (posting) delete posting.lines;
    const title = found.title || posting?.title || (hasJob ? shownTitle() : "");
    const isWorkday = platform?.name === "Workday" && /\.(myworkdayjobs|myworkdaysite)\.com$/.test(page.location.hostname);
    return {
      status: hasJob ? "job" : isList ? "list" : hasForm ? "form" : "none",
      url: page.location.href,
      pageTitle: pageTitle(),
      platform: platform?.name || "",
      title,
      company: found.company,
      locations: (found.locations.length || posting?.locations.length || platform || !hasJob ? found.locations : placesNear(lines)).slice(0, 30),
      arrangement: found.arrangement,
      trustRemoteFlag: platform ? platform.trustRemoteFlag : true,
      posting,
      staleBlock: all.length > 0 && !matching.length,
      textFrom,
      lines: hasJob ? lines : [],
      fallbackCompany: isWorkday ? workdayShortName() : hasJob && platform?.name !== "Workday" ? employer(title) : "",
      blockedFrames: JAH.dom.crossOriginFrames(page.document),
      otherFrames: hasJob ? [] : otherFrames(),
    };
  }
  JAH.jobReader = { read, pageTitle, linesOfHtml };
})();
