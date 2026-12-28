// Degree and language-level lists: every employer words them differently
// ("Bachelors Degree", "BS/BA", "4 Year Degree", "5 - Fluent", "Full professional proficiency").
//
// pick(kind, value, options) finds the option that says the same as your saved value, by what it
// means rather than its spelling. It never claims more than you saved: a B.S. is not a B.A., a
// bachelor's is not a master's, and Advanced is not Fluent. Used only after an exact match failed.
// Pure functions.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const clean = (text) => String(text || "").toLowerCase().replace(/['’.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

  // ---------- degrees ----------

  // word -> [level, ...types]
  const DEGREE_WORDS = {
    associate: ["associate"], associates: ["associate"], aa: ["associate", "arts"], aas: ["associate", "science"],
    bachelor: ["bachelor"], bachelors: ["bachelor"], baccalaureate: ["bachelor"], undergraduate: ["bachelor"],
    bs: ["bachelor", "science"], bsc: ["bachelor", "science"], ba: ["bachelor", "arts"], bba: ["bachelor", "business"],
    bsba: ["bachelor", "science", "business"], beng: ["bachelor", "engineering"], bfa: ["bachelor", "fine"],
    master: ["master"], masters: ["master"], ms: ["master", "science"], msc: ["master", "science"], ma: ["master", "arts"],
    mba: ["master", "business"], meng: ["master", "engineering"], mfa: ["master", "fine"],
    doctor: ["doctor"], doctorate: ["doctor"], doctoral: ["doctor"], phd: ["doctor", "philosophy"], jd: ["doctor", "law"], md: ["doctor", "medicine"],
  };
  const TYPE_WORDS = { science: "science", sciences: "science", arts: "arts", art: "arts", business: "business", engineering: "engineering", fine: "fine", philosophy: "philosophy", law: "law", laws: "law", medicine: "medicine" };
  // Words that change nothing: "4 Year / Bachelor's Degree or equivalent (±16 years)".
  const PLAIN = new Set("degree degrees of level or and equivalent equivalency year years yr yrs 4 four 16 college university the in us usa administration".split(" "));
  // "Some college", "Bachelor's in progress", "Post-baccalaureate certificate": something else.
  const OTHER = /\b(some|incomplete|not|no|less|partial|post|pre|pursuing|progress|enrolled|working|student|above|beyond|higher|certificate|diploma|minor|without|honou?rs)\b/;

  function degree(text, mine) {
    // "Bachelor of Science in Finance", "B.S., Finance": the subject is another box.
    let words = clean(mine ? String(text).replace(/\s+in\s+.*$/i, "").replace(/\s*[,–—].*$|\s+-\s.*$/, "") : text);
    if (!mine && OTHER.test(words)) return null;
    words = words.replace(/\b([bm]) (s|a|sc|eng|ba|fa)\b/g, "$1$2").replace(/\bph d\b/g, "phd");
    const levels = new Set(), types = new Set(), rest = [];
    for (const word of words.split(" ")) {
      if (DEGREE_WORDS[word]) {
        const [level, ...more] = DEGREE_WORDS[word];
        levels.add(level);
        more.forEach((type) => types.add(type));
      } else if (TYPE_WORDS[word]) types.add(TYPE_WORDS[word]);
      else if (word && !PLAIN.has(word)) rest.push(word);
    }
    if (/^(4|four) years?( college| university)?( degree)?$/.test(words)) levels.add("bachelor");
    if (levels.size !== 1 || (!mine && rest.length)) return null;
    return { level: [...levels][0], types };
  }

  function pickDegree(value, options) {
    const saved = degree(value, true);
    if (!saved) return -1;
    const same = options.map((text, index) => ({ index, found: degree(text) })).filter(({ found }) => found && found.level === saved.level);
    const rank = ({ found }) => {
      if (!found.types.size) return saved.types.size ? 3 : 1; // plain "Bachelor's Degree"
      if (!saved.types.size) return found.types.size > 1 && ["arts", "science"].every((type) => found.types.has(type)) ? 2 : 9; // "BA/BS"
      const shared = [...saved.types].filter((type) => found.types.has(type)).length;
      if (!shared) return 9;
      return shared === found.types.size ? (shared === saved.types.size ? 0 : 1) : 2;
    };
    const best = same.map((item) => ({ ...item, rank: rank(item) })).filter((item) => item.rank < 9).sort((a, b) => a.rank - b.rank || a.index - b.index);
    return best.length ? best[0].index : -1;
  }

  // ---------- language levels ----------

  const LEVELS = [
    [5, /\b(native|mother tongue|bilingual|first language)\b/],
    [4, /\b(fluent|fluently|fluency|full professional|expert|excellent)\b/],
    [3, /\b(advanced|proficient|professional working|high|strong|very good)\b/],
    [2, /\b(intermediate|conversational|moderate|medium|fair|limited working)\b/],
    [1, /\b(beginner|beginning|basic|elementary|novice|low|minimal|entry)\b/],
  ];
  function ranks(text) {
    const words = clean(text);
    if (/\b(no|not|non|none|less|cannot|unable)\b/.test(words)) return [];
    return LEVELS.filter(([, pattern]) => pattern.test(words)).map(([rank]) => rank);
  }

  function pickLevel(value, options) {
    const mine = Math.max(0, ...ranks(value));
    if (!mine) return -1;
    const all = options.map((text, index) => ({ index, ranks: ranks(text) }));
    const only = (list) => (list.length === 1 ? list[0].index : -1);
    const same = all.filter((item) => item.ranks.includes(mine));
    if (same.length) {
      const exact = same.filter((item) => item.ranks.length === 1);
      return only(exact.length ? exact : same);
    }
    // No such level: Fluent or Native may use the list's highest one, when that is below it.
    const top = Math.max(0, ...all.flatMap((item) => item.ranks));
    if (mine < 4 || top < 3 || top > mine) return -1;
    return only(all.filter((item) => item.ranks.includes(top)));
  }

  const pick = (kind, value, options) => (kind === "degree" ? pickDegree(value, options) : kind === "level" ? pickLevel(value, options) : -1);

  // "Reading Proficiency" -> "reading". "" when it is not a language box.
  const PARTS = {
    language: "language", "language name": "language", reading: "reading", read: "reading", speaking: "speaking", spoken: "speaking", speak: "speaking", writing: "writing", written: "writing", write: "writing",
    comprehension: "comprehension", understanding: "comprehension", listening: "comprehension",
    overall: "overall", proficiency: "overall", fluency: "overall", "language proficiency": "overall", "proficiency level": "overall", "fluency level": "overall",
  };
  function languagePart(label) {
    const word = clean(label).replace(/ (optional|required)$/, "");
    return PARTS[word] || PARTS[word.replace(/ (proficiency|level|skills?|ability|proficiency level)$/, "")] || "";
  }

  // The level for one box. Comprehension and Overall may be left empty in settings: when your other
  // levels are all the same, that one is used. "I am fluent" stands in when no level was saved.
  function levelOf(entry, part) {
    const own = String(entry[part] || "").trim();
    if (own) return own;
    const others = ["reading", "speaking", "writing"].map((name) => String(entry[name] || "").trim()).filter(Boolean);
    if (!others.length) return entry.fluent ? "Fluent" : "";
    const derived = ["comprehension", "overall"].includes(part) && others.length === 3 && new Set(others.map(clean)).size === 1;
    return derived ? others[0] : "";
  }

  // Set by engine.fill() for the box being filled: { kind, value }. choose() is what the list pickers call.
  const now = { wants: null, seen: [] };
  function choose(options) {
    now.seen = options.map((text) => String(text || "").replace(/\s+/g, " ").trim()).filter(Boolean);
    return now.wants ? pick(now.wants.kind, now.wants.value, options) : -1;
  }

  JAH.choices = { pick, choose, now, languagePart, levelOf };
})();
