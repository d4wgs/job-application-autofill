"""Workday filler test, using saved Workday pages made interactive by workday-sim.js.

Run:  python test/automated/test_workday.py
The stand-in copies behaviour seen on a real Workday form; it is not Workday itself,
so a live check on a real application is still needed. Uses only fake data.
"""
import json, os, sys

sys.dont_write_bytecode = True
from harness import World, WORKDAY, ROOT, Page

FAKE = json.load(open(os.path.join(ROOT, "test", "fake-profile.json"), encoding="utf-8"))
jobs = FAKE["data"]["experience"]

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

w = World()
options = w.import_profile()
# Values that exist in the stand-in's lists.
options.js("""(async () => {
  await JAH.storage.setProfileField('howHeard', 'LinkedIn');
  await JAH.storage.setProfileField('countryPhoneCode', '+1 (United States)');
  await JAH.storage.setEducationField('school', 'Harvard University');
  await JAH.storage.setEducationField('degree', 'B.S.');
  const lang = await JAH.storage.addLanguage();
  for (const [k, v] of [['language', 'English'], ['reading', 'Fluent'], ['speaking', 'Fluent'], ['writing', 'Intermediate'], ['fluent', true]]) {
    await JAH.storage.setLanguageField(lang, k, v);
  }
  // The roles' own "How did you hear" answers must agree with the profile.
  for (const role of (await JAH.storage.getData()).roleProfiles) {
    for (const answer of role.answers.filter(a => a.question.startsWith('How did you hear'))) {
      await JAH.storage.setAnswerField(role.id, answer.id, 'answer', 'LinkedIn');
    }
  }
})()""")

FORBIDDEN = ("save and continue", "submit", "back", "continue", "next", "apply", "delete")
def clicks_ok(page):
    watch = json.loads(page.js("JSON.stringify(window.__watch)"))
    bad = [c for c in watch["clicks"] if c.strip().lower() in FORBIDDEN]
    return watch["submits"] == 0 and not bad, watch


def by_label(result):
    return {i["label"]: (i["status"], i["reason"]) for i in result["items"]}


def run(step, query=""):
    url = f"https://{WORKDAY}/workday/{step}{query}"
    page = Page(w.browser, url)
    popup = w.open_popup(f"/workday/{step}")
    result = popup.autofill()
    return page, popup, result

# ---------- My Information ----------
page, popup, r = run("my-information")
items = by_label(r)
check("info: Workday filler used", "Used: Workday." in r["about"], r["about"])
values = page.js("""(() => ({
  first: document.getElementById('name--legalName--firstName').value,
  last: document.getElementById('name--legalName--lastName').value,
  address: document.getElementById('address--addressLine1').value,
  city: document.getElementById('address--city').value,
  zip: document.getElementById('address--postalCode').value,
  phone: document.getElementById('phoneNumber--phoneNumber').value,
  state: document.getElementById('address--countryRegion').textContent,
  country: document.getElementById('country--country').textContent,
  phoneType: document.getElementById('phoneNumber--phoneType').textContent,
  phoneCode: [...document.querySelectorAll('[data-fkit-id="phoneNumber--countryPhoneCode"] [data-automation-id="selectedItemList"] li')].map(li => li.textContent),
  source: [...document.querySelectorAll('[data-fkit-id="source--source"] [data-automation-id="selectedItemList"] li')].map(li => li.textContent),
  previous: [...document.querySelectorAll('input[name="candidateIsPreviousWorker"]')].filter(i => i.checked).map(i => i.labels[0].textContent),
  preferred: document.getElementById('name--preferredCheck').checked,
  sms: document.querySelector('[data-automation-id="phone-sms-opt-in"]').checked }))()""")
check("info: text boxes filled", (values["first"], values["last"], values["address"], values["city"], values["zip"], values["phone"])
      == ("Alexandra", "Sample", "123 Example Street", "Springfield", "10001", "555-0100"), values)
check("info: State dropdown picks Illinois from IL", values["state"] == "Illinois", values["state"])
check("info: Country dropdown picks the long name", values["country"] == "United States of America", values["country"])
check("info: Phone Device Type dropdown", values["phoneType"] == "Mobile", values["phoneType"])
check("info: How did you hear found inside the Social Media category", values["source"] == ["LinkedIn"], values["source"])
check("info: Country Phone Code picks United States of America (+1), not Canada", values["phoneCode"] == ["United States of America (+1)"], values["phoneCode"])
sim_log = page.js("window.__simLog")
check("info: Workday swapped the text boxes for new copies (as seen live)", any(x.startswith("replaced:") for x in sim_log), sim_log[-5:])
check("info: swapped boxes still reported Filled, not Failed",
      all(items.get(k, ("",))[0] == "filled" for k in ("First Name", "Last Name", "City", "Phone Number")),
      {k: items.get(k) for k in ("First Name", "Last Name", "City", "Phone Number")})
check("info: worked-here-before radio set to No", values["previous"] == ["No"], values["previous"])
check("info: preferred-name and SMS boxes not ticked", not values["preferred"] and not values["sms"])
check("info: nothing failed", not [k for k, v in items.items() if v[0] == "failed"], [k for k, v in items.items() if v[0] == "failed"])
check("info: reported Filled for the widgets",
      all(items.get(k, ("",))[0] == "filled" for k in ["State", "Country", "Phone Device Type", "How Did You Hear About Us?"]), items)
check("info: no popup left open", page.js("document.querySelectorAll('[data-behavior-click-outside-close]').length") == 0)
ok, watch = clicks_ok(page)
check("info: never clicked Save and Continue, Back or Delete; nothing submitted", ok, watch)

again = popup.autofill()
check("info: second click changes nothing (all skipped or review)",
      not any(i["status"] == "filled" for i in again["items"]), again["summary"])
popup.close(); page.close()

# ---------- My Information with a company from your own history ----------
options.js("""(async () => { const d = await JAH.storage.getData(); await JAH.storage.setExperienceField(d.experience[0].id, 'company', 'Citi'); })()""")
page, popup, r = run("my-information")
items = by_label(r)
prev = [v for k, v in items.items() if k.startswith("Have you ever been employed by Citi")]
check("history: worked-here-before left for you when Citi is in your work experience",
      prev and prev[0][0] == "review" and "work experience" in prev[0][1], prev)
check("history: radio untouched", page.js("[...document.querySelectorAll('input[name=candidateIsPreviousWorker]')].every(i => !i.checked)"))
options.js(f"""(async () => {{ const d = await JAH.storage.getData(); await JAH.storage.setExperienceField(d.experience[0].id, 'company', {json.dumps(jobs[0]['company'])}); }})()""")
popup.close(); page.close()

# ---------- My Experience ----------
page, popup, r = run("my-experience", "?uploaded=0")
items = by_label(r)
EXP = """(() => [...document.querySelectorAll('[aria-labelledby^="Work-Experience-"][aria-labelledby$="-panel"]')].map(p => ({
  title: p.querySelector('[id$="--jobTitle"]').value, company: p.querySelector('[id$="--companyName"]').value,
  location: p.querySelector('[id$="--location"]').value, current: p.querySelector('[id$="--currentlyWorkHere"]').checked,
  from: [...p.querySelectorAll('[data-fkit-id$="--startDate"] [data-automation-id$="-display"]')].map(d => d.textContent).join('/'),
  to: [...p.querySelectorAll('[data-fkit-id$="--endDate"] [data-automation-id$="-display"]')].map(d => d.textContent).join('/'),
  hasTo: !!p.querySelector('[data-fkit-id$="--endDate"]'),
  description: p.querySelector('textarea').value })))()"""
exp = page.js(EXP)
check("experience: job 1 filled", (exp[0]["title"], exp[0]["company"], exp[0]["location"]) ==
      (jobs[0]["jobTitle"], jobs[0]["company"], jobs[0]["location"]), exp[0])
check("experience: job 1 month and year dates", exp[0]["from"] == "06/2025" and exp[0]["to"] == "08/2025", exp[0])
check("experience: job 1 description keeps its two lines", exp[0]["description"] == jobs[0]["description"], exp[0]["description"])
check("experience: job 1 not ticked as current", exp[0]["current"] is False)
check("experience: job 2 ticked as current, no end date", exp[1]["current"] is True and not exp[1]["hasTo"] and exp[1]["from"] == "09/2024", exp[1])
check("experience: job 2 title and company", (exp[1]["title"], exp[1]["company"]) == (jobs[1]["jobTitle"], jobs[1]["company"]), exp[1])
check("experience: third block left empty and reported", exp[2]["title"] == "" and
      items.get("Work Experience 3: Job Title", ("",))[0] == "review", items.get("Work Experience 3: Job Title"))
EDU = """(() => { const p = document.querySelector('[aria-labelledby="Education-1-panel"]'); return {
  school: [...p.querySelectorAll('[data-fkit-id$="--school"] [data-automation-id="selectedItemList"] li')].map(li => li.textContent),
  degree: p.querySelector('[id$="--degree"]').textContent,
  major: [...p.querySelectorAll('[data-fkit-id$="--fieldOfStudy"] [data-automation-id="selectedItemList"] li')].map(li => li.textContent),
  gpa: p.querySelector('[id$="--gradeAverage"]').value,
  years: [...p.querySelectorAll('[data-automation-id="dateSectionYear-display"]')].map(d => d.textContent) }; })()"""
edu = page.js(EDU)
check("education: school found by search", edu["school"] == ["Harvard University"], edu)
check("education: degree B.S. chosen", edu["degree"] == "B.S.", edu)
check("education: field of study found by search", edu["major"] == ["Finance"], edu)
check("education: GPA and years (year-only boxes)", edu["gpa"] == "3.60" and edu["years"] == ["2023", "2027"], edu)
resume = items.get("Resume/CV")
check("experience: resume attached when the box is empty", resume and resume[0] == "filled", resume)
check("experience: nothing failed", not [k for k, v in items.items() if v[0] == "failed"], [(k, v) for k, v in items.items() if v[0] == "failed"])
ok, watch = clicks_ok(page)
check("experience: no forbidden clicks, nothing submitted", ok, watch)
again = popup.autofill()
check("experience: second click changes nothing", page.js(EXP) == exp and page.js(EDU) == edu and
      not any(i["status"] == "filled" for i in again["items"]), again["summary"])
popup.close(); page.close()

# ---------- Empty Education and Languages sections (only "Add", as seen live) ----------
page, popup, r = run("my-experience", "?edu=0&uploaded=0")
LANG = """(() => [...document.querySelectorAll('[aria-labelledby^="Languages-"][aria-labelledby$="-panel"]')].map(p => ({
  language: p.querySelector('[id$="--language"]').textContent, fluent: p.querySelector('[id$="--native"]').checked,
  levels: [...p.querySelectorAll('button[aria-haspopup=listbox]')].slice(1).map(b => b.textContent) })))()"""
langs = page.js(LANG)
edu = page.js(EDU)
check("languages: one Languages block added", len(langs) == 1, langs)
check("languages: English, fluent ticked, Reading/Speaking/Writing levels",
      langs and langs[0] == {"language": "English", "fluent": True, "levels": ["Fluent", "Fluent", "Intermediate"]}, langs)
check("education: block added to an empty section and filled",
      edu["school"] == ["Harvard University"] and edu["degree"] == "B.S." and edu["years"] == ["2023", "2027"], edu)
check("add: popup names the Education and Languages blocks it added",
      any("Added 1 Education block" in n for n in r["notes"]) and any("Added 1 Languages block" in n for n in r["notes"]), r["notes"])
items = by_label(r)
check("languages: nothing failed", not [k for k, v in items.items() if v[0] == "failed"], [(k, v) for k, v in items.items() if v[0] == "failed"])
ok, watch = clicks_ok(page)
check("languages: only Add was clicked", ok, watch)
popup.close()
popup = w.open_popup("/workday/my-experience")
r = popup.autofill()
check("languages: a second click adds nothing more", len(page.js(LANG)) == 1 and not r["notes"], r["notes"])
popup.close(); page.close()

# ---------- Resume already uploaded ----------
page, popup, r = run("my-experience")
check("resume: an uploaded resume is skipped", by_label(r).get("Resume/CV", ("",))[0] == "skipped", by_label(r).get("Resume/CV"))
popup.close(); page.close()

# ---------- A block that already holds another job ----------
url = f"https://{WORKDAY}/workday/my-experience?uploaded=0"
page = Page(w.browser, url)
page.js("""(() => { const box = document.querySelector('[aria-labelledby="Work-Experience-1-panel"] [id$="--jobTitle"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'Barista'); box.dispatchEvent(new Event('input', {bubbles: true})); })()""")
popup = w.open_popup("/workday/my-experience")
r = popup.autofill()
exp = page.js(EXP)
check("guard: a block holding a different job is not touched", exp[0]["title"] == "Barista" and exp[0]["company"] == "" and exp[0]["from"] == "MM/YYYY", exp[0])
check("guard: it is reported for review", by_label(r).get("Work Experience 1: Company", ("",))[0] == "review", by_label(r).get("Work Experience 1: Company"))
popup.close(); page.close()

# ---------- Add: one block on the page, two saved jobs ----------
# Every role profile gets its own bullet points for job 1; job 2 keeps the default.
options.js("""(async () => { const d = await JAH.storage.getData();
  for (const role of d.roleProfiles) await JAH.storage.setJobDescription(role.id, d.experience[0].id, '• Bullets for ' + role.name + ' that wrap\\nonto a second line\\n• Second bullet'); })()""")
page, popup, r = run("my-experience", "?blocks=1&uploaded=0")
exp = page.js(EXP)
check("role bullets: job 1 uses the role profile's own description", exp[0]["description"].startswith("• Bullets for "), exp[0]["description"])
check("role bullets: a bullet broken over two lines arrives as one line",
      exp[0]["description"].endswith(" that wrap onto a second line\n• Second bullet"), exp[0]["description"])
check("role bullets: job 2 falls back to the default description", exp[1]["description"] == jobs[1]["description"], exp[1]["description"])
check("role bullets: job titles stay shared", exp[0]["title"] == jobs[0]["jobTitle"], exp[0]["title"])
check("add: a second Work Experience block was added", len(exp) == 2, len(exp))
check("add: both blocks filled", [e["title"] for e in exp] == [jobs[0]["jobTitle"], jobs[1]["jobTitle"]], [e["title"] for e in exp])
check("add: popup says blocks were added", any("Added 1 Work Experience block" in n for n in r["notes"]), r["notes"])
ok, watch = clicks_ok(page)
check("add: only Add was clicked, never Save and Continue", ok and "Add Another" in watch["clicks"], watch)
popup.close(); page.close()

# ---------- Application Questions ----------
page, popup, r = run("questions")
items = by_label(r)
auth = [v for k, v in items.items() if k.startswith("Are you legally authorized")]
check("questions: work authorization left for you while Sensitive answers is empty", auth and auth[0][0] == "review" and "Sensitive" in auth[0][1], auth)
kpmg = [v for k, v in items.items() if k.startswith("Were you a partner")]
# Citi asks about KPMG (its auditor): another firm, so your worked-here-before answer is not used.
check("questions: 'were you a partner ... employed by KPMG LLP' left for you", kpmg and kpmg[0][0] == "review" and "another firm" in kpmg[0][1], kpmg)
BUTTONS = "[...document.querySelectorAll('button[aria-haspopup=listbox]')].map(b => b.textContent)"
chosen = page.js(BUTTONS)
check("questions: no dropdown changed", chosen.count("Select One") == len(chosen), chosen)
popup.close(); page.close()

# Sensitive answers: filled only from your own preset, and marked for checking.
options.js("JAH.storage.setSensitiveField('workAuthorized', 'Yes')")
page, popup, r = run("questions")
items = by_label(r)
auth = [v for k, v in items.items() if k.startswith("Are you legally authorized")]
check("sensitive: work authorization filled from your preset answer", auth and auth[0][0] == "filled" and "Sensitive" in auth[0][1], auth)
chosen = page.js(BUTTONS)
check("sensitive: the dropdown shows Yes", chosen.count("Yes") == 1, chosen)
ok, watch = clicks_ok(page)
check("sensitive: no forbidden clicks", ok, watch)
popup.close(); page.close()

# Terms and consent boxes (made-up boxes, see workday-sim.js ?consent=1).
TICKS = "({terms: document.getElementById('madeUp--terms').checked, sms: document.getElementById('madeUp--sms').checked})"
page, popup, r = run("questions", "?consent=1")
check("consent: not ticked while the switch is off", page.js(TICKS) == {"terms": False, "sms": False}, page.js(TICKS))
check("consent: reported for review", by_label(r).get("I agree to the Terms and Conditions", ("",))[0] == "review", by_label(r).get("I agree to the Terms and Conditions"))
popup.close(); page.close()
options.js("JAH.storage.setTickConsent(true)")
page, popup, r = run("questions", "?consent=1")
check("consent: terms box ticked when the switch is on, text-message sign-up never", page.js(TICKS) == {"terms": True, "sms": False}, page.js(TICKS))
check("consent: result says why it was ticked", "Tick terms" in by_label(r).get("I agree to the Terms and Conditions", ("", ""))[1], by_label(r).get("I agree to the Terms and Conditions"))
ok, watch = clicks_ok(page)
check("consent: no forbidden clicks, nothing submitted", ok, watch)
popup.close(); page.close()
options.js("JAH.storage.setTickConsent(false)")

# Application Questions 2 (read live): 18 or older, Armed Forces.
page, popup, r = run("questions-2")
check("questions 2: both left for you with no Sensitive answers", all(i["status"] == "review" for i in r["items"]), r["items"])
popup.close(); page.close()
options.js("(async () => { await JAH.storage.setSensitiveField('over18', 'Yes'); await JAH.storage.setSensitiveField('armedForces', 'No'); })()")
page, popup, r = run("questions-2")
check("questions 2: 18+ Yes and Armed Forces No from your Sensitive answers", page.js(BUTTONS) == ["Yes", "No"], page.js(BUTTONS))
check("questions 2: both reported as sensitive fills", [i["status"] for i in r["items"]] == ["filled", "filled"]
      and all("Sensitive" in i["reason"] for i in r["items"]), r["items"])
ok, watch = clicks_ok(page)
check("questions 2: no forbidden clicks", ok, watch)
popup.close(); page.close()

# Voluntary Disclosures (read live): race checkbox list, three dropdowns, terms box.
DISC = """(() => ({ race: [...document.querySelectorAll('[data-fkit-id$="--ethnicityMulti"] input')].filter(i => i.checked).map(i => i.labels[0].textContent),
  dropdowns: [...document.querySelectorAll('button[aria-haspopup=listbox]')].map(b => b.textContent),
  terms: document.getElementById('termsAndConditions--acceptTermsAndAgreements').checked }))()"""
page, popup, r = run("disclosures")
d = page.js(DISC)
check("disclosures: nothing chosen without Sensitive answers or the consent switch",
      d == {"race": [], "dropdowns": ["Select One"] * 3, "terms": False} and all(i["status"] == "review" for i in r["items"]), (d, r["items"]))
popup.close(); page.close()
options.js("""(async () => { for (const [k, v] of [['race', 'Asian'], ['hispanic', 'No'], ['gender', 'Male'], ['veteran', 'I am not a veteran']]) await JAH.storage.setSensitiveField(k, v);
  await JAH.storage.setTickConsent(true); })()""")
page, popup, r = run("disclosures")
d = page.js(DISC)
check("disclosures: race box, Hispanic, gender, veteran status and terms filled",
      d == {"race": ["Asian (United States of America)"], "dropdowns": ["No", "Male", "I AM NOT A VETERAN"], "terms": True}, d)
check("disclosures: everything reported Filled", [i["status"] for i in r["items"]] == ["filled"] * 5, r["items"])
ok, watch = clicks_ok(page)
check("disclosures: no forbidden clicks, nothing submitted", ok, watch)
popup.close(); page.close()
options.js("(async () => { await JAH.storage.setSensitiveField('race', 'Asian; Martian'); await JAH.storage.setTickConsent(false); })()")
page, popup, r = run("disclosures")
d = page.js(DISC)
race = [i for i in r["items"] if i["label"].startswith("Race")]
check("disclosures: a race answer with an unknown choice ticks nothing", d["race"] == [] and race and race[0]["status"] == "review", (d, race))
popup.close(); page.close()

# A saved answer for one exact employer question fills it.
page, popup, r = run("questions")
question = page.js("[...document.querySelectorAll('legend')].map(l => l.textContent.replace('*','').trim()).find(t => t.startsWith('Do you have any relatives'))")
options.js(f"""(async () => {{ const d = await JAH.storage.getData(); const role = d.roleProfiles.find(r => r.id === d.activeRoleProfileId) || d.roleProfiles[0];
  const id = await JAH.storage.addAnswer(role.id); await JAH.storage.setAnswerField(role.id, id, 'question', {json.dumps(question)});
  await JAH.storage.setAnswerField(role.id, id, 'answer', 'No'); }})()""")
popup.close(); page.close()
page, popup, r = run("questions")
chosen = page.js("[...document.querySelectorAll('button[aria-haspopup=listbox]')].map(b => b.textContent)")
check("questions: a saved answer fills that exact question", chosen.count("No") == 1 and chosen.count("Yes") == 1, chosen)
ok, watch = clicks_ok(page)
check("questions: no forbidden clicks", ok, watch)
popup.close(); page.close()

# ---------- Save to tracker on Workday ----------
page = Page(w.browser, f"https://{WORKDAY}/workday/my-information")
popup = w.open_popup("/workday/my-information")
popup.js("document.getElementById('message').textContent = ''; document.getElementById('save-to-tracker').click()")
popup.wait("/to your tracker\\.(?! Updating)/.test(document.getElementById('message').textContent)", 30)
saved = options.js("JAH.storage.getData().then(d => d.tracker[d.tracker.length - 1])")
check("tracker: one click saves the Workday job title and employer",
      (saved["company"], saved["jobTitle"]) == ("Acme", "Cash Trade Processing Analyst"), saved)
check("tracker: no form needed when both are found", popup.js("document.getElementById('tracker-form').hidden"))
popup.close(); page.close()

options.close()
w.close()
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
