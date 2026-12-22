"""End-to-end Milestone 2 test: autofill through the real toolbar popup (Windows only)."""
import functools, http.server, json, os, shutil, sys, tempfile, threading

sys.dont_write_bytecode = True
from cdp import Browser, Page

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FAKE = open(os.path.join(ROOT, "test", "fake-profile.json"), encoding="utf-8").read()
TEST_DIR = os.path.join(ROOT, "test")

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if extra and not ok else ""))

class Server(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
    def translate_path(self, path):
        if path.startswith("/edge-cases.html"):
            return os.path.join(HERE, "edge-cases.html")
        return super().translate_path(path)

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Server, directory=TEST_DIR))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://localhost:{server.server_port}"

work = tempfile.mkdtemp(prefix="jah-m2-")
b = Browser(os.path.join(work, "profile"))
ext = b.send("Extensions.loadUnpacked", {"path": ROOT})["id"]
b.pump(0.5)
options = Page(b, f"chrome-extension://{ext}/options/options.html")
options.js(f"(async () => {{ const p = JAH.backup.parseBackup({json.dumps(FAKE)}); await JAH.storage.replaceAll(p.data, p.resumes); }})()")

def targets():
    return b.send("Target.getTargets", {"filter": [{}]})["targetInfos"]

class Popup(Page):
    """The real toolbar popup, opened the way clicking the icon does."""
    def __init__(self, page_url_part):
        self.b = b
        tab = [t for t in targets() if t["type"] == "tab" and page_url_part in t["url"]][0]["targetId"]
        b.send("Target.activateTarget", {"targetId": tab})
        b.send("Extensions.triggerAction", {"id": ext, "targetId": tab})
        b.pump(0.8)
        found = [t for t in targets() if t["type"] == "page" and t["url"].endswith("popup/popup.html")]
        self.id = found[0]["targetId"]
        self.s = b.send("Target.attachToTarget", {"targetId": self.id, "flatten": True})["sessionId"]
        for domain in ("Runtime", "Log", "Network"): self.call(domain + ".enable")
        self.wait("document.readyState === 'complete' && !document.getElementById('controls').hidden")
        b.pump(0.5)

    def autofill(self):
        self.js("document.getElementById('autofill').click()")
        self.b.pump(0.3)
        self.wait("!document.getElementById('autofill').disabled", 20)
        return self.results()

    def results(self):
        return self.js("""document.getElementById('results').hidden ? null : {
          items: [...document.querySelectorAll('#result-list li')].map(li => ({status: li.className,
            label: li.querySelector('strong').textContent.replace(' (required)', ''), reason: li.querySelector('.reason').textContent})),
          notes: [...document.querySelectorAll('#frame-notes li')].map(li => li.textContent),
          summary: document.getElementById('summary').textContent,
          message: document.getElementById('message').textContent }""")

    def in_tab(self, func):
        return self.js(f"""chrome.tabs.query({{active: true, currentWindow: true}}).then(([t]) =>
          chrome.scripting.executeScript({{target: {{tabId: t.id}}, func: {func}}})).then(r => r[0].result)""")

    def close(self):
        b.send("Target.closeTarget", {"targetId": self.id}); b.pump(0.5)

VALUES = """Object.fromEntries([...document.querySelectorAll('input, textarea, select')].filter(e => e.id).map(e =>
  [e.id, e.type === 'checkbox' ? e.checked : e.tagName === 'SELECT' ? e.options[e.selectedIndex].text : e.value]))"""

# ---------- the mock form ----------
page = Page(b, BASE + "/mock-form.html")
popup = Popup("mock-form")
check("popup shows selected profile and resume", popup.js("document.getElementById('resume-name').textContent") == "Resume: Alex-Sample-Investment-Resume.pdf")
check("nothing is injected before the click", popup.in_tab("() => typeof globalThis.JAH") == "undefined")
blank = page.js(VALUES)
check("nothing is filled before the click", blank["first"] == "" and blank["why"] == "")

r = popup.autofill()
v = page.js(VALUES)
expected = {
    "first": "Alexandra", "last": "Sample", "preferred": "Alex", "email": "alex.sample@example.com",
    "phone": "555-0100", "city": "Springfield", "state": "Illinois", "linkedin": "https://www.linkedin.com/in/example",
    "site": "https://example.com", "major": "Finance", "grad": "2027-05", "gpa": "3.60",
    "why": "I enjoy researching companies and building valuation models. (Fake answer)", "heard": "University careers page",
}
for key, value in expected.items():
    check(f"filled #{key}", v[key] == value, v.get(key))
untouched = {"school": "Typed by me", "degree": "Select...", "unknown": "", "stubborn": "", "password": "", "sponsor": "Select...",
             "consent": False, "ec-phone": "", "token": "", "invisible": "", "honeypot": ""}
for key, value in untouched.items():
    check(f"left alone #{key}", v[key] == value, v.get(key))

by_status = {}
for item in (r or {}).get("items", []):
    by_status.setdefault(item["status"], []).append(item["label"])
check("filled count matches (fields plus the resume)", len(by_status.get("filled", [])) == len(expected) + 1, by_status.get("filled"))
files = page.js("[...document.querySelectorAll('input[type=file]')].map(e => [e.id, e.files.length, e.files.length ? e.files[0].name : ''])")
check("resume attached, cover letter untouched", files == [["resume", 1, "Alex-Sample-Investment-Resume.pdf"], ["cover", 0, ""]], files)
check("stubborn box reported Failed", by_status.get("failed") == ["Preferred name"], by_status.get("failed"))
check("pre-filled box that differs from the profile: kept, left for review", "School" not in by_status.get("skipped", [])
      and "School" in by_status.get("review", []), by_status)
reasons = {i["label"]: i["reason"] for i in r["items"] if i["status"] == "review"}
for label, word in {"Degree": "No dropdown option", "Favorite financial ratio": "No match", "Preferred team": "No match",
                    "Cover letter": "Cover letters", "Create a password": "Never filled",
                    "Will you now or in the future require visa sponsorship?": "Sensitive", "I agree to the terms and conditions": "Consent",
                    "Phone": "other than you", "School": "different from your profile"}.items():
    check(f"needs review: {label}", word in reasons.get(label, ""), reasons.get(label))
check("only expected review items", len(reasons) == 9, reasons)
check("unreachable frame is reported", len(r["notes"]) == 1 and "127.0.0.1" in r["notes"][0], r["notes"])
frame = [t for t in targets() if t["type"] == "iframe" and "mock-frame" in t["url"]][0]
fs = b.send("Target.attachToTarget", {"targetId": frame["targetId"], "flatten": True})["sessionId"]
got = b.send("Runtime.evaluate", {"expression": "[...document.querySelectorAll('input')].map(e => e.value).join('')", "returnByValue": True}, fs)["result"]["value"]
check("cross-website frame left empty", got == "")
check("submit counter stays at zero", page.js("document.getElementById('submit-count').textContent") == "0")
check("web page cannot see extension code or data", page.js("typeof window.JAH") == "undefined" and "alex.sample" not in page.js("document.documentElement.outerHTML"))
check("content scripts cannot read storage", popup.in_tab("() => chrome.storage.local.get(null).then(() => 'allowed', () => 'blocked')") == "blocked")
stored = popup.js("chrome.storage.session.get(null).then(o => JSON.stringify(o))")
check("saved results contain no filled values", "alex.sample" not in stored and "Springfield" not in stored)

popup.close(); popup = Popup("mock-form")
again = popup.results()
check("results are still there after reopening", again and again["items"] == r["items"], again)

page.js("document.getElementById('first').value = 'Edited by hand'")
second = popup.autofill()
v2 = page.js(VALUES)
check("second click overwrites nothing", v2["first"] == "Edited by hand" and {k: v2[k] for k in v if k != "first"} == {k: v[k] for k in v if k != "first"}, v2)
# Every box filled the first time now matches the profile (Skipped); the first name edited
# by hand differs from the profile (Needs review); School still differs.
check("second click reports Skipped", sum(i["status"] == "skipped" for i in second["items"]) == len(expected)
      and not any(i["status"] == "filled" for i in second["items"]), second["summary"])
check("submit counter still zero", page.js("document.getElementById('submit-count').textContent") == "0")

popup.close()
page.call("Page.reload"); b.pump(1.5)
popup = Popup("mock-form")
check("reloading the page clears old results", popup.results() is None and popup.js("chrome.storage.session.get(null).then(o => Object.keys(o).length)") == 0)

# switching role profile
popup.js("(() => { const s = document.getElementById('role-select'); s.value = 'fake-role-credit'; s.dispatchEvent(new Event('change')); })()"); b.pump(0.8)
check("switching profile changes resume name", "Credit" in popup.js("document.getElementById('resume-name').textContent"))
popup.autofill()
check("switching profile changes answers", page.js("document.getElementById('why').value").startswith("I like assessing"))
popup.close()
page.js("history.pushState({}, '', '?step=2')"); b.pump(0.5)
popup = Popup("mock-form")
check("address change clears old results", popup.results() is None)
check("profile choice is remembered", popup.js("document.getElementById('role-select').value") == "fake-role-credit")
popup.close()

# ---------- edge cases ----------
edge = Page(b, BASE + "/edge-cases.html")
popup = Popup("edge-cases")
r = popup.autofill()
v = edge.js(VALUES)
check("page cannot submit during filling", v["auto-submit"] == "Alexandra" and edge.js("document.getElementById('submit-count').textContent") == "0")
check("framework-style input notices the value", edge.js("window.noticed") == "Sample")
check("a box that clears itself once is filled on the retry", v["resets-once"] == "https://www.linkedin.com/in/example", v.get("resets-once"))
for key in ["short", "locked", "a", "b", "conflict", "company-site", "collapsed", "transparent"]:
    check(f"left alone #{key}", v[key] == "", v.get(key))
check("radio, self-id, rich text untouched", edge.js("!document.querySelector('input[type=radio]:checked') && document.getElementById('eeo').value === '' && document.getElementById('rich').textContent.trim() === ''"))
same = edge.js("(() => { const d = document.getElementById('same').contentDocument; return [d.getElementById('frame-email').value, d.getElementById('frame-city').value]; })()")
check("same-website frame is filled", same == ["alex.sample@example.com", "Springfield"], same)
check("no false frame warning", r["notes"] == [], r["notes"])
check("radio group listed once", sum(i["label"] == "Preferred office" for i in r["items"]) == 1, r["items"])
popup.close()

# A page where extensions are not allowed.
Page(b, "chrome://version/")
popup = Popup("chrome://version")
popup.autofill()
check("restricted page shows a clear message", "does not let extensions" in popup.js("document.getElementById('message').textContent"))
popup.close()

# ---------- matching rules ----------
engine = """(() => {
  const field = (label, extra = {}) => ({type: 'text', sources: {label, ...extra.sources}, group: '', description: '', heading: '', ...extra, sources: {label, ...extra.sources}});
  const c = (label, extra) => JAH.engine.classify(field(label, extra));
  const sensitive = ['Are you legally authorized to work in the United States?', 'Do you require sponsorship?', 'Have you been convicted of a felony?',
    'Desired salary', 'Salary expectations', 'Do you have a disability?', 'Veteran status', 'Race', 'Ethnicity', 'Gender', 'Are you Hispanic/Latino?',
    'Date of birth', 'Are you at least 18 years of age?', 'Visa status', 'Pronouns'];
  const never = ['Social Security Number', 'SSN', 'Passport number', "Driver's license", 'Bank account number', 'Routing number', 'Credit card number', 'CVV', 'Enter the CAPTCHA', 'Security code'];
  const consent = ['I certify that the above is true', 'I consent to data processing', 'Electronic signature', 'I agree to the privacy policy'];
  const fine = ['Why do you want to work at a bank?', 'Certifications', 'Describe your experience with financial statements', 'First name', 'What interests you about this page?'];
  const data = (profile = {}) => ({profile: {...JAH.storage.emptyData().profile, ...profile}, education: JAH.storage.emptyData().education});
  const run = (fields, answers, profile) => JAH.engine.plan(fields.map((f, index) => ({index, type: 'textarea', formIndex: 0, maxLength: 0, label: f, ...JAH.engine.classify(field(f, {type: 'textarea'}))})), data(profile), {answers: answers.map(([question, answer]) => ({question, answer}))});
  return {
    sensitive: sensitive.filter(l => !(c(l).sensitive || /Sensitive/.test(c(l).reason))),
    // With preset Sensitive answers: only the matching question type is filled.
    preset: (() => {
      const labels = ['Are you legally authorized to work in the United States?', 'Have you been convicted of a felony?', 'Desired salary', 'Gender'];
      const fields = labels.map((f, index) => ({index, type: 'textarea', formIndex: 0, maxLength: 0, label: f, ...JAH.engine.classify(field(f, {type: 'textarea'}))}));
      const d = {...data(), sensitive: {workAuthorized: 'Yes', gender: ''}};
      return JAH.engine.plan(fields, d, {answers: [{question: 'gender', answer: 'x'}]}).fills.map(f => [labels[f.index], f.value, Boolean(f.note)]);
    })(),
    never: never.filter(l => !/Never/.test(c(l).reason)),
    consent: consent.filter(l => !/Consent/.test(c(l).reason)),
    fine: fine.filter(l => c(l).status !== 'candidate'),
    punctuation: run(['  WHY us?? *'], [['why us', 'x']]).fills.length,
    partial: run(['Why us and why now?'], [['Why us', 'x']]).fills.length,
    symbols: run(['Describe your C# experience'], [['Describe your C++ experience', 'x']]).fills.length,
    twoAnswers: run(['Why us?'], [['Why us?', 'x'], ['why us', 'y']]).fills.length,
    sameAnswerTwice: run(['Why us?'], [['Why us?', 'x'], ['why us', 'x']]).fills.length,
    disagree: run(['City'], [['City', 'Boston']], {city: 'Chicago'}).fills.length,
    sensitiveAnswer: run(['Gender'], [['Gender', 'x']]).fills.length,
    otherAutocomplete: c('', {sources: {autocomplete: 'shipping address-level2'}}).key,
    nameOnly: c('', {sources: {name: 'candidate[firstName]'}}).key,
    unknownLabelWins: c('Nickname of your pet', {sources: {name: 'first_name'}}).key,
    placeholder: c('Email', {sources: {placeholder: 'you@company.com'}}).key,
    bullets: [
      JAH.engine.joinWrappedBullets('• One long\\nline\\n• Two\\n\\n- Three\\nwraps'),
      JAH.engine.joinWrappedBullets('Plain line one\\nPlain line two'),
      JAH.engine.joinWrappedBullets('1. First\\ncontinued\\n2) Second'),
    ],
  };
})()"""
popup = Popup("edge-cases")
m = popup.js(engine)
check("sensitive: only a preset answer is used; felony, salary and an empty preset are left alone",
      m["preset"] == [["Are you legally authorized to work in the United States?", "Yes", True]], m["preset"])
check("bullets: wrapped bullet lines are joined; plain text is kept as typed",
      m["bullets"] == ["• One long line\n• Two\n\n- Three wraps", "Plain line one\nPlain line two", "1. First continued\n2) Second"], m["bullets"])
for group in ("sensitive", "never", "consent", "fine"):
    check(f"{group} labels classified correctly", m[group] == [], m[group])
check("exact question match ignores case and punctuation", m["punctuation"] == 1)
check("no partial question matches", m["partial"] == 0 and m["symbols"] == 0)
check("conflicting answers are not guessed", m["twoAnswers"] == 0 and m["disagree"] == 0)
check("identical duplicate answers still fill", m["sameAnswerTwice"] == 1)
check("sensitive overrides saved answer", m["sensitiveAnswer"] == 0)
check("matching rules", m["otherAutocomplete"] is None and m["nameOnly"] == "firstName" and m["unknownLabelWins"] is None and m["placeholder"] == "email", m)

errors = [e for e in b.events if e.get("method") == "Runtime.exceptionThrown"
          or (e.get("method") == "Log.entryAdded" and e["params"]["entry"]["level"] == "error"
              and e["params"]["entry"].get("url", "").startswith("chrome-extension://"))]
check("no extension errors", not errors, errors[:3])
mine = Page(b, "chrome://extensions/").js(f"new Promise(r => chrome.developerPrivate.getExtensionInfo('{ext}', i => r([...i.manifestErrors, ...i.runtimeErrors, ...i.installWarnings])))")
check("nothing listed on the Errors page", mine == [], mine)

b.close(); server.shutdown(); shutil.rmtree(work, ignore_errors=True)
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
