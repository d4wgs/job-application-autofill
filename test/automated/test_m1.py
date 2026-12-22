"""End-to-end Milestone 1 test: headless Chrome with a throwaway profile (Windows only)."""
import base64, copy, json, os, shutil, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import Browser, Page

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORK = tempfile.mkdtemp(prefix="jah-m1-")
PROFILE, DOWN = os.path.join(WORK, "profile"), os.path.join(WORK, "downloads")
os.makedirs(DOWN)
fake = json.load(open(os.path.join(ROOT, "test", "fake-profile.json"), encoding="utf-8"))

def write(name, data):
    path = os.path.join(WORK, name)
    open(path, "wb").write(data); return path

pdf1 = base64.b64decode(fake["resumes"][0]["base64"]); pdf2 = base64.b64decode(fake["resumes"][1]["base64"])
PDF1, PDF2 = write("one.pdf", pdf1), write("two.pdf", pdf2)
NOTPDF = write("fake.pdf", b"hello"); TXT = write("resume.txt", b"%PDF-")

passed, failed = 0, 0
def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += (not ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{extra}]" if extra and not ok else ""))

SNAP = """(async () => { await JAH.storage.getResume("none"); const {data, resumes} = await JAH.storage.readAll();
 const dbIds = await new Promise(res => { const o = indexedDB.open('job-autofill-helper'); o.onsuccess = () => {
   const r = o.result.transaction('resumes').objectStore('resumes').getAllKeys(); r.onsuccess = () => { o.result.close(); res(r.result); }; }; });
 return {data, dbIds, files: Object.fromEntries(resumes.map(r => [r.filename + '|' + r.id, Array.from(new Uint8Array(r.bytes))]))}; })()"""

def comparable(snap):
    """Data with random resume ids removed, plus each role's file bytes."""
    d = copy.deepcopy(snap["data"]); files = {}
    for role in d["roleProfiles"]:
        if role["resume"]:
            rid = role["resume"].pop("id")
            files[role["name"]] = snap["files"].get(role["resume"]["filename"] + "|" + rid)
    return d, files

def type_into(page, selector, value):
    page.js(f"(() => {{ const e = document.querySelector({json.dumps(selector)}); e.value = {json.dumps(value)}; e.dispatchEvent(new Event('input', {{bubbles: true}})); }})()")
    page.b.pump(0.25)

def status(page): return page.js("document.getElementById('status').textContent")

def start():
    b = Browser(PROFILE)
    ext = b.send("Extensions.loadUnpacked", {"path": ROOT})["id"]
    b.send("Browser.setDownloadBehavior", {"behavior": "allow", "downloadPath": DOWN})
    b.pump(0.5)
    return b, ext, Page(b, f"chrome-extension://{ext}/options/options.html")

all_events = []
b, ext, p = start()
check("extension loads and options page opens", p.js("!!globalThis.JAH && !!JAH.storage"))
check("fresh install shows no role profiles", p.js("!document.getElementById('no-roles').hidden"))
check("storage access level call accepted", p.js("chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}).then(() => true, e => e.message)") is True)

for k, v in fake["data"]["profile"].items(): type_into(p, f'[data-profile="{k}"]', v)
for k, v in fake["data"]["education"].items(): type_into(p, f'[data-education="{k}"]', v)
s = p.js(SNAP)
check("profile saved", s["data"]["profile"] == fake["data"]["profile"], s["data"]["profile"])
check("education saved", s["data"]["education"] == fake["data"]["education"], s["data"]["education"])

def create(name):
    p.js(f"document.getElementById('new-role-name').value = {json.dumps(name)}"); p.click("#create-role button"); p.b.pump(0.5)
create("Investment Analyst"); create("Credit Analyst")
create("credit analyst")
check("duplicate name refused", "already exists" in status(p), status(p))
create("   ")
check("blank name refused", "Enter a name" in status(p), status(p))
names = lambda: [r["name"] for r in p.js(SNAP)["data"]["roleProfiles"]]
check("two profiles created", names() == ["Investment Analyst", "Credit Analyst"], names())

def select(name):
    p.js(f"(() => {{ const s = document.getElementById('role-select'); s.value = [...s.options].find(o => o.textContent === {json.dumps(name)}).value; s.dispatchEvent(new Event('change')); }})()"); p.b.pump(0.5)

select("Investment Analyst")
p.set_file("#resume-input", PDF1); p.wait("document.getElementById('resume-info').textContent.includes('one.pdf')")
check("resume 1 uploaded", True)
p.click("#add-answer"); type_into(p, "#answers input", "Why us?"); type_into(p, "#answers textarea", "<img src=x onerror=alert(1)>\nSecond line")
select("Credit Analyst")
check("switching profile changes resume and answers", p.js("document.getElementById('resume-info').textContent.includes('No resume') && !document.querySelector('.answer')"))
p.set_file("#resume-input", PDF2); p.wait("document.getElementById('resume-info').textContent.includes('two.pdf')")

for bad, word, label in [(NOTPDF, "not a PDF", "fake PDF"), (TXT, "must be a PDF", "non-.pdf name")]:
    p.set_file("#resume-input", bad); p.dialog(True); p.b.pump(0.5)
    check(f"{label} rejected", word in status(p) and "two.pdf" in p.js("document.getElementById('resume-info').textContent"), status(p))
p.set_file("#resume-input", PDF1); p.dialog(False)
check("cancelling replace keeps old resume", "two.pdf" in p.js("document.getElementById('resume-info').textContent"))
p.set_file("#resume-input", PDF1); p.dialog(True); p.wait("document.getElementById('resume-info').textContent.includes('one.pdf')")
check("replace leaves no orphan file", len(p.js(SNAP)["dbIds"]) == 2, p.js(SNAP)["dbIds"])

p.js("document.getElementById('role-name').value = 'Credit Risk'"); p.click("#rename-role button"); p.b.pump(0.5)
check("rename works", names() == ["Investment Analyst", "Credit Risk"], names())
select("Investment Analyst"); p.click("#duplicate-role"); p.b.pump(1)
s = p.js(SNAP); roles = s["data"]["roleProfiles"]
check("duplicate copies resume and answers with new ids", len(roles) == 3 and roles[2]["name"] == "Investment Analyst (copy)"
      and roles[2]["resume"]["id"] != roles[0]["resume"]["id"] and roles[2]["answers"][0]["answer"] == roles[0]["answers"][0]["answer"]
      and roles[2]["answers"][0]["id"] != roles[0]["answers"][0]["id"] and len(s["dbIds"]) == 3, roles)
p.click("#delete-role"); p.dialog(False)
check("cancel keeps profile", len(names()) == 3)
p.click("#delete-role"); p.dialog(True)
s = p.js(SNAP)
check("delete removes profile and its file", len(s["data"]["roleProfiles"]) == 2 and len(s["dbIds"]) == 2)
select("Investment Analyst"); p.click("#add-answer")
p.click(".answer:last-child button.danger"); p.dialog(False)
check("cancel keeps answer", p.js("document.querySelectorAll('.answer').length") == 2)
p.click(".answer:last-child button.danger"); p.dialog(True)
check("delete answer works", p.js("document.querySelectorAll('.answer').length") == 1)
check("answer markup shown as plain text", p.js("document.querySelector('#answers img') === null && document.querySelector('#answers textarea').value.startsWith('<img')"))
p.click("#remove-resume"); p.dialog(False)
check("cancel keeps resume", len(p.js(SNAP)["dbIds"]) == 2)
before = p.js(SNAP)

# restart
all_events += b.events; b.close(); time.sleep(1)
b, ext2, p = start()
after = p.js(SNAP)
check("same extension id after restart", ext2 == ext)
check("data and resumes survive browser restart", comparable(after) == comparable(before) and len(after["files"]) == 2)
check("screen shows saved data after restart", p.js("document.querySelector('[data-profile=email]').value") == "alex.sample@example.com")

p.click("#export"); p.dialog(False); p.b.pump(1)
check("cancel export downloads nothing", os.listdir(DOWN) == [])
p.click("#export"); p.dialog(True); p.b.pump(2)
files = [f for f in os.listdir(DOWN) if f.endswith(".json")]
check("export downloads a backup", len(files) == 1, os.listdir(DOWN))
EXPORT = os.path.join(DOWN, files[0]); exported = json.load(open(EXPORT, encoding="utf-8"))
check("backup has schema version and base64 resumes", exported["schemaVersion"] == 1 and sorted(base64.b64decode(r["base64"]) for r in exported["resumes"]) == sorted([pdf1, pdf1]))

p.click("#delete-all"); p.dialog(False)
check("cancel delete-all keeps data", len(names()) == 2)
p.click("#delete-all"); p.dialog(True); p.b.pump(0.5)
s = p.js(SNAP)
check("delete all empties text data and files", s["data"]["roleProfiles"] == [] and s["dbIds"] == [] and s["data"]["profile"]["email"] == "" and p.js("chrome.storage.local.get(null).then(o => Object.keys(o).length)") == 0)
p.set_file("#import-input", EXPORT); msg = p.dialog(True); p.b.pump(1)
restored = p.js(SNAP)
check("import restores everything", comparable(restored) == comparable(before), (comparable(restored)[0], comparable(before)[0]))
check("import confirm mentions replacing", "REPLACES" in msg)

p.set_file("#import-input", os.path.join(ROOT, "test", "fake-profile.json")); p.dialog(False); p.b.pump(0.5)
check("cancel import changes nothing", comparable(p.js(SNAP)) == comparable(before))

def bad(label, change):
    f = copy.deepcopy(fake); change(f); path = write("bad.json", json.dumps(f).encode())
    p.js("document.getElementById('status').textContent = ''")
    p.set_file("#import-input", path); p.b.pump(0.8)
    check("import rejected: " + label, status(p).startswith("Import rejected") and comparable(p.js(SNAP)) == comparable(before), status(p))
bad("wrong app", lambda f: f.update(app="x"))
bad("newer schema", lambda f: f.update(schemaVersion=2))
bad("missing profile", lambda f: f["data"].pop("profile"))
bad("number as text", lambda f: f["data"]["profile"].update(email=5))
bad("bad base64", lambda f: f["resumes"][0].update(base64="!!!"))
bad("non-PDF resume", lambda f: f["resumes"][0].update(base64=base64.b64encode(b"hello").decode(), size=5))
bad("missing resume", lambda f: f["resumes"].pop())
bad("duplicate role id", lambda f: f["data"]["roleProfiles"][1].update(id="fake-role-investment"))
bad("javascript URL", lambda f: f["data"]["tracker"][0].update(url="javascript:alert(1)"))
bad("unknown status", lambda f: f["data"]["tracker"][0].update(status="Hired"))
bad("bad date", lambda f: f["data"]["education"].update(graduationDate="May"))
p.set_file("#import-input", write("junk.json", b"not json")); p.b.pump(0.8)
check("import rejected: not JSON", "not valid JSON" in status(p), status(p))

extra = copy.deepcopy(fake); extra["data"]["evil"] = 1; extra["data"]["profile"]["__proto__x"] = "y"
p.set_file("#import-input", write("extra.json", json.dumps(extra).encode())); p.dialog(True); p.b.pump(1)
s = p.js(SNAP)
check("fake profile imports; unknown keys dropped", len(s["data"]["roleProfiles"]) == 2 and len(s["data"]["tracker"]) == 1 and len(s["dbIds"]) == 2
      and "evil" not in s["data"] and "__proto__x" not in s["data"]["profile"])
print("persistence text:", p.js("document.getElementById('persist-info').textContent"))

pop = Page(b, f"chrome-extension://{ext}/popup/popup.html")
check("popup loads", pop.js("!!document.getElementById('open-settings')"))
info = Page(b, "chrome://extensions/").js(f"new Promise(r => chrome.developerPrivate.getExtensionInfo('{ext}', i => r({{m: i.manifestErrors, r: i.runtimeErrors, w: i.installWarnings, rw: i.runtimeWarnings}})))")
check("no manifest errors, runtime errors or warnings", not any(info.values()), info)

all_events += b.events
errors = [e for e in all_events if e.get("method") == "Runtime.exceptionThrown"
          or (e.get("method") == "Log.entryAdded" and e["params"]["entry"]["level"] in ("error", "warning") and "chrome://" not in e["params"]["entry"].get("url", ""))
          or (e.get("method") == "Runtime.consoleAPICalled" and e["params"]["type"] in ("error", "warning"))]
check("no page errors or CSP violations", not errors, errors[:3])
urls = {e["params"]["request"]["url"] for e in all_events if e.get("method") == "Network.requestWillBeSent"}
outside = sorted(u for u in urls if not u.startswith(("chrome-extension://", "chrome://", "blob:", "data:", "about:")))
check("no network requests from extension pages", not outside, outside)
check("connect-src blocks fetch", p.js("fetch('https://example.com').then(() => 'allowed', () => 'blocked')") == "blocked")
b.close(); shutil.rmtree(WORK, ignore_errors=True)
print(f"\n{passed} passed, {failed} failed")
