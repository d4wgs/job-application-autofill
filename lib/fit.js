// How close your background is to what a listing asks for and what the work is. Used by jobScore.js.
// Texts are turned into kinds of work and tools ("ideas"), and ideas are compared by how related they
// are: reconciling cash is close to settling trades, Tableau is close to Power BI. Pure functions only.
//
// To teach it something: add the wording to AREAS, and to LINKS what it is close to (0 to 1).

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // [name, family, wording]. Whole words are not needed: "reconcil" finds reconciling and reconciliation.
  const AREAS = [
    // cash
    ["Treasury", "cash", /\btreasury\b(?! (securities|bonds?|bills?|notes?|market))/],
    ["Cash management", "cash", /\bcash (management|position|operation|balance|report|activit|movement|concentration|pool|application|break|sweep)|\b(daily|manage|monitor\w*|global|corporate|track\w*) cash\b(?! flow)|\bbank (account|balance|relationship|administration|fee)|\bintercompany (loan|funding|settle)/],
    ["Cash forecasting", "cash", /\bcash[- ]?(flow)? forecast|\bforecast\w* (of )?(\w+ ){0,3}cash|\b13[- ]week|\bcash flow (projection|model|planning)/],
    ["Liquidity", "cash", /\bliquidity\b|\bworking capital\b|\brevolver|\bcredit facilit|\bfunding (need|strateg|requirement|position)|\bcapital structure/],
    ["Foreign exchange", "cash", /\bfx\b|\bforex\b|\bforeign (exchange|currency)|\bcurrency (risk|exposure|position)|\bhedg(e|es|ing)\b(?! funds?)/],
    ["Payments", "cash", /\bpayments?\b(?! (terms|of))|\bwires?\b|\bach\b|\bdisburse|\bremittance|\bcollections?\b/],
    // accounting
    ["Accounting", "accounting", /\baccount(ing|ant|ancy)\b|\bgaap\b|\bifrs\b|\bgeneral ledger|\bjournal entr|\bbookkeep|\bbalance sheet|\baccruals?\b|\bconsolidations?\b/],
    ["Month-end close", "accounting", /\b(month|quarter|year)(ly)?[- ]end\b|\b(monthly|quarterly|financial) close\b|\bclose process/],
    ["Payables and receivables", "accounting", /\baccounts? (payable|receivable)|\b(ap|ar)\b(?=[ ,/)]|$)|\bbilling\b|\binvoic|\bcredit and collections/],
    ["Reconciliation", "accounting", /\breconcil|\bbreaks\b|\bbreak resolution|\bdiscrepanc|\bexception (management|handling|resolution)|\btie[- ]outs?\b/],
    ["Audit and controls", "accounting", /\baudit|\binternal controls?\b|\bsox\b|\bsarbanes|\bcontrol (framework|environment|testing)|\bcontrols?\b(?= (and|over|testing|review))/],
    ["Financial reporting", "accounting", /\bfinancial (report|statement|disclosure)|\bmanagement report|\bregulatory report|\breporting package|\b10-?[kq]\b|\bsec (filing|report)/],
    ["Tax", "accounting", /\btax(es|ation)?\b(?! (credit|advantage))/],
    // planning
    ["Budgeting and forecasting", "planning", /\bbudget|\bforecast|\bfp ?& ?a\b|\bfinancial planning\b|\bvariance|\blong[- ]range plan|\bannual (operating )?plan|\bactuals\b|\bspend (analysis|tracking)/],
    ["Financial modeling", "planning", /\b(financial|excel|cash flow|operating|valuation|three[- ]statement|formula|complex|scenario)\w* model|\bmodel(l?ing)? (skills|experience|in excel)|\bscenario|\bsensitivity anal|\bstress[- ]test/],
    ["Financial analysis", "planning", /\bfinancial(ly)? (analy|data|performance|metric|insight|concept|acumen|decision)|\banaly[sz]\w* (of )?(\w+ ){0,2}financial|\bprofitabilit|\bunit economics|\bkpis?\b|\bratio analysis|\bbusiness case/],
    ["Corporate finance", "planning", /\bcorporate finance|\bstrategic finance|\bcorporate development|\binvestor relations|\bcapital (allocation|budgeting|planning)|\bfinance (team|function|department|organi[sz]ation|professional|role|experience|analyst|associate)\b|\bexperience in finance\b|\bbackground in finance\b/],
    // investments
    ["Valuation", "invest", /\bvaluation|\bdcf\b|\bdiscounted cash|\bcomps\b|\bcomparable compan|\bprecedent transaction/],
    ["Investment research", "invest", /\b(equity|investment|credit|market|fundamental|company|sector|industry) research|\binvestment (thes|idea|recommend|analy|decision|memo)|\bpitch(es|ing|book)?\b|\bequit(y|ies)\b(?! (compensation|grant|award|package|and inclusion|inclusion|in the company|plan))/],
    ["Deals and banking", "invest", /\bm ?& ?a\b|\bmergers\b|\binvestment bank|\bdue diligence|\bdeal (execution|structur|team|flow)|\btransaction (advis|execution)|\bprivate equity|\bcapital rais|\bsyndicat/],
    ["Portfolio management", "invest", /\bportfolio (manag|analy|construct|monitor|review|perform|compan|risk|strateg)|\basset (management|allocation)|\bperformance (attribution|measurement)|\bwealth management|\binvestment (management|portfolio|strateg|performance)/],
    ["Fixed income", "invest", /\bfixed[- ]income|\bbonds?\b|\binterest rates?\b|\byield curve|\bcredit spread|\brates (trading|market|product)|\btreasur(ies|y (securities|bonds?|bills?|notes?|market))/],
    ["Capital markets", "invest", /\b(capital|financial|global|public|securities|debt) markets?\b|\bsecuriti(es|[sz]ation)\b|\bmacro ?econom|\basset class|\bfinancial (product|instrument)|\bbroker[- ]dealer/],
    ["Derivatives", "invest", /\bderivativ|\bfutures\b(?! (roles?|opening))|\bswaps?\b|\boptions (trading|pricing|market|strateg)|\bstructured product/],
    ["Trading", "invest", /\btraders?\b|\btrading (desk|strateg|system|environment|floor|firm)|\bexecute trades|\bmarket[- ]mak|\bquantitative (trading|strateg|research)/],
    // operations
    ["Trade operations", "operations", /\bsettle(ment|ments|d)?\b|\btrade (support|process|capture|lifecycle|operation|confirm|allocation|booking|break)|\btrading operation|\b(middle|back|mid)[- ]office|\bcorporate actions?|\bclearing\b|\bcollateral|\bmargin (call|requirement)|\bprime broker|\bcustod/],
    ["Investment operations", "operations", /\b(investment|portfolio|fund|securities|financial|banking|treasury|loan|global|business) operations\b|\binvestor services|\basset servicing|\boperations (associate|analyst|specialist|team|role|experience)/],
    ["Fund accounting", "operations", /\bfund (account|admin|report)|\bnav\b|\bnet asset value|\bcapital (call|statement)|\bpartnership account|\binvestor (allocation|statement)/],
    ["Reference data", "operations", /\breference data|\bmarket data|\bsecurity master|\bdata (operation|quality|integrity|governance|validation|entry|management)|\bmaster data/],
    ["Client onboarding", "operations", /\bonboard\w* (\w+ ){0,2}(client|customer|account|counterpart)|\b(client|customer|account) onboarding|\baccount (opening|setup|set-up|maintenance)|\bcounterpart(y|ies) (setup|onboarding)/],
    ["Process improvement", "operations", /\bprocess(es)? (improve|automat|efficien|enhance|design|optimi|document)|\bautomat|\bstreamlin|\boperational (efficien|excellence)|\bworkflows?\b|\b(improve|enhance|optimi[sz]e)\w* (\w+ ){0,3}process|\bcontinuous improvement|\blean\b(?! team)|\bsix sigma/],
    ["Systems migration", "operations", /\b(system|data|platform) (migration|implementation|conversion|rollout)|\bsystems? implementation|\buat\b|\buser acceptance|\berp (implement|system)/],
    // credit, risk, compliance, insurance
    ["Credit", "credit", /\bcredit (analy|risk|review|polic|decision|underwrit|memo|quality|portfolio|assess|officer|fundamentals|strateg|approval|product)|\bcreditworth|\bloan|\blend(ing|er)|\bborrower|\bcommercial bank/],
    ["Underwriting", "credit", /\bunderwrit/],
    ["Risk", "risk", /\brisk (manage|analy|assess|monitor|measure|report|framework|identif|model|metric|control|limit)|\b(market|operational|liquidity|counterparty|enterprise|financial|model) risk|\bvalue at risk|\bvar\b(?= (model|limit|calc))/],
    ["Compliance", "compliance", /\bcomplian|\bkyc\b|\baml\b|\banti[- ]money|\bknow your customer|\bsanction|\bregulatory (exam|require|inquir|filing|change|affairs)|\bsurveillance\b|\bfinancial crime|\bfair lending/],
    ["Fraud", "compliance", /\bfraud/],
    ["Insurance", "insurance", /\breinsur|\binsuranc\w* (industry|operation|product|compan|premium|claim|carrier|account)|\bpremiums?\b(?! (benefit|health|pay|medical))|\bactuar|\bpolicyholder|\bclaims (process|adjust|manage)/],
    // data and technology
    ["Data analysis", "data", /\bdata (analy|driven|set|insight|manipulat|model|extract)|\banaly[sz]\w* (\w+ ){0,2}data|\bquantitative (analy|skill|background|abilit|field|discipline)|\bstatistic|\blarge data|\bbusiness intelligence|\bdashboard|\bdata visuali[sz]|\bad[- ]hoc (analy|report|request)|\bmetrics\b/],
    ["Programming", "software", /\bprogramming (language|skill|experience)|\bscripting\b|\bcoding\b/],
    ["Software engineering", "software", /\bsoftware (engineer|develop)|\b(java|javascript|typescript|c\+\+|c#|golang|rust|kotlin|react(?:\.?js| native)|node\.?js|ruby|scala)\b|\bfull[- ]stack|\bfront[- ]end (engineer|develop)|\bback[- ]end (engineer|develop|system)|\bmicroservice|\bci\/cd|\bdata pipeline|\betl\b|\bdbt\b|\bairflow|\bmachine learning|\bapi (design|development|integration)/],
    ["IT and security", "software", /\bcyber|\binformation security|\bidentity (and access|governance)|\baccess management|\bnetwork (engineer|admin|security)|\bcloud (infrastructure|security|platform)|\bhelp ?desk|\btechnical support|\baws\b|\bazure\b|\bkubernetes|\bsoc 2\b|\bincident response/],
    ["Business systems", "software", /\bbusiness (systems? )?analyst|\brequirements gathering|\b(gather|document|translat)\w* (\w+ ){0,2}requirements|\bfinance systems|\bhcm\b|\bhris\b|\buser stor(y|ies)|\bsystem (admin|configur)/],
    // the rest of a company
    ["Project management", "project", /\bproject (manage|coordinat|plan|deliver)|\bprogram manage|\bcross[- ]functional (project|initiative|program)|\bagile\b|\bscrum\b|\bpmo\b/],
    ["Client service", "client", /\bclient (service|relationship|support|facing|engagement|success|inquir|request|communic)|\bcustomer (service|support|success|experience|facing|relationship|inquir)|\brelationship manage/],
    ["Presenting", "general", /\bpresentations?\b|\bpresent\w* (\w+ ){0,4}(senior|management|leadership|executive|stakeholder)|\bsenior (management|leadership)\b/],
    ["Sales", "sales", /\bsales (experience|quota|target|cycle|pipeline|team|role|process|strateg|develop)|\bquota|\bprospecting|\bcold call|\blead generation|\bclosing deals|\bbusiness development|\baccount executive|\bselling\b|\bupsell/],
    ["Marketing", "marketing", /\bmarketing\b|\bseo\b|\bsocial media|\bbrand (strateg|manage|awareness)|\bcampaigns?\b|\bcopywrit|\bcontent (creat|strateg)|\bad (sales|operations|campaign)/],
    ["Design", "design", /\b(product|graphic|ux|ui|visual|interaction|web) design|\bfigma\b|\badobe (creative|photoshop|illustrator)|\bprototyp|\bwirefram/],
    ["Product management", "product", /\bproduct (manage|roadmap|strateg|owner|requirement|launch|analyt)|\ba\/b test|\bgo[- ]to[- ]market/],
    ["Human resources", "people", /\brecruit(ing|ment|er)s?\b(?= (experience|process|team|operation|coordinat))|\btalent acquisition|\bhuman resources|\bpeople operations|\bemployee relations|\bpayroll|\bcompensation (analy|program|plan|structure)|\bbenefits admin/],
    ["Legal", "legal", /\bparalegal|\blegal (research|document|administration|sector|department|team|experience|support)|\bjuris|\battorney|\bcontract (review|negotiat|draft)|\blitigation|\blaw (firm|degree)/],
    ["Procurement", "supply", /\bprocurement|\bstrategic sourcing|\bvendor (manage|selection|negotiat|relationship)|\bsupply chain|\blogistics (company|industry|coordinat|manage|operation)|\binventory|\bwarehouse|\bpurchas(ing|e orders?)/],
    ["Health care", "health", /\bpatient|\bclinical|\bnurs(e|ing)|\bpharmac|\bmedical (record|device|billing|coding)|\bhealthcare (experience|provider|operation)/],
    ["Engineering", "engineering", /\b(mechanical|electrical|civil|chemical|industrial|manufacturing|hardware) engineer|\bautocad|\bsolidworks|\bconstruction (manage|experience)/],
  ].map(([name, family, pattern]) => ({ name, family, pattern: new RegExp(pattern.source, "gi") }));
  const FAMILY = new Map(AREAS.map((area) => [area.name, area.family]));

  // How related two kinds of work are. Same family without a line here: SAME_FAMILY.
  const SAME_FAMILY = 0.45;
  const LINKS = link([
    ["Treasury", { "Cash management": 0.95, "Cash forecasting": 0.9, Liquidity: 0.9, "Foreign exchange": 0.75, Payments: 0.65, "Corporate finance": 0.6, "Capital markets": 0.45, "Investment operations": 0.5, "Fixed income": 0.45 }],
    ["Cash management", { "Cash forecasting": 0.85, Liquidity: 0.85, "Foreign exchange": 0.7, Payments: 0.8, Reconciliation: 0.65, Accounting: 0.5, "Payables and receivables": 0.6, "Investment operations": 0.6, "Trade operations": 0.55, "Fund accounting": 0.5 }],
    ["Cash forecasting", { Liquidity: 0.85, "Budgeting and forecasting": 0.75, "Financial modeling": 0.75, "Financial analysis": 0.7 }],
    ["Liquidity", { "Corporate finance": 0.6, Credit: 0.5, Risk: 0.45, "Capital markets": 0.5 }],
    ["Foreign exchange", { "Capital markets": 0.55, Trading: 0.4, Derivatives: 0.5, "Trade operations": 0.55 }],
    ["Payments", { "Payables and receivables": 0.75, Reconciliation: 0.6, "Investment operations": 0.5, "Trade operations": 0.45 }],
    ["Accounting", { "Month-end close": 0.75, Reconciliation: 0.7, "Financial reporting": 0.8, "Payables and receivables": 0.75, "Fund accounting": 0.7, "Audit and controls": 0.6, "Financial analysis": 0.6, "Corporate finance": 0.55, "Budgeting and forecasting": 0.55 }],
    ["Reconciliation", { "Trade operations": 0.75, "Fund accounting": 0.7, "Investment operations": 0.75, "Month-end close": 0.65, "Reference data": 0.65, "Payables and receivables": 0.65, "Audit and controls": 0.55 }],
    ["Audit and controls", { Compliance: 0.45, Risk: 0.5, "Process improvement": 0.35 }],
    ["Financial reporting", { "Financial analysis": 0.7, "Budgeting and forecasting": 0.6, "Data analysis": 0.45, "Month-end close": 0.65 }],
    ["Budgeting and forecasting", { "Financial analysis": 0.8, "Financial modeling": 0.8, "Corporate finance": 0.8 }],
    ["Financial modeling", { Valuation: 0.85, "Financial analysis": 0.85, "Corporate finance": 0.75, "Deals and banking": 0.6, "Investment research": 0.65, "Data analysis": 0.5, Credit: 0.5 }],
    ["Financial analysis", { "Corporate finance": 0.8, Credit: 0.65, Valuation: 0.7, "Investment research": 0.65, "Data analysis": 0.65, "Portfolio management": 0.5, "Deals and banking": 0.5, Risk: 0.45, Underwriting: 0.5 }],
    ["Corporate finance", { Valuation: 0.65, "Deals and banking": 0.6, "Capital markets": 0.55, Credit: 0.5, "Investment operations": 0.4 }],
    ["Valuation", { "Investment research": 0.8, "Deals and banking": 0.7, "Portfolio management": 0.55, Credit: 0.5 }],
    ["Investment research", { "Portfolio management": 0.65, "Capital markets": 0.6, "Fixed income": 0.55, Credit: 0.5 }],
    ["Capital markets", { "Fixed income": 0.7, Derivatives: 0.6, "Investment operations": 0.55, "Trade operations": 0.5, "Portfolio management": 0.5, Trading: 0.5 }],
    ["Trade operations", { "Investment operations": 0.9, "Fund accounting": 0.6, "Reference data": 0.6, Trading: 0.45 }],
    ["Investment operations", { "Fund accounting": 0.7, "Reference data": 0.6, "Client onboarding": 0.55, "Process improvement": 0.55, "Portfolio management": 0.45 }],
    ["Client onboarding", { "Client service": 0.65, Compliance: 0.4, "Reference data": 0.5 }],
    ["Process improvement", { "Systems migration": 0.55, "Project management": 0.5, "Business systems": 0.45, Programming: 0.4 }],
    ["Systems migration", { "Business systems": 0.6, "Project management": 0.45, "Reference data": 0.5 }],
    ["Credit", { Underwriting: 0.8, Risk: 0.6 }],
    ["Underwriting", { Insurance: 0.65, Risk: 0.55 }],
    ["Risk", { Compliance: 0.45, Fraud: 0.4, Derivatives: 0.35 }],
    ["Data analysis", { "Reference data": 0.55, "Business systems": 0.4, Programming: 0.55, Risk: 0.4, "Product management": 0.3 }],
    ["Project management", { "Client service": 0.3 }],
  ]);

  // Tools that are learned quickly by someone who knows another of the same kind.
  const KINDS = [
    [0.9, ["Excel", "Pivot tables", "VLOOKUP", "VBA", "Power Query", "Microsoft Office"]],
    [0.85, ["PowerPoint", "Microsoft Word", "Microsoft Office", "Microsoft Access"]],
    [0.8, ["Bloomberg", "FactSet", "Capital IQ", "Refinitiv", "Morningstar"]],
    [0.75, ["Tableau", "Power BI", "Looker"]],
    [0.65, ["Python", "R", "SAS", "Stata", "MATLAB"]],
    [0.6, ["SQL", "Snowflake", "Python", "Alteryx"]],
    [0.55, ["VBA", "Python", "Alteryx", "SQL"]],
    [0.5, ["Excel", "Tableau", "Power BI", "Alteryx", "Looker"]],
    [0.6, ["SAP", "Oracle", "NetSuite", "Workday Financials", "QuickBooks"]],
    [0.6, ["Hyperion", "Anaplan", "Adaptive Planning", "OneStream"]],
    [0.3, ["Excel", "Hyperion", "Anaplan", "Adaptive Planning", "OneStream", "SAP", "Oracle", "NetSuite", "QuickBooks", "Kyriba", "Workday Financials"]],
    [0.4, ["Bloomberg", "Aladdin", "Advent Geneva"]],
  ];
  // A tool named in a listing can usually be learned on the job.
  const LEARNABLE = 0.15;

  function link(rows) {
    const map = new Map();
    for (const [from, to] of rows) for (const [other, value] of Object.entries(to)) { map.set(`${from}|${other}`, value); map.set(`${other}|${from}`, value); }
    return map;
  }

  function closeness(a, b) {
    if (a === b) return 1;
    const linked = LINKS.get(`${a}|${b}`);
    if (linked !== undefined) return linked;
    const family = FAMILY.get(a);
    if (family) return family === FAMILY.get(b) ? SAME_FAMILY : 0;
    return KINDS.reduce((best, [value, names]) => (names.includes(a) && names.includes(b) ? Math.max(best, value) : best), 0);
  }

  // ---------- ideas in a text ----------

  // { areas: Map name -> times, tools: [names] }. own: your own wording for skills nobody else lists.
  function ideasIn(text, own = []) {
    const areas = new Map();
    for (const { name, pattern } of AREAS) {
      const times = [...String(text).matchAll(pattern)].length;
      if (times) areas.set(name, times);
    }
    const found = JAH.skills.find(String(text), own);
    return { areas, tools: found.filter((skill) => skill.tool || own.includes(skill.name)).map((skill) => skill.name) };
  }

  // ---------- your background ----------

  // What you studied, as kinds of work. Classes count for less than work.
  const STUDIED = [
    [/financ|econom|business/i, ["Corporate finance", "Financial analysis", "Capital markets", "Valuation"]],
    [/account/i, ["Accounting", "Financial reporting", "Audit and controls"]],
    [/computer|software|information (tech|system)/i, ["Programming", "Software engineering", "Data analysis"]],
    [/math|statistic|data|physic|engineer|quantitative/i, ["Data analysis"]],
    [/market/i, ["Marketing"]], [/supply|operations/i, ["Procurement", "Process improvement"]], [/law|legal/i, ["Legal"]],
  ];
  const STUDY = 0.7;

  // saved: what storage.getData() returns: experience (jobs), education (one school) and roleProfiles,
  // whose own bullet points per job count as well. Never leaves the extension.
  function background(prefs, saved = {}) {
    const mine = JAH.skills.readList(prefs.skills);
    const areas = new Map(); // name -> strength
    const tools = new Set([...mine.covered]);
    const add = (name, strength) => areas.set(name, Math.max(strength, areas.get(name) || 0));
    const take = (text) => {
      const ideas = ideasIn(text, mine.own);
      for (const name of ideas.areas.keys()) add(name, 1);
      for (const name of ideas.tools) tools.add(name);
    };
    take(prefs.skills || "");
    for (const job of saved.experience || []) {
      const own = (saved.roleProfiles || []).map((role) => role.jobDescriptions?.[job.id] || "");
      take([job.jobTitle, job.description, ...own].filter(Boolean).join(".\n"));
    }
    const schools = [saved.education].filter((school) => school && (school.degree || school.major));
    for (const school of schools) {
      for (const [pattern, names] of STUDIED) if (pattern.test(school.major || "")) for (const name of names) add(name, STUDY);
    }
    return { areas, tools, own: mine.own, education: schools, known: areas.size + tools.size > 0 };
  }

  // The closest thing you have to one idea: { name, fit, via }. via: what of yours it was compared with.
  function match(name, me) {
    if (me.tools.has(name)) return { name, fit: 1, via: name };
    let best = { name, fit: FAMILY.has(name) ? 0 : LEARNABLE, via: "" };
    const look = (other, strength) => {
      const fit = strength * closeness(name, other);
      if (fit > best.fit) best = { name, fit, via: other };
    };
    if (FAMILY.has(name)) for (const [other, strength] of me.areas) look(other, strength);
    else for (const other of me.tools) look(other, 1);
    return best;
  }

  // ---------- one requirement ----------

  const LEVELS = [["phd", 4, /\bph\.?\s?d|\bdoctora/i], ["master", 3, /\bmaster['’]?s?\b|\bmba\b|\bm\.?s\.?c?\b(?= (degree|in))|\bgraduate degree|\badvanced degree/i], ["bachelor", 2, /\bbachelor|\bb\.?\s?[as]\.?\b(?=[ /,.]|$)|\bundergraduate|\bfour[- ]year degree|\b4[- ]year degree|\bcollege degree|\buniversity degree/i], ["high school", 1, /\bhigh school|\bged\b/i]];
  const FIELDS = [
    ["business", /\bfinanc|\baccount|\beconom|\bbusiness|\bcommerce/i],
    ["numbers", /\bmath|\bstatistic|\bquantitative|\bactuar|\bdata science|\banalytic/i],
    ["technical", /\bcomputer|\bengineer|\bstem\b|\binformation (tech|system)|\bphysic|\bscience\b(?! degree)/i],
    ["law", /\blaw\b|\blegal\b/i], ["creative", /\bdesign|\bmarketing|\bcommunications?\b|\bjournalism/i], ["health", /\bnursing|\bhealth|\bbiolog|\bchemis/i],
  ];
  // A "degree" of no named kind is a bachelor's.
  function levelOf(text) {
    const named = LEVELS.filter(([, , pattern]) => pattern.test(text)).map(([, level]) => level);
    return named.length || !/\bdegree\b/i.test(text) ? named : [2];
  }

  // Null when the text does not ask for a degree, or yours is not saved.
  function degreeFit(text, me) {
    if (!/\b(degree|bachelor|master['’]?s|mba|ph\.?d|undergraduate|b\.?[as]\.?\/b\.?[as]|major(ed|ing)?|high school|ged)\b/i.test(text) || !me.education.length) return null;
    const asked = levelOf(text);
    if (!asked.length) return null;
    // "Bachelor's or Master's": the lower one is enough. "Master's preferred" is weighed by its line.
    const need = Math.min(...asked);
    const have = Math.max(...me.education.map((school) => Math.max(0, ...levelOf(`${school.degree} degree`))));
    const level = have >= need ? 1 : need - have === 1 ? 0.35 : 0.1;
    const wanted = FIELDS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
    const major = me.education.map((school) => school.major).join(" ");
    const studied = FIELDS.filter(([, pattern]) => pattern.test(major)).map(([name]) => name);
    const open = !wanted.length || !studied.length || /\b(any|all) (field|major|discipline)/i.test(text);
    const field = open || wanted.some((name) => studied.includes(name)) ? 1 : /\brelated|\bsimilar|\bequivalent/i.test(text) ? 0.5 : 0.35;
    return { name: need >= 3 ? "Graduate degree" : wanted.length && field < 1 ? "Degree in another field" : "Degree", fit: level * field, via: major || "your degree" };
  }

  const EITHER = /\bor\b|\bsuch as\b|\be\.?g\b|\bsimilar\b|\bequivalent\b|\blike\b|\bincluding\b|\betc\b|\//i;
  const EXAMPLES = /\bsuch as\b|\be\.?g\b|\blike\b|\bincluding\b/i;
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

  // The parts of a sentence where one of the things named is enough. "Excel, SQL and either
  // Tableau or Power BI": only the last two. After "such as", everything is an example.
  function choicesIn(text) {
    const examples = EXAMPLES.exec(text);
    const before = examples ? text.slice(0, examples.index) : text;
    const parts = before.split(/\band\b(?!\s*\/\s*or\b)|;/i).filter((part) => EITHER.test(part));
    return examples ? [...parts, text.slice(examples.index)] : parts;
  }

  // matches: the ideas of one kind in a sentence. choices: the ideas in each part where one is enough.
  function together(matches, choices) {
    const left = new Map(matches.map((item) => [item.name, item.fit]));
    const units = [];
    for (const names of choices) {
      const fits = names.filter((name) => left.has(name)).map((name) => left.get(name));
      for (const name of names) left.delete(name);
      if (fits.length) units.push(0.85 * Math.max(...fits) + 0.15 * average(fits));
    }
    units.push(...left.values());
    return 0.35 * Math.max(...units) + 0.65 * average(units);
  }
  // How well you meet one sentence: { fit, matches }, or null when it cannot be told ("Strong communicator").
  function requirement(line, me) {
    const text = line.replace(/\b(high|higher|strong|some|certain|great|greater|varying|significant) degree of\b/gi, "$1 level of"); // not a diploma
    const degree = degreeFit(text, me);
    if (degree) return { fit: degree.fit, matches: [degree], isDegree: true };
    if (/\b(degree|bachelor|major(ed|ing)? in)\b/i.test(text)) return null; // subjects of study are not skills
    const { areas, tools } = ideasIn(text, me.own);
    // "Presentations to senior management" says little when the sentence names real work too.
    const names = [...areas.keys()].filter((name, i, all) => name !== "Presenting" || all.length === 1);
    const groups = [names, tools].filter((group) => group.length).map((group) => group.map((name) => match(name, me)));
    if (!groups.length) return null;
    const choices = choicesIn(text).map((part) => ideasIn(part, me.own)).map((part) => [...part.areas.keys(), ...part.tools]);
    const fits = groups.map((matches) => together(matches, choices));
    return { fit: average(fits), matches: groups.flat() };
  }

  // ---------- the kind of work ----------

  // How much of the work, by how often it is named, is close to what you have done. Null when nothing is named.
  function work(title, duties, me) {
    const times = new Map();
    const count = (text, weight, cap) => { for (const [name, found] of ideasIn(text).areas) if (name !== "Presenting") times.set(name, Math.min(cap, (times.get(name) || 0) + found * weight)); };
    count(title, 4, 6);
    for (const duty of duties) count(duty, 1, 6);
    if (!times.size) return null;
    const matches = [...times].map(([name, weight]) => ({ ...match(name, me), weight })).sort((a, b) => b.weight - a.weight).slice(0, 10);
    const all = matches.reduce((sum, item) => sum + item.weight, 0);
    return { fit: matches.reduce((sum, item) => sum + item.weight * item.fit, 0) / all, matches };
  }

  // Two job titles about the same kind of work: "Cash Management Specialist" and "Treasury Analyst".
  // Everything the listing's title names counts, so "Account Executive, Treasury" is only half that.
  function titles(target, title) {
    const [mine, theirs] = [target, title].map((text) => [...ideasIn(text).areas.keys()]);
    if (!mine.length || !theirs.length) return 0;
    const best = theirs.map((name) => Math.max(...mine.map((other) => closeness(name, other))));
    return 0.4 * Math.max(...best) + 0.6 * average(best);
  }
  
  JAH.fit = { background, requirement, work, titles };
})();
