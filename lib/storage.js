// All reads and writes go through this file.
//
// Text data lives in chrome.storage.local.
// Resume files live in IndexedDB on the extension's own origin.
// Only extension pages (popup, options, queue) load this file. Content scripts never do.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  const SCHEMA_VERSION = 1;
  const DB_NAME = "job-autofill-helper";
  const DB_VERSION = 1;
  const RESUME_STORE = "resumes";
  const WRITE_LOCK = "jah-write";

  const PROFILE_KEYS = [
    "firstName", "middleName", "lastName", "preferredName", "email", "phone",
    "addressLine1", "addressLine2", "city", "state", "postalCode", "country",
    "linkedinUrl", "websiteUrl", "howHeard", "phoneType", "countryPhoneCode", "previouslyEmployed",
    // Common questions, asked in different words by every employer (questionPatterns in fieldMap.js).
    "nonCompete", "relatives", "relocate", "onsite", "travel", "aiOptOut", "futureContact",
    "referred", "meetsMinimum", "contactEmployer", "contactAtWork", "discharged", "excluded", "professionalLicense", "references",
  ];
  const EDUCATION_KEYS = ["school", "degree", "major", "startDate", "graduationDate", "gpa"];
  // One work experience entry. "current" (true/false) means "I currently work here".
  const EXPERIENCE_KEYS = ["jobTitle", "company", "location", "startDate", "endDate", "description"];
  const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
  // Languages: shared by all role profiles. "fluent" is a separate true/false.
  const LANGUAGE_KEYS = ["language", "reading", "speaking", "writing", "comprehension", "overall"];
  // Your preset answers to sensitive questions (work authorization, EEO and so on).
  // Used only when you fill them in; a question with no answer here is left for you.
  const SENSITIVE_KEYS = [
    "workAuthorized", "workVerification", "sponsorship", "over18", "armedForces",
    "veteran", "race", "hispanic", "gender", "disability",
    "transgender", "sexualOrientation", "pronouns", "backgroundCheck", "drugScreen", "workStatus", "essentialFunctions",
  ];
  // What you want from a job, used only to score listings in the Review job tab.
  // Kept apart from the profile so Autofill can never put it in a form.
  const REVIEW_TEXT_KEYS = ["titles", "skills", "places"]; // one per line
  const REVIEW_NUMBERS = {
    yearsWithout: ["Years without internships", 50],
    yearsWith: ["Years with internships", 50],
    salaryMin: ["Lowest salary", 9999999],
    salaryTarget: ["Target salary", 9999999],
  };
  const REVIEW_FLAGS = [
    "onSite", "hybrid", "remote", // work arrangements you accept
    "stopCommission", "stopPlace", "stopArrangement", "stopSalary", "stopSponsorship", "stopClearance", "stopLicence",
  ];
  const STATUSES = ["Saved", "Applied", "Interviewing", "Offer", "Rejected", "Withdrawn"];

  // The options page and the backup importer both use these limits,
  // so anything you can type can also be restored from a backup.
  const LIMITS = {
    field: 500,
    roleName: 80,
    question: 4000,
    answer: 20000,
    filename: 255,
    url: 2000,
    notes: 20000,
    roleProfiles: 100,
    answersPerProfile: 500,
    trackerEntries: 10000,
    experience: 30,
    languages: 10,
    resumeBytes: 10 * 1024 * 1024,
    reviewText: 5000,
  };

  // Chrome lets content scripts read storage.local unless we turn that off.
  if (chrome.storage.local.setAccessLevel) {
    chrome.storage.local
      .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
      .catch(() => console.warn("Could not restrict storage access level."));
  }

  function newId() {
    return crypto.randomUUID();
  }

  function blankObject(keys) {
    return Object.fromEntries(keys.map((key) => [key, ""]));
  }

  function emptyData() {
    return {
      schemaVersion: SCHEMA_VERSION,
      profile: blankObject(PROFILE_KEYS),
      education: blankObject(EDUCATION_KEYS),
      roleProfiles: [],
      activeRoleProfileId: null,
      tracker: [],
      experience: [],
      languages: [],
      sensitive: blankObject(SENSITIVE_KEYS),
      preferences: { tickConsent: false, excelFile: true },
      review: emptyReview(),
    };
  }

  function emptyReview() {
    return {
      ...blankObject(REVIEW_TEXT_KEYS),
      ...blankObject(Object.keys(REVIEW_NUMBERS)),
      ...Object.fromEntries(REVIEW_FLAGS.map((key) => [key, false])),
    };
  }

  // Only one write runs at a time, even across several open extension tabs.
  function withLock(task) {
    return navigator.locks.request(WRITE_LOCK, task);
  }

  async function getData() {
    const stored = await chrome.storage.local.get(null);
    if (stored.schemaVersion > SCHEMA_VERSION) {
      throw new Error("Your saved data was written by a newer version of this extension.");
    }
    const empty = emptyData();
    return {
      schemaVersion: SCHEMA_VERSION,
      profile: { ...empty.profile, ...stored.profile },
      education: { ...empty.education, ...stored.education },
      roleProfiles: stored.roleProfiles || [],
      activeRoleProfileId: stored.activeRoleProfileId || null,
      tracker: stored.tracker || [],
      experience: stored.experience || [],
      languages: stored.languages || [],
      sensitive: { ...empty.sensitive, ...stored.sensitive },
      preferences: { ...empty.preferences, ...stored.preferences },
      review: { ...empty.review, ...stored.review },
    };
  }

  // Read, change, save. `change` edits the data object in place.
  async function applyChange(change) {
    const data = await getData();
    const result = change(data);
    await chrome.storage.local.set(data);
    return result;
  }

  function update(change) {
    return withLock(() => applyChange(change));
  }

  // ---------- IndexedDB (resume files) ----------

  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(RESUME_STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // Runs one IndexedDB request and waits for the transaction to finish.
  async function dbRun(mode, makeRequest) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(RESUME_STORE, mode);
        const request = makeRequest(transaction.objectStore(RESUME_STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error || new Error("Saving the file failed."));
      });
    } finally {
      db.close();
    }
  }

  const putResume = (record) => dbRun("readwrite", (store) => store.put(record));
  const getResume = (id) => dbRun("readonly", (store) => store.get(id));
  const deleteResume = (id) => dbRun("readwrite", (store) => store.delete(id));
  const listResumeIds = () => dbRun("readonly", (store) => store.getAllKeys());
  const clearResumes = () => dbRun("readwrite", (store) => store.clear());

  // The part of a resume record that is safe to keep in chrome.storage.local.
  function resumeInfo(record) {
    const { id, filename, mimeType, size, addedAt } = record;
    return { id, filename, mimeType, size, addedAt };
  }

  // ArrayBuffer -> base64 text. Used for backups and for sending a resume to a page frame.
  function bytesToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let start = 0; start < bytes.length; start += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(start, start + chunkSize));
    }
    return btoa(binary);
  }

  function looksLikePdf(bytes) {
    const start = new Uint8Array(bytes.slice(0, 5));
    return String.fromCharCode(...start) === "%PDF-";
  }

  // ---------- Profile and education ----------

  function setField(section, keys, key, value) {
    if (!keys.includes(key)) throw new Error("Unknown field: " + key);
    return update((data) => {
      data[section][key] = value;
    });
  }

  const setProfileField = (key, value) => setField("profile", PROFILE_KEYS, key, value);
  const setEducationField = (key, value) => setField("education", EDUCATION_KEYS, key, value);

  // ---------- Role profiles ----------

  function findRole(data, roleId) {
    const role = data.roleProfiles.find((item) => item.id === roleId);
    if (!role) throw new Error("That role profile no longer exists.");
    return role;
  }

  function checkRoleName(data, name, ignoreId) {
    const clean = String(name).trim();
    if (!clean) throw new Error("Enter a name for the role profile.");
    if (clean.length > LIMITS.roleName) {
      throw new Error(`Role profile names can be at most ${LIMITS.roleName} characters.`);
    }
    const taken = data.roleProfiles.some(
      (role) => role.id !== ignoreId && role.name.toLowerCase() === clean.toLowerCase()
    );
    if (taken) throw new Error(`A role profile called "${clean}" already exists.`);
    return clean;
  }

  function checkRoleCount(data) {
    if (data.roleProfiles.length >= LIMITS.roleProfiles) {
      throw new Error("You have reached the role profile limit.");
    }
  }

  function createRoleProfile(name) {
    return update((data) => {
      checkRoleCount(data);
      const role = { id: newId(), name: checkRoleName(data, name), resume: null, answers: [], jobDescriptions: {} };
      data.roleProfiles.push(role);
      if (!data.activeRoleProfileId) data.activeRoleProfileId = role.id;
      return role.id;
    });
  }

  function renameRoleProfile(roleId, name) {
    return update((data) => {
      findRole(data, roleId).name = checkRoleName(data, name, roleId);
    });
  }

  // "Credit Analyst" -> "Credit Analyst (copy)", then "(copy 2)", and so on.
  function copyName(data, name) {
    const taken = new Set(data.roleProfiles.map((role) => role.name.toLowerCase()));
    for (let number = 1; ; number += 1) {
      const suffix = number === 1 ? " (copy)" : ` (copy ${number})`;
      const candidate = name.slice(0, LIMITS.roleName - suffix.length).trim() + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  function duplicateRoleProfile(roleId) {
    return withLock(async () => {
      const data = await getData();
      const source = findRole(data, roleId);
      checkRoleCount(data);

      // The copy gets its own resume file, so changing one never affects the other.
      let resume = null;
      if (source.resume) {
        const record = await getResume(source.resume.id);
        if (record) {
          const copy = { ...record, id: newId() };
          await putResume(copy);
          resume = resumeInfo(copy);
        }
      }

      const role = {
        id: newId(),
        name: copyName(data, source.name),
        resume,
        answers: source.answers.map((answer) => ({ ...answer, id: newId() })),
        jobDescriptions: { ...(source.jobDescriptions || {}) },
      };
      data.roleProfiles.push(role);
      try {
        await chrome.storage.local.set(data);
      } catch (error) {
        if (resume) await deleteResume(resume.id);
        throw error;
      }
      return role.id;
    });
  }

  function deleteRoleProfile(roleId) {
    return withLock(async () => {
      const resumeId = await applyChange((data) => {
        const role = findRole(data, roleId);
        data.roleProfiles = data.roleProfiles.filter((item) => item.id !== roleId);
        if (data.activeRoleProfileId === roleId) {
          data.activeRoleProfileId = data.roleProfiles[0]?.id || null;
        }
        return role.resume?.id;
      });
      if (resumeId) await deleteResume(resumeId);
    });
  }

  function setActiveRoleProfile(roleId) {
    return update((data) => {
      data.activeRoleProfileId = findRole(data, roleId).id;
    });
  }

  // ---------- Resumes ----------

  async function setResume(roleId, file) {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      throw new Error("The resume must be a PDF file.");
    }
    if (file.name.length > LIMITS.filename) throw new Error("That filename is too long.");
    if (file.size === 0) throw new Error("That file is empty.");
    if (file.size > LIMITS.resumeBytes) throw new Error("The resume must be 10 MB or smaller.");

    const bytes = await file.arrayBuffer();
    if (!looksLikePdf(bytes)) {
      throw new Error("That file is named .pdf but is not a PDF.");
    }

    return withLock(async () => {
      const record = {
        id: newId(),
        filename: file.name,
        mimeType: "application/pdf",
        size: bytes.byteLength,
        addedAt: new Date().toISOString(),
        bytes,
      };
      // Save the new file first. The old one is removed only after that works.
      await putResume(record);
      let oldId;
      try {
        oldId = await applyChange((data) => {
          const role = findRole(data, roleId);
          const previous = role.resume?.id;
          role.resume = resumeInfo(record);
          return previous;
        });
      } catch (error) {
        await deleteResume(record.id);
        throw error;
      }
      if (oldId) await deleteResume(oldId);
    });
  }

  function removeResume(roleId) {
    return withLock(async () => {
      const oldId = await applyChange((data) => {
        const role = findRole(data, roleId);
        const previous = role.resume?.id;
        role.resume = null;
        return previous;
      });
      if (oldId) await deleteResume(oldId);
    });
  }

  // ---------- Saved answers ----------

  function addAnswer(roleId) {
    return update((data) => {
      const role = findRole(data, roleId);
      if (role.answers.length >= LIMITS.answersPerProfile) {
        throw new Error("You have reached the saved answer limit for this profile.");
      }
      const answer = { id: newId(), question: "", answer: "" };
      role.answers.push(answer);
      return answer.id;
    });
  }

  // A question answered on the queue page. Replaces the answer to the same question.
  function saveAnswer(roleId, question, answer) {
    return update((data) => {
      const role = findRole(data, roleId);
      const same = role.answers.find((item) => JAH.engine.normalize(item.question) === JAH.engine.normalize(question));
      if (same) same.answer = answer;
      else if (role.answers.length >= LIMITS.answersPerProfile) throw new Error("You have reached the saved answer limit for this profile.");
      else role.answers.push({ id: newId(), question, answer });
    });
  }

  function setAnswerField(roleId, answerId, key, value) {
    if (key !== "question" && key !== "answer") throw new Error("Unknown field: " + key);
    return update((data) => {
      const answer = findRole(data, roleId).answers.find((item) => item.id === answerId);
      if (!answer) throw new Error("That saved answer no longer exists.");
      answer[key] = value;
    });
  }

  function deleteAnswer(roleId, answerId) {
    return update((data) => {
      const role = findRole(data, roleId);
      role.answers = role.answers.filter((item) => item.id !== answerId);
    });
  }

  // ---------- Work experience ----------
  // Shared by all role profiles, kept in the order you list them (most recent first).

  function findExperience(data, entryId) {
    const entry = data.experience.find((item) => item.id === entryId);
    if (!entry) throw new Error("That work experience entry no longer exists.");
    return entry;
  }

  function addExperience() {
    return update((data) => {
      if (data.experience.length >= LIMITS.experience) throw new Error("You can save up to 30 jobs.");
      const entry = { id: newId(), ...blankObject(EXPERIENCE_KEYS), current: false };
      data.experience.push(entry);
      return entry.id;
    });
  }

  async function setExperienceField(entryId, key, value) {
    if (key === "current") {
      return update((data) => {
        const entry = findExperience(data, entryId);
        entry.current = Boolean(value);
        if (entry.current) entry.endDate = "";
      });
    }
    if (!EXPERIENCE_KEYS.includes(key)) throw new Error("Unknown field: " + key);
    const text = String(value ?? "");
    const max = key === "description" ? LIMITS.answer : LIMITS.field;
    if (text.length > max) throw new Error(`That box takes at most ${max} characters.`);
    if ((key === "startDate" || key === "endDate") && text && !MONTH.test(text)) {
      throw new Error("Dates must be a month and year.");
    }
    return update((data) => {
      findExperience(data, entryId)[key] = text;
    });
  }

  function moveExperience(entryId, step) {
    return update((data) => {
      const from = data.experience.findIndex((item) => item.id === entryId);
      const to = from + step;
      if (from < 0 || to < 0 || to >= data.experience.length) return;
      const [entry] = data.experience.splice(from, 1);
      data.experience.splice(to, 0, entry);
    });
  }

  function deleteExperience(entryId) {
    return update((data) => {
      data.experience = data.experience.filter((item) => item.id !== entryId);
      for (const role of data.roleProfiles) {
        if (role.jobDescriptions) delete role.jobDescriptions[entryId];
      }
    });
  }

  // A role profile's own description (bullet points) for one saved job.
  // Empty means "use the job's default description".
  async function setJobDescription(roleId, jobId, text) {
    const value = String(text ?? "");
    if (value.length > LIMITS.answer) throw new Error(`A description can be at most ${LIMITS.answer} characters.`);
    return update((data) => {
      const role = findRole(data, roleId);
      findExperience(data, jobId);
      const own = { ...(role.jobDescriptions || {}) };
      if (value.trim()) own[jobId] = value;
      else delete own[jobId];
      role.jobDescriptions = own;
    });
  }

  // ---------- Languages ----------

  function findLanguage(data, entryId) {
    const entry = data.languages.find((item) => item.id === entryId);
    if (!entry) throw new Error("That language no longer exists.");
    return entry;
  }

  function addLanguage() {
    return update((data) => {
      if (data.languages.length >= LIMITS.languages) throw new Error("You can save up to 10 languages.");
      const entry = { id: newId(), ...blankObject(LANGUAGE_KEYS), fluent: false };
      data.languages.push(entry);
      return entry.id;
    });
  }

  async function setLanguageField(entryId, key, value) {
    if (key === "fluent") {
      return update((data) => {
        findLanguage(data, entryId).fluent = Boolean(value);
      });
    }
    if (!LANGUAGE_KEYS.includes(key)) throw new Error("Unknown field: " + key);
    const text = String(value ?? "");
    if (text.length > LIMITS.field) throw new Error(`That box takes at most ${LIMITS.field} characters.`);
    return update((data) => {
      findLanguage(data, entryId)[key] = text;
    });
  }

  function deleteLanguage(entryId) {
    return update((data) => {
      data.languages = data.languages.filter((item) => item.id !== entryId);
    });
  }

  // ---------- Sensitive answers and preferences ----------

  async function setSensitiveField(key, value) {
    if (!SENSITIVE_KEYS.includes(key)) throw new Error("Unknown field: " + key);
    const text = String(value ?? "");
    if (text.length > LIMITS.field) throw new Error(`That box takes at most ${LIMITS.field} characters.`);
    return update((data) => {
      data.sensitive[key] = text;
    });
  }

  function setTickConsent(on) {
    return update((data) => {
      data.preferences.tickConsent = Boolean(on);
    });
  }

  // Keep the Excel copy of the tracker in Downloads up to date (on unless you turn it off).
  function setExcelFile(on) {
    return update((data) => {
      data.preferences.excelFile = Boolean(on);
    });
  }

  // ---------- Job account login ----------
  // One email and password for the accounts job sites make you create. Kept under its own key
  // and left out of getData(), so it can never reach a backup file, a form match or the tracker.

  const LOGIN_KEY = "login";

  async function getLogin() {
    const saved = (await chrome.storage.local.get(LOGIN_KEY))[LOGIN_KEY] || {};
    return { email: saved.email || "", password: saved.password || "" };
  }

  async function setLoginField(key, value) {
    if (key !== "email" && key !== "password") throw new Error("Unknown field: " + key);
    const text = String(value ?? "");
    if (text.length > LIMITS.field) throw new Error(`That box takes at most ${LIMITS.field} characters.`);
    return withLock(async () => {
      await chrome.storage.local.set({ [LOGIN_KEY]: { ...(await getLogin()), [key]: key === "email" ? text.trim() : text } });
    });
  }

  // ---------- Job review preferences ----------

  // "$50,000" and "50k" -> "50000". Empty means "do not score this".
  function cleanReviewNumber(key, value) {
    const [name, max] = REVIEW_NUMBERS[key];
    let text = String(value ?? "").replace(/[$,\s]/g, "").replace(/\.$/, "");
    if (key.startsWith("salary") && /^\d+(\.\d+)?k$/i.test(text)) text = String(Math.round(parseFloat(text) * 1000));
    if (!text) return "";
    if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error(`${name} must be a plain number, so it was not saved.`);
    if (Number(text) > max) throw new Error(`${name} is too large, so it was not saved.`);
    return text;
  }

  async function setReviewField(key, value) {
    let clean;
    if (REVIEW_FLAGS.includes(key)) clean = Boolean(value);
    else if (key in REVIEW_NUMBERS) clean = cleanReviewNumber(key, value);
    else if (REVIEW_TEXT_KEYS.includes(key)) {
      clean = String(value ?? "");
      if (clean.length > LIMITS.reviewText) throw new Error(`That box takes at most ${LIMITS.reviewText} characters.`);
    } else throw new Error("Unknown field: " + key);
    return update((data) => {
      data.review[key] = clean;
    });
  }

  // ---------- Tracker ----------

  const TRACKER_TEXT = {
    company: ["Company", LIMITS.field],
    jobTitle: ["Job title", LIMITS.field],
    url: ["Job URL", LIMITS.url],
    notes: ["Notes", LIMITS.notes],
  };
  const MAX_HISTORY = 100;

  // Checks the fields you can type. Returns a clean copy of the ones given.
  function cleanTrackerFields(fields) {
    const clean = {};
    for (const [key, [name, max]] of Object.entries(TRACKER_TEXT)) {
      if (!(key in fields)) continue;
      const value = String(fields[key] ?? "").trim();
      if (value.length > max) throw new Error(`${name} can be at most ${max} characters.`);
      clean[key] = value;
    }
    // Only web addresses, so a saved link can never run code when clicked.
    if (clean.url && !/^https?:\/\/[^\s]+$/i.test(clean.url)) {
      throw new Error("The job URL must start with http:// or https://.");
    }
    if ("status" in fields) {
      if (!STATUSES.includes(fields.status)) throw new Error("Unknown status.");
      clean.status = fields.status;
    }
    return clean;
  }

  function requireName(entry) {
    if (!entry.company && !entry.jobTitle) throw new Error("Enter a company or a job title.");
  }

  // entry: company, jobTitle, url, status, notes, plus the snapshot fields
  // roleProfileName, resumeFilename and answersUsed ([{ label, value }]).
  function addTrackerEntry(entry) {
    return update((data) => {
      if (data.tracker.length >= LIMITS.trackerEntries) throw new Error("The tracker is full.");
      const now = new Date().toISOString();
      const fields = cleanTrackerFields({ status: "Saved", ...entry });
      const record = {
        id: newId(),
        company: "",
        jobTitle: "",
        url: "",
        notes: "",
        ...fields,
        roleProfileName: String(entry.roleProfileName || "").slice(0, LIMITS.roleName),
        resumeFilename: String(entry.resumeFilename || "").slice(0, LIMITS.filename),
        // A copy, so later edits to the role profile never change this record.
        answersUsed: (entry.answersUsed || []).slice(0, 1000).map((item) => ({
          label: String(item.label).slice(0, LIMITS.question),
          value: String(item.value).slice(0, LIMITS.answer),
        })),
        dateSaved: now,
        updatedAt: now,
        history: [{ status: fields.status, at: now }],
      };
      requireName(record);
      data.tracker.push(record);
      return record.id;
    });
  }

  function updateTrackerEntry(entryId, changes) {
    return update((data) => {
      const entry = data.tracker.find((item) => item.id === entryId);
      if (!entry) throw new Error("That tracker entry no longer exists.");
      const fields = cleanTrackerFields(changes);
      requireName({ ...entry, ...fields });
      const now = new Date().toISOString();
      if (fields.status && fields.status !== entry.status) {
        entry.history = [...(entry.history || []), { status: fields.status, at: now }].slice(-MAX_HISTORY);
      }
      Object.assign(entry, fields);
      entry.updatedAt = now;
    });
  }

  function deleteTrackerEntry(entryId) {
    return update((data) => {
      data.tracker = data.tracker.filter((item) => item.id !== entryId);
    });
  }

  // ---------- Whole-database operations ----------

  // Everything, including resume files, read in one consistent snapshot.
  function readAll() {
    return withLock(async () => {
      const data = await getData();
      const resumes = [];
      for (const role of data.roleProfiles) {
        if (!role.resume) continue;
        const record = await getResume(role.resume.id);
        if (record) resumes.push(record);
      }
      return { data, resumes };
    });
  }

  // Forgets results shown in the popup, but not that a queue page is open (queue.js: queueTabId, queueAlive).
  async function clearResults() {
    const keys = Object.keys(await chrome.storage.session.get(null)).filter((key) => !/^queue/.test(key));
    await chrome.storage.session.remove(keys);
  }

  // Used by import. `data` and `resumes` must already be validated.
  // New files are saved before the text data is switched over, so a failure
  // part way through leaves your existing data as it was.
  function replaceAll(data, resumes) {
    return withLock(async () => {
      const added = [];
      try {
        for (const record of resumes) {
          await putResume(record);
          added.push(record.id);
        }
        await chrome.storage.local.set(data);
      } catch (error) {
        for (const id of added) await deleteResume(id);
        throw error;
      }
      const keep = new Set(added);
      for (const id of await listResumeIds()) {
        if (!keep.has(id)) await deleteResume(id);
      }
      await clearResults();
    });
  }

  function deleteAll() {
    return withLock(async () => {
      await clearResumes();
      await chrome.storage.local.clear();
      await clearResults();
    });
  }

  JAH.storage = {
    SCHEMA_VERSION, PROFILE_KEYS, EDUCATION_KEYS, EXPERIENCE_KEYS, LANGUAGE_KEYS, SENSITIVE_KEYS, STATUSES, LIMITS,
    REVIEW_TEXT_KEYS, REVIEW_NUMBERS, REVIEW_FLAGS, emptyReview, cleanReviewNumber, setReviewField,
    newId, emptyData, getData, looksLikePdf, resumeInfo, bytesToBase64,
    setProfileField, setEducationField,
    createRoleProfile, renameRoleProfile, duplicateRoleProfile, deleteRoleProfile,
    setActiveRoleProfile,
    setResume, getResume, removeResume,
    addAnswer, saveAnswer, setAnswerField, deleteAnswer,
    addExperience, setExperienceField, moveExperience, deleteExperience, setJobDescription,
    addLanguage, setLanguageField, deleteLanguage, setSensitiveField, setTickConsent, setExcelFile,
    addTrackerEntry, updateTrackerEntry, deleteTrackerEntry,
    getLogin, setLoginField,
    readAll, replaceAll, deleteAll,
  };
})();
