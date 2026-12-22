"""End-to-end Milestone 3 test: Greenhouse forms, embedded frames and resume upload.

Run:            python test/automated/test_m3.py
Rewrite expectations after a deliberate change:  python test/automated/test_m3.py --freeze
Windows only. Needs Chrome, openssl and Python 3. Uses only a temporary Chrome profile.
"""
import base64, json, os, re, sys

sys.dont_write_bytecode = True
from harness import World, GREENHOUSE, EMPLOYER, FIXTURES, ROOT, Page

FREEZE = "--freeze" in sys.argv
FAKE = json.load(open(os.path.join(ROOT, "test", "fake-profile.json"), encoding="utf-8"))
RESUMES = {r["id"]: r for r in FAKE["resumes"]}
FIXTURE_NAMES = ["sparkfund", "yale", "mercury", "carta", "affirm", "onbe-embedded"]

# Any box with one of these words in its label must never change.
SENSITIVE = re.compile(r"gender|race|racial|ethnic|hispanic|latino|veteran|disab|sexual|transgender|sponsor|authori[sz]|"
                       r"compensation|salary|criminal|convict|pronoun|citizen|visa|orientation", re.I)

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if extra and not ok else ""))

VALUES = """(() => { const out = {}; document.querySelectorAll('input, textarea, select').forEach((e, i) => {
  if (e.type === 'file') return;
  const label = (e.labels && e.labels[0] ? e.labels[0].textContent : e.getAttribute('aria-label') || '').replace(/\\*/g, '').trim();
  out[e.id || e.name || 'x' + i] = {label, value: (e.type === 'checkbox' || e.type === 'radio') ? e.checked : e.value}; });
  return out; })()"""
FILES = """(async () => { const out = []; for (const e of document.querySelectorAll('input[type=file]')) {
  const group = e.closest('[role=group]'); const title = group ? (group.querySelector('[id^=upload-label], [id^=t]') || group).textContent.trim() : (e.labels[0] || {}).textContent;
  const row = {id: e.id, title: (title || '').slice(0, 40), count: e.files.length};
  if (e.files.length) { const f = e.files[0]; const b = new Uint8Array(await f.arrayBuffer()); row.name = f.name; row.size = f.size; row.type = f.type; row.b64 = btoa(String.fromCharCode(...b)); }
  out.push(row); } return out; })()"""
WATCH = "JSON.stringify(window.__watch)"

w = World()
options = w.import_profile()
roles = {r["name"]: r["id"] for r in FAKE["data"]["roleProfiles"]}
invest, credit = FAKE["data"]["roleProfiles"][0], FAKE["data"]["roleProfiles"][1]
invest_file = RESUMES[invest["resume"]["id"]]
credit_file = RESUMES[credit["resume"]["id"]]


def open_case(name):
    """Returns (page, evaluate-function, url part for the popup)."""
    if name == "onbe-embedded":
        url = f"https://{EMPLOYER}/careers"
        page = Page(w.browser, url); w.browser.pump(1.5)
        session = w.frame_session("job_app")
        return page, (lambda e: w.frame_js(session, e)), "/careers", url
    url = f"https://{GREENHOUSE}/fixture/{name}"
    page = Page(w.browser, url); w.browser.pump(1)
    return page, page.js, f"/fixture/{name}", url


def summarize(items):
    return sorted([[i["status"], i["label"]] for i in items])


for name in FIXTURE_NAMES:
    page, run_js, part, url = open_case(name)
    before = run_js(VALUES)
    popup = w.open_popup(part)
    r = popup.autofill()
    after = run_js(VALUES)
    files = run_js(FILES)
    expected_path = os.path.join(FIXTURES, "greenhouse", name, "expected.json")
    got = summarize(r["items"])
    if FREEZE:
        json.dump(got, open(expected_path, "w", encoding="utf-8", newline="\n"), indent=1)
    expected = json.load(open(expected_path, encoding="utf-8"))

    check(f"{name}: Greenhouse adapter used", "Used: Greenhouse." in r["about"], r["about"])
    check(f"{name}: results match the reviewed expectations", got == expected,
          [x for x in got if x not in expected][:3] + [x for x in expected if x not in got][:3])
    check(f"{name}: nothing failed", not any(i["status"] == "failed" for i in r["items"]))

    changed = {k: v for k, v in after.items() if v["value"] != before[k]["value"]}
    filled_labels = sorted(i["label"] for i in r["items"] if i["status"] == "filled" and i["label"] != "Resume/CV")
    check(f"{name}: only reported fields changed", sorted(v["label"] for v in changed.values()) == filled_labels,
          (sorted(v["label"] for v in changed.values()), filled_labels))
    check(f"{name}: no sensitive field changed", not [v["label"] for v in changed.values() if SENSITIVE.search(v["label"])]
          and not [k for k, v in after.items() if SENSITIVE.search(v["label"]) and v["value"] != before[k]["value"]])
    check(f"{name}: no checkbox or radio changed",
          not [k for k, v in after.items() if isinstance(v["value"], bool) and v["value"] != before[k]["value"]])
    for key, value in {"first_name": "Alexandra", "last_name": "Sample", "email": "alex.sample@example.com"}.items():
        check(f"{name}: {key} filled", after.get(key, {}).get("value") == value, after.get(key))

    resume_rows = [f for f in files if "Resume" in f["title"] or "CV" in f["title"]]
    cover_rows = [f for f in files if "Cover" in f["title"]]
    check(f"{name}: resume attached to the hidden box",
          len(resume_rows) == 1 and resume_rows[0]["count"] == 1 and resume_rows[0]["name"] == invest["resume"]["filename"], resume_rows)
    check(f"{name}: attached file is byte-identical", resume_rows[0].get("b64") == invest_file["base64"])
    check(f"{name}: cover letter and other files untouched", all(f["count"] == 0 for f in files if f not in resume_rows), files)
    check(f"{name}: nothing submitted or clicked on the page", run_js(WATCH) == '{"submits":0,"blocked":[],"clicks":[]}', run_js(WATCH))
    check(f"{name}: page address unchanged", page.js("location.href") == url)

    if name == "onbe-embedded":
        news = page.js("[document.getElementById('news-email').value, document.getElementById('news-city').value]")
        check("embedded: employer page fields left alone", news == ["", ""], news)
        check("embedded: user is told other fields were left alone", any("left alone" in n for n in r["notes"]), r["notes"])
        check("embedded: no false frame warning", not any("could not be reached" in n for n in r["notes"]), r["notes"])
        check("embedded: employer page saw no clicks", page.js(WATCH) == '{"submits":0,"blocked":[],"clicks":[]}')

    again = popup.autofill()
    after2, files2 = run_js(VALUES), run_js(FILES)
    check(f"{name}: second click changes nothing", after2 == after and files2 == files and
          not any(i["status"] == "filled" for i in again["items"]), again["summary"])
    check(f"{name}: second click reports the resume as skipped",
          any(i["label"] == "Resume/CV" and i["status"] == "skipped" for i in again["items"]))
    popup.close()
    page.close()

# ---------- switching the role profile changes the resume ----------
page, run_js, part, url = open_case("sparkfund")
popup = w.open_popup(part)
popup.choose_role(credit["id"])
popup.autofill()
row = [f for f in run_js(FILES) if f["title"].startswith("Resume")][0]
check("switching role profile attaches that role's resume", row.get("name") == credit["resume"]["filename"] and row["b64"] == credit_file["base64"], row.get("name"))
popup.close(); page.close()

# ---------- a role profile without a resume ----------
options.js("JAH.storage.createRoleProfile('No Resume')")
w.browser.pump(0.5)
no_resume_id = options.js("JAH.storage.getData().then(d => d.roleProfiles.find(r => r.name === 'No Resume').id)")
page, run_js, part, url = open_case("mercury")
popup = w.open_popup(part)
popup.choose_role(no_resume_id)
r = popup.autofill()
check("role without a resume: nothing attached", all(f["count"] == 0 for f in run_js(FILES)))
check("role without a resume: reported as Needs review",
      any(i["label"] == "Resume/CV" and i["status"] == "review" and "no resume" in i["reason"] for i in r["items"]))
popup.close(); page.close()

# ---------- upload rules on a synthetic page (generic adapter) ----------
upload_url = f"https://{EMPLOYER}/files/automated/upload-cases.html"
page = Page(w.browser, upload_url); w.browser.pump(0.5)
popup = w.open_popup("upload-cases")
popup.choose_role(invest["id"])
r = popup.autofill()
rows = {f["id"]: f for f in page.js(FILES)}
for case, attached in {"visible-resume": True, "styled-resume": True, "other-file": False, "cover": False, "ghost-resume": False,
                       "docx-only": False, "already": False, "discards": False}.items():
    check(f"upload case {case}: {'attached' if attached else 'left empty'}", bool(rows[case]["count"]) == attached, rows[case])
status = {i["label"]: (i["status"], i["reason"]) for i in r["items"]}
check("unclear hidden box left for review", status["Portfolio PDF"][0] == "review" and "not supported" in status["Portfolio PDF"][1], status.get("Portfolio PDF"))
check("cover letter reported, never uploaded", status["Cover Letter"][0] == "review" and "Cover letters" in status["Cover Letter"][1])
check("box that rejects PDFs reported", status["CV"][0] == "review" and "does not accept" in status["CV"][1], status.get("CV"))
check("existing attachment reported as skipped", status["Resume"][0] == "skipped", status.get("Resume"))
check("unconfirmable upload reported as Needs review", status["Upload your resume"][0] == "review" and "confirm" in status["Upload your resume"][1], status.get("Upload your resume"))
check("invisible group is not even listed", "Resume" in status and len([k for k in status if k == "Resume"]) == 1)
popup.close()

# ---------- extension health ----------
errors = [e for e in w.browser.events if e.get("method") == "Runtime.exceptionThrown"
          or (e.get("method") == "Log.entryAdded" and e["params"]["entry"]["level"] == "error"
              and e["params"]["entry"].get("url", "").startswith("chrome-extension://"))]
check("no extension errors", not errors, errors[:3])
info = Page(w.browser, "chrome://extensions/").js(f"new Promise(r => chrome.developerPrivate.getExtensionInfo('{w.ext}', i => r([...i.manifestErrors, ...i.runtimeErrors, ...i.installWarnings])))")
check("nothing listed on the Errors page", info == [], info)

w.close()
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
