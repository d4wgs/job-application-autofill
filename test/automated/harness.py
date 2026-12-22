"""Shared test helpers: a local HTTPS server that pretends to be Greenhouse and an
employer site, a Chrome with the extension loaded, and the real toolbar popup.

How it works: Chrome is told to send job-boards.greenhouse.io and
www.example-employer.test to this computer, and to accept the test certificate.
Only this temporary test Chrome does that. The extension therefore sees a real
greenhouse.io address and real cross-website frames. Windows only.
"""
import functools, http.server, json, os, re, shutil, ssl, subprocess, sys, tempfile, threading

sys.dont_write_bytecode = True
from cdp import Browser, Page

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FIXTURES = os.path.join(ROOT, "test", "fixtures")

GREENHOUSE = "job-boards.greenhouse.io"
EMPLOYER = "www.example-employer.test"
WORKDAY = "acme.wd1.myworkdayjobs.com"

# Added to every fake page: counts anything that could submit or move on.
WATCHER = """<script>
window.__watch = {submits: 0, blocked: [], clicks: []};
const w = window.__watch;
addEventListener('submit', e => { w.submits++; }, true);
const submit = HTMLFormElement.prototype.submit, request = HTMLFormElement.prototype.requestSubmit;
HTMLFormElement.prototype.submit = function () { w.submits++; };
HTMLFormElement.prototype.requestSubmit = function () { w.submits++; };
addEventListener('click', e => { const b = e.target.closest('button, [type=submit], a'); if (b) w.clicks.push((b.textContent || '').trim().slice(0, 30)); }, true);
</script>"""


def make_cert(folder):
    key, cert = os.path.join(folder, "key.pem"), os.path.join(folder, "cert.pem")
    san = f"subjectAltName=DNS:{GREENHOUSE},DNS:boards.greenhouse.io,DNS:{EMPLOYER},DNS:{WORKDAY}"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert,
                    "-days", "2", "-subj", f"/CN={GREENHOUSE}", "-addext", san],
                   check=True, capture_output=True, env={**os.environ, "MSYS_NO_PATHCONV": "1"})
    return key, cert


def fixture_page(name):
    """A fake Greenhouse page around a saved form: title, heading, form."""
    folder = os.path.join(FIXTURES, "greenhouse", name)
    meta = json.load(open(os.path.join(folder, "meta.json"), encoding="utf-8"))
    form = open(os.path.join(folder, "form.html"), encoding="utf-8").read()
    body = form.split("<main>", 1)[1].rsplit("</main>", 1)[0]
    title, company = meta.get("jobTitle", "Test Analyst"), meta.get("company", "Fixture Co")
    return (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Job Application for {title} at {company}</title>'
            f"{WATCHER}</head><body><h1>{title}</h1><main>{body}</main></body></html>")


# Option lists for the Workday stand-in. State, Yes/No, How-did-you-hear and school
# lists come from the saved pages; the degree list was read live on 2026-12-02.
# Country, phone type and field-of-study lists are short made-up samples.
def workday_lists():
    folder = os.path.join(FIXTURES, "workday", "citi")
    read = lambda name: open(os.path.join(folder, name), encoding="utf-8").read()
    states = [s for s in re.findall(r"<div>([^<]+)</div></li>", read("dropdown-state-open.html")) if s != "Select One"]
    categories = {c: [] for c in re.findall(r'data-automation-id="promptOption">([^<]+)<', read("source-prompt-categories.html"))}
    categories["Social Media"] = re.findall(r'data-automation-id="promptOption">([^<]+)<', read("source-prompt-social-media.html"))
    categories["Job Boards"] = ["Indeed", "Glassdoor", "Handshake"]
    schools = re.findall(r'data-automation-id="promptOption">([^<]+)<', read("school-search-results.html"))
    return {
        "lists": {
            "countryRegion": states, "yesno": ["Yes", "No"],
            "country": ["Canada", "United Kingdom", "United States of America"],
            "phoneType": ["Home", "Mobile", "Work"],
            # Language and proficiency lists: first items read live on 2026-12-02 (sample).
            "language": ["Afrikaans", "Albanian", "American Sign Language", "Amharic", "Arabic", "English", "French", "Spanish"],
            "proficiency": ["Beginner", "Fluent", "Intermediate"],
            # Voluntary Disclosures lists, read live on 2026-12-02.
            "hispanicOrLatino": ["Yes", "No"], "gender": ["Female", "Male"],
            "veteranStatus": ["I AM NOT A VETERAN", "IDENTIFY AS A VETERAN, JUST NOT A PROTECTED VETERAN",
                              "IDENTIFY AS ONE OR MORE OF THE CLASSIFICATIONS OF PROTECTED VETERANS", "PREFER NOT to SAY"],
            "degree": ["M.Eng", "B.Eng", "Elementary", "GED", "High School", "Associate", "B.A.", "B.S.", "BSc", "M.A.",
                       "M.S.", "MSc", "MBA", "Executive MBA", "J.D.", "M.D.", "PhD", "Other"],
        },
        "categories": {"source": categories},
        "search": {"school": schools + ["Example State University"], "fieldOfStudy": ["Accounting", "Finance", "Financial Economics"],
                   "countryPhoneCode": ["American Samoa (+1)", "Canada (+1)", "United Kingdom (+44)", "United States of America (+1)"]},
        "templates": {"Languages-section": read("languages-section.html")},
    }


def workday_page(step):
    files = {"my-information": "my-information.html", "my-experience": "my-experience.html",
             "questions": "application-questions-1.html", "questions-2": "application-questions-2.html",
             "disclosures": "voluntary-disclosures.html"}
    if step not in files:
        return None
    body = open(os.path.join(FIXTURES, "workday", "citi", files[step]), encoding="utf-8").read()
    sim = open(os.path.join(HERE, "workday-sim.js"), encoding="utf-8").read()
    return (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fake Analyst</title>{WATCHER}</head><body>'
            f"{body}<script>window.__SIM = {json.dumps(workday_lists())};</script><script>{sim}</script></body></html>")


# Pages carrying a schema.org JobPosting description, as many job sites publish for
# search engines. Hand-written in the standard's shape, not saved from a real site.
JOB_DATA = {
    # One posting inside an @graph, an HTML entity in the title, and a broken block first.
    "single": ['{ not json', json.dumps({"@context": "https://schema.org", "@graph": [
        {"@type": "WebPage", "name": "Careers"},
        {"@type": "JobPosting", "title": "Senior Analyst &amp; Planner",
         "hiringOrganization": {"@type": "Organization", "name": "Example Corp"}}]})],
    # Employer given as plain text.
    "string-org": [json.dumps({"@type": ["JobPosting"], "title": "Data Engineer", "hiringOrganization": "Plain Text Inc"})],
    # A careers list: several postings, so none is "the" job.
    "listing": [json.dumps([{"@type": "JobPosting", "title": "Job A", "hiringOrganization": {"name": "Co A"}},
                            {"@type": "JobPosting", "title": "Job B", "hiringOrganization": {"name": "Co B"}}])],
    "none": [],
}
CONFLICTING = json.dumps({"@type": "JobPosting", "title": "Wrong Title", "hiringOrganization": {"name": "Wrong Co"}})


def job_data_page(case, blocks):
    scripts = "".join(f'<script type="application/ld+json">{b}</script>' for b in blocks)
    return (f'<!doctype html><html><head><meta charset="utf-8"><title>Apply now</title>{scripts}{WATCHER}</head><body>'
            f'<h1>Apply</h1><form><label for="jd-email">Email</label><input id="jd-email" type="email"></form></body></html>')


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        host = self.headers.get("Host", "").split(":")[0]
        path = self.path.split("?")[0]
        page = None
        if host == GREENHOUSE and path.startswith("/fixture/"):
            page = fixture_page(path.split("/")[2])
            if "jobdata=conflict" in self.path:
                page = page.replace("</head>", f'<script type="application/ld+json">{CONFLICTING}</script></head>', 1)
        elif host == EMPLOYER and path.startswith("/jobs/") and path.split("/")[2] in JOB_DATA:
            case = path.split("/")[2]
            page = job_data_page(case, JOB_DATA[case])
        elif host == GREENHOUSE and path == "/embed/job_app":
            page = fixture_page("onbe-embedded")
        elif host == EMPLOYER and path == "/careers":
            page = (f'<!doctype html><html><head><meta charset="utf-8"><title>Careers at Example Employer</title>{WATCHER}</head><body>'
                    '<h1>Careers</h1><form id="newsletter"><label for="news-email">Email</label><input id="news-email" type="email">'
                    '<label for="news-city">City</label><input id="news-city"><button type="submit">Subscribe</button></form>'
                    f'<iframe id="gh" title="Application" style="width:900px;height:1400px" src="https://{GREENHOUSE}/embed/job_app?for=example&token=1"></iframe>'
                    "</body></html>")
        elif host == WORKDAY and path.startswith("/workday/"):
            page = workday_page(path.split("/")[2])
        elif host == EMPLOYER and path.startswith("/files/"):
            full = os.path.join(ROOT, "test", path[len("/files/"):])
            page = open(full, encoding="utf-8").read() if os.path.isfile(full) else None
        if page is None:
            self.send_error(404)
            return
        data = page.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class World:
    """Server + Chrome + extension, all temporary."""

    def __init__(self):
        self.work = tempfile.mkdtemp(prefix="jah-m3-")
        # Downloads go to a temporary folder, set as Chrome's own download folder so
        # the extension's chosen subfolder and file name are kept (never your Downloads).
        self.downloads = os.path.join(self.work, "downloads")
        os.makedirs(os.path.join(self.work, "profile", "Default"))
        with open(os.path.join(self.work, "profile", "Default", "Preferences"), "w", encoding="utf-8") as prefs:
            json.dump({"download": {"default_directory": self.downloads, "prompt_for_download": False,
                                    "directory_upgrade": True}}, prefs)
        key, cert = make_cert(self.work)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.socket = context.wrap_socket(self.server.socket, server_side=True)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        port = self.server.server_port
        self.browser = Browser(os.path.join(self.work, "profile"), [
            f"--host-resolver-rules=MAP {GREENHOUSE} 127.0.0.1:{port},MAP {EMPLOYER} 127.0.0.1:{port},MAP {WORKDAY} 127.0.0.1:{port}",
            "--ignore-certificate-errors"])
        self.ext = self.browser.send("Extensions.loadUnpacked", {"path": ROOT})["id"]
        self.browser.pump(0.5)

    def targets(self):
        return self.browser.send("Target.getTargets", {"filter": [{}]})["targetInfos"]

    def import_profile(self, path=None):
        path = path or os.path.join(ROOT, "test", "fake-profile.json")
        text = open(path, encoding="utf-8").read()
        page = Page(self.browser, f"chrome-extension://{self.ext}/options/options.html")
        page.js(f"(async () => {{ const p = JAH.backup.parseBackup({json.dumps(text)}); await JAH.storage.replaceAll(p.data, p.resumes); }})()")
        return page

    def open_popup(self, url_part):
        return Popup(self, url_part)

    def frame_session(self, url_part):
        info = [t for t in self.targets() if t["type"] == "iframe" and url_part in t["url"]][0]
        session = self.browser.send("Target.attachToTarget", {"targetId": info["targetId"], "flatten": True})["sessionId"]
        self.browser.send("Runtime.enable", {}, session)
        return session

    def frame_js(self, session, expression):
        r = self.browser.send("Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": True}, session)
        return r["result"].get("value")

    def close(self):
        self.browser.close()
        self.server.shutdown()
        shutil.rmtree(self.work, ignore_errors=True)


class Popup(Page):
    """The real toolbar popup, opened the way clicking the icon does."""

    def __init__(self, world, url_part):
        self.b = world.browser
        tab = [t for t in world.targets() if t["type"] == "tab" and url_part in t["url"]][0]["targetId"]
        self.b.send("Target.activateTarget", {"targetId": tab})
        self.b.send("Extensions.triggerAction", {"id": world.ext, "targetId": tab})
        self.b.pump(0.8)
        found = [t for t in world.targets() if t["type"] == "page" and t["url"].endswith("popup/popup.html")]
        self.id = found[0]["targetId"]
        self.s = self.b.send("Target.attachToTarget", {"targetId": self.id, "flatten": True})["sessionId"]
        for domain in ("Runtime", "Log"):
            self.call(domain + ".enable")
        self.wait("document.readyState === 'complete' && !document.getElementById('controls').hidden")
        self.b.pump(0.5)

    def choose_role(self, role_id):
        self.js(f"(() => {{ const s = document.getElementById('role-select'); s.value = {json.dumps(role_id)}; s.dispatchEvent(new Event('change')); }})()")
        self.b.pump(0.8)

    def autofill(self):
        self.js("document.getElementById('autofill').click()")
        self.b.pump(0.3)
        self.wait("!document.getElementById('autofill').disabled", 60)
        return self.results()

    def results(self):
        return self.js("""document.getElementById('results').hidden ? null : {
          items: [...document.querySelectorAll('#result-list li')].map(li => ({status: li.className,
            label: li.querySelector('strong').textContent.replace(' (required)', ''), reason: li.querySelector('.reason').textContent})),
          notes: [...document.querySelectorAll('#frame-notes li')].map(li => li.textContent),
          about: document.getElementById('results-about').textContent,
          summary: document.getElementById('summary').textContent,
          message: document.getElementById('message').textContent }""")

    def close(self):
        self.b.send("Target.closeTarget", {"targetId": self.id})
        self.b.pump(0.5)
