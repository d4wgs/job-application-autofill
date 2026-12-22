"""Minimal Chrome DevTools Protocol client over a pipe (Windows, stdlib only)."""
import json, msvcrt, os, subprocess, threading, queue, time

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

class Browser:
    def __init__(self, profile, extra_args=()):
        in_r, in_w = os.pipe()    # we write -> chrome reads
        out_r, out_w = os.pipe()  # chrome writes -> we read
        h_in, h_out = msvcrt.get_osfhandle(in_r), msvcrt.get_osfhandle(out_w)
        os.set_handle_inheritable(h_in, True); os.set_handle_inheritable(h_out, True)
        si = subprocess.STARTUPINFO(lpAttributeList={"handle_list": [h_in, h_out]})
        self.proc = subprocess.Popen([CHROME, "--headless=new", f"--user-data-dir={profile}",
            "--remote-debugging-pipe", f"--remote-debugging-io-pipes={h_in},{h_out}",
            "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check",
            "--disable-background-networking", "--disable-sync", *extra_args, "about:blank"],
            startupinfo=si, close_fds=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(in_r); os.close(out_w)
        self.w, self.r, self.next, self.events, self.q = in_w, out_r, 0, [], queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        buf = b""
        while True:
            try: chunk = os.read(self.r, 1 << 16)
            except OSError: break
            if not chunk: break
            buf += chunk
            *msgs, buf = buf.split(b"\0")
            for m in msgs: self.q.put(json.loads(m))

    def send(self, method, params=None, session=None, timeout=30):
        self.next += 1; mid = self.next
        msg = {"id": mid, "method": method, "params": params or {}}
        if session: msg["sessionId"] = session
        os.write(self.w, json.dumps(msg).encode() + b"\0")
        end = time.time() + timeout
        while True:
            got = self.q.get(timeout=max(0.1, end - time.time()))
            if got.get("id") == mid:
                if "error" in got: raise RuntimeError(f"{method}: {got['error']}")
                return got["result"]
            self.events.append(got)

    def pump(self, seconds=0.1):
        end = time.time() + seconds
        while time.time() < end:
            try: self.events.append(self.q.get(timeout=0.02))
            except queue.Empty: pass

    def close(self):
        try: self.send("Browser.close", timeout=10)
        except Exception: pass
        self.proc.wait(timeout=20)

class Page:
    def __init__(self, browser, url):
        self.b = browser
        tid = self.tid = browser.send("Target.createTarget", {"url": "about:blank"})["targetId"]
        self.s = browser.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
        for d in ("Runtime", "Page", "Log", "Network", "DOM"): self.call(d + ".enable")
        self.call("Page.navigate", {"url": url})
        self.wait("document.readyState === 'complete' && location.href !== 'about:blank'")
        browser.pump(0.8)

    def call(self, method, params=None): return self.b.send(method, params, self.s)

    def close(self):
        self.b.send("Target.closeTarget", {"targetId": self.tid}); self.b.pump(0.3)

    def js(self, expr):
        r = self.call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        if "exceptionDetails" in r: raise RuntimeError(r["exceptionDetails"]["exception"].get("description"))
        return r["result"].get("value")

    def wait(self, expr, timeout=10):
        end = time.time() + timeout
        while time.time() < end:
            try:
                if self.js(expr): return True
            except RuntimeError: pass
            self.b.pump(0.1)
        raise AssertionError("timed out waiting for: " + expr)

    def set_file(self, selector, path):
        root = self.call("DOM.getDocument")["root"]["nodeId"]
        node = self.call("DOM.querySelector", {"nodeId": root, "selector": selector})["nodeId"]
        self.call("DOM.setFileInputFiles", {"nodeId": node, "files": [path]})

    def dialog(self, accept, timeout=10):
        """Wait for the next confirm() box, answer it, and return its text."""
        end = time.time() + timeout
        while time.time() < end:
            for e in self.b.events:
                if e.get("sessionId") == self.s and e.get("method") == "Page.javascriptDialogOpening":
                    self.b.events.remove(e)
                    self.call("Page.handleJavaScriptDialog", {"accept": accept})
                    self.b.pump(0.5)
                    return e["params"]["message"]
            self.b.pump(0.1)
        raise AssertionError("no confirm dialog appeared")

    def click(self, selector):
        self.js(f"setTimeout(() => document.querySelector({json.dumps(selector)}).click(), 0); true")
        self.b.pump(0.5)
