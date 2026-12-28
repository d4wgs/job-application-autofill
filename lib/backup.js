// Export and import of all data as one JSON file.
//
// An imported file is untrusted. parseBackup() checks every value and builds
// new objects containing only the fields we know about.

(function () {
  "use strict";

  const JAH = globalThis.JAH;
  const storage = JAH.storage;
  const { SCHEMA_VERSION, PROFILE_KEYS, EDUCATION_KEYS, EXPERIENCE_KEYS, LANGUAGE_KEYS, SENSITIVE_KEYS, STATUSES, LIMITS } = storage;
  const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

  const APP_ID = "job-autofill-helper";
  const MAX_BACKUP_BYTES = 100 * 1024 * 1024;

  // ---------- base64 ----------

  const { bytesToBase64 } = storage;

  function base64ToBytes(text) {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  // ---------- export ----------

  async function buildBackup() {
    const { data, resumes } = await storage.readAll();
    const found = new Set(resumes.map((record) => record.id));
    const missing = [];

    for (const role of data.roleProfiles) {
      if (role.resume && !found.has(role.resume.id)) {
        missing.push(role.name);
        role.resume = null;
      }
    }

    const { schemaVersion, ...content } = data;
    const backup = {
      app: APP_ID,
      schemaVersion,
      exportedAt: new Date().toISOString(),
      data: content,
      resumes: resumes.map((record) => ({
        ...storage.resumeInfo(record),
        base64: bytesToBase64(record.bytes),
      })),
    };
    return { backup, missing };
  }

  // ---------- validation ----------

  function fail(message) {
    throw new Error("Import rejected: " + message);
  }

  function object(value, where) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      fail(`${where} should be an object.`);
    }
    return value;
  }

  function list(value, where, max) {
    if (!Array.isArray(value)) fail(`${where} should be a list.`);
    if (value.length > max) fail(`${where} has too many items.`);
    return value;
  }

  function text(value, where, max) {
    if (typeof value !== "string") fail(`${where} should be text.`);
    if (value.length > max) fail(`${where} is too long.`);
    return value;
  }

  function id(value, where, seen) {
    if (typeof value !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(value)) {
      fail(`${where} has an invalid id.`);
    }
    if (seen.has(value)) fail(`${where} repeats an id.`);
    seen.add(value);
    return value;
  }

  function textFields(source, keys, where) {
    object(source, where);
    return Object.fromEntries(
      // A key added in a later version may be missing from an older file: it starts empty.
      keys.map((key) => [key, source[key] === undefined ? "" : text(source[key], `${where}.${key}`, LIMITS.field)])
    );
  }

  function parseResumes(value) {
    const seen = new Set();
    const byId = new Map();
    list(value, "resumes", LIMITS.roleProfiles).forEach((item, index) => {
      const where = `resume ${index + 1}`;
      object(item, where);
      const oldId = id(item.id, where, seen);
      const filename = text(item.filename, `${where} filename`, LIMITS.filename);
      if (!filename.toLowerCase().endsWith(".pdf")) fail(`${where} is not a PDF.`);

      // Cheap size check before decoding.
      const base64 = text(item.base64, `${where} file data`, Math.ceil(LIMITS.resumeBytes / 3) * 4);
      let bytes;
      try {
        bytes = base64ToBytes(base64);
      } catch {
        fail(`${where} file data is damaged.`);
      }
      if (bytes.byteLength > LIMITS.resumeBytes) fail(`${where} is larger than 10 MB.`);
      if (!storage.looksLikePdf(bytes)) fail(`${where} is not a PDF.`);
      if (item.size !== bytes.byteLength) fail(`${where} size does not match its data.`);

      byId.set(oldId, {
        id: storage.newId(), // a fresh id, so existing files are never overwritten
        filename,
        mimeType: "application/pdf",
        size: bytes.byteLength,
        addedAt: text(item.addedAt, `${where} date`, 40),
        bytes,
      });
    });
    return byId;
  }

  function parseRoleProfiles(value, resumesById) {
    const roleIds = new Set();
    const names = new Set();
    const usedResumes = new Set();

    const roles = list(value, "roleProfiles", LIMITS.roleProfiles).map((item, index) => {
      const where = `role profile ${index + 1}`;
      object(item, where);
      const name = text(item.name, `${where} name`, LIMITS.roleName).trim();
      if (!name) fail(`${where} has no name.`);
      if (names.has(name.toLowerCase())) fail(`two role profiles are called "${name}".`);
      names.add(name.toLowerCase());

      let resume = null;
      if (item.resume !== null) {
        const oldId = object(item.resume, `${where} resume`).id;
        const record = resumesById.get(oldId);
        if (!record) fail(`${where} refers to a resume that is not in the file.`);
        if (usedResumes.has(oldId)) fail("two role profiles share one resume file.");
        usedResumes.add(oldId);
        resume = storage.resumeInfo(record);
      }

      const answerIds = new Set();
      const answers = list(item.answers, `${where} answers`, LIMITS.answersPerProfile).map(
        (answer, answerIndex) => {
          const label = `${where}, answer ${answerIndex + 1}`;
          object(answer, label);
          return {
            id: id(answer.id, label, answerIds),
            question: text(answer.question, `${label} question`, LIMITS.question),
            answer: text(answer.answer, `${label} text`, LIMITS.answer),
          };
        }
      );

      // Added later: a role's own description for each saved job. Older files lack it.
      const jobDescriptions = {};
      if (item.jobDescriptions !== undefined) {
        const entries = Object.entries(object(item.jobDescriptions, `${where} job descriptions`));
        if (entries.length > LIMITS.experience) fail(`${where} has too many job descriptions.`);
        for (const [jobId, value] of entries) {
          if (!/^[A-Za-z0-9-]{1,64}$/.test(jobId)) fail(`${where} has an invalid job id.`);
          jobDescriptions[jobId] = text(value, `${where} job description`, LIMITS.answer);
        }
      }

      return { id: id(item.id, where, roleIds), name, resume, answers, jobDescriptions };
    });

    if (usedResumes.size !== resumesById.size) {
      fail("the file contains a resume that no role profile uses.");
    }
    return roles;
  }

  // Work experience was added later, so an older file may not have it.
  function parseExperience(value) {
    if (value === undefined) return [];
    const seen = new Set();
    return list(value, "experience", LIMITS.experience).map((item, index) => {
      const where = `work experience ${index + 1}`;
      object(item, where);
      const entry = { id: id(item.id, where, seen) };
      for (const key of EXPERIENCE_KEYS) {
        const max = key === "description" ? LIMITS.answer : LIMITS.field;
        entry[key] = text(item[key], `${where} ${key}`, max);
      }
      for (const key of ["startDate", "endDate"]) {
        if (entry[key] && !MONTH.test(entry[key])) fail(`${where} dates must look like 2024-06.`);
      }
      if (typeof item.current !== "boolean") fail(`${where} "currently work here" should be true or false.`);
      entry.current = item.current;
      return entry;
    });
  }

  // Languages, sensitive answers and preferences were added later too.
  function parseLanguages(value) {
    if (value === undefined) return [];
    const seen = new Set();
    return list(value, "languages", LIMITS.languages).map((item, index) => {
      const where = `language ${index + 1}`;
      object(item, where);
      const entry = { id: id(item.id, where, seen) };
      for (const key of LANGUAGE_KEYS) entry[key] = text(item[key] ?? (["comprehension", "overall"].includes(key) ? "" : undefined), `${where} ${key}`, LIMITS.field);
      if (typeof item.fluent !== "boolean") fail(`${where} "fluent" should be true or false.`);
      entry.fluent = item.fluent;
      return entry;
    });
  }

  function parsePreferences(value) {
    if (value === undefined) return { tickConsent: false, excelFile: true };
    object(value, "preferences");
    for (const key of ["tickConsent", "excelFile"]) {
      if (value[key] !== undefined && typeof value[key] !== "boolean") fail(`preferences ${key} should be true or false.`);
    }
    // The Excel copy is on unless the backup says it was turned off.
    return { tickConsent: value.tickConsent === true, excelFile: value.excelFile !== false };
  }

  // Job review preferences were added later: an older file has none, or lacks some.
  function parseReview(value) {
    const review = storage.emptyReview();
    if (value === undefined) return review;
    object(value, "job review preferences");
    for (const key of Object.keys(review)) {
      if (value[key] === undefined) continue;
      const where = `job review preferences ${key}`;
      if (storage.REVIEW_FLAGS.includes(key)) {
        if (typeof value[key] !== "boolean") fail(`${where} should be true or false.`);
        review[key] = value[key];
      } else if (key in storage.REVIEW_NUMBERS) {
        try {
          review[key] = storage.cleanReviewNumber(key, text(value[key], where, 20));
        } catch {
          fail(`${where} should be a number.`);
        }
      } else {
        review[key] = text(value[key], where, LIMITS.reviewText);
      }
    }
    return review;
  }

  function parseTracker(value) {
    const seen = new Set();
    return list(value, "tracker", LIMITS.trackerEntries).map((item, index) => {
      const where = `tracker entry ${index + 1}`;
      object(item, where);
      const url = text(item.url, `${where} URL`, LIMITS.url);
      // Blocks links such as "javascript:..." from ever reaching the page.
      if (url && !/^https?:\/\/[^\s]+$/i.test(url)) fail(`${where} URL must start with http or https.`);
      if (!STATUSES.includes(item.status)) fail(`${where} has an unknown status.`);
      const dateSaved = text(item.dateSaved, `${where} date`, 40);

      // Status history and last-changed date were added later, so older files may lack them.
      const history =
        item.history === undefined
          ? [{ status: item.status, at: dateSaved }]
          : list(item.history, `${where} history`, 100).map((step) => {
              object(step, `${where} history`);
              if (!STATUSES.includes(step.status)) fail(`${where} history has an unknown status.`);
              return { status: step.status, at: text(step.at, `${where} history date`, 40) };
            });

      return {
        id: id(item.id, where, seen),
        company: text(item.company, `${where} company`, LIMITS.field),
        jobTitle: text(item.jobTitle, `${where} job title`, LIMITS.field),
        url,
        roleProfileName: text(item.roleProfileName, `${where} role profile`, LIMITS.roleName),
        resumeFilename: text(item.resumeFilename, `${where} resume`, LIMITS.filename),
        answersUsed: list(item.answersUsed, `${where} answers`, 1000).map((used) => {
          object(used, `${where} answer`);
          return {
            label: text(used.label, `${where} answer label`, LIMITS.question),
            value: text(used.value, `${where} answer value`, LIMITS.answer),
          };
        }),
        dateSaved,
        status: item.status,
        notes: text(item.notes, `${where} notes`, LIMITS.notes),
        updatedAt: item.updatedAt === undefined ? dateSaved : text(item.updatedAt, `${where} updated date`, 40),
        history,
      };
    });
  }

  // Takes the file's text. Returns { data, resumes } or throws. Writes nothing.
  function parseBackup(fileText) {
    let file;
    try {
      file = JSON.parse(fileText);
    } catch {
      fail("the file is not valid JSON.");
    }
    object(file, "The file");
    if (file.app !== APP_ID) fail("this is not a backup from this extension.");
    if (file.schemaVersion !== SCHEMA_VERSION) {
      fail(`unsupported schema version (this extension reads version ${SCHEMA_VERSION}).`);
    }
    const content = object(file.data, "data");
    const resumesById = parseResumes(file.resumes);
    const roleProfiles = parseRoleProfiles(content.roleProfiles, resumesById);

    const active = content.activeRoleProfileId;
    if (active !== null && !roleProfiles.some((role) => role.id === active)) {
      fail("the selected role profile does not exist.");
    }

    const education = textFields(content.education, EDUCATION_KEYS, "education");
    for (const key of ["startDate", "graduationDate"]) {
      if (education[key] && !MONTH.test(education[key])) fail(`education ${key} must look like 2027-05.`);
    }

    // Descriptions for jobs that are not in the file are dropped.
    const experience = parseExperience(content.experience);
    const jobIds = new Set(experience.map((job) => job.id));
    for (const role of roleProfiles) {
      for (const jobId of Object.keys(role.jobDescriptions)) if (!jobIds.has(jobId)) delete role.jobDescriptions[jobId];
    }

    return {
      data: {
        schemaVersion: SCHEMA_VERSION,
        profile: textFields(content.profile, PROFILE_KEYS, "profile"),
        education,
        roleProfiles,
        activeRoleProfileId: active,
        tracker: parseTracker(content.tracker),
        experience,
        languages: parseLanguages(content.languages),
        sensitive: content.sensitive === undefined
          ? Object.fromEntries(SENSITIVE_KEYS.map((key) => [key, ""]))
          : textFields(content.sensitive, SENSITIVE_KEYS, "sensitive answers"),
        preferences: parsePreferences(content.preferences),
        review: parseReview(content.review),
      },
      resumes: [...resumesById.values()],
    };
  }

  JAH.backup = { MAX_BACKUP_BYTES, buildBackup, parseBackup };
})();
