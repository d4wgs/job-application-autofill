"""Field audit test: the popup's "Field audit" button on test/audit-cases.html.

Run:  python test/automated/test_audit.py
Checks that the audit fills and clicks nothing, saves a JSON report under
Downloads\\Job Applications\\Field audits (a temporary folder here), lists what Autofill
would do with each field, finds the site-drawn widgets it does not handle yet, and
copies no values: neither your profile's nor ones typed into the page. Fake data only.
"""
import glob, json, os, sys, time

sys.dont_write_bytecode = True
from harness import World, EMPLOYER, Page

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

w = World()
w.import_profile()
profile = json.load(open(os.path.join(os.path.dirname(__file__), "..", "fake-profile.json"), encoding="utf-8"))

page = Page(w.browser, f"https://{EMPLOYER}/files/audit-cases.html?token=abc123")
popup = w.open_popup("/files/audit-cases.html")
popup.js("document.getElementById('audit').click()")
popup.b.pump(0.3)
popup.wait("!document.getElementById('audit').disabled", 60)
message = popup.js("document.getElementById('message').textContent")
check("popup says the audit was saved", message.startswith("Audit saved to Downloads"), message)

folder = os.path.join(w.downloads, "Job Applications", "Field audits")
files = []
for _ in range(50):
    files = glob.glob(os.path.join(folder, "*.json"))
    if files: break
    time.sleep(0.1)
check("one JSON file in Job Applications\\Field audits", len(files) == 1, os.listdir(w.downloads) if os.path.isdir(w.downloads) else "no downloads")
text = open(files[0], encoding="utf-8").read() if files else "{}"
report = json.loads(text)

# Read-only.
values = page.js("({first: document.getElementById('first').value, email: document.getElementById('email').value})")
check("nothing filled", values == {"first": "", "email": ""}, values)
watch = page.js("window.__watch || {submits: 0, clicks: []}")
check("nothing submitted or clicked", watch["submits"] == 0 and not watch["clicks"], watch)

# No values copied.
check("typed page value not in the file", "SECRET-TYPED-VALUE" not in text)
leaked = [v for v in (profile.get("data", profile).get("profile", {}) or {}).values()
          if isinstance(v, str) and len(v) > 3 and v in text]
check("no profile values in the file", not leaked, leaked)
check("query string left out of the address", "abc123" not in text, report.get("page"))

fields = {f["label"]: f for frame in report.get("frames", []) for f in frame["fields"]}
check("First Name: would fill from profile", fields.get("First Name", {}).get("outcome") == "would fill"
      and fields["First Name"].get("profileField") == "firstName", fields.get("First Name"))
check("Favorite color: has a value, skipped", fields.get("Favorite color", {}).get("hasValue") is True
      and fields["Favorite color"]["outcome"] == "skipped", fields.get("Favorite color"))
check("native date box: marked not handled yet", fields.get("Available start date", {}).get("notHandledYet") is True,
      fields.get("Available start date"))

patterns = {u["pattern"] for frame in report.get("frames", []) for u in frame["uncovered"]}
for want in ["date picker", "file upload", "slider", "toggle switch"]:
    check(f"uncovered: {want} found", want in patterns, sorted(patterns))
check("uncovered: known fields not listed again",
      not any(u["label"] in ("First Name", "Email") for frame in report["frames"] for u in frame["uncovered"]))
s = report.get("summary", {})
check("summary counts add up", s.get("fieldsFound") == len(fields) and s.get("uncovered", 0) >= 4, s)
check("platform guessed from address", report.get("platform") == "Other / company site", report.get("platform"))

popup.close()
w.close()
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
