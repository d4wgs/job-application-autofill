// Scores a reviewed job from 1 to 100 against your job review preferences.
// Plain functions only: no page access and no storage, so they are easy to test.
// Anything the listing or your preferences do not say is left out, never counted against
// the job, and the rest is scaled up to 100.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // Tuned for listings already filtered by job type, seniority and work arrangement, with
  // titles picked by eye. Role and location then say little; experience and skills decide.
  const WEIGHTS = { experience: 35, skills: 35, salary: 15, location: 10, role: 5 };
  const DEALBREAKER_CAP = 20;
  // More than two years short stays below "Maybe", however good the rest is.
  const FAR_SHORT_CAP = 49;
  // Fewer recognised skills than this say less, so they weigh less.
  const ENOUGH_SKILLS = 4;
  const LABELS = [[75, "Worth applying"], [50, "Maybe"], [0, "Probably skip"]];

  const linesOf = (text) => String(text || "").split(/[\n;]+/).map((line) => line.trim()).filter(Boolean);
  const numberOf = (text) => (text === "" || text === undefined || text === null ? null : Number(text));
  const plural = (count) => `${count} ${count === 1 ? "year" : "years"}`;
  const money = (value) => `$${Math.round(value).toLocaleString("en-US")}`;
  const joined = (names, max = 12) => names.slice(0, max).join(", ") + (names.length > max ? ` and ${names.length - max} more` : "");
  const unknown = (reason) => ({ fit: null, reason });

  // ---------- experience ----------

  function scoreExperience(job, have) {
    const need = job.years.min;
    if (need === null || need === undefined) return unknown("The listing does not give required years");
    if (have === null) return unknown("Add your years of experience in settings");
    const asks = need === 0 ? (job.years.text === "Entry level" ? "Entry level" : `Asks for ${job.years.text}`) : `Asks for ${job.years.text}`;
    const short = Math.round((need - have) * 100) / 100;
    // Up to three months short counts as meeting it.
    const fit = short <= 0.25 ? 1 : short <= 1 ? 0.8 : short <= 2 ? 0.4 : 0.1;
    return { fit, farShort: short > 2, reason: `${asks}, you have ${plural(have)}` };
  }

  // Which of your two year counts this listing uses. When it does not say whether
  // internships count, the lower one is used and the other score is shown beside it.
  function yearsFor(job, prefs) {
    const without = numberOf(prefs.yearsWithout);
    const withInterns = numberOf(prefs.yearsWith);
    if (job.internships.value === "Yes") return { have: withInterns ?? without, other: null };
    if (job.internships.value === "No") return { have: without, other: null };
    return { have: without ?? withInterns, other: without !== null && withInterns !== null && withInterns > without ? withInterns : null };
  }

  // Years worked, from saved jobs. Overlapping jobs count once. A suggestion only.
  const INTERNSHIP = /\b(intern|internship|co-?op|extern|externship|summer analyst|summer associate)\b/i;
  function yearsFromJobs(jobs, now = new Date()) {
    const thisMonth = now.getFullYear() * 12 + now.getMonth();
    const monthOf = (text) => (/^\d{4}-\d{2}$/.test(text || "") ? Number(text.slice(0, 4)) * 12 + Number(text.slice(5)) - 1 : null);
    const all = new Set();
    const regular = new Set();
    for (const job of jobs) {
      const from = monthOf(job.startDate);
      const to = job.current ? thisMonth : monthOf(job.endDate);
      if (from === null || to === null) continue;
      for (let month = from; month <= Math.min(to, thisMonth); month += 1) {
        all.add(month);
        if (!INTERNSHIP.test(job.jobTitle)) regular.add(month);
      }
    }
    const years = (months) => Math.round((months.size / 12) * 10) / 10;
    return { without: years(regular), with: years(all) };
  }

  // ---------- skills ----------

  // "Degree in Accounting or Statistics" names subjects of study, not skills.
  const ABOUT_DEGREE = /\b(bachelor|master['’]?s|degree|majors?|majoring|mba|undergraduate|pursuing|coursework)\b/i;
  const ALTERNATIVES = /\bor\b|\bsuch as\b|\be\.?g\b|\bsimilar\b|\bequivalent\b|\blike\b|\//i;

  // The parts of a sentence that list alternatives. "Excel, SQL and either Tableau or Power BI":
  // only the last two are. After "such as" or "like", everything is an example.
  function alternativesIn(text) {
    const examples = /\bsuch as\b|\be\.?g\b|\blike\b/i.exec(text);
    const before = examples ? text.slice(0, examples.index) : text;
    const parts = before.split(/\band\b(?!\s*\/\s*or\b)|;/i).filter((part) => ALTERNATIVES.test(part));
    return examples ? parts.concat(text.slice(examples.index)) : parts;
  }

  function skillsIn(requirements, mine) {
    const found = new Map(); // name -> weight: 2 required, 1 preferred or only mentioned
    for (const { text, weight } of requirements) {
      let here = JAH.skills.find(text, mine.own);
      if (ABOUT_DEGREE.test(text)) here = here.filter((skill) => skill.tool);
      // "Tableau or Power BI": knowing one of them is enough.
      const excused = new Set();
      for (const group of alternativesIn(text)) {
        const tools = JAH.skills.find(group, mine.own).filter((skill) => skill.tool);
        if (tools.some((skill) => mine.covered.has(skill.name))) for (const { name } of tools) if (!mine.covered.has(name)) excused.add(name);
      }
      here = here.filter((skill) => !excused.has(skill.name));
      for (const { name } of here) found.set(name, Math.max(found.get(name) || 0, weight));
    }
    return found;
  }

  function scoreSkills(job, prefs) {
    const mine = JAH.skills.readList(prefs.skills);
    if (!mine.covered.size) return unknown("Add your skills in settings");
    const found = [...skillsIn(job.requirements || [], mine)];
    if (!found.length) return unknown("No skills from the list were recognised in the listing");
    const matched = found.filter(([name]) => mine.covered.has(name));
    const missing = found.filter(([name]) => !mine.covered.has(name));
    const sum = (items) => items.reduce((total, [, weight]) => total + weight, 0);
    const names = (items) => items.map(([name]) => name);
    return {
      fit: sum(matched) / sum(found),
      weight: Math.round(WEIGHTS.skills * Math.min(1, found.length / ENOUGH_SKILLS)),
      reason: `You have ${matched.length} of the ${found.length} skills recognised`,
      details: [
        matched.length ? `You have: ${joined(names(matched))}` : "",
        missing.length ? `Missing: ${joined(names(missing))}` : "",
      ].filter(Boolean),
    };
  }

  // ---------- role ----------

  // Words that say nothing about the kind of work.
  const GENERIC = new Set(["analyst", "associate", "senior", "junior", "sr", "jr", "staff", "lead", "specialist", "entry", "level", "new", "grad", "graduate", "i", "ii", "iii", "of", "the", "for", "in", "program", "intern"]);
  const titleWords = (text) => text.toLowerCase()
    .replace(/fp\s*&\s*a\b/g, "financial planning analysis")
    .replace(/[^\p{L}\d]+/gu, " ").split(" ").filter((word) => word && word !== "and");

  function scoreRole(job, prefs) {
    const targets = linesOf(prefs.titles);
    if (!targets.length) return unknown("Add your target job titles in settings");
    if (!job.title) return unknown("The listing's job title was not found");
    const title = titleWords(job.title);
    const has = new Set(title);
    let best = { fit: 0, reason: "The title matches none of your target titles" };
    for (const target of targets) {
      const words = titleWords(target);
      if (!words.length) continue;
      const shared = words.filter((word) => has.has(word) && !GENERIC.has(word));
      const result = ` ${title.join(" ")} `.includes(` ${words.join(" ")} `) ? { fit: 1, reason: `The title contains your target "${target}"` }
        : words.every((word) => has.has(word)) ? { fit: 0.8, reason: `The title has every word of your target "${target}"` }
        : shared.length ? { fit: 0.4, reason: `The title shares "${shared.join(" ")}" with your target "${target}"` }
        : null;
      if (result && result.fit > best.fit) best = result;
    }
    return best;
  }

  // ---------- places ----------

  const STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
    DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
    KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
    NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
    PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
    VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  };
  const STATE_NAMES = Object.fromEntries(Object.entries(STATES).map(([code, name]) => [name.toLowerCase(), code]));
  const BOTH = new Set(["new york", "washington"]); // a city and a state
  const US = /^(the )?(united states( of america)?|u\.?s\.?a?\.?)$/i;
  // Other countries and Canadian provinces: enough to tell that a place is not in the US.
  const ABROAD = /^(canada|united kingdom|uk|england|scotland|ireland|india|singapore|hong kong|china|japan|australia|germany|france|netherlands|spain|italy|poland|switzerland|luxembourg|mexico|brazil|philippines|israel|united arab emirates|on|bc|qc|ab|ontario|quebec|british columbia|alberta)$/i;
  const cityName = (text) => {
    const name = text.toLowerCase().replace(/\b(greater|metro(politan)?( area)?|city|area|downtown)\b/g, " ").replace(/\bst\.?\s/g, "saint ").replace(/[^\p{L}]+/gu, " ").trim();
    return name === "nyc" || name === "manhattan" ? "new york" : name;
  };

  // "New York, NY; Chicago" -> [{ city, state, us }]. Unclear pieces keep an empty state.
  function placesIn(text) {
    const places = [];
    let open = null; // the last city, while it still has no state
    let pending = ""; // a state named before its city: "US-NY-New York"
    const pieces = text
      .replace(/\b([A-Z]{2})-(?=\p{L})/gu, "$1, ").replace(/-([A-Z]{2})\b/g, ", $1")
      .split(/[,;|/()]|\s+or\s+|\s[-–—]\s/).map((piece) => piece.trim().replace(/^(or|and)\s+/, "").replace(/\s+\d{5}(-\d{4})?$/, "").trim());
    for (const piece of pieces) {
      if (!piece || /\d|\bremote\b|\bhybrid\b|\bon-?site\b/i.test(piece)) continue;
      const lower = piece.toLowerCase().replace(/\bstate$/, "").trim();
      if (US.test(piece)) {
        if (open) open.us = true;
        else if (!places.length && !pending) places.push({ city: "", state: "", us: true });
        open = null;
        continue;
      }
      const state = (/^[A-Z]{2}$/.test(piece) || /^d\.c\.$/i.test(piece)) ? (STATES[piece] ? piece : /^d/i.test(piece) ? "DC" : "") : STATE_NAMES[lower] || "";
      if (state && (open || !BOTH.has(lower))) {
        if (open) Object.assign(open, { state, us: true });
        else {
          pending = state;
          places.push({ city: "", state, us: true });
        }
        open = null;
        continue;
      }
      if (ABROAD.test(piece)) {
        if (open) open.us = false;
        else places.push({ city: "", state: "", us: false, name: piece });
        open = null;
        continue;
      }
      const city = cityName(piece);
      if (!city) continue;
      const place = { city, state: pending, us: pending ? true : null };
      if (pending) places.pop();
      places.push(place);
      // A state may still follow; one that came first is kept unless it does.
      open = place;
      pending = "";
    }
    // "US-NY-New York": the country on its own adds nothing once a place is known.
    const exact = places.filter((place) => place.city || place.state);
    return exact.length ? exact : places;
  }

  // true, false, or null when it cannot be told.
  function placeFits(place, accepted) {
    for (const want of accepted) {
      if (want.city ? want.city === place.city && (!want.state || !place.state || want.state === place.state) && place.us !== false
        : want.state ? want.state === place.state
        : want.us && place.us === true) return true;
    }
    if (place.us === false) return false;
    // Only "United States", or a bare name that may not be a place at all.
    if (!place.city && !place.state) return null;
    if (!place.state && place.us === null) return null;
    // "Texas" alone may still be Dallas.
    if (!place.city && accepted.some((want) => want.city && (!want.state || want.state === place.state))) return null;
    return false;
  }

  function checkPlaces(job, prefs) {
    const accepted = linesOf(prefs.places).flatMap(placesIn);
    // A job you may do from home can be anywhere.
    if (!accepted.length || (prefs.remote && /Remote/.test(job.arrangement.value))) return { fits: null, why: "" };
    const where = joined(job.places, 5);
    const matches = job.places.filter((text) => placesIn(text).some((place) => placeFits(place, accepted) === true));
    if (matches.length) return { fits: true, why: `On your list of places: ${joined(matches, 5)}` };
    const results = job.places.flatMap(placesIn).map((place) => placeFits(place, accepted));
    if (!results.length || results.includes(null)) return { fits: null, why: where ? `Could not tell whether this is on your list of places: ${where}` : "The listing's location was not found" };
    return { fits: false, why: `Not on your list of places: ${where}` };
  }

  function checkArrangement(job, prefs) {
    const accepted = [["onSite", "On-site"], ["hybrid", "Hybrid"], ["remote", "Remote"]].filter(([key]) => prefs[key]).map(([, name]) => name);
    if (!accepted.length) return { fits: null, why: "" };
    const value = job.arrangement.value;
    if (!value) return { fits: null, why: "The listing does not say remote, hybrid or on-site" };
    const fits = value === "Remote or on-site" ? accepted.includes("Remote") || accepted.includes("On-site") : accepted.includes(value);
    return { fits, why: `${value} work is ${fits ? "fine for you" : "not what you accept"}` };
  }

  function scoreLocation(place, arrangement) {
    const known = [place, arrangement].filter((item) => item.fits !== null);
    const reasons = [place.why, arrangement.why].filter(Boolean);
    if (!known.length) return unknown(reasons.join(". ") || "Add your places and work arrangements in settings");
    return { fit: known.every((item) => item.fits) ? 1 : 0, reason: known.map((item) => item.why).join(". "), details: [place, arrangement].filter((item) => item.fits === null && item.why).map((item) => item.why) };
  }

  // ---------- salary ----------

  function checkSalary(job, prefs) {
    const lowest = numberOf(prefs.salaryMin);
    const target = numberOf(prefs.salaryTarget);
    if (lowest === null && target === null) return { fits: null, ...unknown("Add your salary range in settings") };
    if (!job.salaries.length) return { fits: null, ...unknown("Salary is not listed") };
    const dollars = job.salaries.filter((salary) => salary.currency === "USD");
    if (!dollars.length) return { fits: null, ...unknown("The pay is not in US dollars") };

    // Several ranges by place: the one for a place you accept, else the highest.
    const accepted = linesOf(prefs.places).flatMap(placesIn);
    const mine = accepted.length ? dollars.filter((salary) => salary.label && placesIn(salary.label).some((place) => placeFits(place, accepted) === true)) : [];
    const pick = (mine.length ? mine : dollars).reduce((best, salary) => (salary.yearlyMax > best.yearlyMax ? salary : best));
    const top = pick.yearlyMax;
    const note = (pick.estimated ? " (yearly estimate)" : "") + (dollars.length > 1 ? (mine.length ? ` for ${pick.label}` : `, the highest of ${dollars.length} ranges`) : "");
    if (lowest !== null && top < lowest) return { fit: 0, fits: false, reason: `Pays up to ${money(top)}${note}, below your lowest of ${money(lowest)}` };

    // The top of a range rarely goes to a new hire, so the middle is what counts.
    const middle = (pick.yearlyMin + top) / 2;
    const say = (fit, text) => ({ fit, fits: true, reason: `${pick.yearlyMin === top ? "Pays" : "Middle of the range is"} ${money(middle)}${note}, ${text}` });
    if (lowest !== null && middle < lowest) return say(0.3, `below your lowest of ${money(lowest)}, but the top is ${money(top)}`);
    if (target === null || (lowest !== null && target <= lowest)) return say(1, `at or above your lowest of ${money(lowest)}`);
    if (middle >= target) return say(1, `at or above your target of ${money(target)}`);
    const from = lowest || 0;
    return say(0.5 + (0.5 * (middle - from)) / (target - from), `below your target of ${money(target)}`);
  }

  // ---------- everything ----------

  const labelFor = (score) => LABELS.find(([from]) => score >= from)[1];

  function total(parts, isCapped) {
    const used = parts.filter((part) => part.fit !== null);
    if (used.length < 2 || !used.some((part) => part.key === "experience" || part.key === "skills")) return null;
    const share = used.reduce((sum, part) => sum + part.weight * part.fit, 0) / used.reduce((sum, part) => sum + part.weight, 0);
    const score = Math.min(100, Math.max(1, Math.round(share * 100)));
    return Math.min(score, isCapped ? DEALBREAKER_CAP : 100, used.some((part) => part.farShort) ? FAR_SHORT_CAP : 100);
  }

  // job: from jobReview.parse. prefs: the saved `review` section.
  function score(job, prefs) {
    const place = checkPlaces(job, prefs);
    const arrangement = checkArrangement(job, prefs);
    const salary = checkSalary(job, prefs);
    const { have, other } = yearsFor(job, prefs);

    const part = (key, name, result) => ({ key, name, weight: WEIGHTS[key], details: [], ...result });
    const partsFor = (years) => [
      part("experience", "Experience", scoreExperience(job, years)),
      part("skills", "Skills", scoreSkills(job, prefs)),
      part("role", "Role", scoreRole(job, prefs)),
      part("salary", "Salary", salary),
      part("location", "Location", scoreLocation(place, arrangement)),
    ];
    const parts = partsFor(have).map((item) => ({ ...item, points: item.fit === null ? null : Math.round(item.weight * item.fit * 10) / 10 }));

    const fromListing = (kind) => job.warnings.find((item) => item.kind === kind && !item.preferred);
    const dealbreakers = [
      ["stopCommission", fromListing("commission")],
      ["stopSponsorship", fromListing("sponsorship")],
      ["stopClearance", fromListing("clearance")],
      ["stopLicence", fromListing("licence")],
      ["stopPlace", place.fits === false && { kind: "place", text: place.why, source: "" }],
      ["stopArrangement", arrangement.fits === false && { kind: "arrangement", text: arrangement.why, source: "" }],
      ["stopSalary", salary.fits === false && { kind: "salary", text: salary.reason, source: "" }],
    ].filter(([key, hit]) => prefs[key] && hit).map(([, hit]) => ({ kind: hit.kind, text: hit.text, source: hit.source }));

    const result = total(parts, dealbreakers.length);
    const known = parts.filter((item) => item.fit !== null);
    const usesOther = other !== null && known.some((item) => item.key === "experience");
    const otherScore = usesOther ? total(partsFor(other), dealbreakers.length) : null;
    return {
      score: result,
      label: result === null ? "" : labelFor(result),
      known: known.length,
      total: parts.length,
      parts,
      pointsUsed: Math.round(known.reduce((sum, item) => sum + item.points, 0) * 10) / 10,
      weightUsed: known.reduce((sum, item) => sum + item.weight, 0),
      withInternships: otherScore !== null && otherScore !== result ? { score: otherScore, years: other } : null,
      dealbreakers,
      farShort: parts.some((item) => item.farShort),
      // Off your list, but not something you chose as a dealbreaker.
      placeWarning: place.fits === false && !prefs.stopPlace ? place.why : "",
    };
  }

  JAH.jobScore = { score, yearsFromJobs, placesIn, WEIGHTS };
})();
