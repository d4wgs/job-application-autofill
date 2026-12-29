// The settings page. It only handles the screen; saving is done in lib/storage.js.
// Text is always inserted with textContent or value, never innerHTML.

(function () {
  "use strict";

  const { storage, backup, tracker, skills, jobScore, sheet } = globalThis.JAH;
  const $ = (id) => document.getElementById(id);

  let selectedRoleId = null;
  let editingEntryId = null;
  let statusTimer;

  // ---------- helpers ----------

  function showStatus(message, isError) {
    const status = $("status");
    status.textContent = message;
    status.classList.toggle("error", Boolean(isError));
    status.classList.add("visible");
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => status.classList.remove("visible"), isError ? 10000 : 3000);
  }

  // Runs an action and shows any problem on screen instead of failing silently.
  async function run(action, successMessage) {
    try {
      await action();
      if (successMessage) showStatus(successMessage);
    } catch (error) {
      showStatus(error.message || "Something went wrong.", true);
    }
  }

  function element(tag, properties, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    element("a", { href: url, download: filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function formatSize(bytes) {
    return bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  // ---------- drawing the page ----------

  async function render() {
    const data = await storage.getData();

    for (const input of document.querySelectorAll("[data-profile]")) {
      input.value = data.profile[input.dataset.profile];
    }
    for (const input of document.querySelectorAll("[data-education]")) {
      input.value = data.education[input.dataset.education];
    }
    for (const input of document.querySelectorAll("[data-sensitive]")) {
      input.value = data.sensitive[input.dataset.sensitive];
    }
    $("tick-consent").checked = data.preferences.tickConsent;
    const login = await storage.getLogin();
    $("login-email").value = login.email;
    $("login-password").value = login.password;
    renderReviewPreferences(data);
    renderExperience(data);
    renderLanguages(data);
    await renderRoles(data);
    renderTracker(data);
    await renderExcelStatus(data);
    await renderSheet(data);
  }

  // ---------- Google Sheet ----------

  async function renderSheet(existingData) {
    const data = existingData || (await storage.getData());
    const connection = await sheet.get();
    const waiting = (await sheet.waiting()).length;
    $("sheet-status").textContent = (connection.connected ? `Connected to "${connection.name}".` : "Not connected.") +
      (waiting ? ` ${waiting} submitted ${waiting === 1 ? "application waits" : "applications wait"} to be added: open the application queue to send ${waiting === 1 ? "it" : "them"}.` : "");
    $("sheet-setup").open = !connection.connected;
    if (document.activeElement !== $("sheet-url")) $("sheet-url").value = connection.url;
    $("sheet-off").hidden = !connection.connected;
    $("sheet-choices").hidden = !connection.connected;
    if (!connection.connected) return;

    const picker = (label, choices, value, save) => {
      const select = element("select", {}, element("option", { value: "", textContent: "Leave empty" }),
        ...choices.map((text) => element("option", { value: text, textContent: text })));
      select.value = choices.includes(value) ? value : "";
      select.addEventListener("change", () => run(() => save(select.value), "Saved."));
      return element("label", {}, label, select);
    };
    // A Source column without a dropdown takes any text: then what is sent now is the only choice.
    const sources = connection.choices.source?.length ? connection.choices.source : [sheet.SOURCE];
    $("sheet-selects").replaceChildren(
      picker("Source", sources, connection.source, (source) => sheet.set({ source })),
      ...data.roleProfiles.map((role) => picker(`Resume Version for "${role.name}"`, connection.choices.resume || [], connection.resumes[role.id],
        async (name) => sheet.set({ resumes: { ...(await sheet.get()).resumes, [role.id]: name } })))
    );
  }

  $("sheet-copy").addEventListener("click", () =>
    run(async () => navigator.clipboard.writeText(sheet.script(await sheet.key())), "Script copied. Paste it into Apps Script.")
  );
  $("sheet-form").addEventListener("submit", (event) => {
    event.preventDefault();
    run(async () => {
      showStatus("Checking your sheet...");
      await sheet.connect($("sheet-url").value);
      // The sheet replaces the Excel copy. It can be ticked again under Application tracker.
      await storage.setExcelFile(false);
      await render();
      showStatus("Connected. The Excel copy is now off. Choose a resume version for each role profile below.");
    });
  });
  $("sheet-off").addEventListener("click", () =>
    run(async () => { await sheet.disconnect(); await renderSheet(); }, "Disconnected. Your sheet was not changed.")
  );

  // ---------- tracker ----------

  const isWebAddress = (url) => /^https?:\/\/[^\s]+$/i.test(url || "");
  const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString() : "");
  const longDate = (iso) => (iso ? new Date(iso).toLocaleString() : "");

  function statusOptions(select, selected) {
    select.replaceChildren(
      ...storage.STATUSES.map((status) => element("option", { value: status, textContent: status }))
    );
    select.value = selected;
  }

  async function renderTracker(existingData) {
    const data = existingData || (await storage.getData());
    const filter = $("tracker-filter").value;
    const newestFirst = [...data.tracker].sort((a, b) => String(b.dateSaved).localeCompare(String(a.dateSaved)));
    const shown = newestFirst.filter((entry) => !filter || entry.status === filter);

    const total = data.tracker.length;
    $("tracker-count").textContent = !total
      ? "No jobs saved yet."
      : filter
        ? `Showing ${shown.length} of ${total} jobs (${filter}).`
        : `${total} ${total === 1 ? "job" : "jobs"} saved.`;
    $("tracker-table").hidden = shown.length === 0;
    $("tracker-rows").replaceChildren(...shown.map(trackerRow));

    // The entry being edited was deleted somewhere else.
    if (editingEntryId && !data.tracker.some((entry) => entry.id === editingEntryId)) closeEditor();
  }

  function trackerRow(entry) {
    // Only web addresses become links, so a saved value can never run code.
    const company = entry.company || "(no company)";
    const companyCell = isWebAddress(entry.url)
      ? element("a", { href: entry.url, target: "_blank", rel: "noopener noreferrer", textContent: company })
      : company;

    const status = element("select", { ariaLabel: `Status for ${company}` });
    statusOptions(status, entry.status);
    status.addEventListener("change", () =>
      run(async () => {
        await storage.updateTrackerEntry(entry.id, { status: status.value });
        await trackerChanged("Status updated.");
      })
    );

    const edit = element("button", { type: "button", textContent: "Edit", ariaLabel: `Edit ${company}, ${entry.jobTitle}` });
    edit.addEventListener("click", () => run(() => openEditor(entry.id)));

    const remove = element("button", { type: "button", className: "danger", textContent: "Delete", ariaLabel: `Delete ${company}, ${entry.jobTitle}` });
    remove.addEventListener("click", () => {
      const name = [entry.company, entry.jobTitle].filter(Boolean).join(", ");
      if (!confirm(`Delete the tracker entry for ${name}? This cannot be undone.`)) return;
      run(async () => {
        await storage.deleteTrackerEntry(entry.id);
        await renderTracker();
        await trackerChanged("Tracker entry deleted.");
      });
    });

    return element(
      "tr",
      {},
      element("td", { textContent: shortDate(entry.dateSaved) }),
      element("td", {}, companyCell),
      element("td", { textContent: entry.jobTitle }),
      element("td", {}, status),
      element("td", { textContent: entry.roleProfileName }),
      element("td", { className: "actions" }, edit, " ", remove)
    );
  }

  async function openEditor(entryId) {
    const data = await storage.getData();
    const entry = data.tracker.find((item) => item.id === entryId);
    if (!entry) throw new Error("That tracker entry no longer exists.");
    editingEntryId = entryId;

    $("edit-company").value = entry.company;
    $("edit-title").value = entry.jobTitle;
    $("edit-url").value = entry.url;
    statusOptions($("edit-status"), entry.status);
    $("edit-notes").value = entry.notes;
    $("edit-snapshot").textContent =
      `Saved ${longDate(entry.dateSaved)} with role profile "${entry.roleProfileName || "none"}"` +
      ` and resume "${entry.resumeFilename || "none"}". Last changed ${longDate(entry.updatedAt)}.`;

    $("edit-answers").hidden = entry.answersUsed.length === 0;
    $("edit-answers-count").textContent = `Answers used (${entry.answersUsed.length})`;
    $("edit-answer-list").replaceChildren(
      ...entry.answersUsed.map((item) =>
        element("li", {}, element("strong", { textContent: item.label }), document.createElement("br"), item.value)
      )
    );
    $("edit-history").replaceChildren(
      ...(entry.history || []).map((step) => element("li", { textContent: `${longDate(step.at)}: ${step.status}` }))
    );

    $("tracker-editor").hidden = false;
    $("edit-company").focus();
  }

  function closeEditor() {
    editingEntryId = null;
    $("tracker-editor").hidden = true;
  }

  async function renderRoles(existingData) {
    const data = existingData || (await storage.getData());
    const roles = data.roleProfiles;

    if (!roles.some((role) => role.id === selectedRoleId)) {
      selectedRoleId = data.activeRoleProfileId || roles[0]?.id || null;
    }
    const role = roles.find((item) => item.id === selectedRoleId);

    $("no-roles").hidden = roles.length > 0;
    $("role-area").hidden = !role;
    if (!role) {
      $("answers").replaceChildren();
      return;
    }

    $("role-select").replaceChildren(
      ...roles.map((item) => element("option", { value: item.id, textContent: item.name }))
    );
    $("role-select").value = role.id;
    $("role-name").value = role.name;

    // Check that the file really exists, not just its description.
    const record = role.resume ? await storage.getResume(role.resume.id) : null;
    if (role.id !== selectedRoleId) return; // the selection changed while we waited

    let info = "No resume added yet.";
    if (record) info = `Current resume: ${record.filename} (${formatSize(record.size)})`;
    else if (role.resume) info = `The file for ${role.resume.filename} is missing. Please add it again.`;
    $("resume-info").textContent = info;
    $("resume-input-label").textContent = role.resume ? "Replace with another PDF" : "Choose a PDF";
    $("download-resume").hidden = !record;
    $("remove-resume").hidden = !role.resume;

    $("answers").replaceChildren(...role.answers.map((answer) => answerRow(role.id, answer)));
    $("role-jobs").replaceChildren(
      ...(data.experience.length
        ? data.experience.map((job) => roleJobRow(role, job))
        : [element("p", { textContent: "Add jobs under Work experience first." })])
    );
  }

  function roleJobRow(role, job) {
    const name = [job.jobTitle, job.company].filter(Boolean).join(" at ") || "Untitled job";
    const box = element("textarea", {
      value: role.jobDescriptions?.[job.id] || "",
      maxLength: storage.LIMITS.answer,
      rows: 5,
      placeholder: job.description ? "Empty: the default description is used." : "",
    });
    box.addEventListener("input", () =>
      run(() => storage.setJobDescription(role.id, job.id, box.value), "Saved.")
    );
    return element("label", { className: "answer" }, `${name} (for ${role.name})`, box);
  }

  function answerRow(roleId, answer) {
    const question = element("input", {
      value: answer.question,
      maxLength: storage.LIMITS.question,
      autocomplete: "off",
    });
    const reply = element("textarea", {
      value: answer.answer,
      maxLength: storage.LIMITS.answer,
      rows: 3,
    });
    for (const [key, field] of [["question", question], ["answer", reply]]) {
      field.addEventListener("input", () =>
        run(() => storage.setAnswerField(roleId, answer.id, key, field.value), "Saved.")
      );
    }

    const remove = element("button", { type: "button", className: "danger", textContent: "Delete answer" });
    remove.addEventListener("click", () => {
      const name = question.value.trim() || "(no question)";
      if (!confirm(`Delete this saved answer?\n\n${name}`)) return;
      run(async () => {
        await storage.deleteAnswer(roleId, answer.id);
        await renderRoles();
      }, "Answer deleted.");
    });

    return element(
      "div",
      { className: "answer" },
      element("label", {}, "Question (copy it exactly from the form)", question),
      element("label", {}, "Answer", reply),
      remove
    );
  }

  // ---------- work experience ----------

  function renderExperience(data) {
    const jobs = data.experience;
    $("experience").replaceChildren(...jobs.map((job, index) => experienceCard(job, index, jobs.length)));
    $("add-experience").disabled = jobs.length >= storage.LIMITS.experience;
  }

  async function redrawExperience() {
    const data = await storage.getData();
    renderExperience(data);
    await renderRoles(data);
  }

  function experienceCard(job, index, count) {
    const save = (key, value) => run(() => storage.setExperienceField(job.id, key, value), "Saved.");
    const textBox = (key, labelText, type = "text") => {
      const input = element("input", { type, value: job[key], maxLength: storage.LIMITS.field, autocomplete: "off" });
      input.addEventListener(type === "month" ? "change" : "input", () => save(key, input.value));
      return element("label", {}, labelText, input);
    };

    const endLabel = textBox("endDate", "To", "month");
    const endInput = endLabel.querySelector("input");
    endInput.disabled = job.current;
    const current = element("input", { type: "checkbox", checked: job.current });
    current.addEventListener("change", () => {
      endInput.disabled = current.checked;
      if (current.checked) endInput.value = "";
      save("current", current.checked);
    });

    const description = element("textarea", { value: job.description, maxLength: storage.LIMITS.answer, rows: 5 });
    description.addEventListener("input", () => save("description", description.value));

    const button = (text, className, action) => {
      const node = element("button", { type: "button", textContent: text, className });
      node.addEventListener("click", action);
      return node;
    };
    const up = button("Move up", "", () => run(async () => { await storage.moveExperience(job.id, -1); await redrawExperience(); }));
    const down = button("Move down", "", () => run(async () => { await storage.moveExperience(job.id, 1); await redrawExperience(); }));
    up.disabled = index === 0;
    down.disabled = index === count - 1;
    const remove = button("Delete job", "danger", () => {
      const name = [job.jobTitle, job.company].filter(Boolean).join(" at ") || "this job";
      if (!confirm(`Delete ${name} from your work experience?`)) return;
      run(async () => { await storage.deleteExperience(job.id); await redrawExperience(); }, "Job deleted.");
    });

    return element(
      "div",
      { className: "answer" },
      element("strong", { textContent: `Job ${index + 1}` }),
      element(
        "div",
        { className: "grid" },
        textBox("jobTitle", "Job title"),
        textBox("company", "Company name"),
        textBox("location", "Location"),
        textBox("startDate", "From", "month"),
        endLabel
      ),
      element("label", { className: "inline" }, current, " I currently work here"),
      element("label", {}, "Default role description (used when a role profile has none)", description),
      element("div", { className: "row" }, up, down, remove)
    );
  }

  // ---------- languages ----------

  function renderLanguages(data) {
    $("languages").replaceChildren(...data.languages.map((entry, index) => languageCard(entry, index)));
    $("add-language").disabled = data.languages.length >= storage.LIMITS.languages;
  }

  async function redrawLanguages() {
    renderLanguages(await storage.getData());
  }

  function languageCard(entry, index) {
    const save = (key, value) => run(() => storage.setLanguageField(entry.id, key, value), "Saved.");
    const textBox = (key, labelText, list) => {
      const input = element("input", { type: "text", value: entry[key] || "", maxLength: storage.LIMITS.field, autocomplete: "off" });
      if (list) input.setAttribute("list", list);
      input.addEventListener("input", () => save(key, input.value));
      return element("label", {}, labelText, input);
    };
    const fluent = element("input", { type: "checkbox", checked: entry.fluent });
    fluent.addEventListener("change", () => save("fluent", fluent.checked));
    const remove = element("button", { type: "button", textContent: "Delete language", className: "danger" });
    remove.addEventListener("click", () => {
      if (!confirm(`Delete ${entry.language || "this language"}?`)) return;
      run(async () => { await storage.deleteLanguage(entry.id); await redrawLanguages(); }, "Language deleted.");
    });
    return element(
      "div",
      { className: "answer" },
      element("strong", { textContent: `Language ${index + 1}` }),
      element(
        "div",
        { className: "grid" },
        textBox("language", "Language"),
        textBox("reading", "Reading", "language-levels"),
        textBox("speaking", "Speaking", "language-levels"),
        textBox("writing", "Writing", "language-levels"),
        textBox("comprehension", "Comprehension (optional)", "language-levels"),
        textBox("overall", "Overall (optional)", "language-levels")
      ),
      element("label", { className: "inline" }, fluent, " I am fluent in this language"),
      element("div", { className: "row" }, remove)
    );
  }

  // ---------- job review preferences ----------

  function renderReviewPreferences(data) {
    for (const input of document.querySelectorAll("[data-review]")) {
      if (input.type === "checkbox") input.checked = data.review[input.dataset.review];
      else input.value = data.review[input.dataset.review];
      input.removeAttribute("aria-invalid");
    }
    $("review-skill-names").textContent = skills.names.join(", ");
    renderSkillsRead();
    renderYearsHint(data);
  }

  // Shows how the skills box was understood, so a typo is easy to notice.
  function renderSkillsRead() {
    const { known, own } = skills.readList(document.querySelector('[data-review="skills"]').value);
    $("review-skills-read").hidden = !known.length && !own.length;
    $("review-skills-read").textContent = [
      known.length ? `Skills recognised: ${known.join(", ")}.` : "",
      own.length ? `Looked for exactly as written: ${own.join(", ")}.` : "",
    ].filter(Boolean).join(" ");
  }

  function renderYearsHint(data) {
    const years = jobScore.yearsFromJobs(data.experience);
    $("review-years-hint").textContent = years.with
      ? `Your saved work dates add up to about ${years.without} years without internships and ${years.with} with them. ` +
        "A job counts as an internship when its title says so, and part-time work counts in full, so enter the numbers you would give an employer."
      : "The number without internships is used unless a listing says they count. When it does not say, both scores are shown.";
  }

  async function currentRole() {
    const data = await storage.getData();
    return data.roleProfiles.find((role) => role.id === selectedRoleId);
  }

  // ---------- events ----------

  for (const input of document.querySelectorAll("[data-profile]")) {
    input.addEventListener("input", () =>
      run(() => storage.setProfileField(input.dataset.profile, input.value), "Saved.")
    );
  }
  for (const input of document.querySelectorAll("[data-education]")) {
    input.addEventListener("input", () =>
      run(() => storage.setEducationField(input.dataset.education, input.value), "Saved.")
    );
  }

  $("create-role").addEventListener("submit", (event) => {
    event.preventDefault();
    run(async () => {
      selectedRoleId = await storage.createRoleProfile($("new-role-name").value);
      $("new-role-name").value = "";
      await renderRoles();
    }, "Role profile created.");
  });

  $("role-select").addEventListener("change", () => {
    selectedRoleId = $("role-select").value;
    run(() => renderRoles());
  });

  $("rename-role").addEventListener("submit", (event) => {
    event.preventDefault();
    run(async () => {
      await storage.renameRoleProfile(selectedRoleId, $("role-name").value);
      await renderRoles();
    }, "Renamed.");
  });

  $("duplicate-role").addEventListener("click", () =>
    run(async () => {
      selectedRoleId = await storage.duplicateRoleProfile(selectedRoleId);
      await renderRoles();
    }, "Duplicated. You are now editing the copy.")
  );

  $("delete-role").addEventListener("click", () =>
    run(async () => {
      const role = await currentRole();
      const ok = confirm(
        `Delete the role profile "${role.name}", its resume and its saved answers? This cannot be undone.`
      );
      if (!ok) return;
      await storage.deleteRoleProfile(role.id);
      await renderRoles();
      showStatus("Role profile deleted.");
    })
  );

  $("resume-input").addEventListener("change", () => {
    const input = $("resume-input");
    const file = input.files[0];
    const roleId = selectedRoleId;
    if (!file) return;
    run(async () => {
      const role = await currentRole();
      if (role.resume && !confirm(`Replace "${role.resume.filename}" with "${file.name}"?`)) return;
      await storage.setResume(roleId, file);
      await renderRoles();
      showStatus("Resume saved.");
    }).finally(() => {
      input.value = "";
    });
  });

  $("download-resume").addEventListener("click", () =>
    run(async () => {
      const role = await currentRole();
      const record = await storage.getResume(role.resume.id);
      downloadBlob(new Blob([record.bytes], { type: record.mimeType }), record.filename);
    })
  );

  $("remove-resume").addEventListener("click", () =>
    run(async () => {
      const role = await currentRole();
      if (!confirm(`Remove the resume "${role.resume.filename}" from "${role.name}"?`)) return;
      await storage.removeResume(role.id);
      await renderRoles();
      showStatus("Resume removed.");
    })
  );

  $("add-answer").addEventListener("click", () =>
    run(async () => {
      await storage.addAnswer(selectedRoleId);
      await renderRoles();
      $("answers").lastElementChild?.querySelector("input").focus();
    })
  );

  $("export").addEventListener("click", () =>
    run(async () => {
      const ok = confirm(
        "The backup file contains your personal data and resumes without encryption. Export it?"
      );
      if (!ok) return;
      const { backup: file, missing } = await backup.buildBackup();
      const date = file.exportedAt.slice(0, 10);
      downloadBlob(
        new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
        `job-autofill-backup-${date}.json`
      );
      if (missing.length) {
        showStatus(`Backup created, but resume files were missing for: ${missing.join(", ")}.`, true);
      } else {
        showStatus("Backup created. Check your Downloads folder.");
      }
    })
  );

  $("import-input").addEventListener("change", () => {
    const input = $("import-input");
    const file = input.files[0];
    if (!file) return;
    run(async () => {
      if (file.size > backup.MAX_BACKUP_BYTES) throw new Error("Import rejected: the file is too large.");
      // Check the whole file before asking, and before changing anything.
      const parsed = backup.parseBackup(await file.text());
      const ok = confirm(
        `This backup has ${parsed.data.roleProfiles.length} role profile(s), ` +
          `${parsed.resumes.length} resume(s) and ${parsed.data.tracker.length} tracker entries.\n\n` +
          "Importing REPLACES all data currently in the extension. Continue?"
      );
      if (!ok) return;
      await storage.replaceAll(parsed.data, parsed.resumes);
      selectedRoleId = null;
      await render();
      await trackerChanged("Backup imported.");
    }).finally(() => {
      input.value = "";
    });
  });

  $("delete-all").addEventListener("click", () => {
    const ok = confirm(
      "Delete ALL data: profile, education, role profiles, resumes, answers, job account login, job review preferences and tracker?\n\n" +
        "This cannot be undone. Export a backup first if you might need it."
    );
    if (!ok) return;
    run(async () => {
      await storage.deleteAll();
      selectedRoleId = null;
      await render();
    }, "All data deleted.");
  });

  for (const input of document.querySelectorAll("[data-sensitive]")) {
    input.addEventListener("input", () =>
      run(() => storage.setSensitiveField(input.dataset.sensitive, input.value), "Saved.")
    );
  }
  for (const input of document.querySelectorAll("[data-review]")) {
    const isBox = input.type === "checkbox";
    input.addEventListener(isBox ? "change" : "input", () => {
      if (input.dataset.review === "skills") renderSkillsRead();
      run(async () => {
        // Stays marked until the box holds something that was saved.
        input.setAttribute("aria-invalid", "true");
        await storage.setReviewField(input.dataset.review, isBox ? input.checked : input.value);
        input.removeAttribute("aria-invalid");
      }, "Saved.");
    });
  }
  $("tick-consent").addEventListener("change", () =>
    run(() => storage.setTickConsent($("tick-consent").checked), "Saved.")
  );
  for (const key of ["email", "password"]) {
    $(`login-${key}`).addEventListener("input", () => run(() => storage.setLoginField(key, $(`login-${key}`).value), "Saved."));
  }
  $("login-show").addEventListener("change", () => {
    $("login-password").type = $("login-show").checked ? "text" : "password";
  });
  $("add-language").addEventListener("click", () =>
    run(async () => {
      await storage.addLanguage();
      await redrawLanguages();
      document.querySelector("#languages .answer:last-child input")?.focus();
    })
  );

  $("add-experience").addEventListener("click", () =>
    run(async () => {
      await storage.addExperience();
      await redrawExperience();
      document.querySelector("#experience .answer:last-child input")?.focus();
    })
  );

  // ---------- Excel file ----------

  // Rewrites Downloads\Job Applications\job-tracker.xlsx and says how it went.
  async function trackerChanged(message) {
    showStatus(`${message} Updating the Excel file...`);
    const result = await JAH.excel.sync();
    await renderExcelStatus();
    if (result.skipped) showStatus(message);
    else showStatus(result.ok ? `${message} Excel file updated.` : `${message} ${result.error}`, !result.ok);
  }

  async function renderExcelStatus(existingData) {
    const data = existingData || (await storage.getData());
    $("excel-file").checked = data.preferences.excelFile !== false;
    const last = await JAH.excel.lastStatus();
    $("excel-status").classList.toggle("error", Boolean(last && !last.ok));
    $("excel-status").textContent = data.preferences.excelFile === false
      ? "Off. The file in your Downloads folder is no longer updated."
      : !last
        ? "Not written yet. It is created the next time you save a job, or click Update Excel file now."
        : last.ok
          ? `Last updated ${longDate(last.at)}.`
          : `Last update failed (${longDate(last.at)}): ${last.error}`;
  }

  $("excel-file").addEventListener("change", () =>
    run(async () => {
      await storage.setExcelFile($("excel-file").checked);
      if ($("excel-file").checked) await trackerChanged("Excel file turned on.");
      else {
        await renderExcelStatus();
        showStatus("Excel file turned off.");
      }
    })
  );

  $("excel-now").addEventListener("click", () =>
    run(async () => {
      $("excel-now").disabled = true;
      try {
        const result = await JAH.excel.sync({ force: true });
        await renderExcelStatus();
        showStatus(result.ok ? "Excel file updated." : result.error, !result.ok);
      } finally {
        $("excel-now").disabled = false;
      }
    })
  );

  // ---------- tracker events ----------

  for (const status of storage.STATUSES) {
    $("tracker-filter").append(element("option", { value: status, textContent: status }));
  }
  $("tracker-filter").addEventListener("change", () => run(renderTracker));

  $("tracker-editor").addEventListener("submit", (event) => {
    event.preventDefault();
    run(async () => {
      await storage.updateTrackerEntry(editingEntryId, {
        company: $("edit-company").value,
        jobTitle: $("edit-title").value,
        url: $("edit-url").value,
        status: $("edit-status").value,
        notes: $("edit-notes").value,
      });
      closeEditor();
      await renderTracker();
      await trackerChanged("Tracker entry saved.");
    });
  });

  $("edit-cancel").addEventListener("click", closeEditor);

  $("export-csv").addEventListener("click", () =>
    run(async () => {
      const data = await storage.getData();
      if (!data.tracker.length) throw new Error("The tracker is empty.");
      const ok = confirm(
        "The CSV file lists the companies you applied to and the answers the extension filled. " +
          "It is not encrypted. Keep it private.\n\nExport it now?"
      );
      if (!ok) return;
      const day = new Date().toISOString().slice(0, 10);
      downloadBlob(new Blob([tracker.toCsv(data.tracker)], { type: "text/csv" }), `job-tracker-${day}.csv`);
    })
  );

  // If another tab changes the data while this one is in the background, redraw.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    // The queue saves its list all the time, and none of it is shown here.
    if (Object.keys(changes).every((key) => ["queue", "queueInbox", "sheetRows", "accountHosts"].includes(key))) return;
    if (document.hidden) run(render);
    // A job saved from the popup shows up right away.
    else if (changes.tracker) run(() => renderTracker());
  });

  // Ask the browser not to clear stored files when disk space runs low.
  async function requestPersistence() {
    const persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    $("persist-info").textContent = persisted
      ? "The browser has marked this extension's storage as persistent."
      : "The browser has not marked this storage as persistent, so keep a recent backup.";
  }

  run(render);
  run(requestPersistence);
})();
