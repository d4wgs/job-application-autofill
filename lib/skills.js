// Skills the Review job score knows, with the other ways listings write them.
// Whole words only. To add one, add a line to SKILLS: [name, [other wordings], options].
// Options:
//   tool: true      a program or language, not a subject
//   exact: RegExp   used instead of the name when capitals or nearby words matter
//   covers: [...]   having this skill also counts as having these

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const tool = true;
  const SKILLS = [
    // Programs and languages. "excel in a fast-paced team" is not the program.
    ["Excel", ["microsoft excel", "ms excel"], { tool, exact: /\bExcel\b(?!\s+(in|at|as)\b)|\bEXCEL\b/g }],
    ["Pivot tables", ["pivot table", "pivottables", "pivottable"], { tool, covers: ["Excel"] }],
    ["VLOOKUP", ["vlookups", "v-lookup", "v-lookups", "xlookup", "xlookups"], { tool, covers: ["Excel"] }],
    ["VBA", ["excel macros", "macros", "visual basic"], { tool, covers: ["Excel"] }],
    ["Power Query", [], { tool, covers: ["Excel"] }],
    ["Microsoft Office", ["ms office", "office suite", "microsoft 365", "office 365", "microsoft suite"], { tool }],
    ["PowerPoint", ["power point"], { tool }],
    ["Microsoft Word", ["ms word"], { tool }],
    ["Microsoft Access", ["ms access"], { tool }],
    ["SQL", ["t-sql", "mysql", "postgresql"], { tool }],
    ["Python", ["pandas"], { tool }],
    ["R", [], { tool, exact: /(?<=\b(?:Python|SQL|SAS|Stata|MATLAB|VBA)\b[^.;]{0,20})\bR\b(?!&)|\bR\b(?!&)(?=[^.;]{0,12}\b(?:Python|SQL|SAS|Stata|MATLAB|VBA)\b)|\bR\b(?= (?:programming|language|Studio))/g }],
    ["SAS", [], { tool, exact: /\bSAS\b/g }],
    ["Stata", [], { tool }],
    ["MATLAB", [], { tool }],
    ["Tableau", [], { tool }],
    ["Power BI", ["powerbi"], { tool }],
    ["Alteryx", [], { tool }],
    ["Looker", [], { tool }],
    ["Snowflake", [], { tool }],
    ["Bloomberg", ["bloomberg terminal"], { tool }],
    ["FactSet", [], { tool }],
    ["Capital IQ", ["capiq", "cap iq", "s&p capital iq"], { tool }],
    ["Refinitiv", ["eikon", "lseg workspace"], { tool }],
    ["Morningstar", ["morningstar direct"], { tool }],
    ["SAP", [], { tool, exact: /\bSAP\b/g }],
    ["Oracle", ["oracle financials"], { tool }],
    ["NetSuite", [], { tool }],
    ["Hyperion", ["essbase", "smartview"], { tool }],
    ["Anaplan", [], { tool }],
    ["Adaptive Planning", ["adaptive insights", "workday adaptive"], { tool }],
    ["OneStream", [], { tool }],
    ["Workday Financials", [], { tool }],
    ["QuickBooks", [], { tool }],
    ["Kyriba", [], { tool }],
    ["Salesforce", [], { tool }],
    ["Aladdin", ["blackrock aladdin"], { tool }],
    ["Advent Geneva", [], { tool }],

    // Analysis and planning
    ["Financial modeling", ["financial modelling", "financial models", "financial model"]],
    ["Financial statement analysis", ["analyze financial statements", "analyzing financial statements", "financial statements", "financial statement"], { covers: ["Financial analysis"] }],
    ["Financial analysis", ["analyze financial data", "analyzing financial data"]],
    ["Valuation", ["valuations", "dcf", "discounted cash flow"]],
    ["Forecasting", ["forecast", "forecasts", "financial forecasting"]],
    ["Budgeting", ["budget", "budgets"]],
    ["Variance analysis", ["variance analyses", "variance reporting"]],
    ["FP&A", ["financial planning and analysis", "financial planning & analysis"]],
    ["Corporate finance", []],
    ["Data analysis", ["data analytics", "analyze data", "analyzing data"]],
    ["Data visualization", ["data visualisation", "dashboards"]],
    ["Statistics", ["statistical analysis"]],
    ["Equity research", []],
    ["Mergers and acquisitions", [], { exact: /\bM&A\b|\b[Mm]ergers (?:and|&) [Aa]cquisitions\b/g }],
    ["Due diligence", []],

    // Credit and treasury
    ["Credit analysis", ["credit risk analysis", "analyze credit", "analyzing credit", "credit analyses"], { covers: ["Credit risk"] }],
    ["Credit risk", []],
    ["Underwriting", ["underwrite"]],
    ["Commercial lending", ["commercial loans", "commercial banking"]],
    ["Cash flow forecasting", ["cash forecasting", "cash flow forecast", "cash flow forecasts", "cash forecasts"], { covers: ["Forecasting"] }],
    ["Cash management", []],
    ["Treasury", ["treasury operations", "treasury management"]],
    ["Liquidity", ["liquidity management", "liquidity risk"]],
    ["Foreign exchange", [], { exact: /\bFX\b|\b[Ff]orex\b|\b[Ff]oreign (?:[Ee]xchange|[Cc]urrency)\b/g }],
    ["Hedging", []],
    ["Risk management", []],

    // Investments and operations
    ["Derivatives", []],
    ["Fixed income", []],
    ["Equities", []],
    ["Capital markets", []],
    ["Trade settlement", ["trade settlements", "settlements", "trade support", "trade processing"]],
    ["Reconciliation", ["reconciliations", "reconcile", "reconciling", "account reconciliation", "account reconciliations"]],
    ["Corporate actions", []],
    ["Fund accounting", ["investment accounting"]],
    ["NAV", [], { exact: /\bNAV\b|\b[Nn]et [Aa]sset [Vv]alues?\b/g }],
    ["Portfolio analysis", ["portfolio management"]],
    ["Performance attribution", ["performance measurement"]],

    // Accounting and controls
    ["Accounting", ["accounting principles"]],
    ["GAAP", ["us gaap", "u.s. gaap"]],
    ["IFRS", []],
    ["Financial reporting", []],
    ["Journal entries", ["journal entry"]],
    ["Month-end close", ["month end close", "monthly close"]],
    ["General ledger", []],
    ["Accounts payable", []],
    ["Accounts receivable", []],
    ["Auditing", ["audit", "audits"]],
    ["SOX", ["sarbanes-oxley", "sarbanes oxley"]],
    ["KYC and AML", ["kyc", "aml", "anti-money laundering", "know your customer"]],
    ["Process improvement", ["process improvements"]],
    ["Project management", []],
  ].map(([name, others, options = {}]) => ({ name, words: [name, ...others], tool: false, covers: [], ...options }));

  // "month-end close" also matches "month end close"; never part of a longer word.
  function wholeWords(phrase) {
    const body = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s-]+/g, "[\\s-]+");
    return new RegExp(`(?<![\\p{L}\\d])${body}(?![\\p{L}\\d])`, "giu");
  }

  // Longest wording first, so "cash flow forecasting" is not also counted as "forecasting".
  const PATTERNS = SKILLS
    .flatMap((skill) => (skill.exact ? [...skill.words.slice(1).map((word) => [skill, word]), [skill, skill.name, skill.exact]] : skill.words.map((word) => [skill, word])))
    .sort((a, b) => b[1].length - a[1].length)
    .map(([skill, word, exact]) => ({ skill, pattern: exact || wholeWords(word) }));

  // The skills named in a text. `extra`: your own wording for skills not in the list above.
  function find(text, extra = []) {
    let left = text;
    const found = new Map();
    const take = (name, isTool, pattern) => {
      const next = left.replace(pattern, (hit) => " ".repeat(hit.length));
      if (next !== left) found.set(name, { name, tool: isTool });
      left = next;
    };
    for (const phrase of [...extra].sort((a, b) => b.length - a.length)) take(phrase, false, wholeWords(phrase));
    // R is recognised by its neighbours, so it is looked for before they are taken out.
    const ordered = [...PATTERNS].sort((a, b) => (b.skill.name === "R") - (a.skill.name === "R"));
    for (const { skill, pattern } of ordered) take(skill.name, skill.tool, pattern);
    return [...found.values()];
  }

  // Your skills box -> { known: names from the list, own: your other wording, covered: all you have }.
  function readList(text) {
    const known = new Set();
    const own = new Set();
    for (const part of String(text || "").split(/[\n,;•]+/)) {
      const phrase = part.trim().replace(/^[-*]\s+/, "").replace(/\s+/g, " ").replace(/\.$/, "");
      if (!phrase) continue;
      const same = SKILLS.find((skill) => skill.words.some((word) => word.toLowerCase() === phrase.toLowerCase()));
      // In your own list "excel" is the program, unless it is something you "excel in".
      const inside = same ? [same] : find(phrase.replace(/\bexcel\b(?! (in|at|as)\b)/gi, "Excel"));
      if (inside.length) for (const { name } of inside) known.add(name);
      else if (phrase.length > 1) own.add(phrase);
    }
    const covered = new Set([...known, ...own]);
    for (const skill of SKILLS) if (known.has(skill.name)) for (const name of skill.covers) covered.add(name);
    return { known: [...known], own: [...own], covered };
  }

  JAH.skills = { find, readList, names: SKILLS.map((skill) => skill.name) };
})();
