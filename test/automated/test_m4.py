"""End-to-end Milestone 4 test: Save to tracker in the popup, the tracker table on the
settings page, CSV export and backups.

Run:  python test/automated/test_m4.py
Windows only. Needs Chrome, openssl and Python 3. Uses only a temporary Chrome profile
and fake data. Downloads, including the Excel file, go to a temporary folder, never to
your Downloads folder.
"""
import json, os, sys, time

sys.dont_write_bytecode = True
from harness import World, GREENHOUSE, EMPLOYER, WORKDAY, ROOT, Page

FAKE = json.load(open(os.path.join(ROOT, "test", "fake-profile.json"), encoding="utf-8"))
invest, credit = FAKE["data"]["roleProfiles"][0], FAKE["data"]["roleProfiles"][1]

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

VALUES = """(() => { const out = {}; document.querySelectorAll('input, textarea, select').forEach((e, i) => {
  out[e.id || e.name || 'x' + i] = (e.type === 'checkbox' || e.type === 'radio') ? e.checked : (e.type === 'file' ? e.files.length : e.value); });
  return out; })()"""
WATCH = "JSON.stringify(window.__watch)"
CLEAN = '{"submits":0,"blocked":[],"clicks":[]}'
FORM = """(() => ({
  visible: !document.getElementById('tracker-form').hidden,
  company: document.getElementById('track-company').value,
  title: document.getElementById('track-title').value,
  url: document.getElementById('track-url').value,
  status: document.getElementById('track-status').value,
  statuses: [...document.getElementById('track-status').options].map(o => o.value),
  role: document.getElementById('track-role').textContent,
  answersShown: !document.getElementById('track-answers').hidden,
  answers: [...document.querySelectorAll('#track-answer-list li')].map(li => li.querySelector('strong').textContent),
  duplicate: document.getElementById('track-duplicate').hidden ? '' : document.getElementById('track-duplicate').textContent,
  message: document.getElementById('message').textContent }))()"""

w = World()
options = w.import_profile()
XLSX = os.path.join(w.downloads, "Job Applications", "job-tracker.xlsx")


def tracker():
    return options.js("JAH.storage.getData().then(d => d.tracker)")


def click_save(popup):
    """One click on Save to tracker; waits until it has finished (saved, or found the job already saved)."""
    popup.js("document.getElementById('message').textContent = ''; document.getElementById('save-to-tracker').click()")
    popup.wait("!document.getElementById('save-to-tracker').disabled && (!document.getElementById('tracker-form').hidden"
               " || /Saved .* to your tracker\\.(?! Updating)/.test(document.getElementById('message').textContent))", 30)
    popup.b.pump(0.3)
    state = popup.js(FORM)
    state["editSaved"] = not popup.js("document.getElementById('edit-saved').hidden")
    state["error"] = popup.js("document.getElementById('message').classList.contains('error')")
    return state


def save_changes(popup, **values):
    ids = {"company": "track-company", "title": "track-title", "url": "track-url", "status": "track-status", "notes": "track-notes"}
    for key, value in values.items():
        popup.js(f"document.getElementById({json.dumps(ids[key])}).value = {json.dumps(value)}")
    popup.js("document.getElementById('message').textContent = ''; document.querySelector('#tracker-form [type=submit]').click()")
    popup.wait("!/Updating/.test(document.getElementById('message').textContent) && document.getElementById('message').textContent !== ''", 30)
    popup.b.pump(0.3)
    return popup.js(FORM)


start = len(tracker())
check("fake profile has one older tracker entry", start == 1, start)

# ---------- 1. mock form: autofill, then one click saves; answers used are recorded ----------
url = f"https://{EMPLOYER}/files/mock-form.html"
page = Page(w.browser, url)
popup = w.open_popup("mock-form.html")
popup.autofill()
form = click_save(popup)
entries = tracker()
mock = entries[-1]
check("mock: one click saved one entry", len(entries) == start + 1, len(entries))
check("mock: URL saved from the page", mock["url"] == url, mock["url"])
check("mock: no company or title on the page, so the tab title is used", (mock["company"], mock["jobTitle"]) == ("", "Mock job application"), mock)
check("mock: form opens to check the details", form["visible"] and "didn't show the company" in form["duplicate"], form)
check("mock: status starts at Saved", form["status"] == "Saved" and mock["status"] == "Saved")
check("mock: all six statuses offered",
      form["statuses"] == ["Saved", "Applied", "Interviewing", "Offer", "Rejected", "Withdrawn"], form["statuses"])
check("mock: role and resume shown", "Investment Analyst" in form["role"] and invest["resume"]["filename"] in form["role"], form["role"])
check("mock: saved answers that were filled are listed",
      sorted(form["answers"]) == ["How did you hear about us?", "Why are you interested in this role?"], form["answers"])
check("mock: sponsorship answer not listed (it was not filled)", not any("sponsor" in a.lower() for a in form["answers"]))
check("mock: label says answers were filled by the extension",
      "Filled by the extension" in popup.js("document.getElementById('track-answers').textContent"))
check("mock: popup says saved does not mean applied",
      "Saved does not mean applied" in popup.js("document.getElementById('tracker-form').textContent"))
check("mock: popup says the Excel file was updated", "Excel file updated" in form["message"], form["message"])

form = save_changes(popup, company="", title="")
check("mock: clearing both company and title is refused", "company or a job title" in form["message"] and form["visible"], form["message"])
form = save_changes(popup, company="Mock Employer", title="Investment Analyst", notes="Referred by a fake friend")
check("mock: form closes after saving changes", not form["visible"] and "Tracker entry saved" in form["message"], form)
entries = tracker()
mock = entries[-1]
check("mock: corrections update the same entry", len(entries) == start + 1)
check("mock: entry has the corrected details",
      (mock["company"], mock["jobTitle"], mock["url"], mock["notes"]) == ("Mock Employer", "Investment Analyst", url, "Referred by a fake friend"), mock)
check("mock: status Saved with one history step", mock["status"] == "Saved" and [h["status"] for h in mock["history"]] == ["Saved"])
check("mock: role and resume recorded",
      mock["roleProfileName"] == "Investment Analyst" and mock["resumeFilename"] == invest["resume"]["filename"])
why = next(a for a in invest["answers"] if a["question"].startswith("Why"))
check("mock: answer text recorded", {"label": "Why are you interested in this role?", "value": why["answer"]} in mock["answersUsed"], mock["answersUsed"])
check("mock: profile basics not counted as answers", not any(a["label"].lower().startswith(("first", "email")) for a in mock["answersUsed"]))
check("mock: nothing submitted", page.js("JSON.stringify(window.__watch || null)") in (CLEAN, "null"))
popup.close(); page.close()

# ---------- 2. answers used are a snapshot ----------
options.js(f"""(async () => {{ const d = await JAH.storage.getData();
  const role = d.roleProfiles.find(r => r.id === {json.dumps(invest['id'])});
  const answer = role.answers.find(a => a.question.startsWith('Why'));
  await JAH.storage.setAnswerField(role.id, answer.id, 'answer', 'A completely different fake answer'); }})()""")
again = [e for e in tracker() if e["id"] == mock["id"]][0]
check("snapshot: editing the role profile does not change the saved entry", again["answersUsed"] == mock["answersUsed"])
check("snapshot: the role profile really did change", "completely different" in json.dumps(options.js("JAH.storage.getData().then(d => d.roleProfiles)")))

# ---------- 3. Greenhouse after autofill: one click, nothing to type ----------
url = f"https://{GREENHOUSE}/fixture/sparkfund"
page = Page(w.browser, url)
popup = w.open_popup("/fixture/sparkfund")
popup.autofill()
form = click_save(popup)
sparkfund = tracker()[-1]
check("greenhouse: saved in one click, no form", not form["visible"] and len(tracker()) == start + 2, form)
check("greenhouse: company, title and URL read from the page",
      (sparkfund["company"], sparkfund["jobTitle"], sparkfund["url"]) == ("Sparkfund", "Finance Analyst", url), sparkfund)
check("greenhouse: message names the job", "Saved Finance Analyst at Sparkfund to your tracker." in form["message"], form["message"])
check("greenhouse: Edit saved details offered", form["editSaved"])
popup.js("document.getElementById('edit-saved').click()"); popup.b.pump(0.5)
form = popup.js(FORM)
check("greenhouse: Edit opens the saved entry", form["visible"] and form["company"] == "Sparkfund", form)
save_changes(popup, status="Applied")
sparkfund = [e for e in tracker() if e["id"] == sparkfund["id"]][0]
check("greenhouse: status changed from the popup, history kept",
      sparkfund["status"] == "Applied" and [h["status"] for h in sparkfund["history"]] == ["Saved", "Applied"], sparkfund["history"])
popup.close()
popup = w.open_popup("/fixture/sparkfund")
count = len(tracker())
form = click_save(popup)
check("greenhouse: saving the same job again adds nothing", len(tracker()) == count, len(tracker()))
check("greenhouse: it says the job is already saved", "Already in your tracker" in form["duplicate"] and form["visible"], form)
popup.close(); page.close()

# ---------- 4. Save without autofill fills nothing ----------
url = f"https://{GREENHOUSE}/fixture/yale"
page = Page(w.browser, url)
before = page.js(VALUES)
popup = w.open_popup("/fixture/yale")
form = click_save(popup)
yale = tracker()[-1]
check("no autofill: company and title read from the page", (yale["company"], yale["jobTitle"]) == ("Yale Investments", "Full-Time Analyst"), yale)
check("no autofill: entry saved with empty answers", yale["answersUsed"] == [])
check("no autofill: role recorded is the selected one", yale["roleProfileName"] == "Investment Analyst", yale["roleProfileName"])
check("no autofill: page values unchanged", page.js(VALUES) == before)
check("no autofill: nothing clicked or submitted", page.js(WATCH) == CLEAN, page.js(WATCH))
popup.close(); page.close()


# ---------- 5. Company and title on other platforms (each saved, checked, then removed) ----------
def save_and_read(url, url_part):
    page = Page(w.browser, url); w.browser.pump(1)
    before = len(tracker())
    popup = w.open_popup(url_part)
    form = click_save(popup)
    untouched = page.js(WATCH) == CLEAN
    popup.close(); page.close()
    entries = tracker()
    added = entries[-1] if len(entries) > before else None
    if added:
        options.js(f"JAH.storage.deleteTrackerEntry({json.dumps(added['id'])})")
    return added, form, untouched

entry, form, untouched = save_and_read(f"https://{EMPLOYER}/careers", "/careers")
check("embedded: company and title from the Greenhouse frame",
      (entry["company"], entry["jobTitle"]) == ("Onbe", "Join Our Talent Community"), entry)
check("embedded: URL is the employer page you are on", entry["url"] == f"https://{EMPLOYER}/careers", entry["url"])
check("embedded: employer page untouched", untouched)

entry, form, untouched = save_and_read(f"https://{WORKDAY}/workday/my-information", "/workday/my-information")
check("workday: title from the job heading", entry["jobTitle"] == "Cash Trade Processing Analyst", entry)
check("workday: company from the Workday address", entry["company"] == "Acme", entry)
check("workday: page untouched", untouched)

entry, form, untouched = save_and_read(f"https://{EMPLOYER}/jobs/single", "/jobs/single")
check("job data: title read, entity decoded", entry["jobTitle"] == "Senior Analyst & Planner", entry)
check("job data: company read", entry["company"] == "Example Corp", entry)
check("job data: no form needed", not form["visible"], form)
check("job data: page untouched", untouched)
entry, form, _ = save_and_read(f"https://{EMPLOYER}/jobs/string-org", "/jobs/string-org")
check("job data: employer given as text", (entry["jobTitle"], entry["company"]) == ("Data Engineer", "Plain Text Inc"), entry)
entry, form, _ = save_and_read(f"https://{EMPLOYER}/jobs/listing", "/jobs/listing")
check("job data: a list of several jobs is not used", (entry["jobTitle"], entry["company"]) == ("Apply now", "") and form["visible"], entry)
entry, form, _ = save_and_read(f"https://{EMPLOYER}/jobs/none", "/jobs/none")
check("job data: none on the page, tab title used and form opened", (entry["jobTitle"], entry["company"]) == ("Apply now", "") and form["visible"], entry)
count = len(tracker())
entry, form, _ = save_and_read(f"https://{GREENHOUSE}/fixture/sparkfund?jobdata=conflict", "jobdata=conflict")
check("job data: Greenhouse's own details win, so it matches the saved Sparkfund job",
      entry is None and (form["title"], form["company"]) == ("Finance Analyst", "Sparkfund") and "Already in your tracker" in form["duplicate"], form)
check("same company and title at a different URL is not added twice", len(tracker()) == count)

# ---------- 6. Settings page tracker table ----------
options.js("location.reload()"); w.browser.pump(1.5)
options.wait("document.querySelectorAll('#tracker-rows tr').length > 0")
ROWS = "[...document.querySelectorAll('#tracker-rows tr')].map(tr => [...tr.cells].slice(0, 5).map(td => td.querySelector('select') ? td.querySelector('select').value : td.textContent))"
rows = options.js(ROWS)
check("table: one row per entry", len(rows) == len(tracker()), rows)
check("table: newest first", rows[0][1] == "Yale Investments" and rows[-1][1] == "Example Capital", [r[1] for r in rows])
check("table: count shown", options.js("document.getElementById('tracker-count').textContent") == f"{len(rows)} jobs saved.")
links = options.js("[...document.querySelectorAll('#tracker-rows a')].map(a => [a.href, a.target, a.rel])")
check("table: company links open in a new tab safely", all(t == "_blank" and r == "noopener noreferrer" for _, t, r in links) and len(links) == len(rows), links)

options.js("(() => { const s = document.getElementById('tracker-filter'); s.value = 'Applied'; s.dispatchEvent(new Event('change')); })()")
w.browser.pump(0.5)
rows = options.js(ROWS)
check("filter: only Applied shown", [r[1] for r in rows] == ["Sparkfund"] and "Showing 1 of" in options.js("document.getElementById('tracker-count').textContent"), rows)
options.js("(() => { const s = document.getElementById('tracker-filter'); s.value = 'Offer'; s.dispatchEvent(new Event('change')); })()")
w.browser.pump(0.5)
check("filter: empty status hides the table", options.js("document.getElementById('tracker-table').hidden"))
options.js("(() => { const s = document.getElementById('tracker-filter'); s.value = ''; s.dispatchEvent(new Event('change')); })()")
w.browser.pump(0.5)

# Inline status change records history.
options.js(f"""(() => {{ const row = [...document.querySelectorAll('#tracker-rows tr')].find(tr => tr.cells[1].textContent === 'Mock Employer');
  const s = row.querySelector('select'); s.value = 'Interviewing'; s.dispatchEvent(new Event('change')); }})()""")
w.browser.pump(1)
entry = [e for e in tracker() if e["id"] == mock["id"]][0]
check("status: inline change saved", entry["status"] == "Interviewing")
check("status: history records both steps", [h["status"] for h in entry["history"]] == ["Saved", "Interviewing"], entry["history"])
check("status: last-changed date moved", entry["updatedAt"] > entry["dateSaved"])

# Editor.
EDIT_ROW = "[...document.querySelectorAll('#tracker-rows tr')].find(tr => tr.cells[1].textContent === 'Mock Employer')"
options.js(f"{EDIT_ROW}.querySelector('button').click()"); w.browser.pump(0.5)
editor = options.js("""({ open: !document.getElementById('tracker-editor').hidden, company: document.getElementById('edit-company').value,
  answers: [...document.querySelectorAll('#edit-answer-list li strong')].map(s => s.textContent),
  history: [...document.querySelectorAll('#edit-history li')].map(li => li.textContent),
  hint: document.getElementById('edit-answers').textContent })""")
check("editor: opens with the entry", editor["open"] and editor["company"] == "Mock Employer", editor)
check("editor: answers used shown read-only with the label", len(editor["answers"]) == 2 and "Filled by the extension" in editor["hint"], editor)
check("editor: history shown", len(editor["history"]) == 2 and editor["history"][1].endswith("Interviewing"), editor["history"])
options.js("document.getElementById('edit-url').value = 'javascript:alert(1)'; document.querySelector('#tracker-editor [type=submit]').click()")
w.browser.pump(0.8)
check("editor: javascript: link refused", "must start with http" in options.js("document.getElementById('status').textContent")
      and [e for e in tracker() if e["id"] == mock["id"]][0]["url"].startswith("https://"))
options.js("""document.getElementById('edit-url').value = 'https://www.example-employer.test/jobs/42';
  document.getElementById('edit-notes').value = 'Phone screen booked (fake)';
  document.querySelector('#tracker-editor [type=submit]').click()""")
w.browser.pump(0.8)
entry = [e for e in tracker() if e["id"] == mock["id"]][0]
check("editor: changes saved", entry["url"].endswith("/jobs/42") and entry["notes"] == "Phone screen booked (fake)", entry)
check("editor: answers used unchanged by editing", entry["answersUsed"] == mock["answersUsed"])
check("editor: closes after saving", options.js("document.getElementById('tracker-editor').hidden"))

# Delete: cancel, then confirm.
count = len(tracker())
DELETE_YALE = ("setTimeout(() => [...document.querySelectorAll('#tracker-rows tr')]"
               ".find(tr => tr.cells[1].textContent === 'Yale Investments').querySelector('.danger').click(), 0); true")
options.js(DELETE_YALE)
message = options.dialog(False)
check("delete: asks first and names the job", "Yale Investments" in message and "cannot be undone" in message, message)
check("delete: cancel keeps the entry", len(tracker()) == count)
options.js(DELETE_YALE)
options.dialog(True)
check("delete: confirm removes only that entry",
      len(tracker()) == count - 1 and not any(e["company"] == "Yale Investments" for e in tracker()))
check("delete: row gone from the table", "Yale Investments" not in json.dumps(options.js(ROWS)))

# ---------- 7. Page text is shown as plain text, never as markup ----------
NASTY = '<img src=x onerror="window.__pwned=1">Evil Corp'
options.js(f"""JAH.storage.addTrackerEntry({{ company: {json.dumps(NASTY)}, jobTitle: '<b>Bold</b>', url: 'https://evil.example/x',
  answersUsed: [{{ label: '<script>window.__pwned=2</script>', value: '<i>x</i>' }}] }})""")
w.browser.pump(1)
check("markup: table updates when a job is added elsewhere", any(r[1] == NASTY for r in options.js(ROWS)))
options.js("[...document.querySelectorAll('#tracker-rows tr')].find(tr => tr.cells[1].textContent.includes('Evil')).querySelector('button').click()")
w.browser.pump(0.5)
check("markup: no image, bold or script elements created",
      options.js("document.querySelectorAll('#tracker-rows img, #tracker-rows b, #edit-answer-list script, #edit-answer-list i').length") == 0)
check("markup: no code ran", options.js("window.__pwned === undefined"))
options.js("document.getElementById('edit-cancel').click()")
rejected = options.js("JAH.storage.addTrackerEntry({ company: 'X', url: 'javascript:alert(1)' }).then(() => 'saved', e => e.message)")
check("markup: javascript: URL refused at save time", "must start with http" in rejected, rejected)

# ---------- 8. CSV ----------
csv_cells = options.js("""['=HYPERLINK("http://bad")', '+1', '-2', '@SUM(A1)', '\\tTab', 'Plain, "quoted" text', 'Line\\nbreak']
  .map(v => JAH.tracker.csvCell(v))""")
check("csv: formulas made plain text and quotes doubled", csv_cells == [
    '"\'=HYPERLINK(""http://bad"")"', '"\'+1"', '"\'-2"', '"\'@SUM(A1)"', '"\'\tTab"', '"Plain, ""quoted"" text"', '"Line\nbreak"'], csv_cells)
captured = options.js("""(async () => {
  const realCreate = URL.createObjectURL; let blob = null;
  URL.createObjectURL = (b) => { blob = b; return realCreate.call(URL, b); };
  window.__csvBlob = () => blob;
  setTimeout(() => document.getElementById('export-csv').click(), 0); return true; })()""")
message = options.dialog(True)
w.browser.pump(0.5)
csv = options.js("window.__csvBlob() ? window.__csvBlob().text() : null")
check("csv: export warns about personal data", "not encrypted" in message, message)
check("csv: file produced", bool(csv))
if csv:
    lines = csv.split("\r\n")
    # Blob.text() hides the UTF-8 marker, so read the first raw bytes instead.
    first = options.js("window.__csvBlob().slice(0, 3).arrayBuffer().then(b => [...new Uint8Array(b)])")
    check("csv: starts with the UTF-8 marker Excel needs", first == [0xEF, 0xBB, 0xBF], first)
    check("csv: header row first", lines[0].startswith('"Date saved","Company"'), lines[0])
    check("csv: answers column labelled as filled by the extension", "Answers used (filled by the extension)" in lines[0])
    check("csv: evil company is plain text", '"<img src=x onerror=""window.__pwned=1"">Evil Corp"' in csv)
    check("csv: includes status history", "Saved; " in csv and "Interviewing" in csv)
    check("csv: one row per entry", csv.count("https://") >= len(tracker()))

# ---------- 9. Backup keeps the tracker, including history ----------
round_trip = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup();
  const parsed = JAH.backup.parseBackup(JSON.stringify(backup)); return parsed.data.tracker; })()""")
check("backup: tracker survives export and import", [e["id"] for e in round_trip] == [e["id"] for e in tracker()])
mine = [e for e in round_trip if e["id"] == mock["id"]][0]
check("backup: history and answers kept", [h["status"] for h in mine["history"]] == ["Saved", "Interviewing"] and mine["answersUsed"] == mock["answersUsed"])
old = [e for e in round_trip if e["id"] == "fake-tracker-1"][0]
check("backup: older entry without history gets one", old["history"] == [{"status": "Saved", "at": "2026-01-15T12:00:00.000Z"}], old)
bad = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup(); backup.data.tracker[0].url = 'javascript:alert(1)';
  try { JAH.backup.parseBackup(JSON.stringify(backup)); return 'accepted'; } catch (e) { return e.message; } })()""")
check("backup: import with a javascript: link is rejected", "http or https" in bad, bad)

# ---------- 10. Common application questions ----------
for source in ("lib/fieldMap.js", "lib/questions.js", "lib/choices.js", "content/engine.js"):
    options.js(open(os.path.join(ROOT, source), encoding="utf-8").read() + "; true")
COMMON = """(() => {
  const field = (label) => ({type: 'text', sources: {label}, group: '', description: '', heading: ''});
  const labels = ['Address Line 1 *', 'Address Line 2', 'Street address', 'Postal Code', 'ZIP / Postal Code', 'Zip code',
    'Country', 'Middle Name', 'How Did You Hear About Us?', 'How did you hear about this job?'];
  const profile = {...JAH.storage.emptyData().profile, addressLine1: '1 Fake Way', addressLine2: 'Unit 2', postalCode: '10001',
    country: 'United States', middleName: 'J', howHeard: 'LinkedIn'};
  const fields = labels.map((label, index) => ({index, type: 'text', formIndex: index, maxLength: 0, label, ...JAH.engine.classify(field(label))}));
  const planned = JAH.engine.plan(fields, {profile, education: JAH.storage.emptyData().education}, {answers: []});
  return { filled: planned.fills.map(f => [labels[f.index], f.value]), review: planned.results.map(r => [r.label, r.reason]),
    stillSensitive: ['Are you legally authorized to work in the United States?', 'Will you require visa sponsorship?', 'Expected salary']
      .filter(l => { const c = JAH.engine.classify(field(l)); return !(c.sensitive || /Sensitive/.test(c.reason)); }),
    // No Sensitive answers saved: nothing sensitive is filled.
    sensitiveFilled: JAH.engine.plan(['Are you legally authorized to work in the United States?', 'Will you require visa sponsorship?'].map((l, index) =>
      ({index, type: 'text', formIndex: 0, maxLength: 0, label: l, ...JAH.engine.classify(field(l))})), {profile, education: JAH.storage.emptyData().education}, {answers: []}).fills.length };
})()"""
common = options.js(COMMON)
check("common: Workday-style address, ZIP, country, middle name and source labels all match", common["filled"] == [
    ["Address Line 1 *", "1 Fake Way"], ["Address Line 2", "Unit 2"], ["Street address", "1 Fake Way"], ["Postal Code", "10001"],
    ["ZIP / Postal Code", "10001"], ["Zip code", "10001"], ["Country", "United States"], ["Middle Name", "J"],
    ["How Did You Hear About Us?", "LinkedIn"], ["How did you hear about this job?", "LinkedIn"]], common)
check("common: sensitive questions recognised as sensitive", common["stillSensitive"] == [], common["stillSensitive"])
check("common: sensitive questions not filled without a preset answer", common["sensitiveFilled"] == 0, common["sensitiveFilled"])
empty = options.js(COMMON.replace("addressLine1: '1 Fake Way'", "addressLine1: ''"))
check("common: an empty answer is left for you", ["Address Line 1 *", "Your profile has no address line 1 yet."] in empty["review"], empty["review"])

old = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup();
  for (const key of ['middleName', 'addressLine1', 'addressLine2', 'postalCode', 'country', 'howHeard']) delete backup.data.profile[key];
  try { return JAH.backup.parseBackup(JSON.stringify(backup)).data.profile; } catch (e) { return e.message; } })()""")
check("common: a backup from before these questions still imports", isinstance(old, dict) and old["addressLine1"] == "" and old["firstName"] == "Alexandra", old)
options.js("location.reload()"); w.browser.pump(1.5)
shown = options.js("[...document.querySelectorAll('#common-heading ~ .grid input')].map(i => [i.dataset.profile, i.value])")
check("common: settings show the fake answers", ["postalCode", "10001"] in shown and ["howHeard", "University careers page"] in shown, shown)

# ---------- 11. Work experience and education dates ----------
CARDS = "[...document.querySelectorAll('#experience .answer')].map(c => [...c.querySelectorAll('input, textarea')].map(i => i.type === 'checkbox' ? i.checked : i.value))"
cards = options.js(CARDS)
check("experience: fake jobs shown in order", [c[0] for c in cards] == ["Finance Intern", "Teaching Assistant"], cards)
check("experience: current job has no end date and the box is ticked", cards[1][4] == "" and cards[1][5] is True, cards[1])
check("experience: To box disabled for the current job",
      options.js("document.querySelectorAll('#experience .answer')[1].querySelectorAll('input[type=month]')[1].disabled"))
check("education: start date shown", options.js("document.querySelector('[data-education=startDate]').value") == "2023-09")

options.js("document.getElementById('add-experience').click()"); w.browser.pump(0.8)
options.js("""(() => { const card = [...document.querySelectorAll('#experience .answer')].pop();
  const [title, company, location, from] = card.querySelectorAll('input');
  title.value = 'Fake Analyst'; title.dispatchEvent(new Event('input'));
  company.value = '<b>Fake Co</b>'; company.dispatchEvent(new Event('input'));
  from.value = '2023-01'; from.dispatchEvent(new Event('change'));
  const text = card.querySelector('textarea'); text.value = 'Line one\\nLine two'; text.dispatchEvent(new Event('input')); })()""")
w.browser.pump(1)
jobs = options.js("JAH.storage.getData().then(d => d.experience)")
check("experience: new job saved as you type", jobs[-1]["jobTitle"] == "Fake Analyst" and jobs[-1]["company"] == "<b>Fake Co</b>"
      and jobs[-1]["startDate"] == "2023-01" and jobs[-1]["description"] == "Line one\nLine two", jobs[-1])
options.js("[...document.querySelectorAll('#experience .answer')].pop().querySelector('input[type=checkbox]').click()"); w.browser.pump(0.8)
check("experience: ticking 'currently work here' saves it", options.js("JAH.storage.getData().then(d => d.experience[2].current)") is True)
options.js("[...document.querySelectorAll('#experience .answer')].pop().querySelectorAll('button')[0].click()"); w.browser.pump(0.8)
check("experience: move up reorders", [j["jobTitle"] for j in options.js("JAH.storage.getData().then(d => d.experience)")]
      == ["Finance Intern", "Fake Analyst", "Teaching Assistant"])
check("experience: company shown as text, not markup", options.js("document.querySelectorAll('#experience b').length") == 0)
bad_date = options.js("JAH.storage.setExperienceField(" + json.dumps(jobs[-1]["id"]) + ", 'startDate', 'June 2023').then(() => 'saved', e => e.message)")
check("experience: a date that is not a month is refused", "month and year" in bad_date, bad_date)

options.js("setTimeout(() => document.querySelectorAll('#experience .answer')[1].querySelector('.danger').click(), 0); true")
message = options.dialog(False)
check("experience: delete asks first", "Fake Analyst" in message, message)
options.js("setTimeout(() => document.querySelectorAll('#experience .answer')[1].querySelector('.danger').click(), 0); true")
options.dialog(True)
check("experience: delete removes only that job", [j["jobTitle"] for j in options.js("JAH.storage.getData().then(d => d.experience)")]
      == ["Finance Intern", "Teaching Assistant"])

trip = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup();
  const parsed = JAH.backup.parseBackup(JSON.stringify(backup)).data;
  delete backup.data.experience; delete backup.data.education.startDate;
  const older = JAH.backup.parseBackup(JSON.stringify(backup)).data;
  backup.data.experience = [{ id: 'x1', jobTitle: '', company: '', location: '', startDate: 'soon', endDate: '', description: '', current: false }];
  let bad; try { JAH.backup.parseBackup(JSON.stringify(backup)); bad = 'accepted'; } catch (e) { bad = e.message; }
  return { jobs: parsed.experience.map(j => j.jobTitle), start: parsed.education.startDate, olderJobs: older.experience, olderStart: older.education.startDate, bad }; })()""")
check("backup: work experience and education start date kept", trip["jobs"] == ["Finance Intern", "Teaching Assistant"] and trip["start"] == "2023-09", trip)
check("backup: older file without them still imports", trip["olderJobs"] == [] and trip["olderStart"] == "", trip)
check("backup: a bad job date is rejected", "2024-06" in trip["bad"], trip["bad"])

# ---------- 12. Each role profile has its own bullet points per job ----------
options.js("location.reload()")
time.sleep(1.5)
roles = options.js("JAH.storage.getData().then(d => d.roleProfiles.map(r => r.id))")
job_ids = options.js("JAH.storage.getData().then(d => d.experience.map(j => j.id))")
boxes = options.js("[...document.querySelectorAll('#role-jobs textarea')].length")
check("role bullets: one box per saved job in the role profile section", boxes == len(job_ids), boxes)
options.js("""(() => { const box = document.querySelector('#role-jobs textarea');
  box.value = '- Role-specific bullet'; box.dispatchEvent(new Event('input', {bubbles: true})); })()""")
time.sleep(0.8)
own = options.js("JAH.storage.getData().then(d => d.roleProfiles.map(r => r.jobDescriptions || {}))")
check("role bullets: typing saves for the shown role only",
      sum(1 for o in own if o.get(job_ids[0]) == "- Role-specific bullet") == 1, own)
trip = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup();
  const parsed = JAH.backup.parseBackup(JSON.stringify(backup)).data;
  backup.data.roleProfiles[0].jobDescriptions = { 'gone-job': 'x' };
  const orphan = JAH.backup.parseBackup(JSON.stringify(backup)).data.roleProfiles[0].jobDescriptions;
  backup.data.roleProfiles[0].jobDescriptions = { 'bad id!': 'x' };
  let bad; try { JAH.backup.parseBackup(JSON.stringify(backup)); bad = 'accepted'; } catch (e) { bad = e.message; }
  return { kept: parsed.roleProfiles.map(r => r.jobDescriptions), orphan, bad }; })()""")
check("backup: role bullets kept", any(k.get(job_ids[0]) == "- Role-specific bullet" for k in trip["kept"]), trip)
check("backup: bullets for a job not in the file are dropped", trip["orphan"] == {}, trip)
check("backup: a bad job id is rejected", "invalid job id" in trip["bad"], trip["bad"])
dup = options.js(f"""(async () => {{ const d = await JAH.storage.getData();
  const source = d.roleProfiles.find(r => (r.jobDescriptions || {{}})[{json.dumps(job_ids[0])}]);
  await JAH.storage.duplicateRoleProfile(source.id);
  const after = await JAH.storage.getData();
  await JAH.storage.deleteExperience({json.dumps(job_ids[0])});
  const gone = await JAH.storage.getData();
  return {{ copy: after.roleProfiles[after.roleProfiles.length - 1].jobDescriptions,
           leftover: gone.roleProfiles.filter(r => Object.keys(r.jobDescriptions || {{}}).length).length }}; }})()""")
check("role bullets: duplicating a profile copies them", dup["copy"].get(job_ids[0]) == "- Role-specific bullet", dup)
check("role bullets: deleting a job removes its bullets everywhere", dup["leftover"] == 0, dup)

# ---------- 13. Languages and sensitive answers in settings ----------
options.js("document.getElementById('add-language').click(); true")
time.sleep(1)
options.js("""(() => { const card = document.querySelector('#languages .answer:last-child'); const boxes = card.querySelectorAll('input[type=text]');
  const put = (box, v) => { box.value = v; box.dispatchEvent(new Event('input', {bubbles: true})); };
  put(boxes[0], 'French'); put(boxes[1], 'Beginner'); const fl = card.querySelector('input[type=checkbox]'); fl.checked = true; fl.dispatchEvent(new Event('change', {bubbles: true})); })()""")
options.js("""(() => { const box = document.querySelector('[data-sensitive=sponsorship]'); box.value = 'No'; box.dispatchEvent(new Event('input', {bubbles: true}));
  const tick = document.getElementById('tick-consent'); tick.checked = true; tick.dispatchEvent(new Event('change', {bubbles: true})); })()""")
time.sleep(1)
saved = options.js("JAH.storage.getData().then(d => ({ langs: d.languages, sensitive: d.sensitive, prefs: d.preferences }))")
check("languages: saved from the settings page", saved["langs"] and saved["langs"][-1]["language"] == "French"
      and saved["langs"][-1]["reading"] == "Beginner" and saved["langs"][-1]["fluent"] is True, saved["langs"])
check("sensitive: answer saved from the settings page", saved["sensitive"]["sponsorship"] == "No" and saved["sensitive"]["gender"] == "", saved["sensitive"])
check("consent switch saved", saved["prefs"]["tickConsent"] is True, saved["prefs"])
trip = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup();
  const parsed = JAH.backup.parseBackup(JSON.stringify(backup)).data;
  delete backup.data.languages; delete backup.data.sensitive; delete backup.data.preferences;
  const older = JAH.backup.parseBackup(JSON.stringify(backup)).data;
  backup.data.preferences = { tickConsent: 'yes' };
  let bad; try { JAH.backup.parseBackup(JSON.stringify(backup)); bad = 'accepted'; } catch (e) { bad = e.message; }
  return { langs: parsed.languages.map(l => l.language), sponsorship: parsed.sensitive.sponsorship, tick: parsed.preferences.tickConsent,
           olderLangs: older.languages, olderTick: older.preferences.tickConsent, olderSponsor: older.sensitive.sponsorship, bad }; })()""")
check("backup: languages, sensitive answers and the consent switch kept",
      "French" in trip["langs"] and trip["sponsorship"] == "No" and trip["tick"] is True, trip)
check("backup: older file without them imports with everything off",
      trip["olderLangs"] == [] and trip["olderTick"] is False and trip["olderSponsor"] == "", trip)
check("backup: a bad consent switch value is rejected", "tickConsent" in trip["bad"], trip["bad"])

# ---------- 14. Excel file in Downloads\Job Applications ----------
import ctypes, zipfile
import xml.etree.ElementTree as ET
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
FOLDER = os.path.join(w.downloads, "Job Applications")


def read_xlsx():
    with zipfile.ZipFile(XLSX) as z:
        bad = z.testzip()
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        rels = ET.fromstring(z.read("xl/worksheets/_rels/sheet1.xml.rels"))
        names = z.namelist()
    rows = [["".join(t.text or "" for t in c.iter("{%s}t" % NS["m"])) for c in r.findall("m:c", NS)]
            for r in sheet.find("m:sheetData", NS).findall("m:row", NS)]
    return {"bad": bad, "rows": rows, "formulas": len(sheet.findall(".//m:f", NS)),
            "links": [r.get("Target") for r in rels], "names": names}


def sync(force=False):
    return options.js(f"JAH.excel.sync({{ force: {'true' if force else 'false'} }})")


def excel_status():
    return options.js("document.getElementById('excel-status').textContent")


options.js("location.reload()"); w.browser.pump(1.5)
check("excel: file written at Job Applications\\job-tracker.xlsx", os.path.isfile(XLSX), os.listdir(w.downloads))
check("excel: one copy, overwritten in place", os.listdir(FOLDER) == ["job-tracker.xlsx"], os.listdir(FOLDER))
x = read_xlsx()
check("excel: a valid zip with a worksheet", x["bad"] is None and "xl/worksheets/sheet1.xml" in x["names"], x["names"])
check("excel: header row", x["rows"][0][:5] == ["Date saved", "Company", "Job title", "Status", "Job URL"]
      and "Answers used (filled by the extension)" in x["rows"][0], x["rows"][0])
check("excel: settings-page edits reach the file", any("Phone screen booked (fake)" in row for row in x["rows"]), x["rows"][1:3])
check("excel: settings-page status changes reach the file", any("Mock Employer" in row and "Interviewing" in row for row in x["rows"]))
check("excel: settings-page deletes reach the file", not any("Yale Investments" in row for row in x["rows"]))
check("excel: settings shows when it was last updated", excel_status().startswith("Last updated"), excel_status())
check("excel: switch is on by default", options.js("document.getElementById('excel-file').checked"))

now = sync(force=True)
x = read_xlsx()
entries = tracker()
check("excel: one row per tracker entry", now["ok"] and len(x["rows"]) == len(entries) + 1, (now, len(x["rows"]), len(entries)))
check("excel: page text stays plain text, no formulas", any(NASTY in row for row in x["rows"]) and x["formulas"] == 0)
check("excel: links only to web addresses", x["links"] and all(l.startswith(("https://", "http://")) for l in x["links"]), x["links"])
left = options.js("chrome.downloads.search({}).then(l => l.filter(d => d.filename.endsWith('job-tracker.xlsx')).map(d => [d.id, d.state, d.error || '', d.startTime]))")
check("excel: Chrome's download list kept clean", not [d for d in left if d[1] == "complete"], left)

# Excel keeps the file locked while it is open. Hold it the same way (no sharing).
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.CreateFileW.restype = ctypes.c_void_p
kernel.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
handle = kernel.CreateFileW(XLSX, 0x80000000, 0, None, 3, 0, None)
check("excel: test lock taken", handle not in (None, ctypes.c_void_p(-1).value))
options.js("JAH.storage.addTrackerEntry({ company: 'Locked Co', jobTitle: 'Analyst', url: 'https://www.example-employer.test/locked' })")
locked = sync()
check("excel: a locked file is reported, not hidden", locked["ok"] is False and "close it" in locked["error"], locked)
check("excel: the tracker entry is still saved", any(e["company"] == "Locked Co" for e in tracker()))
options.js("location.reload()"); w.browser.pump(1.5)
check("excel: settings shows the failed update", "failed" in excel_status(), excel_status())
kernel.CloseHandle(ctypes.c_void_p(handle))
options.js("document.getElementById('excel-now').click()")
options.wait("document.getElementById('excel-status').textContent.startsWith('Last updated')", 30)
check("excel: Update Excel file now catches up after closing", any("Locked Co" in row for row in read_xlsx()["rows"]))
check("excel: no stray copies left behind", os.listdir(FOLDER) == ["job-tracker.xlsx"], os.listdir(FOLDER))

# Off switch.
options.js("(() => { const c = document.getElementById('excel-file'); c.checked = false; c.dispatchEvent(new Event('change')); })()")
w.browser.pump(1)
check("excel: switch off saved", options.js("JAH.storage.getData().then(d => d.preferences.excelFile)") is False)
before = open(XLSX, "rb").read()
options.js("JAH.storage.addTrackerEntry({ company: 'Off Switch Co', jobTitle: 'Analyst' })")
off = sync()
check("excel: when off, saving skips the file", off.get("skipped") is True and open(XLSX, "rb").read() == before, off)
options.js("(() => { const c = document.getElementById('excel-file'); c.checked = true; c.dispatchEvent(new Event('change')); })()")
w.browser.pump(0.5)
options.wait("document.getElementById('excel-status').textContent.startsWith('Last updated')", 30)
check("excel: turning it back on writes the file", any("Off Switch Co" in row for row in read_xlsx()["rows"]))
prefs = options.js("""(async () => { const { backup } = await JAH.backup.buildBackup(); backup.data.preferences.excelFile = false;
  const off = JAH.backup.parseBackup(JSON.stringify(backup)).data.preferences.excelFile;
  delete backup.data.preferences.excelFile; const older = JAH.backup.parseBackup(JSON.stringify(backup)).data.preferences.excelFile;
  backup.data.preferences.excelFile = 'no'; let bad; try { JAH.backup.parseBackup(JSON.stringify(backup)); bad = 'accepted'; } catch (e) { bad = e.message; }
  return { off, older, bad }; })()""")
check("excel: backup keeps the switch, older backups default to on, bad values refused",
      prefs["off"] is False and prefs["older"] is True and "excelFile" in prefs["bad"], prefs)

# Delete all data leaves the file alone.
before = open(XLSX, "rb").read()
options.js("setTimeout(() => document.getElementById('delete-all').click(), 0); true")
options.dialog(True)
w.browser.pump(1.5)
check("excel: delete all data leaves the Excel file as it was", tracker() == [] and open(XLSX, "rb").read() == before)

options.close()
w.close()
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
