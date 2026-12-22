"""Dry run on REAL Greenhouse postings. Uses fake data only. Never submits.

Run:  python test/automated/live_greenhouse.py URL [URL ...]
      (an employer page that embeds a Greenhouse form works too)

What it does to each page: loads it in a temporary Chrome, clicks Autofill in the
real popup with a role profile that has NO resume (so no file is sent anywhere),
then reports each field and records every request the page made that was not a GET.
It writes the table to test/greenhouse-live-results.md. Windows only.
"""
import json, os, re, sys, time

sys.dont_write_bytecode = True
import tempfile
from urllib.parse import urlparse
from cdp import Browser, Page
from harness import ROOT, Popup

SENSITIVE = re.compile(r"gender|race|racial|ethnic|hispanic|latino|veteran|disab|sexual|transgender|sponsor|authori[sz]|"
                       r"compensation|salary|criminal|convict|pronoun|citizen|visa|orientation|agree|consent", re.I)
FAKE = os.path.join(ROOT, "test", "fake-profile.json")

VALUES = """(() => { const out = {}; document.querySelectorAll('input, textarea, select').forEach((e, i) => {
  if (e.type === 'file') return;
  const label = (e.labels && e.labels[0] ? e.labels[0].textContent : e.getAttribute('aria-label') || '').replace(/\\*/g, '').trim();
  out[e.id || e.name || 'x' + i] = {label, value: (e.type === 'checkbox' || e.type === 'radio') ? e.checked : e.value}; });
  return out; })()"""


def normalize(text):
    return " ".join(re.sub(r"[^\w+#%<>=]+", " ", text.lower().replace("'", "").replace("’", "")).split())


class Stand:
    """The few things the shared Popup driver needs from a test world."""
    def __init__(self, browser, ext):
        self.browser, self.ext = browser, ext

    def targets(self):
        return self.browser.send("Target.getTargets", {"filter": [{}]})["targetInfos"]


def main(urls):
    work = tempfile.mkdtemp(prefix="jah-live-")
    b = Browser(os.path.join(work, "profile"))
    ext = b.send("Extensions.loadUnpacked", {"path": ROOT})["id"]
    b.pump(0.5)
    options = Page(b, f"chrome-extension://{ext}/options/options.html")
    text = open(FAKE, encoding="utf-8").read()
    options.js(f"(async () => {{ const p = JAH.backup.parseBackup({json.dumps(text)}); await JAH.storage.replaceAll(p.data, p.resumes); }})()")
    # A role with no resume, so nothing is ever attached or uploaded on a real site.
    options.js("(async () => { const id = await JAH.storage.createRoleProfile('Live test (no resume)'); await JAH.storage.setActiveRoleProfile(id); })()")
    options.js(open(os.path.join(ROOT, "lib", "fieldMap.js"), encoding="utf-8").read())  # the settings page does not load it
    synonyms = options.js("JAH.fieldMap.synonyms")
    known = {normalize(w) for words in synonyms.values() for w in words}
    rows, summary = [], []

    for url in urls:
        host = re.match(r"https?://([^/]+)", url).group(1)
        entry = {"url": url, "host": host, "fields": [], "problems": []}
        page = Page(b, url)
        posts, frame_session = [], None
        try:
            page.wait("!!(document.querySelector('form input[id*=first_name]') || document.querySelector('iframe[src*=\"greenhouse.io\"]'))", 25)
            b.pump(3)
            target = page.js
            embedded = page.js("!document.querySelector('form input[id*=first_name]')")
            if embedded:
                info = [t for t in b.send("Target.getTargets", {"filter": [{}]})["targetInfos"] if t["type"] == "iframe" and "greenhouse.io" in t["url"] and "job_app" in t["url"]]
                frame_session = b.send("Target.attachToTarget", {"targetId": info[0]["targetId"], "flatten": True})["sessionId"]
                b.send("Runtime.enable", {}, frame_session); b.send("Network.enable", {}, frame_session)
                b.pump(2)
                target = lambda e: b.send("Runtime.evaluate", {"expression": e, "returnByValue": True, "awaitPromise": True}, frame_session)["result"].get("value")
            entry["kind"] = "embedded frame" if embedded else "greenhouse page"
            start_url = page.js("location.href")
            before = target(VALUES)
            popup = Popup(Stand(b, ext), urlparse(start_url).path)
            result = popup.autofill()
            after = target(VALUES)
            entry["about"], entry["notes"], entry["message"] = result["about"], result["notes"], result["message"]
            for item in result["items"]:
                label, status = item["label"], item["status"]
                if status == "failed":
                    verdict = "FAIL"
                elif status == "filled":
                    verdict = "PASS" if normalize(label) in known or label == "Resume/CV" else "FAIL"
                elif normalize(label) in known and "No match" in item["reason"]:
                    verdict = "MISS"
                else:
                    verdict = "PASS"
                entry["fields"].append({**item, "verdict": verdict})
            for key, value in after.items():
                if key in before and value["value"] != before[key]["value"] and SENSITIVE.search(value["label"]):
                    entry["problems"].append("sensitive field changed: " + value["label"])
            if page.js("location.href") != start_url:
                entry["problems"].append("page address changed")
            popup.close()
            events = [e for e in b.events if e.get("method") == "Network.requestWillBeSent"]
            entry["non_get"] = sorted({f'{e["params"]["request"]["method"]} {re.sub(r"[?#].*", "", e["params"]["request"]["url"])[:90]}'
                                       for e in events if e["params"]["request"]["method"] != "GET"
                                       and not e["params"]["request"]["url"].startswith("chrome-extension://")})
            b.events.clear()
        except Exception as error:  # report instead of hiding it
            closed = "error=true" in page.js("location.href")
            entry["problems"].append("posting is closed (Greenhouse redirected to the job list)" if closed
                                     else f"run failed: {str(error)[:160]}")
        rows.append(entry)
        try:
            page.close()
        except Exception:
            pass

    b.close()
    lines = [f"# Greenhouse live dry run ({time.strftime('%Y-%m-%d')})", "",
             "Fake data only. A role profile with **no resume** was used, so no file was attached or sent. Nothing was submitted.",
             "PASS = did the right thing. MISS = a field the extension should know but left blank (safe). FAIL = wrong or failed.", ""]
    for entry in rows:
        lines += [f"## {entry['host']} ({entry.get('kind', '?')})", f"`{entry['url']}`", ""]
        if entry["problems"]:
            lines += ["**Problems:** " + "; ".join(entry["problems"]), ""]
        lines += [entry.get("about", ""), "", "| Field | Result | Verdict | Why |", "| --- | --- | --- | --- |"]
        for f in sorted(entry["fields"], key=lambda f: (f["verdict"] == "PASS", f["status"])):
            lines.append(f"| {f['label'][:70]} | {f['status']} | {f['verdict']} | {f['reason'][:80]} |")
        non_get = entry.get("non_get", [])
        suspicious = [r for r in non_get if "greenhouse.io" in r and "snowplow" not in r]
        lines += ["", f"Non-GET requests made by the page: {len(non_get)} (its own analytics and trackers). "
                  f"Requests that could be an application being sent to Greenhouse: {', '.join(suspicious) or 'none'}.", ""]
    out = os.path.join(ROOT, "test", "greenhouse-live-results.md")
    open(out, "w", encoding="utf-8", newline="\n").write("\n".join(lines))
    print("\n".join(lines))
    return rows


if __name__ == "__main__":
    main(sys.argv[1:])
