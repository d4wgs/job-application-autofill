// Scores a reviewed job from 1 to 100 against your job review preferences.
// Plain functions only: no page access and no storage, so they are easy to test.
// Anything the listing or your preferences do not say is left out, never counted against
// the job, and the rest is scaled up to 100.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // Whether you could do the work (experience, requirements, kind of work) is 80 of the 100 points.
  const WEIGHTS = { experience: 30, skills: 30, role: 20, salary: 10, location: 10 };
  const DEALBREAKER_CAP = 20;
  // More than two years short stays below "Maybe", however good the rest is.
  const FAR_SHORT_CAP = 49;
  // Work that has next to nothing to do with yours: good pay and a good place do not make up for it.
  const UNRELATED_CAP = 30;
  // Fewer requirements that can be compared than this say less, so they weigh less.
  const ENOUGH = 4;
  // How close is "strong" and "close" for one requirement.
  const STRONG = 0.75;
  const CLOSE = 0.4;
  // An average closeness as a share of the points. Nobody meets every line, so 0.9 is full; almost
  // anything is a little related, so 0.25 is nothing.
  const share = (average) => Math.min(1, Math.max(0, (average - 0.25) / 0.65));
  const LABELS = [[75, "Worth applying"], [50, "Maybe"], [0, "Probably skip"]];

  const linesOf = (text) => String(text || "").split(/[\n;]+/).map((line) => line.trim()).filter(Boolean);
  const numberOf = (text) => (text === "" || text === undefined || text === null ? null : Number(text));
  const plural = (count) => `${count} ${count === 1 ? "year" : "years"}`;
  const money = (value) => `$${Math.round(value).toLocaleString("en-US")}`;
  const joined = (names, max = 12) => names.slice(0, max).join(", ") + (names.length > max ? ` and ${names.length - max} more` : "");
  const unknown = (reason) => ({ fit: null, reason });

  // ---------- experience ----------

  // Years a title usually means, for listings that give none. A guess, so it counts for half.
  const LEVELS = [
    [/\b(chief|c[ftoe]o|(?<!\bvice[- ])president|(managing |executive |senior )?director|head of|principal|partner)\b/i, 8, "a senior leader"],
    [/\b(vp|vice[- ]president|avp|manager|staff(?! (accountant|auditor))|lead|controller|supervisor)\b/i, 5, "several years of experience"],
    [/\b(senior|sr|iii|iv)\b/i, 4, "several years of experience"],
    [/\b(junior|jr|entry|trainee|graduate|new grad|campus|early career|rotational|assistant)\b|\b(analyst|associate|specialist) (i|1)\b/i, 0, "someone early in their career"],
  ];

  function scoreExperience(job, have) {
    const need = job.years.min;
    if (need === null || need === undefined) {
      const level = LEVELS.find(([pattern]) => pattern.test(job.title));
      if (!level || have === null) return unknown("The listing does not give required years");
      const gap = level[1] - have;
      return { fit: gap <= 0.25 ? 1 : gap <= 2 ? 0.5 : 0.15, weight: WEIGHTS.experience / 2, reason: `No years are given, but the title suggests ${level[2]}. You have ${plural(have)}` };
    }
    if (have === null) return unknown("Add your years of experience in settings");
    const asks = job.years.text === "Entry level" ? "Entry level" : `Asks for ${job.years.text}`;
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

  // ---------- requirements ----------

  // Each requirement is compared with your skills, past work and education by what it means
  // (fit.js), so "settling trades" and "Tableau" get credit from reconciling cash and Power BI.
  function scoreSkills(job, me) {
    if (!me.known) return unknown("Add your skills, work experience or education in settings");
    const compared = (job.requirements || []).map(({ text, weight }) => ({ weight, ...JAH.fit.requirement(text, me) })).filter((item) => item.matches)
      // Nearly every listing asks for a degree, so having one says less.
      .map((item) => (item.isDegree ? { ...item, weight: item.weight / 2 } : item));
    if (!compared.length) return unknown("None of the listing's requirements could be compared with your background");
    const count = (test) => compared.filter((item) => test(item.fit)).length;
    const strong = count((fit) => fit >= STRONG);
    const close = count((fit) => fit >= CLOSE && fit < STRONG);
    const average = compared.reduce((sum, item) => sum + item.weight * item.fit, 0) / compared.reduce((sum, item) => sum + item.weight, 0);

    const ideas = new Map();
    for (const match of compared.flatMap((item) => item.matches)) if (!ideas.has(match.name)) ideas.set(match.name, match);
    const all = [...ideas.values()];
    const near = all.filter((item) => item.fit >= CLOSE && item.fit < STRONG);
    // A part of a line you meet anyway ("Tableau or Power BI") is not a gap.
    const met = new Set(compared.filter((item) => item.fit >= STRONG).flatMap((item) => item.matches.map((match) => match.name)));
    return {
      fit: share(average),
      weight: Math.round(WEIGHTS.skills * Math.min(1, compared.length / ENOUGH)),
      reason: `Of ${compared.length} ${compared.length === 1 ? "requirement" : "requirements"} that can be compared, you meet ${strong}${close ? ` and are close on ${close}` : ""}`,
      details: [
        ["Strong", all.filter((item) => item.fit >= STRONG).map((item) => item.name)],
        ["Close", near.map((item) => (item.via && item.via !== item.name ? `${item.name} (from ${item.via})` : item.name))],
        ["Gaps", all.filter((item) => item.fit < CLOSE && !met.has(item.name)).map((item) => item.name)],
      ].filter(([, names]) => names.length).map(([label, names]) => `${label}: ${joined(names, 8)}`),
    };
  }

  // ---------- kind of work ----------

  // Words that say nothing about the kind of work.
  const GENERIC = new Set(["analyst", "associate", "senior", "junior", "sr", "jr", "staff", "lead", "specialist", "entry", "level", "new", "grad", "graduate", "i", "ii", "iii", "of", "the", "for", "in", "program", "intern", "manager", "coordinator", "assistant", "operations"]);
  const titleWords = (text) => text.toLowerCase()
    .replace(/fp\s*&\s*a\b/g, "financial planning analysis")
    .replace(/[^\p{L}\d]+/gu, " ").split(" ").filter((word) => word && word !== "and");

  // How close the title is to one of your target titles: the same words, or the same kind of work.
  function titleFit(job, prefs) {
    const targets = linesOf(prefs.titles);
    if (!targets.length || !job.title) return null;
    const title = titleWords(job.title);
    const has = new Set(title);
    let best = { fit: 0, reason: "The title is unlike your target titles" };
    for (const target of targets) {
      const words = titleWords(target);
      if (!words.length) continue;
      const related = JAH.fit.titles(target, job.title);
      const result = ` ${title.join(" ")} `.includes(` ${words.join(" ")} `) ? { fit: 1, reason: `The title contains your target "${target}"` }
        : words.every((word) => has.has(word)) ? { fit: 0.95, reason: `The title has every word of your target "${target}"` }
        : related >= 0.45 ? { fit: Math.min(0.9, related), reason: `The title is close to your target "${target}"` }
        : words.some((word) => has.has(word) && !GENERIC.has(word)) ? { fit: 0.4, reason: `The title shares a word with your target "${target}"` }
        : null;
      if (result && result.fit > best.fit) best = result;
    }
    return best;
  }

  function scoreRole(job, prefs, me) {
    const title = titleFit(job, prefs);
    const work = me.known ? JAH.fit.work(job.title, job.duties || [], me) : null;
    if (!title && !work) return unknown(!job.title ? "The listing's job title was not found" : "Add your target job titles in settings");
    const workFit = work && share(work.fit);
    const names = (items) => joined(items.slice(0, 5).map((item) => item.name));
    const like = work ? work.matches.filter((item) => item.fit >= CLOSE) : [];
    const unlike = work ? work.matches.filter((item) => item.fit < CLOSE) : [];
    return {
      fit: !work ? title.fit : !title ? workFit : 0.6 * workFit + 0.4 * title.fit,
      reason: title ? title.reason : "How close the work is to what you have done",
      details: [like.length ? `Work like yours: ${names(like)}` : "", unlike.length ? `Different from yours: ${names(unlike)}` : ""].filter(Boolean),
    };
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
    let abroad = false; // right after a foreign place: the CA of "Toronto, ON, CA" is Canada
    const pieces = text
      .replace(/\b([A-Z]{2})-(?=\p{L})/gu, "$1, ").replace(/-([A-Z]{2})\b/g, ", $1")
      .split(/[,;|/()]|\s+or\s+|\s[-–—]\s/).map((piece) => piece.trim().replace(/^(or|and)\s+/, "").replace(/\s+\d{5}(-\d{4})?$/, "").trim());
    for (const piece of pieces) {
      if (!piece || /\d|\bremote\b|\bhybrid\b|\bon-?site\b/i.test(piece)) continue;
      const lower = piece.toLowerCase().replace(/\bstate$/, "").trim();
      if (US.test(piece)) {
        abroad = false;
        if (open) open.us = true;
        else if (!places.length && !pending) places.push({ city: "", state: "", us: true });
        open = null;
        continue;
      }
      if (abroad && /^[A-Z]{2}$/.test(piece)) continue;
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
        abroad = true;
        if (open) open.us = false;
        else places.push({ city: "", state: "", us: false, name: piece });
        open = null;
        continue;
      }
      const city = cityName(piece);
      if (!city) continue;
      abroad = false;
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

  function isUnrelated(parts) {
    const about = parts.filter((part) => (part.key === "skills" || part.key === "role") && part.fit !== null);
    return about.length === 2 && about.every((part) => part.fit < 0.15);
  }

  function total(parts, isCapped) {
    const used = parts.filter((part) => part.fit !== null);
    if (used.length < 2 || !used.some((part) => part.key === "experience" || part.key === "skills")) return null;
    const share = used.reduce((sum, part) => sum + part.weight * part.fit, 0) / used.reduce((sum, part) => sum + part.weight, 0);
    const score = Math.min(100, Math.max(1, Math.round(share * 100)));
    return Math.min(score, isCapped ? DEALBREAKER_CAP : 100, used.some((part) => part.farShort) ? FAR_SHORT_CAP : 100, isUnrelated(parts) ? UNRELATED_CAP : 100);
  }

  // job: from jobReview.parse. prefs: the saved `review` section. saved: storage.getData(), for your
  // jobs, school and role profiles; all of it stays in the extension.
  function score(job, review, saved = {}) {
    // No target titles saved: the names of your role profiles.
    const prefs = { ...review, titles: review.titles?.trim() || (saved.roleProfiles || []).map((role) => role.name).join("\n") };
    const me = JAH.fit.background(prefs, saved);
    const place = checkPlaces(job, prefs);
    const arrangement = checkArrangement(job, prefs);
    const salary = checkSalary(job, prefs);
    const { have, other } = yearsFor(job, prefs);

    const part = (key, name, result) => ({ key, name, weight: WEIGHTS[key], details: [], ...result });
    const partsFor = (years) => [
      part("experience", "Experience", scoreExperience(job, years)),
      part("skills", "Requirements", scoreSkills(job, me)),
      part("role", "Kind of work", scoreRole(job, prefs, me)),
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
      unrelated: isUnrelated(parts),
      // Off your list, but not something you chose as a dealbreaker.
      placeWarning: place.fits === false && !prefs.stopPlace ? place.why : "",
    };
  }

  JAH.jobScore = { score, yearsFromJobs, placesIn };
})();
