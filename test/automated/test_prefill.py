"""Pre-filled boxes, dial-code phone boxes, resume parsers and page validation.

Run:  python test/automated/test_prefill.py
Fills test/automated/prefill-cases.html with the fake profile. Checks that:
- a box that already holds something is never changed, and is compared with the profile;
- a phone box holding only "+1" counts as empty;
- the resume goes first, so a page that rewrites boxes after reading it cannot undo answers;
- a value the page itself marks as not valid is reported for review.
Fake data only.
"""
import sys

sys.dont_write_bytecode = True
from harness import World, EMPLOYER, Page

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

w = World()
options = w.import_profile()
page = Page(w.browser, f"https://{EMPLOYER}/files/automated/prefill-cases.html")
w.browser.pump(0.5)
popup = w.open_popup("prefill-cases")
popup.choose_role("fake-role-investment")
report = popup.autofill() or {"items": []}
w.browser.pump(0.5)
values = page.js("window.__values()")
items = {i["label"]: (i["status"], i["reason"]) for i in report["items"]}
item = lambda label: items.get(label, ("missing", ""))
if "-v" in sys.argv:
    for label, value in items.items(): print("   ", label, value)

check("never submitted", page.js("window.__submitted") == 0)

# 3. Pre-filled boxes: never changed, compared with the profile.
check("pre-filled first name kept", values["first"] == "Alexandra", values["first"])
check("pre-filled first name reported as matching", item("First Name")[0] == "skipped" and "matches" in item("First Name")[1], item("First Name"))
check("pre-filled last name kept, not overwritten", values["last"] == "Smith", values["last"])
check("different pre-filled last name left for review",
      item("Last Name")[0] == "review" and "different from your profile" in item("Last Name")[1], item("Last Name"))

# 1. A phone box holding only a dial code.
check("phone box holding only +1 gets the number", values["phone"] == "555-0100", values["phone"])
check("phone reported Filled", item("Phone")[0] == "filled", item("Phone"))

# 2. The resume first, then the rest.
check("resume attached", page.js("window.__files()") == 1)
order = page.js("window.__order")
check("resume attached before anything is typed", order[:1] == ["resume"], order)
check("email filled after the page's parser cleared boxes", values["email"] == "alex.sample@example.com", values["email"])
check("box the parser filled differently is kept and left for review",
      values["company"] == "Parsed Co" and item("Current Company")[0] == "review" and "differs from your profile" in item("Current Company")[1],
      (values["company"], item("Current Company")))
check("box the parser filled with the profile's value reported as matching",
      values["city"] == "Springfield" and item("City")[0] == "skipped" and "matches" in item("City")[1], item("City"))

# 4. The page's own validation.
check("value refused by the browser's pattern check left for review",
      values["zip"] == "10001" and item("ZIP Code")[0] == "review" and "format the page asks for" in item("ZIP Code")[1], item("ZIP Code"))
check("value refused by the page reported with its message",
      item("Website")[0] == "review" and "Enter a .org address" in item("Website")[1], item("Website"))

reasons = " ".join(r for _, r in items.values())
check("no values in the reasons (results are kept for the popup)",
      not any(word in reasons for word in ("Smith", "Sample", "Parsed Co", "10001", "example.com")), reasons)

popup.close()
w.close()
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
