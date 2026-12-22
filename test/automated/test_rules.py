"""Matching-rule test: wordings from real forms found with the Field audit.

Run:  python test/automated/test_rules.py
Fills test/rules-cases.html with the fake profile, twice: once with a Hispanic or
Latino answer of No (the "Asian (Not Hispanic or Latino)" option may be chosen) and
once with Yes (it must not be). Fake data only.
"""
import json, sys

sys.dont_write_bytecode = True
from harness import World, EMPLOYER, Page

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if not ok and extra != "" else ""))

w = World()
options = w.import_profile()

def run(hispanic):
    options.js(f"""(async () => {{ for (const [k, v] of [['race', 'Asian'], ['hispanic', {json.dumps(hispanic)}],
      ['sponsorship', 'No'], ['gender', 'Male'], ['transgender', 'No'], ['sexualOrientation', 'Heterosexual'],
      ['pronouns', 'He/Him'], ['backgroundCheck', 'Yes'], ['drugScreen', 'Yes']]) await JAH.storage.setSensitiveField(k, v); }})()""")
    page = Page(w.browser, f"https://{EMPLOYER}/files/rules-cases.html")
    popup = w.open_popup("/files/rules-cases.html")
    report = popup.autofill() or {"items": []}
    w.browser.pump(0.5)
    values, files = {**page.js("window.__values()"), **page.js("window.__values2()")}, page.js("window.__file()")
    submitted = page.js("window.__submitted || 0")
    popup.close()
    page.close()
    items = {i["label"]: (i["status"], i["reason"]) for i in report["items"]}
    if "-v" in sys.argv:
        for label, value in items.items(): print("   ", label[:70], value)
    return values, files, items, submitted

values, files, items, submitted = run("No")
item = lambda label: items.get(label, ("missing", ""))

check("never submitted", submitted == 0, submitted)
# 1. Answers worded differently
check("race: Asian -> 'Asian (Not Hispanic or Latino)' when Hispanic answer is No",
      values["race"] == "Asian (Not Hispanic or Latino)", values["race"])
check("phone type: Mobile -> Cellular (not Corporate Cellular)", values["phoneType"] == "Cellular", values["phoneType"])
# 2. Resume boxes
check("resume: iCIMS 'Please upload your resume (Max size: 5 MB)' under a Resume heading", files == 1,
      item("Please upload your resume (Max size: 5 MB)"))
# 3. Question wordings
check("'LinkedIn profile optional' filled", values["linkedin"] == "https://www.linkedin.com/in/example", values["linkedin"])
check("'Portfolio or website Optional' filled", values["site"] == "https://example.com", values["site"])
check("'Country you live in' filled", values["country"] == "United States", values["country"])
check("'employee or contract worker at' -> worked here before", values["worked"] == "No", values["worked"])
check("degree question filled", values["degree"] == "Bachelor of Science", values["degree"])
check("major(s) question filled", values["major"] == "Finance", values["major"])
check("GPA question filled", values["gpa"] == "3.60", values["gpa"])
# 4. Safety
auditor = "Are you a current or former employee of Example Employer's current outside auditor, Example Audit LLP?"
check("outside auditor question left for you", values["auditor"] == "" and item(auditor)[0] == "review", item(auditor))
sponsor_type = "Please indicate the type of sponsorship that you will need (e.g., H-1B, TN)"
check("sponsorship TYPE question: no Yes/No typed in", values["sponsorType"] == "" and "Yes or No" in item(sponsor_type)[1],
      item(sponsor_type))
check("sponsorship yes/no question in a text box still filled", values["sponsorYesNo"] == "No", values["sponsorYesNo"])
salary = item("What are your salary expectations?")
check("salary: blank, and says it is never filled", values["salary"] == "" and "never filled" in salary[1], salary)

# Second round of audits
check("one-time-code box labeled Address filled", values["nylAddress"] != "", values)
check("one-time-code box labeled City filled", values["nylCity"] != "", values["nylCity"])
check("one-time-code box labeled Zip/Post Code filled", values["nylZip"] != "", values["nylZip"])
check("one-time-code box labeled Current Employer filled", values["nylEmployer"] == "Example State University", values["nylEmployer"])
check("real code box ('Enter the code we sent you') never filled", values["otp"] == "" and "Never filled" in item("Enter the code we sent you")[1],
      item("Enter the code we sent you"))
check("unlabeled one-time-code box never filled", values["otpBare"] == "")
check("'County/State' filled", values["nylState"] != "", values["nylState"])
check("'been employed or worked at ... affiliates' -> worked here before", values["aonWorked"] == "No", values["aonWorked"])
pwc = item("Have you worked at PricewaterhouseCoopers (PwC) within the last 2 years?")
check("PwC question left for you, and does not block the employer's own", values["pwc"] == "" and "another firm" in pwc[1], pwc)
check("'previously interned or worked at' -> worked here before", values["interned"] == "No", values["interned"])
check("conviction question mentioning a background check never filled", values["convicted"] == "", values["convicted"])
check("background check willingness filled from Sensitive answers", values["background"] == "Yes", values["background"])
check("drug screen willingness filled from Sensitive answers", values["drug"] == "Yes", values["drug"])
check("iCIMS phone 'Type' (id PhoneType) -> Mobile", values["-1_PersonProfileFields.PhoneType"] == "Mobile", values["-1_PersonProfileFields.PhoneType"])
check("iCIMS address 'Type' left blank", values["-1_PersonProfileFields.AddressType"] == "", values["-1_PersonProfileFields.AddressType"])
check("'Website, Blog or Portfolio' filled", values["blog"] == "https://example.com", values["blog"])
check("'Name of Latest Employer' filled", values["latest"] == "Example State University", values["latest"])
check("'How did you hear about <company>?' radio filled", values["heard"] == "University careers page", values["heard"])
check("BambooHR '–Select–' list button counts as empty and gets filled", values["gender"] == "Male", values["gender"])
check("transgender filled from Sensitive answers", values["trans"] == "No", values["trans"])
check("sexual orientation filled from Sensitive answers", values["orientation"] == "Heterosexual", values["orientation"])
check("pronouns filled from Sensitive answers", values["pronouns"] == "He/Him", values["pronouns"])

values, files, items, submitted = run("Yes, I am Hispanic or Latino")
check("race: left blank when Hispanic answer is Yes (the option says Not Hispanic)", values["race"].startswith("--"), values["race"])

w.close()
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
