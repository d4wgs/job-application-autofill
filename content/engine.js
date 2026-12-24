// The fill engine: match, decide, fill, verify, report.
//
// It runs in two places:
//   in the web page: scan() looks at the fields, fill() writes and checks values
//   in the popup:    plan() decides which of your values goes where
// This way a page frame only ever receives the values it is about to use.
//
// Injected files can run more than once, so everything stays inside this function.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const VERIFY_DELAY_MS = 300;
  const DRIVERS = ["country", "postalCode", "state", "city"];

  // Waits until the page has stopped changing (no changes for `quietMs`, at most `limitMs`).
  function settle(quietMs = 250, limitMs = 1500) {
    return new Promise((resolve) => {
      let quiet;
      const done = () => { observer.disconnect(); clearTimeout(quiet); clearTimeout(limit); resolve(); };
      const observer = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(done, quietMs); });
      observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      quiet = setTimeout(done, quietMs);
      const limit = setTimeout(done, limitMs);
    });
  }
  const TEXT_TYPES = ["text", "email", "tel", "url", "number", "month", "textarea", "select"];
  const DATE_TYPES = ["date", "time", "datetime-local", "week"];

  let lastScan = null; // kept in the page between scan() and fill()

  // "What's your E-mail? *" -> "whats your e mail"
  // + # % < > = are kept so that "C++" and "C#" stay different.
  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/\((required|optional)\)/g, " ")
      .replace(/['’]/g, "")
      .replace(/[^\p{L}\p{N}+#%<>=]+/gu, " ")
      .trim()
      // "LinkedIn profile Optional": a hint shown after the label, not part of it.
      .replace(/ (optional|required)$/, "");
  }

  // "job[firstName]" -> "first name"
  function normalizeAttribute(text) {
    const last = String(text || "").split(/[[\]]+/).filter(Boolean).pop() || "";
    return normalize(last.replace(/([a-z])([A-Z])/g, "$1 $2"));
  }

  const matchesAny = (patterns, text) => patterns.some((pattern) => pattern.test(text));

  // ---------- matching ----------

  function keysFor(text) {
    if (!text) return [];
    return Object.entries(JAH.fieldMap.synonyms)
      .filter(([, words]) => words.includes(text))
      .map(([key]) => key);
  }

  function keyFromAutocomplete(value) {
    const tokens = String(value || "").toLowerCase().split(/\s+/);
    // A billing, shipping or work value may not be the one you saved.
    if (tokens.some((token) => ["billing", "shipping", "work", "fax"].includes(token))) return [];
    const key = JAH.fieldMap.autocomplete[tokens.filter((t) => t !== "webauthn").pop()];
    return key ? [key] : [];
  }

  // Looks in this order: autocomplete, label, ARIA label, name or id, placeholder.
  // Name, id and placeholder are only trusted when the field has no readable label.
  function matchKey(sources) {
    const label = normalize(sources.label);
    const aria = normalize(sources.aria);
    const found = [keyFromAutocomplete(sources.autocomplete), keysFor(label), keysFor(aria)];
    // iCIMS labels its phone type box only "Type"; its id ends in "PhoneType".
    if ((label || aria) === "type" && /(^| )phone type$/.test(normalizeAttribute(sources.id || sources.name))) {
      found.push(["phoneType"]);
    }
    if (!label && !aria) {
      found.push(keysFor(normalizeAttribute(sources.name)), keysFor(normalizeAttribute(sources.id)));
      found.push(keysFor(normalize(sources.placeholder)));
    }
    const keys = [...new Set(found.flat())];
    return { key: keys.length === 1 ? keys[0] : null, ambiguous: keys.length > 1 };
  }

  // Decides what to do with one field, using only what is on the page.
  function classify(field) {
    const map = JAH.fieldMap;
    const sources = field.sources;
    const nearby = [
      normalize(sources.label), normalize(sources.aria), normalize(field.group),
      normalize(field.description), normalize(sources.placeholder),
      normalizeAttribute(sources.name), normalizeAttribute(sources.id),
    ].join(" | ");
    const heading = normalize(field.heading);
    const review = (reason) => ({ status: "review", reason });

    const secretAutocomplete = /\b(cc-[a-z-]+|current-password|new-password)\b/;
    // Some sites (New York Life) mark every box "one-time-code" to stop browser autofill.
    // It only counts when the box has no label, or the label mentions a code or PIN.
    const labelText = normalize(sources.label) || normalize(sources.aria);
    const codeBox = /\bone-time-code\b/.test(sources.autocomplete || "") &&
      (!labelText || /\b(verify|verification|pin|token|otp|one time)\b/.test(labelText) ||
        (/\bcodes?\b/.test(labelText) && !/\b(zip|post|postal|country|area|dial|phone)\b/.test(labelText)));
    if (
      field.type === "password" ||
      secretAutocomplete.test(sources.autocomplete || "") || codeBox ||
      matchesAny(map.neverFill, nearby)
    ) {
      return review("Never filled: password, ID, payment or verification field.");
    }
    // Sensitive questions and consent boxes: filled only from your own settings
    // (Sensitive answers, and the "Tick terms and consent boxes" switch).
    const ready = () => {
      if (field.locked) return review("This field is disabled or read-only.");
      if (field.filled) return { status: "skipped", reason: "Already has a value." };
      return null;
    };
    if (matchesAny(map.sensitive, nearby) || matchesAny(map.sensitiveHeadings, heading)) {
      const question = normalize(sources.label) || normalize(sources.aria);
      let found = map.sensitiveKeys.find(([, pattern]) => pattern.test(question));
      // "Convicted by a military court?" is about a conviction, not military service.
      // (The background check and drug screen patterns already leave out questions about your record.)
      if (found && !["backgroundCheck", "drugScreen"].includes(found[0]) && matchesAny(map.neverAnswer, question)) found = null;
      if (found && map.sensitiveUnclear[found[0]]?.test(question)) {
        return review("Sensitive question worded so that your preset answer may not fit. Answer it yourself.");
      }
      // Only one-answer widgets: a "select all that apply" checkbox list is left for you.
      if (found && (field.type === "select" || TEXT_TYPES.includes(field.type) || (field.type === "checkbox" && field.canTick))) {
        return ready() || { status: "candidate", key: "sensitive." + found[0], question, sensitive: true };
      }
      if (!found && matchesAny(map.neverAnswer, nearby)) {
        return review("Sensitive question: salary, criminal history and date of birth are never filled. Answer it yourself.");
      }
      return review("Sensitive question with no preset answer. Add one under Sensitive answers in settings, or answer it yourself.");
    }
    if (matchesAny(map.consent, nearby)) {
      if (field.type === "checkbox" && field.canTick && !map.marketingOptIn.test(nearby)) {
        return ready() || { status: "candidate", key: "consent", question: "", consent: true };
      }
      return review("Consent or legal statement. Read it and decide yourself.");
    }
    if (field.review) return review(field.review);
    if (field.type === "radio" && !field.presetKey) return review("Radio buttons with no question text are not filled.");
    if (field.type === "file") {
      if (/\bcover\b/.test(nearby)) return review("Cover letters are not uploaded.");
      // Only a box whose visible title is clearly "Resume" or "CV" is ever filled.
      const titles = [sources.label, sources.aria, field.group].map(normalize);
      // iCIMS: a "Resume" section heading over "Please upload your resume (Max size: 5 MB)".
      if (/\bresume\b|\bcv\b/.test(normalize(sources.label))) titles.push(heading);
      if (titles.some((title) => map.resumeTitles.includes(title))) {
        if (field.locked) return review("This field is disabled.");
        if (field.filled) return { status: "skipped", reason: "A file is already attached." };
        return { status: "candidate", upload: "resume" };
      }
      if (/resume|\bcv\b|curriculum vitae/.test(nearby)) {
        return review("This file box is not clearly labeled Resume or CV. Attach your resume yourself.");
      }
      return review("File uploads are not supported.");
    }
    if (field.type === "custom") return review("A list that takes several choices. Choose them yourself.");
    if (DATE_TYPES.includes(field.type)) return review("Date pickers are not supported yet.");
    if (field.locked) return review("This field is disabled or read-only.");
    // A single checkbox is ticked only when a saved answer for its exact words is Yes.
    const supported = TEXT_TYPES.includes(field.type) || Boolean(field.presetKey) || (field.type === "checkbox" && field.canTick);
    if (field.filled) {
      // Never overwritten. If we know what it should hold, plan() compares it with your
      // profile: a resume parser (Workday, Lever, iCIMS) often puts in the wrong thing.
      const decision = supported ? matchField(field) : null;
      if (decision?.status === "candidate" && decision.key && !decision.otherSubject) return { ...decision, prefilled: true };
      return { status: "skipped", reason: "Already has a value." };
    }
    if (!supported) return review("Unsupported field type.");
    return matchField(field);
  }

  // Which of your values an empty (or pre-filled) supported field asks for.
  function matchField(field) {
    const map = JAH.fieldMap;
    const sources = field.sources;
    const heading = normalize(field.heading);
    const review = (reason) => ({ status: "review", reason });

    // A site adapter already knows what this is (for example "job 2, company").
    if (field.presetKey) {
      return { status: "candidate", key: field.presetKey, question: "", yearOnly: Boolean(field.yearOnly) };
    }

    // Placeholders and help text are left out: "you@company.com" says nothing about whose it is.
    const titles = [
      normalize(sources.label), normalize(sources.aria), normalize(field.group),
      normalizeAttribute(sources.name), normalizeAttribute(sources.id),
    ].join(" | ");
    const question = normalize(sources.label) || normalize(sources.aria);
    let { key, ambiguous } = matchKey(sources);
    let patternKey = null;
    if (!key && !ambiguous) {
      const patterned = Object.entries(map.questionPatterns || {}).filter(([, patterns]) => matchesAny(patterns, question));
      if (patterned.length === 1) patternKey = patterned[0][0];
    }
    // About someone else: only a saved answer for this exact question may be used.
    // ("Current company" is about you, even though it names a company, and so is
    // "Have you worked for <employer> before?", unless it also mentions a referral.)
    // "Have you worked for KPMG LLP?" or "...our outside auditor": another firm, not this employer.
    if (patternKey === "previouslyEmployed" && map.thirdPartyFirm.test(question)) {
      return review("This asks about working for another firm (an auditor or partner firm). Answer it yourself.");
    }
    const aboutYou = ["currentCompany", "currentTitle"].includes(key) ||
      (["previouslyEmployed", "howHeard"].includes(patternKey) &&
        !map.otherSubject.test(titles.replace(/\b(employer|employee|company)\b/g, " ")));
    if (!aboutYou && (map.otherSubject.test(titles) || map.otherSubjectHeadings.test(heading))) {
      return { status: "candidate", key: null, question, otherSubject: true };
    }
    if (ambiguous) return review("Could mean more than one thing.");
    return { status: "candidate", key: key || patternKey, question };
  }

  // ---------- deciding values (runs in the popup) ----------

  // Other spellings that are safe to look for in a dropdown.
  const COUNTRY_NAMES = [
    ["united states", "united states of america", "usa", "us", "u s", "u s a"],
    ["united kingdom", "uk", "great britain"],
  ];

  // The same answer to a standard self-identification question, as different sites word
  // it. Only these exact phrasings are treated as equal; nothing is guessed.
  const SAME_ANSWER = {
    veteran: [
      ["i am not a protected veteran", "not a protected veteran", "i am not a protected veteran.", "no, i am not a protected veteran"],
      ["i identify as one or more of the classifications of protected veteran", "protected veteran", "i am a protected veteran",
        "i identify as a protected veteran", "yes, i am a protected veteran", "identify as one or more of the classifications of protected veteran"],
      ["i am not a veteran", "not a veteran", "i am not a veteran.", "no, i am not a veteran", "no military service"],
    ],
    hispanic: [
      ["yes", "yes, i am hispanic or latino", "hispanic or latino", "i am hispanic or latino", "yes, hispanic or latino"],
      ["no", "no, i am not hispanic or latino", "not hispanic or latino", "i am not hispanic or latino", "no, not hispanic or latino"],
    ],
    gender: [
      ["male", "man", "i am male", "i identify as male", "i identify as a man"],
      ["female", "woman", "i am female", "i identify as female", "i identify as a woman"],
      ["non-binary", "nonbinary", "non binary", "i identify as non-binary"],
    ],
    // Standard EEO wordings. The "(Not Hispanic or Latino)" ones are only offered when
    // your Hispanic or Latino answer is No (see plan()).
    race: [
      ["asian", "asian (not hispanic or latino)", "asian (not hispanic or latino) (united states of america)", "asian (united states of america)"],
      ["white", "white (not hispanic or latino)", "white (not hispanic or latino) (united states of america)", "white (united states of america)"],
      ["black or african american", "black or african american (not hispanic or latino)",
        "black or african american (not hispanic or latino) (united states of america)", "black or african american (united states of america)"],
      ["american indian or alaska native", "american indian or alaska native (not hispanic or latino)",
        "american indian or alaska native (not hispanic or latino) (united states of america)", "american indian or alaska native (united states of america)"],
      ["native hawaiian or other pacific islander", "native hawaiian or other pacific islander (not hispanic or latino)",
        "native hawaiian or other pacific islander (not hispanic or latino) (united states of america)",
        "native hawaiian or other pacific islander (united states of america)"],
      ["two or more races", "two or more races (not hispanic or latino)", "two or more races (not hispanic or latino) (united states of america)",
        "two or more races (united states of america)"],
      ["hispanic or latino", "hispanic or latino (united states of america)"],
    ],
    // "Corporate Cellular" and plain "Phone" are left out on purpose.
    phoneType: [
      ["mobile", "cell", "cellular", "cell phone", "mobile phone", "cellular phone", "mobile cell", "personal cell", "personal mobile"],
      ["home", "home phone"],
    ],
    disability: [
      ["no", "no, i do not have a disability and have not had one in the past", "no, i don't have a disability and have not had one in the past",
        "no, i do not have a disability", "no, i don't have a disability", "i do not have a disability", "i don't have a disability"],
      ["yes", "yes, i have a disability (or previously had a disability)", "yes, i have a disability, or have had one in the past",
        "yes, i have a disability or have a history/record of having a disability", "yes, i have a disability", "i have a disability"],
    ],
    decline: [
      "i don't wish to answer", "i do not wish to answer", "i don't want to answer", "i do not want to answer",
      "decline to self identify", "declines to self-identify", "decline to self-identify", "declines to self identify",
      "i decline to self-identify", "i decline to self identify", "i choose not to disclose", "i choose not to self-identify",
      "prefer not to say", "prefer not to answer", "i prefer not to say", "i prefer not to answer", "decline to answer", "decline to state",
    ],
  };

  // "sensitive.veteran" → "veteran"
  const answerKey = (key) => (key && key.startsWith("sensitive.") ? key.split(".")[1] : key);

  function sameAnswers(key, value) {
    const wanted = normalize(value);
    const groups = [...(SAME_ANSWER[key] || []), ...(["veteran", "hispanic", "gender", "disability", "race"].includes(key) ? [SAME_ANSWER.decline] : [])];
    const group = groups.find((names) => names.some((name) => normalize(name) === wanted));
    return group ? group.filter((name) => normalize(name) !== wanted) : [];
  }

  const isNo = (key, value) => /^(no|n|false)$/i.test(String(value || "").trim()) || sameAnswers(key, value).includes("no");
  const isYesNo = (key, value) => /^(yes|y|true)$/i.test(String(value).trim()) || sameAnswers(key, value).includes("yes") || isNo(key, value);
  // A question that a Yes or No can answer: "Will you...", "Are you...", "Do you...".
  const YES_NO_QUESTION = /^(do|does|are|is|will|would|have|has|had|can|could|did|were|was|should|may)\b/;

  function alternatives(key, value) {
    const same = sameAnswers(key, value);
    if (same.length) {
      const extra = /^(yes|y|true)$/i.test(value) || same.includes("yes") ? ["Yes", "Y"] : /^(no|n|false)$/i.test(value) || same.includes("no") ? ["No", "N"] : [];
      return [...new Set([value, ...same, ...extra])];
    }
    if (/^(yes|y|true)$/i.test(value)) return [value, "Yes", "Y"];
    if (/^(no|n|false)$/i.test(value)) return [value, "No", "N"];
    if (key === "location") {
      // "Chicago, IL" also answers to "Chicago, Illinois" and "Chicago".
      const [city, state] = value.split(",").map((part) => part.trim());
      const pair = state && Object.entries(JAH.fieldMap.usStates).find(
        ([code, name]) => code.toLowerCase() === state.toLowerCase() || name.toLowerCase() === state.toLowerCase()
      );
      return [value, ...(pair ? [`${city}, ${pair[0]}`, `${city}, ${pair[1]}`] : []), city].filter(Boolean);
    }
    if (key === "countryPhoneCode" && /united states|\busa?\b|\+1\b/i.test(value) && !/canada/i.test(value)) {
      return [value, "United States of America (+1)"];
    }
    if (key === "country") {
      const group = COUNTRY_NAMES.find((names) => names.includes(normalize(value)));
      return group ? [value, ...group] : [value];
    }
    if (key !== "state") return [value];
    const wanted = value.toLowerCase();
    const pair = Object.entries(JAH.fieldMap.usStates).find(
      ([code, name]) => code.toLowerCase() === wanted || name.toLowerCase() === wanted
    );
    return pair ? pair : [value];
  }

  // Bullet points copied from a PDF often carry hard line breaks in the middle of a
  // bullet. If the text is a bullet list, a line that does not start with a bullet is
  // joined to the bullet above it. Text without bullets is left exactly as typed.
  const BULLET = /^\s*([•●▪◦·‣∙*–—-]|\d+[.)])\s+/;
  function joinWrappedBullets(text) {
    const lines = String(text).split(/\r?\n/);
    if (!lines.some((line) => BULLET.test(line))) return text;
    const out = [];
    for (const line of lines) {
      const last = out.length - 1;
      if (last >= 0 && line.trim() && !BULLET.test(line) && BULLET.test(out[last])) {
        out[last] = `${out[last].replace(/\s+$/, "")} ${line.trim()}`;
      } else {
        out.push(line);
      }
    }
    return out.join("\n");
  }

  // fields: from scan(). Returns { fills, results }.
  // Values made from others: full name, "City, State", your current job.
  function derivedValues(data) {
    const profile = data.profile || {};
    const jobs = data.experience || [];
    const current = jobs.find((job) => job.current) || jobs[0] || {};
    return {
      fullName: [profile.firstName, profile.lastName].map((part) => String(part || "").trim()).filter(Boolean).join(" "),
      location: [profile.city, profile.state].map((part) => String(part || "").trim()).filter(Boolean).join(", "),
      currentCompany: String(current.company || "").trim(),
      currentTitle: String(current.jobTitle || "").trim(),
    };
  }

  // Values a list must contain exactly. Anything else (your name, an address) is free
  // text: if a box suggests things as you type and none fits, what you typed stays.
  const LIST_KEYS = new Set(["country", "state", "degree", "school", "major", "howHeard", "phoneType", "countryPhoneCode", "previouslyEmployed"]);
  const isFreeText = (key) => Boolean(key) && !LIST_KEYS.has(key) && !/^(sensitive|consent)/.test(key);
  // Lists where a longer option is a different thing: "United States Minor Outlying
  // Islands" is not "United States", and another campus is not your school.
  const EXACT_KEYS = new Set(["country", "state", "school", "degree", "major"]);
  const needsExact = (key) => EXACT_KEYS.has(String(key || "").replace(/^education\./, ""));

  // The same phone number, however it is written. The box may add a country code, or
  // drop the one you saved ("+1 (312) 555-0100" shown as "(312) 555-0100").
  function samePhone(shown, wanted) {
    const digits = (text) => String(text || "").replace(/\D/g, "");
    const has = digits(shown), want = digits(wanted);
    if (!has || !want) return false;
    if (has.endsWith(want)) return true;
    const withCode = /^\s*\+/.test(String(wanted)) || (want.length === 11 && want[0] === "1");
    const national = has.replace(/^0+/, "");
    const dropped = want.length - national.length;
    return withCode && national.length >= 7 && dropped >= 1 && dropped <= 3 && want.endsWith(national);
  }

  // A box that already held something before Autofill: never changed, only compared with
  // what would have gone in. `fill` is that planned value, or undefined when there is none.
  function prefilledVerdict(field, fill) {
    const { index, label, required } = field;
    const verdict = (status, reason) => ({ index, label, required, status, reason });
    const current = String(field.current || "").trim();
    if (!current || !fill || typeof fill.value !== "string" || fill.value === "on") return verdict("skipped", "Already has a value.");
    const has = normalize(current);
    const wanted = [...new Set([fill.value, ...(fill.options || [])].map(normalize).filter(Boolean))];
    const same =
      wanted.some((text) => has === text || has.startsWith(text + " ")) ||
      (fill.freeText && wanted.some((text) => text.split(" ").every((word) => ` ${has} `.includes(` ${word} `)))) ||
      ((field.type === "tel" || fill.key === "phone") && samePhone(current, fill.value));
    if (same) return verdict("skipped", "Already has a value. It matches your profile.");
    // No values in the reason: results are kept for the popup, and they never hold your data.
    return verdict("review", `Already holds something different from your ${fill.fromAnswer ? "saved answer" : "profile"}. It was left as it is: check which is right.`);
  }

  function plan(fields, data, role) {
    const values = { ...data.profile, ...data.education, ...derivedValues(data) };
    const results = [];
    const fills = [];

    // Two boxes asking for the same thing in one form: we cannot tell them apart.
    const signature = (field) => `${field.formIndex}|${field.key || field.question}`;
    const counts = new Map();
    for (const field of fields) {
      if (field.status !== "candidate" || field.prefilled || field.otherSubject || field.consent || field.sensitive || !(field.key || field.question)) continue;
      counts.set(signature(field), (counts.get(signature(field)) || 0) + 1);
    }

    // One field's decision: what to fill (mine.fills) or why not (mine.results).
    const decide = (field, mine) => {
      const { index, label, required, type, key, question } = field;
      const report = (status, reason) => mine.results.push({ index, label, required, status, reason });

      if (field.status !== "candidate") {
        report(field.status, field.reason);
        return;
      }

      if (field.upload) {
        if (role.resume) mine.fills.push({ index, upload: field.upload });
        else report("review", "This role profile has no resume. Add one in settings.");
        return;
      }

      // Work experience and education blocks (from a site adapter).
      let guard = null;
      let fromProfile = "";
      let name = JAH.fieldMap.keyNames[key];
      if (key && key.startsWith("experience.")) {
        const [, position, part] = key.split(".");
        const job = (data.experience || [])[Number(position)];
        if (!job) {
          report("review", `You have no saved job ${Number(position) + 1}. Add it in settings or fill this yourself.`);
          return;
        }
        guard = { jobTitle: job.jobTitle, company: job.company };
        if (part === "current") {
          if (job.current) mine.fills.push({ index, value: "on", options: ["on"], guard });
          else report("skipped", "Not marked as your current job.");
          return;
        }
        if (part === "endDate" && job.current) {
          report("skipped", "Your current job has no end date.");
          return;
        }
        // A role profile may have its own bullet points for this job.
        const own = part === "description" ? String(role.jobDescriptions?.[job.id] || "").trim() : "";
        fromProfile = own || String(job[part] || "").trim();
        if (part === "description") fromProfile = joinWrappedBullets(fromProfile);
        name = `job ${Number(position) + 1} ${{ jobTitle: "title", company: "company", location: "location",
          startDate: "start date", endDate: "end date", description: "description" }[part] || part}`;
      } else if (key && key.startsWith("language.")) {
        const [, position, part] = key.split(".");
        const entry = (data.languages || [])[Number(position)];
        if (!entry) {
          report("review", `You have no saved language ${Number(position) + 1}. Add it in settings or fill this yourself.`);
          return;
        }
        guard = { language: entry.language };
        if (part === "fluent") {
          if (entry.fluent) mine.fills.push({ index, value: "on", options: ["on"], guard });
          else report("skipped", "Not marked as fluent in settings.");
          return;
        }
        fromProfile = String(entry[part] || "").trim();
        name = `language ${Number(position) + 1} ${part === "language" ? "name" : part + " level"}`;
      } else if (key === "consent") {
        if (data.preferences?.tickConsent) {
          mine.fills.push({ index, value: "on", options: ["on"], note: "Ticked because \"Tick terms and consent boxes\" is on. Read what you agreed to." });
        } else {
          report("review", "Consent or legal statement. Read it and tick it yourself, or turn on \"Tick terms and consent boxes\" in settings.");
        }
        return;
      } else if (key && key.startsWith("sensitive.")) {
        const part = key.split(".")[1];
        fromProfile = String(data.sensitive?.[part] || "").trim();
        name = JAH.fieldMap.keyNames[part] || part;
        if (!fromProfile) {
          report("review", `Sensitive question. Your Sensitive answers have no ${name}. Add one in settings, or answer it yourself.`);
          return;
        }
      } else if (key && key.startsWith("education.")) {
        const part = key.split(".")[1];
        fromProfile = String(data.education[part] || "").trim();
        guard = { school: data.education.school };
        name = JAH.fieldMap.keyNames[part] || part;
      } else if (key) {
        fromProfile = String(values[key] || "").trim();
      }

      // Saved answers count only for questions, not for repeated blocks.
      const saved = new Set(
        (guard || field.sensitive ? [] : role.answers)
          .filter((item) => question && normalize(item.question) === question && item.answer.trim())
          .map((item) => item.answer.trim())
      );
      const value = [...saved][0] || fromProfile;

      if (field.otherSubject && !saved.size) {
        report("review", "This may be about someone or something other than you.");
        return;
      }
      // "Have you worked here before?" about a company in your own work history.
      if (key === "previouslyEmployed" && !saved.size) {
        const companies = (data.experience || []).map((job) => normalize(job.company)).filter((text) => text.length > 2);
        if (companies.some((company) => ` ${question} `.includes(` ${company} `))) {
          report("review", "This company is in your work experience. Answer it yourself.");
          return;
        }
      }

      let problem = "";
      if (!value) {
        problem = key ? `Your profile has no ${name} yet.` : "No match in your profile or saved answers.";
      } else if (counts.get(signature(field)) > 1) {
        problem = "More than one box on this form asks for this.";
      } else if (saved.size > 1) {
        problem = "You have two different saved answers for this question.";
      } else if (saved.size && fromProfile && !saved.has(fromProfile)) {
        problem = "Your profile and a saved answer disagree.";
      } else if (
        (type === "email" && key && key !== "email") ||
        (type === "tel" && key && key !== "phone") ||
        (type === "url" && key && !["linkedinUrl", "websiteUrl"].includes(key))
      ) {
        problem = "The field type does not match its label.";
      } else if (/(^|\.)(graduationDate|startDate|endDate)$/.test(key || "") && type !== "month") {
        problem = "The page's date format is unknown.";
      } else if (type === "month" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
        problem = "Your saved value is not a month and year.";
      } else if (type === "number" && !/^-?\d+(\.\d+)?$/.test(value)) {
        problem = "Your saved value is not a number.";
      } else if (!["textarea", "select", "checkbox"].includes(type) && /[\r\n]/.test(value)) {
        problem = "Your answer has several lines but the box takes one.";
      } else if (field.maxLength > 0 && value.length > field.maxLength) {
        problem = `Your answer is longer than the ${field.maxLength} characters allowed.`;
      } else if (field.sensitive && type !== "select" && type !== "checkbox" && isYesNo(answerKey(key), value) && !YES_NO_QUESTION.test(question || "")) {
        // "Please indicate the type of sponsorship you will need": a Yes or No does not answer it.
        problem = "This asks for more than Yes or No. Answer it yourself.";
      }

      // One checkbox ("I am over 18", say): ticked only for a Yes answer.
      if (!problem && type === "checkbox") {
        const yes = /^(yes|y|true)$/i.test(value) || sameAnswers(answerKey(key), value).includes("yes");
        if (yes) {
          mine.fills.push({ index, key, value: "on", options: ["on"], fromAnswer: saved.size > 0,
            ...(field.sensitive && { note: "Sensitive: your preset answer was used. Check it." }) });
        }
        else report("skipped", "Your answer is not Yes, so the box is left unticked.");
        return;
      }

      let options = alternatives(answerKey(key), value);
      if (answerKey(key) === "race" && !isNo("hispanic", data.sensitive?.hispanic)) {
        // "Asian (Not Hispanic or Latino)" also says you are not Hispanic: only with a No answer to that.
        options = options.filter((option) => option === value || !normalize(option).includes("not hispanic"));
      }

      if (problem) report("review", problem);
      else {
        mine.fills.push({
          index, key, value, options, fromAnswer: saved.size > 0, freeText: isFreeText(key),
          ...(guard && { guard }),
          ...(field.sensitive && { note: "Sensitive: your preset answer was used. Check it." }),
        });
      }
    };

    for (const field of fields) {
      const mine = { fills: [], results: [] };
      decide(field, mine);
      if (field.prefilled) results.push(prefilledVerdict(field, mine.fills[0]));
      else { fills.push(...mine.fills); results.push(...mine.results); }
    }
    return { fills, results };
  }

  // ---------- running in the page ----------

  function pickAdapter() {
    const adapters = Object.values(JAH.adapters || {});
    // Specific adapters first; the generic one is the fallback.
    adapters.sort((a, b) => Number(Boolean(a.fallback)) - Number(Boolean(b.fallback)));
    return adapters.find((adapter) => adapter.matches(document, location));
  }

  // What a box holds now, as text ("" when it cannot be read as one value).
  function readCurrent(adapter, field) {
    try {
      return String((adapter.currentText ? adapter.currentText(field) : JAH.controls.currentText(field)) || "");
    } catch {
      return "";
    }
  }

  // Looks at the page. Returns plain data only (no page elements).
  function scan() {
    const adapter = pickAdapter();
    const fields = adapter.findFields(document);
    const scanId = crypto.randomUUID ? crypto.randomUUID() : String(Math.random());
    lastScan = { scanId, adapter, fields };

    const job = readJob(adapter);

    return {
      scanId,
      origin: location.origin,
      url: location.href,
      adapterId: adapter.id,
      adapterName: adapter.name || adapter.id,
      experimental: Boolean(adapter.experimental),
      job,
      blockedFrames: JAH.dom.crossOriginFrames(document),
      fields: fields.map((field, index) => {
        let decision = classify(field);
        if (decision.prefilled) {
          // What the box holds now, so the popup can compare it with your profile.
          const current = readCurrent(adapter, field);
          decision = current ? { ...decision, current: String(current).slice(0, 2000) } : { status: "skipped", reason: "Already has a value." };
        }
        return {
          index,
          label: field.label,
          type: field.type,
          required: field.required,
          maxLength: field.maxLength,
          formIndex: field.formIndex,
          ...decision,
        };
      }),
    };
  }

  // Job details only, for "Save to tracker" when Autofill was not used. Reads, never writes.
  function jobInfo() {
    const adapter = pickAdapter();
    return { adapterId: adapter.id, job: readJob(adapter) };
  }

  // Company and title: what the platform adapter knows first, then any blank
  // filled from the page's standard JobPosting description. A convenience only.
  function readJob(adapter) {
    const job = { company: "", title: "" };
    for (const read of [() => adapter.getJobInfo(document), () => JAH.dom.jobPosting(document)]) {
      try {
        const found = read() || {};
        for (const key of ["company", "title"]) {
          if (!job[key] && typeof found[key] === "string") job[key] = found[key].trim();
        }
      } catch {
        // Job details are a convenience only.
      }
    }
    return job;
  }

  // JSON-safe resume from the popup -> the file object the page needs.
  function decodeFile(file) {
    const binary = atob(file.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { name: file.name, mimeType: file.mimeType, size: bytes.length, bytes: bytes.buffer };
  }

  // fills: [{ index, value, options } or { index, upload }]
  // files: { resume: { name, mimeType, base64 } } (only sent to frames that need it)
  // Returns [{ index, status, reason }].
  async function fill(scanId, fills, files) {
    if (!lastScan || lastScan.scanId !== scanId) throw new Error("The page changed. Try again.");
    const { adapter, fields } = lastScan;
    const results = [];
    const attempted = [];
    // Site widgets (Workday dropdowns, say) are checked by their adapter.
    const fillable = (field) => (adapter.isFillable ? adapter.isFillable(field) : JAH.controls.isFillable(field));
    const filled = (field) => (adapter.isFilled ? adapter.isFilled(field) : JAH.controls.isFilled(field));

    // Extra safety: if the page tries to submit in reaction to a value, stop it.
    const blockSubmit = (event) => event.preventDefault();
    window.addEventListener("submit", blockSubmit, true);

    // Answers that make the page fill or change other boxes go first: country (changes
    // the address boxes), then ZIP (often fills city and state), then state, then city.
    // The resume goes before all of them: Lever and Ashby read it and rewrite other boxes,
    // and iCIMS sends the page when a file is chosen, losing anything typed before it.
    const rank = (fill) => (fill.upload ? -1 : Math.max(-1, DRIVERS.indexOf(fill.key)) + 1 || 50);
    const ordered = [...fills].sort((a, b) => rank(a) - rank(b));
    const answeredBefore = new Map(fields.map((field, index) => [index, field.filled]));

    try {
      for (const { index, key, value, options, upload, guard, note, freeText } of ordered) {
        const field = fields[index];
        field.freeText = Boolean(freeText);
        field.exact = needsExact(key);
        const report = (status, reason) => results.push({ index, status, reason });
        try {
          // Check again right before writing: the page or you may have changed it.
          // A box that was empty at the start but holds a value now was filled by the
          // page from an earlier answer (a ZIP code filling the city, say).
          const byPage = answeredBefore.get(index) === false && field.element?.isConnected && filled(field);
          if (byPage) {
            // Compared with what would have gone in, when the box can be read as one value.
            const now = !upload && typeof value === "string" ? readCurrent(adapter, field) : "";
            const verdict = now && prefilledVerdict({ index, type: field.type, current: now }, { key, value, options, freeText });
            const from = "The page filled this from another answer or your resume.";
            if (!verdict || verdict.reason === "Already has a value.") report("skipped", `${from} Check that it is right.`);
            else if (verdict.status === "skipped") report("skipped", `${from} It matches your profile.`);
            else report("review", `${from} It differs from your profile: check which is right.`);
          } else if (!fillable(field)) {
            report("review", "The field disappeared or became unavailable.");
          } else if (guard && adapter.blockAllows && !adapter.blockAllows(field, guard)) {
            report("review", "This block on the page holds a different entry. Check it yourself.");
          } else if (filled(field)) {
            report("skipped", upload ? "A file is already attached." : "Already has a value.");
          } else if (upload) {
            const file = files?.[upload] && decodeFile(files[upload]);
            if (!file) {
              report("review", "The resume file was not available.");
            } else if (!JAH.dom.acceptsFile(field.element, file)) {
              report("review", "This box does not accept PDF files.");
            } else {
              await adapter.fill(field, file);
              attempted.push({ index, field, wanted: file, upload: true });
              // Let the page read the file (and fill or clear other boxes) before going on.
              if (ordered.length > 1) await settle(1500, 5000);
            }
          } else {
            let wanted = value;
            if (field.type === "select") {
              wanted = adapter.findOption
                ? await adapter.findOption(field, options)
                : await JAH.controls.findOption(field, options);
            }
            if (wanted === null) {
              report("review", "No dropdown option matches your saved value.");
            } else {
              await adapter.fill(field, wanted);
              attempted.push({ index, field, wanted, note });
              // A choice may make the page fill, lock or redraw other boxes. Let it finish.
              if (field.type === "select" || DRIVERS.includes(fills.find((item) => item.index === index)?.key)) await settle();
            }
          }
        } catch (error) {
          if (error?.review) report("review", error.message);
          else report("failed", "Something went wrong while filling this field.");
        }
      }

      const pause = () => new Promise((resolve) => setTimeout(resolve, VERIFY_DELAY_MS));
      await pause();

      // Some forms (seen on an embedded Greenhouse form) clear every box once,
      // right after the first change. Try once more, but only where the box is
      // empty again, so nothing is ever overwritten.
      let retried = false;
      // One box that cannot be checked must not lose the results of all the others.
      const holds = async (field, wanted) => {
        try {
          return Boolean(await adapter.verify(field, wanted));
        } catch {
          return false;
        }
      };
      for (const { field, wanted, upload } of attempted) {
        if (upload || (await holds(field, wanted))) continue;
        try {
          if (fillable(field) && !filled(field)) {
            retried = true;
            await adapter.fill(field, wanted);
          }
        } catch {
          // The check below reports it.
        }
      }
      if (retried) await pause();

      for (const { index, field, wanted, upload, note } of attempted) {
        const stuck = await holds(field, wanted);
        // The value stayed, but the page itself may say it is not valid (a phone format, say).
        const complaint = stuck && !upload ? JAH.dom.pageComplaint(field.element) : null;
        if (complaint !== null) {
          results.push({ index, status: "review", reason: `Filled, but the page says this value is not valid${complaint ? `: "${complaint.replace(/[.!]+$/, "")}"` : ""}. Check it.` });
        } else if (stuck) results.push({ index, status: "filled", reason: note || "" });
        else if (!upload && field.element.isConnected && filled(field)) {
          results.push({ index, status: "review", reason: "The page changed this after another answer was filled. Check it." });
        } else if (upload) {
          results.push({ index, status: "review", reason: "Could not confirm the file attached. Check the form." });
        } else {
          results.push({ index, status: "failed", reason: "The page did not keep the value. Check this field." });
        }
      }
    } finally {
      window.removeEventListener("submit", blockSubmit, true);
    }
    return results;
  }

  // Runs before scan(): lets an adapter add repeated blocks (Workday "Add" for each saved job).
  async function prepare(counts) {
    const adapter = pickAdapter();
    if (!adapter.prepare) return { adapterId: adapter.id, added: 0 };
    try {
      return { adapterId: adapter.id, ...(await adapter.prepare(counts)) };
    } catch {
      return { adapterId: adapter.id, added: 0 };
    }
  }

  JAH.engine = { normalize, samePhone, normalizeAttribute, matchKey, classify, plan, scan, fill, jobInfo, prepare, joinWrappedBullets, pickAdapter };
})();
