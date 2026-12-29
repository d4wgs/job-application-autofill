// Turns a listing's text into facts: years, salary, work arrangement, qualifications.
// Plain functions only: no page access and no storage, so they are easy to test.
// Rules read words, not meaning. When the wording is unclear the fact stays empty
// ("Not listed"), and every fact keeps the sentence it came from.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // ---------- sections and sentences ----------

  const PREFERRED = /\b(preferred|preferably|preference for|a plus|is a bonus|nice[- ]to[- ]haves?|good to have|ideally|desired|desirable|advantageous|an advantage|an asset)\b/i;

  const PREFERRED_HEADING = /preferred|nice[- ]to[- ]have|bonus points|desired|good to have|\b(a )?plus(es)?\b/i;
  const REQUIRED_HEADING = /qualifications?|requirements?|must[- ]haves?|\bskills\b|\bexperience\b|what (you|we).{0,8}(bring|need|have|looking for|look for|seek)|who (you are|we.{0,4}(re| are) looking for)|about you\b|you (have|are|bring|might be|may be|should|will have|must have)\b|you['’]ll have\b|^required\b|ideal candidate|expertise you have|we.d love.*if you|what.{0,3}s required|what we (require|value|expect)|^the candidate|^your (expertise|background|profile|skills)|(good|great|right) fit\b|a click for the role|what it takes/i;

  // What the work is, as opposed to what they ask of you.
  const DUTIES_HEADING = /responsibilit|\bduties\b|what you.{0,6} (do|own|be doing|work on)|\b(the|this) (role|job|position|opportunity|team)\b|\b(role|position|job) (overview|summary|description|purpose)\b|day[- ]to[- ]day|typical day|your (role|impact|work)|how you.{0,6} (contribute|make)|^(overview|summary|description)\b/i;

  // Short lines such as "Basic Qualifications:" act as headings even when not bold.
  const isHeading = (line) =>
    line.kind === "heading" || (line.kind !== "item" && line.text.length <= 80 && /:$/.test(line.text));

  // Pay, legal and company paragraphs that often follow the requirements without a heading.
  const BOILERPLATE = /equal (employment )?opportunity|\bEEO?\b|privacy (notice|policy)|\bbenefits\b.{0,40}\b(include|package|eligible)|salary range|base (salary|pay)|^#LI-/i;

  // Adds to every line which part of the listing it is in: "required", "preferred" or "".
  function sectioned(lines) {
    let section = "";
    let sawItem = false;
    let isDuty = false;
    return lines.map((line) => {
      if (!isHeading(line)) {
        // A paragraph after the bullets, or boilerplate, ends the list of requirements.
        if ((line.kind === "text" && sawItem) || BOILERPLATE.test(line.text)) section = "";
        if (line.kind === "item") sawItem = true;
        if (BOILERPLATE.test(line.text)) isDuty = false;
        return { ...line, section, isDuty: isDuty && !section };
      }
      sawItem = false;
      section = PREFERRED_HEADING.test(line.text) ? "preferred" : REQUIRED_HEADING.test(line.text) ? "required" : "";
      isDuty = !section && DUTIES_HEADING.test(line.text);
      return { ...line, section, isHeading: true };
    });
  }

  function sentencesOf(text) {
    return text
      .split(/(?<=[.!?;])\s+(?=[\p{Lu}\d"“•(#])/u)
      // "Bachelor's degree. 3 years" splits; "U.S. Treasury" and "Sr. Analyst" do not.
      .reduce((parts, part) => {
        const last = parts[parts.length - 1];
        if (last && /\b(\p{L}|Sr|Jr|Mr|Ms|Dr|Inc|vs|No|approx|e\.g|i\.e|yrs?)\.$/iu.test(last)) parts[parts.length - 1] = `${last} ${part}`;
        else parts.push(part);
        return parts;
      }, [])
      .map((part) => part.trim())
      .filter(Boolean);
  }

  const shorten = (text, max = 320) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

  // ---------- years of experience ----------

  const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen"];
  const NUMBER = `(?:\\d{1,3}(?:\\.\\d)?|${NUMBER_WORDS.join("|")})`;
  const YEARS = new RegExp(
    `(?<![\\w$£€.,/-])(${NUMBER})(?:\\s*\\(\\s*\\d+\\s*\\))?[\\s-]*(\\+|plus\\b|or more\\b)?` +
    // "1 year to 3 years", "between 2 and 5 years".
    `(?:\\s*(?:years?|yrs?)?\\s*(?:[-\\u2010-\\u2015\\u2212~]|\\bto\\b|\\bor\\b|(?<=\\bbetween\\s+\\S+\\s+)and\\b)\\s*(${NUMBER})(?:\\s*\\(\\s*\\d+\\s*\\))?\\s*\\+?)?` +
    `\\s*(?:[-\\u2010\\u2011]\\s*)?(?:full\\s+|calendar\\s+)?(years?|yrs?|months?|mos|yoe)(?:\\(s\\))?(?![\\p{L}\\d])\\.?['’]?(?:\\s*\\(\\s*\\d+\\s*\\))?`,
    "giu"
  );
  const toNumber = (text) => (/^\d/.test(text) ? Number(text) : NUMBER_WORDS.indexOf(text.toLowerCase()));

  const NOT_EXPERIENCE = /-year (\w+ ){0,2}(plan|forecast|outlook|projection|model|strateg|roadmap|horizon)|years? (of age|old|in business|ago)|\bage of\b|at least \d+ years? old|\bvest(ing|s|ed)?\b|\bcliff\b|anniversary|\bcontract (length|duration|term|role|position)|month (contract|assignment|temporary|term|fixed|internship|program|rotation)|duration of|fixed[- ]term|assignment (length|duration)/i;
  const ABOUT_CANDIDATE = /\b(you|your|candidates?|applicants?|requires?|required|require|must|minimum|at least|looking for|seeking|seek|need|ideal)\b/i;
  const ABOUT_COMPANY = /\b(we|our|us|founded|since|firm|clients|customers|headquartered|history|partners|serving|served)\b/i;
  const DEGREES = [
    ["Bachelor's", /\b(bachelor(['’]?s)?|b\.?s\.?c?\.?|b\.?a\.?|undergraduate) ?(degree)?\b/gi],
    ["Master's", /\b(master(['’]?s)|m\.?b\.?a\.?|m\.?s\.?c?\.?|graduate degree|advanced degree)\b/gi],
    ["PhD", /\b(ph\.?d\.?|doctorate|doctoral)\b/gi],
    ["high school", /\b(high school|ged)\b/gi],
  ];

  // The part between commas that holds position `at`.
  function clauseAt(text, at) {
    let start = 0;
    for (const match of text.matchAll(/[,;()]|\s[–—-]\s/g)) {
      if (match.index >= at) return { text: text.slice(start, match.index), start };
      start = match.index + match[0].length;
    }
    return { text: text.slice(start), start };
  }

  // "3 years in finance preferred" or "Ideally, 3 years": the whole requirement is a wish.
  // "3 years in finance, CPA preferred": only the CPA is.
  function isPreferred(sentence, at, section) {
    const own = clauseAt(sentence, at).text;
    // "One year in A, B or C is strongly preferred": the end of the list speaks for all of it.
    const tail = sentence.slice(at).split(/[,;]/).slice(1).pop() || "";
    if ((/^\s*or\b/i.test(tail) || (/^\s*(\w+ ){1,3}or\b.*\b(is|are)\b/i.test(tail) && !/\b(CPA|CFA|MBA|certif\w*|licen[cs]\w*|degree)\b/i.test(tail))) && PREFERRED.test(tail) && !/\b(required|must)\b/i.test(sentence)) return true;
    if (PREFERRED.test(own)) return !/\brequired\b/i.test(own.replace(/\bnot required\b/gi, ""));
    if (/\b(required|minimum|must)\b/i.test(own)) return false;
    // "3 years in finance (a CPA is a plus)": what is in brackets is about something else.
    const alone = sentence.replace(/\([^()]*\)/g, (part, from) => (from < at && at < from + part.length ? part : " ")).split(/[,;():]|\s[–—-]\s/).some((part) => PREFERRED.test(part) && !part.replace(PREFERRED, "").replace(/\b(is|are|but|not|required|highly|strongly|this|would be)\b/gi, "").replace(/[^\p{L}]/gu, ""));
    return alone || section === "preferred";
  }

  // The degree named closest to a years phrase: before it, or right after ("3 years with a Bachelor's").
  function degreeNear(sentence, at, end, from, until) {
    let best = null;
    for (const [name, pattern] of DEGREES) {
      for (const match of sentence.matchAll(pattern)) {
        if (match.index < from || match.index >= until) continue;
        // A degree named after the years counts only when none is named before them.
        const gap = match.index < at ? at - match.index : 10000 + match.index - end;
        if (!best || gap < best.gap) best = { name, gap };
      }
    }
    return best?.name || "";
  }

  const LIMIT_BEFORE = /(?<!\b(?:no|not)\s)\b(up to|less than|fewer than|under|below|at most|maximum( of)?|max( of)?)\s+$|\b(no|not) more than\s+$/i;

  // "Bachelor's degree or 4 years of equivalent experience": the years stand in for the degree.
  const INSTEAD_BEFORE = /\b(degree|bachelor\S*|diploma|master\S*)\b[^.;]{0,70}\bor\b[^.;\d]{0,40}$/i;
  const INSTEAD_AFTER = /^[^.;]{0,60}\b(in lieu of|instead of|in place of|as a substitute for|substitut\w+ for|equivalent)\b/i;
  const standsIn = (before, after) => (INSTEAD_BEFORE.test(before) && /\b(equivalent|in lieu|instead|in place|relevant|related)\b/i.test(after)) ||
    (INSTEAD_AFTER.test(after) && /\bdegree\b/i.test(after));

  // "Years of experience: 2-4", "Experience required: 3": the number after its label.
  const LABELLED = new RegExp(`\\b(?:years?(?: of)?(?: \\w+){0,2} experience|experience(?: level| required| needed| \\(?years?\\)?)?|yoe)\\b[^:\\d.;]{0,25}:\\s*(?=${NUMBER}\\b)([^;.]{1,14}?)(?=\\s*(?:$|[;.,(]))`, "iu");
  const spellOut = (sentence) => sentence.replace(LABELLED, (whole, value) => (/\b(years?|yrs?|months?)\b/i.test(value) ? whole : `${whole} years`));

  function yearsIn(said, line) {
    const sentence = spellOut(said);
    const found = [];
    if (NOT_EXPERIENCE.test(sentence)) return found;
    const inSection = Boolean(line.section);
    if (!/\bexperience|\bexp\b|\byoe\b/i.test(sentence) && !(inSection && /\b(in|of|as|working|work|background|with)\b/i.test(sentence)) &&
      !(/\b(working|worked|background|industry)\b/i.test(sentence) && ABOUT_CANDIDATE.test(sentence) && !ABOUT_COMPANY.test(sentence))) return found;
    // "With more than 135 years of experience, we serve..." is about the employer.
    if (!inSection && ABOUT_COMPANY.test(sentence) && !ABOUT_CANDIDATE.test(sentence)) return found;

    const matches = [...sentence.matchAll(YEARS)].filter((match) => !/\b(last|past|first|next|within|every|previous)\s+$/i.test(sentence.slice(0, match.index)) &&
      // "4-year degree", "a four-year accredited college": schooling, not work.
      !/^\s*(accredited |undergraduate |college |university |bachelor\S* )*(degree|college|university|institution|school|program|diploma|bachelor\S*)\b(?! experience)/i.test(sentence.slice(match.index + match[0].length)));
    matches.forEach((match, i) => {
      const scale = /^m/i.test(match[4]) ? 1 / 12 : 1;
      const round = (value) => Math.round(value * scale * 10) / 10;
      const end = match.index + match[0].length;
      // "Up to 2 years", "2 years or less": the most they want, not the least.
      const isLimit = !match[3] && !match[2] && (LIMIT_BEFORE.test(sentence.slice(0, match.index)) || /^\s*(of experience )?or (less|fewer)\b/i.test(sentence.slice(end)));
      if (isLimit && /\bnot (be )?(considered|eligible|qualify|accepted)\b/i.test(sentence)) return;
      const min = isLimit ? 0 : round(toNumber(match[1]));
      const max = isLimit ? round(toNumber(match[1])) : match[3] ? round(toNumber(match[3])) : null;
      if (min > 20 || (max !== null && (max <= min || max > 30))) return;
      const from = i ? matches[i - 1].index + matches[i - 1][0].length : 0;
      const until = matches[i + 1]?.index ?? sentence.length;
      found.push({
        min,
        max,
        plus: Boolean(match[2]) || max === null,
        preferred: isPreferred(sentence, match.index, line.section),
        degree: matches.length > 1 ? degreeNear(sentence, match.index, end, from, until) : "",
        instead: standsIn(sentence.slice(0, match.index), sentence.slice(end)),
        source: shorten(said),
      });
    });
    // "Bachelor's and 3 years, or Master's and 1 year": two ways to qualify, not two demands.
    const degrees = new Set(found.map((item) => item.degree).filter(Boolean));
    const isChoice = degrees.size > 1 && /\bor\b|\//i.test(sentence);
    for (const item of found) {
      item.choice = isChoice && Boolean(item.degree);
      if (item.choice) item.instead = false;
      else item.degree = "";
    }
    return found;
  }

  const ENTRY_LEVEL = /\bentry[- ]level\b(?!\s+(talent|employees|staff|hires|team))|\b(anticipated|expected) graduation\b|\b(recent|new|upcoming) (college |university )?grad(uate)?s?\b(?=[^.;]{0,60}\b(welcome|encouraged|considered|role|program|position|preferred|apply|eligible))|^(open to |ideal for )?(recent|new) (college |university )?grad(uate)?s?\b|\bno (prior |previous )?(work |professional )?experience (is )?(required|necessary|needed)\b/i;

  function yearsText(item) {
    const instead = item.instead ? " instead of a degree" : "";
    if (item.max !== null) return `${item.min}-${item.max} years${instead}`;
    return `${item.min}${item.plus ? "+" : ""} ${item.min === 1 && !item.plus ? "year" : "years"}${instead}`;
  }

  function parseYears(sentences, raw, title) {
    const all = [];
    // A fact box: "Experience" on one line and "2-4 years" on the next.
    const boxed = sentences.flatMap(({ text, line }, i) => {
      const next = sentences[i + 1]?.text || "";
      return /^(minimum |required |work )?((years?|yrs) (of )?)?experience( required| level| needed)?\s*:?$/i.test(text) && next.length <= 30 && /^\d/.test(next)
        ? [{ text: `Experience: ${next}`, line: { ...line, section: line.section || "required" } }] : [];
    });
    for (const { text, line } of [...sentences, ...boxed]) {
      for (const item of yearsIn(text, line)) {
        if (!all.some((other) => other.min === item.min && other.max === item.max && other.source === item.source)) all.push(item);
      }
    }
    if (!all.length && raw.posting?.experience) all.push(...yearsIn(raw.posting.experience, { section: "required" }));
    if (!all.length && raw.posting?.experienceMonths > 0) {
      all.push({ min: Math.round(raw.posting.experienceMonths / 1.2) / 10, max: null, plus: true, preferred: false, degree: "", choice: false, source: "Job data in the page" });
    }
    const required = all.filter((item) => !item.preferred && !item.instead);
    // Of several ways to qualify, the headline is the one for a bachelor's degree.
    const counted = required.filter((item) => !item.choice || item.degree === "Bachelor's" || !required.some((other) => other.choice && other.degree === "Bachelor's"));
    let main = counted.reduce((most, item) => (!most || item.min > most.min ? item : most), null);
    if (!main) {
      const entry = sentences.find(({ text }) => ENTRY_LEVEL.test(text));
      if (entry) main = { min: 0, max: null, plus: false, entryLevel: true, preferred: false, source: shorten(entry.text) };
      else if (ENTRY_LEVEL.test(title)) main = { min: 0, max: null, plus: false, entryLevel: true, preferred: false, source: title };
    }
    return {
      min: main ? main.min : null,
      max: main ? main.max : null,
      text: !main ? "" : main.entryLevel ? "Entry level" : yearsText(main) + (main.choice ? ` with a ${main.degree} degree` : ""),
      source: main?.source || "",
      others: all.filter((item) => item !== main).map((item) => ({
        text: yearsText(item) + (item.choice ? ` with a ${item.degree} degree` : ""),
        preferred: item.preferred, min: item.min, max: item.max, source: item.source,
      })),
    };
  }

  // Does this listing count internships towards its years? "Yes", "No" or "" (it does not say).
  function parseInternships(sentences) {
    const NOT = /\b(exclud\w+|not (include|including|count|counting|counted)|(does|do|will|is|are) not .{0,20}count|other than|outside of|beyond|non[- ]?intern\w*|post[- ]?intern\w*|in addition to)\b/i;
    const YES = /\b(includ\w+|inclusive of|counts?|counted|or|and\/or|through|via|such as|e\.g\.?|whether|may be|from|combination of)\b.{0,60}\b(internships?|interns?|co-?ops?)\b|\b(internships?|co-?ops?)\b.{0,12}(\bor\b|\band\/or\b|\/|\bcounts?\b|\bexperience\b|\baccepted\b|\bconsidered\b|\bis fine\b|\bok\b)/i;
    for (const { text, line } of sentences) {
      if (!/\b(internships?|interns?|co-?ops?)\b/i.test(text)) continue;
      // Only a sentence about the candidate's own background, not "manage our interns".
      if (!/\bexperience|\byears?\b/i.test(text)) continue;
      if (!line.section && !new RegExp(YEARS.source, "iu").test(text) && !ABOUT_CANDIDATE.test(text)) continue;
      if (/\b(manage|managing|mentor|mentoring|supervise|supervising|train|training)\b.{0,20}\bintern/i.test(text)) continue;
      if (NOT.test(text)) return { value: "No", source: shorten(text) };
      if (YES.test(text)) return { value: "Yes", source: shorten(text) };
    }
    return { value: "", source: "" };
  }

  // ---------- salary ----------

  const AMOUNT = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)\\s?(k\\b|thousand\\b|mm?\\b|million\\b|bn?\\b|billion\\b|trillion\\b)?";
  const SIGN = "(US\\$|USD\\s?\\$?|CA\\$|C\\$|CAD\\s?\\$?|A\\$|AUD\\s?\\$?|S\\$|SGD\\s?\\$?|HK\\$|GBP\\s?£?|EUR\\s?€?|\\$|£|€)";
  const CODE = "(?:\\s*\\(?(USD|CAD|AUD|GBP|EUR|SGD|HKD)\\b\\)?)?";
  const PER = "(?:\\s*(?:\\/|per|an?|each)\\s*(hour|hr|year|yr|annum|month|mo|week|wk|day)\\b)?";
  const PAY = new RegExp(`${SIGN}\\s?${AMOUNT}${CODE}${PER}(?:\\s*(?:-|–|—|to|and|up to)\\s*${SIGN}?\\s?${AMOUNT}${CODE}${PER})?`, "gi");
  const PAY_WORDS = /\b(salary|salaries|pay|paid|compensation|wages?|base|OTE|on[- ]target|earn(ings)?|hourly|annual(ly|ized)?|remuneration|per (hour|year|annum)|rate of)\b|\/\s?(hr|hour|yr|year)\b/i;
  const NOT_PAY = "(?:bonus(?:es)?|stipend|reimbursement|allowance|401\\(?k\\)?|tuition|equity|stock|rsus?|revenue|assets|aum|budget|funding|loans?|deals?|deposits?|portfolio|valuation|credit|savings|donation|match(?:ing)?|referral|discount|insurance)";
  // "$70,000 plus bonus" is pay, "$5,000 signing bonus" is not.
  const NOT_PAY_AFTER = new RegExp(`^(?!\\s*(?:plus|and|with)\\b)\\s*(?:in|of|as an?|worth of|per year in|annually in)?\\s*(?:[\\w-]+\\s){0,2}?${NOT_PAY}\\b`, "i");
  const NOT_PAY_BEFORE = new RegExp(`\\b${NOT_PAY}(?:\\s+(?:is|of|up|to|between|from|worth|totaling|over|range|ranges|valued|at|target|opportunity)){0,4}\\s*:?\\s*$`, "i");
  const PERIODS = { hour: "hour", hr: "hour", year: "year", yr: "year", annum: "year", month: "month", mo: "month", week: "week", wk: "week", day: "day" };
  const YEARLY = { hour: 2080, day: 260, week: 52, month: 12, year: 1 };

  const currencyOf = (sign, code) => {
    if (code) return code.toUpperCase();
    const text = (sign || "").replace(/\s/g, "").toUpperCase();
    if (/^US/.test(text)) return "USD";
    if (/^CA?D?\$|^CAD/.test(text)) return "CAD";
    if (/^AUD|^A\$/.test(text)) return "AUD";
    if (/^SGD|^S\$/.test(text)) return "SGD";
    if (/^HK/.test(text)) return "HKD";
    if (/£|GBP/.test(text)) return "GBP";
    if (/€|EUR/.test(text)) return "EUR";
    return "USD"; // a plain "$"
  };

  const scaleOf = (unit) => (/^(k|thousand)$/i.test(unit || "") ? 1000 : unit ? NaN : 1); // millions are never pay

  function salaryFrom(min, max, currency, period, more) {
    const perYear = YEARLY[period];
    const yearly = [Math.round(min * perYear), Math.round(max * perYear)];
    if (!(yearly[0] >= 10000 && yearly[1] <= 3000000 && max >= min && max <= min * 6)) return null;
    return { min, max, currency, period, yearlyMin: yearly[0], yearlyMax: yearly[1], estimated: period !== "year", label: "", source: "", ...more };
  }

  function parseSalary(lines, raw) {
    const found = [];
    // "65,000 - 85,000 USD": the currency only at the end.
    const signed = (text) => text.replace(/(?<![\d$£€.,]\s?)\b(\d{2,3},\d{3}(?:\.\d\d)?)(\s*(?:-|–|—|to)\s*)(\d{2,3},\d{3}(?:\.\d\d)?)(?=\s*\(?USD\b)/g, "$$$1$2$$$3");
    lines.map((line) => ({ said: line.text, text: signed(line.text) })).forEach((line, i) => {
      for (const match of line.text.matchAll(PAY)) {
        const [whole, sign, first, firstUnit, firstCode, firstPer, sign2, second, secondUnit, secondCode, secondPer] = match;
        const before = line.text.slice(0, match.index);
        const after = line.text.slice(match.index + whole.length);
        if (NOT_PAY_AFTER.test(after) || NOT_PAY_BEFORE.test(before)) continue;

        // The line itself, or one of the two above it ("Salary Range:"), must talk about pay.
        const near = [line.text, lines[i - 1]?.text, lines[i - 2]?.text].filter(Boolean);
        const payListAbove = found.length > 0 && found[found.length - 1].line >= i - 2;
        if (!near.some((text) => PAY_WORDS.test(text)) && !payListAbove) continue;

        const number = (text) => Number(text.replace(/,/g, ""));
        const scale2 = scaleOf(secondUnit);
        // "$70-85K": the K belongs to both.
        const scale1 = !firstUnit && secondUnit && number(first) < 1000 ? scale2 : scaleOf(firstUnit);
        const min = number(first) * scale1;
        const max = second ? number(second) * scale2 : min;
        if (!Number.isFinite(min) || !Number.isFinite(max)) continue;

        const written = PERIODS[(secondPer || firstPer || /^\s*(month|week)ly\b/i.exec(after)?.[1] || "").toLowerCase()];
        const hourly = /\b(hourly|per hour|an hour)\b|\/\s?(hr|hour)\b/i;
        const period = written || (max < 500 ? (near.some((text) => hourly.test(text)) ? "hour" : "") : "year");
        if (!period) continue;
        // One lone number needs clear words: "$500 per year" for books is not pay.
        if (!second && !/\b(salary|base|pay|wage|compensation|hourly|OTE)\b/i.test(line.text) && !written) continue;

        // What the range is for: "Charlotte, NC: $119,400 - $136,200", or the short line above.
        const lead = before.trim();
        const above = lines[i - 1];
        const label = /:$/.test(lead) && lead.length <= 90 ? lead
          : !lead && above && above.text.length <= 130 && /:$/.test(above.text) ? above.text
          : (/^\s*for (?:the )?locations?(?: of)?:?\s*([^.;]{2,90})/i.exec(after) || [])[1] || "";
        const salary = salaryFrom(min, max, currencyOf(sign || sign2, secondCode || firstCode), period, {
          label: /^(the )?((annual|base|starting|estimated|target|expected|full[- ]time|hourly)[\s/]*)*(salary|pay|compensation|wage)s?( and compensation)?( range| rate| scale)?s?( is)?\s*:$/i.test(label) ? "" : label.replace(/\s*:$/, ""),
          source: shorten(near.length > 1 && !PAY_WORDS.test(line.text) && above ? `${above.text} ${line.said}` : line.said),
          line: i,
        });
        const same = salary && found.find((item) => item.min === salary.min && item.max === salary.max && item.currency === salary.currency && item.label === salary.label);
        if (salary && !same) found.push(salary);
      }
    });
    const block = raw.posting?.salary;
    if (!found.length && block && block.min > 0) {
      const unit = /hour/i.test(block.unit) ? "hour" : /month/i.test(block.unit) ? "month" : /week/i.test(block.unit) ? "week" : /day/i.test(block.unit) ? "day"
        : /year|annual/i.test(block.unit) || block.min >= 10000 ? "year" : "";
      // Some sites write "$" or "US Dollar" where a code belongs.
      const code = (block.currency || "USD").trim().toUpperCase();
      const currency = /^[A-Z]{3}$/.test(code) ? code : /^(US ?)?\$$|^US DOLLARS?$/.test(code) ? "USD" : "";
      const salary = unit && currency && salaryFrom(block.min, block.max || block.min, currency, unit, { source: "Job data in the page" });
      if (salary) found.push(salary);
    }
    return found.map(({ line, ...salary }) => salary);
  }

  // ---------- place and work arrangement ----------

  const NOT_REMOTE = /\b(not|non|no|never|isn['’]t|aren['’]t|cannot|can['’]t|without)\b[^.;]{0,30}\bremote(ly)?\b|\bremote\b[^.;]{0,30}\b(not (available|possible|eligible|offered|permitted|allowed|an option)|unavailable)\b/i;
  const HYBRID = /#LI-Hybrid|\bhybrid\b(?=[^.;]{0,60}\b(role|position|work|working|model|schedule|policy|arrangement|environment|basis|office|remote|opportunity|days?)\b)|\b(role|position|work(ing|place)?|model|schedule|arrangement|location|type)\b[^.;]{0,40}\bhybrid\b|^hybrid$/i;
  const REMOTE = /#LI-Remote|\b(fully|100%|completely|entirely|permanently) remote\b|\bremote[- ](first )?(position|role|opportunity|job|work\b(?! (stipend|setup)))|\b(position|role|job|opportunity) (is|can be|may be)( open to)?( performed| done| worked)?( \w+)? ?remote(ly)?\b|\bwork (remotely|from anywhere|from home full[- ]time)\b|^remote$/i;
  const ON_SITE = /#LI-On-?site|\b(on-?site|in[- ]person|in[- ]office)\b(?=[^.;]{0,40}\b(role|position|work|working|model|schedule|job|requirement|required|presence|full[- ]time|daily|days?|basis|only)\b)|\b(role|position|job|work) (is|will be|must be)( \w+){0,2} (on-?site|in[- ]person|in[- ]office)\b|\b(fully|100%) (on-?site|in[- ]person|in[- ]office)\b|\brole based in our\b[^.;]{0,20}\boffices?\b|^(on-?site|in[- ]person|office|in[- ]office)$/i;
  const OFFICE_DAYS = new RegExp(`\\b(${NUMBER})(?:\\s*\\(\\d\\))?(?:\\s*(?:-|–|to)\\s*${NUMBER})?\\+? days?\\b[^.;]{0,40}\\b(office|on-?site|in[- ]person)\\b|\\b(?:office|on-?site|in[- ]person)\\b[^.;]{0,30}\\b(${NUMBER})(?:\\s*\\(\\d\\))? days?\\b`, "i");

  function arrangementOf(text) {
    const kinds = new Set();
    const days = OFFICE_DAYS.exec(text);
    const count = days ? toNumber(days[1] || days[3]) : 0;
    if (count > 0 && count <= 7) kinds.add(count >= 5 ? "On-site" : "Hybrid"); // "15 days off, plus office closures" is neither
    if (HYBRID.test(text)) kinds.add("Hybrid");
    if (REMOTE.test(text) && !NOT_REMOTE.test(text)) kinds.add("Remote");
    if (ON_SITE.test(text)) kinds.add("On-site");
    // "Hybrid role with required on-site days" is hybrid.
    return kinds.has("Hybrid") ? "Hybrid" : kinds.has("Remote") && kinds.has("On-site") ? "" : [...kinds][0] || "";
  }

  function parseArrangement(sentences, raw, places) {
    // The site's own label ("remote type: Hybrid") wins.
    const label = raw.arrangement || "";
    const labeled = /hybrid|flex/i.test(label) ? "Hybrid" : /remote|virtual|home/i.test(label) && !NOT_REMOTE.test(label) ? "Remote" : /office|on-?site|in[- ]person/i.test(label) ? "On-site" : "";
    if (labeled) return { value: labeled, source: `The page lists it as "${label}"`, alsoSays: "" };

    const place = places.join("; ");
    if (/\bhybrid\b/i.test(place)) return { value: "Hybrid", source: place, alsoSays: "" };
    if (/\bremote\b/i.test(place) && !NOT_REMOTE.test(place)) {
      const cities = /,\s*[A-Z]{2}\b.*\bor\b.*remote|\bor remote\b/i.test(place);
      return { value: cities ? "Remote or on-site" : "Remote", source: place, alsoSays: "" };
    }

    const found = [];
    for (const { text } of sentences) {
      const value = arrangementOf(text);
      if (value) found.push({ value, source: shorten(text) });
    }
    if (found.length) {
      // A site that explains its office days says more than a "#LI-Onsite" tag.
      const best = found.find((item) => item.value === "Hybrid") || (new Set(found.map((item) => item.value)).size === 1 ? found[0] : null);
      const other = best && found.find((item) => item.value !== best.value);
      if (best) return { ...best, alsoSays: other ? other.source : "" };
      return { value: "", source: "", alsoSays: found.map((item) => item.source).slice(0, 2).join(" / ") };
    }
    if (raw.posting?.remoteFlag && raw.trustRemoteFlag) return { value: "Remote", source: "Job data in the page", alsoSays: "" };
    return { value: "", source: "", alsoSays: "" };
  }

  // ---------- qualifications ----------

  function parseQualifications(lines) {
    const required = [];
    const preferred = [];
    for (const line of lines) {
      if (!line.section || line.isHeading || line.text.length < 4) continue;
      const text = shorten(line.text);
      const wish = line.section === "preferred" || isPreferred(line.text, 0, "");
      const list = wish ? preferred : required;
      if (!list.includes(text)) list.push(text);
    }
    return { required: required.slice(0, 25), preferred: preferred.slice(0, 25) };
  }

  // The sentences that ask for something, for matching skills. weight: 2 required, 1 preferred.
  // Without a requirements section, bullet points are used and count as 1.
  function parseRequirements(sentences) {
    const asked = sentences.filter(({ line }) => line.section && !line.isHeading);
    const used = asked.length ? asked : sentences.filter(({ line }) => line.kind === "item");
    return used.slice(0, 200).map(({ text, line }) => ({
      text: text.slice(0, 1000),
      weight: asked.length && !isPreferred(text, 0, line.section) ? 2 : 1,
    }));
  }

  // What the work is: the part about the role, or every bullet point outside the requirements.
  function parseDuties(sentences) {
    const free = sentences.filter(({ text, line }) => !line.section && !line.isHeading && text.length > 25);
    const said = free.filter(({ line }) => line.isDuty);
    const used = said.length >= 3 ? said : free.filter(({ line }) => line.isDuty || line.kind === "item");
    return used.slice(0, 40).map(({ text }) => text.slice(0, 500));
  }

  // ---------- warnings ----------

  const WARNINGS = [
    ["sponsorship", "Visa sponsorship is not offered", (text) =>
      /\bsponsor(ship|ed|ing)?\b/i.test(text) && /\b(visas?|immigration|employment|work (authori[sz]ation|permits?|status)|h-?1b|applicants?|candidates?)\b/i.test(text) &&
      /\b(not|unable|cannot|can['’]t|won['’]t|without|no)\b[^.;]{0,80}\bsponsor|\bsponsorship\b[^.;]{0,40}\b(not|unavailable)\b/i.test(text)],
    ["clearance", "Asks for a security clearance", (text) => /\b(security|secret|ts\/sci|government|public trust) clearance\b/i.test(text) && !/\b(no|not)\b[^.;]{0,45}\b(required|needed|necessary)\b/i.test(text)],
    ["commission", "Pay is commission only", (text) => /\b(100%|straight|fully|purely) commission\b|\bcommission[- ](only|based (pay|compensation|role|position))\b/i.test(text) && !/\bnot (a )?(100% |straight )?commission|\b(base (salary|pay)|salary|hourly( rate| pay)?)\b[^.;]{0,40}(\+|\b(plus|and|with)\b)[^.;]{0,40}\bcommission/i.test(text)],
    ["graduation", "Only for a set graduation window", (text) => /\bgraduat(e|es|ed|ing|ion)\b[^.;]{0,60}\b20\d\d\b/i.test(text)],
    ["closed", "This listing says it is closed", (text) => /\b(no longer (accepting|open|available)|(position|job|posting|role) (has been|is) (now )?(filled|closed))\b/i.test(text)],
  ];
  const LICENCE = /\b(CPA|CFA|CFP|CTP|FRM|SIE|Series (?:\d{1,2})(?:(?:\s*(?:,|and|or|&|\/)\s*)+\d{1,2})*)\b/;

  function parseWarnings(sentences, raw, now) {
    const found = [];
    for (const [kind, text, test] of WARNINGS) {
      const hit = sentences.find((sentence) => test(sentence.text));
      if (hit) found.push({ kind, text, source: shorten(hit.text) });
    }
    const licence = sentences.find(({ text, line }) => {
      const match = LICENCE.exec(text);
      return match && (line.section || /\b(licen[cs]e|certif|required|must|obtain|preferred)/i.test(text));
    });
    if (licence) {
      const wish = isPreferred(licence.text, licence.text.search(LICENCE), licence.line.section);
      found.push({ kind: "licence", text: `Mentions a licence or certificate: ${LICENCE.exec(licence.text)[1]}${wish ? " (preferred)" : ""}`, source: shorten(licence.text), preferred: wish });
    }
    const until = raw.posting?.validThrough ? new Date(raw.posting.validThrough) : null;
    // A date without a time lasts to the end of that day.
    if (until && Number.isFinite(until.getTime()) && until.getTime() + 36 * 3600 * 1000 < now) {
      found.push({ kind: "closed", text: `This listing expired on ${until.toLocaleDateString("en-US", { timeZone: "UTC" })}`, source: "Job data in the page" });
    }
    return found;
  }

  // ---------- everything ----------

  // raw: what content/jobReader.js returned. Gives facts only; an empty value means "Not listed".
  function parse(raw, now = Date.now()) {
    const lines = sectioned(raw.lines || []);
    const sentences = lines.flatMap((line) => sentencesOf(line.text).map((text) => ({ text, line })));
    const title = raw.title || raw.posting?.title || "";
    const places = (raw.locations?.length ? raw.locations : raw.posting?.locations || []).flatMap((place) => place.split(/\s*;\s*/)).filter(Boolean);
    return {
      title,
      company: raw.company || raw.posting?.company || raw.fallbackCompany || "",
      places: [...new Set(places)],
      arrangement: parseArrangement(sentences, raw, places),
      salaries: parseSalary(lines, raw),
      years: parseYears(sentences, raw, title),
      internships: parseInternships(sentences),
      qualifications: parseQualifications(lines),
      requirements: parseRequirements(sentences),
      duties: parseDuties(sentences),
      warnings: parseWarnings(sentences, raw, now),
    };
  }

  // "$70,000 - $85,000 a year", or "$35 an hour (about $72,800 a year)".
  function salaryText(salary) {
    const money = (value) => new Intl.NumberFormat("en-US", {
      style: "currency", currency: salary.currency, maximumFractionDigits: Number.isInteger(value) || value >= 1000 ? 0 : 2, minimumFractionDigits: Number.isInteger(value) || value >= 1000 ? 0 : 2,
    }).format(value);
    const range = (min, max) => (min === max ? money(min) : `${money(min)} - ${money(max)}`);
    const estimate = salary.estimated ? ` (estimate: ${range(salary.yearlyMin, salary.yearlyMax)} a year)` : "";
    return `${range(salary.min, salary.max)} ${salary.period === "hour" ? "an hour" : `a ${salary.period}`}${estimate}`;
  }

  JAH.jobReview = { parse, salaryText };
})();
