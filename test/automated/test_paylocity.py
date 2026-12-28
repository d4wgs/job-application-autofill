"""Paylocity test on a stand-in form (test/paylocity.html). Uses only fake data.

Run:  python test/automated/test_paylocity.py
Covers labels with no for=, the State list, work and education blocks, MM/YYYY
dates, and leaving a past employer's address alone.
"""
import json, os, pathlib, shutil, sys, tempfile

sys.dont_write_bytecode = True
from cdp import Browser, Page

ROOT = pathlib.Path(__file__).resolve().parents[2]
FILES = ["lib/fieldMap.js", "lib/questions.js", "lib/choices.js", "content/dom.js", "content/controls.js", "content/adapters/paylocity.js",
         "content/adapters/generic.js", "content/engine.js"]

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

data = json.loads((ROOT / "test" / "fake-profile.json").read_text(encoding="utf-8"))["data"]
role = {**data["roleProfiles"][0], "resume": None}
job = data["experience"][0]
month = lambda value: f"{value[5:7]}/{value[:4]}"

AUTOFILL = """(async () => {
  const scan = JAH.engine.scan();
  const plan = JAH.engine.plan(scan.fields, %s, %s);
  const done = await JAH.engine.fill(scan.scanId, plan.fills, {});
  return [...done, ...plan.results].map(r => [scan.fields[r.index].label, r.status, r.reason]);
})()""" % (json.dumps(data), json.dumps(role))
VALUES = """({...Object.fromEntries([...document.querySelectorAll('input')].map(e => [e.id, e.value])),
  state: document.querySelector('.input-select-input-single-value').textContent})"""

work = tempfile.mkdtemp(prefix="jah-pcty-")
browser = Browser(os.path.join(work, "profile"))
try:
    page = Page(browser, (ROOT / "test" / "paylocity.html").as_uri())
    for name in FILES:
        page.js((ROOT / name).read_text(encoding="utf-8") + "\n;true")
    check("only used on paylocity.com", page.js("JAH.engine.pickAdapter().id") == "generic")
    page.js("JAH.adapters.paylocity.matches = () => true; true")

    rows = page.js(AUTOFILL)
    values = page.js(VALUES)
    expect = {
        "info.firstName": data["profile"]["firstName"],
        "info.email": data["profile"]["email"],
        "state": "IL",
        "public-site-address-city": data["profile"]["city"],
        "workHistory.companyName.0": job["company"],
        "workHistory.position.0": job["jobTitle"],
        "txt-workHistory-startDate-0": month(job["startDate"]),
        "txt-workHistory-endDate-0": month(job["endDate"]),
        "educationHistory.name.0": data["education"]["school"],
        "educationHistory.areaOfStudy.0": data["education"]["major"],
        "public-candidate-work-history-address-0-city": "",
    }
    for key, want in expect.items():
        check(f"value: {key} = {want!r}", values.get(key) == want, values.get(key))
    check("nothing failed", not [r for r in rows if r[1] == "failed"], rows)
    check("labels are the page's words", any(r[0] == "First Name" for r in rows), [r[0] for r in rows])

    again = page.js(AUTOFILL)
    check("second run fills nothing", not [r for r in again if r[1] == "filled"], again)
    check("second run changes nothing", page.js(VALUES) == values)
    page.close()
finally:
    browser.close()
    shutil.rmtree(work, ignore_errors=True)
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
