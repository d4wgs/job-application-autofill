"""Widget test: one form built from the input styles of many ATS (see test/widgets.html).

Run:  python test/automated/test_widgets.py
Covers Oracle-style lookup boxes, react-select, a list that loads after typing, a
button list in a shadow root, Lever radios, Workable role="radio", Ashby Yes/No
buttons, a rich text editor and a checkbox group. Uses only fake data.
"""
import json, os, sys

sys.dont_write_bytecode = True
from harness import World, EMPLOYER, Page

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

w = World()
options = w.import_profile()
# Sensitive answers worded differently from the form's options, as a person would type them.
options.js("""(async () => { for (const [k, v] of [['race', 'Asian'], ['hispanic', 'Yes, I am Hispanic or Latino'],
  ['veteran', 'I am not a protected veteran']]) await JAH.storage.setSensitiveField(k, v); })()""")

page = Page(w.browser, f"https://{EMPLOYER}/files/widgets.html")
popup = w.open_popup("/files/widgets.html")
r = popup.autofill()
check("results shown", r is not None, popup.js("document.getElementById('message').textContent"))
items = {i["label"]: (i["status"], i["reason"]) for i in (r or {"items": []})["items"]}
w.browser.pump(0.5)
v = page.js("window.__values()")

EXPECT = {
    "first": "Alexandra",
    "email": "alex.sample@example.com",
    "company": "Example State University",  # the job marked current in the fake profile
    "country": "United States",              # Oracle-style list, typed then chosen
    "addr": "123 Example Street",            # address lookup: typed text kept
    "zip": "10001",                          # suggestion chosen with a real-looking click
    "city": "New York",                      # filled and locked by the page from the ZIP
    "hisp": True,                            # "Yes, I am Hispanic or Latino" ticks the one box
    "races": ["Asian"],                      # checkbox list under "Select the races..."
    "vet": "Not a Protected Veteran",        # keyboard-only list; same answer as "I am not a protected veteran"
    "loc": "Springfield, IL, United States", # suggestion chosen over MO and MA
    "code": "",                              # no matching option: left blank
    "school": "Example State University",    # list loads after typing
    "degree": "Bachelor of Science (BS)",    # react-select
    "state": "Illinois",                     # button list in a shadow root, from "IL"
    "phoneType": "Mobile",                   # Lever radios
    "heard": "University careers page",      # Workable role="radio"
    "prev": "No",                            # Ashby Yes/No buttons
    "prevBox": False,
    "offices": 0,                            # no saved answer
    "popups": 0,                             # every list closed afterwards
}
for key, want in EXPECT.items():
    check(f"value: {key} = {want!r}", v.get(key) == want, v.get(key))
check("value: rich editor holds the saved answer", v["why"].startswith("I enjoy researching"), v["why"][:60])

def status(label):
    return items.get(label, ("missing", ""))[0]

for label in ["First Name", "Email", "Current Company", "Country", "Address Line 1", "ZIP Code", "Location",
              "School", "Degree", "State", "Phone type", "How did you hear about us?",
              "Have you ever worked for Example Employer?", "Why are you interested in this role?"]:
    check(f"status: {label} reported Filled", status(label) == "filled", items.get(label))
for label in ["Select the races you identify with.", "I am Hispanic or Latino.", "Veteran Status"]:
    check(f"status: {label} filled from Sensitive answers", status(label) == "filled" and "Sensitive" in items.get(label, ("", ""))[1], items.get(label))
# The page put "New York" in City from the ZIP code; the fake profile says Springfield.
check("status: City filled by the page from the ZIP code, different from the profile: left for review",
      status("City") == "review" and "another answer" in items.get("City", ("", ""))[1] and "differs" in items.get("City", ("", ""))[1],
      items.get("City"))
check("status: Country Phone Code left for you (no match)", status("Country Phone Code") == "review", items.get("Country Phone Code"))
check("status: office checkboxes are one question, left for you",
      status("Which offices would you work from?") == "review" and not any(k in items for k in ("Chicago", "Springfield", "Remote")),
      {k: v for k, v in items.items() if "office" in k.lower() or k in ("Chicago", "Springfield", "Remote")})
check("status: nothing failed", not [k for k, s in items.items() if s[0] == "failed"], [(k, s) for k, s in items.items() if s[0] == "failed"])

watch = page.js("window.__watch")
check("never submitted, never clicked Next or Submit",
      watch["submits"] == 0 and not [c for c in watch["clicks"] if c.lower() in ("next", "submit application")], watch)

again = popup.autofill()
check("second click: results shown", again is not None)
if again:
    check("second click changes nothing", not any(i["status"] == "filled" for i in again["items"]),
          [i["label"] for i in again["items"] if i["status"] == "filled"])
    check("second click: values unchanged", page.js("window.__values()") == v)

popup.close()
w.close()
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
