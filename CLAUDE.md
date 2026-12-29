# Job Application Autofill — notes for the coding assistant

Personal Chrome MV3 extension, no build step. Load unpacked from this folder.
README.md is user-facing docs: read only the section you need, not the whole file.

## Code map
- `manifest.json` — permissions, CSP (`connect-src` allows only Google's script addresses, for `lib/sheet.js`; no other file may use the network)
- `lib/storage.js` — all saving/loading (chrome.storage.local)
- `lib/backup.js` — export/import/validate backup JSON
- `lib/tracker.js` — tracker entries → safe CSV
- `lib/fieldMap.js` — label synonyms, never-fill and sensitive word lists, `resumeTitles`
- `lib/questions.js` — what a Yes/No question really asks: `read(label)` → key, `flip`, `hold` (left for the user), `strict`/`loose`; `answer`, `choose` (longer options), `fromSaved`. Load it right after `fieldMap.js`
- `lib/choices.js` — degree and language-level lists by meaning, never overclaiming; `now.wants` is set by `engine.fill`. Load it right after `questions.js`
- `content/engine.js` — matching, safety decisions, fill, verify
- `content/dom.js` — label reading, field discovery (incl. open shadow DOM)
- `content/controls.js` — fill/verify per field kind (text, select, combo, radio, boxes, checkbox, Yes/No choice, rich) for any ATS
- `content/audit.js` — read-only Field audit (popup button → JSON in Downloads\Job Applications\Field audits); `uncovered` = unrecognized widgets
- `content/adapters/workday.js` (main platform), `greenhouse.js`, `paylocity.js`, `generic.js`
- `content/jobReader.js` — read-only; returns a listing's lines and raw facts (Workday, Greenhouse, `JobPosting` block or tags, any page: `oneListing` finds the job beside a list, `employer` / `placesNear` name what the page does not label)
- `lib/jobReview.js` — pure `parse(raw)` → facts, `requirements`, `duties`; blank means "Not listed"; keeps source sentences
- `lib/jobScore.js` — pure `score(job, prefs, saved)` → score, parts with reasons, dealbreakers; `WEIGHTS` at the top; `saved` = `getData()` (experience, education)
- `lib/fit.js` — how close a requirement, the duties or a title is to the user's background: `AREAS` (kinds of work), `LINKS` (how related), `KINDS` (tools). Load it after `skills.js`, before `jobScore.js`
- `lib/filler.js` — runs the filler in a tab (`autofill`, `fillAccount`) and `CONTENT_FILES`; shared by popup and queue
- `queue/` — full-page application queue: opens links in tabs, fills each step; `lib/queueLinks.js` reads the pasted links
- `content/account.js` — Create Account / Sign In on any site (own reader for Workday); the only place a password is filled
- `content/stage.js` — read-only step watcher (page and frames), only in tabs the queue opened; also spots a confirmation page
- `content/advance.js` — the only file that presses a page's Apply, Next / Save and Continue, Create Account or Sign In; queue only. Never Apply once a form was filled
- `JAH.sleep` / `JAH.later` (`dom.js`) — use these, not `setTimeout`, in content files: hidden tabs are timed by the queue page (`queue/timer.js`)
- Everyday questions with one answer in settings (`profile`) are topics in `questions.js`; other `questionPatterns` are in `fieldMap.js`
- A new everyday question needs: a topic, its key in `storage.js`, a box in `options.html` and a line in `ONCE` (`queue.js`). `onlyNo` topics never pass on a Yes
- Pause in the queue: `await gate()` before anything opens, fills or is pressed
- `lib/sheet.js` — submitted applications → the user's Google Sheet; holds the Apps Script they paste in, an outbox, and its own storage keys outside `getData()`
- `lib/applied.js` — "applied before" check (pure `find` / `describe`, `load` reads sheet, tracker, queue) and the inbox from Review job to the queue. Warns only; the queue stops for `isRepeat`
- The queue list is in `storage.local` (`queue`), outside `getData()`; rows start as `held` and open only on the user's press
- Queue questions: `engine.askOf` says what may be asked (`ask`), `filler.autofill(tab, role, { told, ask })` fills typed answers once, `engine.peek` reads closed lists; `JAH.questions.short` shortens
- `JAH.focus` / `JAH.patience` / `JAH.waitFor` (`dom.js`) — use these to focus a box or wait for a list: background tabs get no focus events and slow timers
- `lib/skills.js` — skill vocabulary and aliases for the score
- Review preferences live in the `review` storage section, never in `profile`, so they can't reach a form
- `popup/` — toolbar popup; `review.js` is the Review job tab
- `options/` — settings page

## Rules
- Never submit forms. Next / Save and Continue and Apply: only the queue, only through `content/advance.js`, with its switch on and nothing required left, or after the user presses "Skip this step for now" (user's decision). Create Account and Sign In: the same, with "Create accounts and sign in for me" on (user's decision), at most one new account and two sign-ins per application; never past a robot check, an email to confirm, or terms the settings do not allow. Blank beats wrong: no fuzzy matching.
- The login (`storage.getLogin`) has its own key, outside `getData()`: never in backups, results or matching. https only, one recognised form, never in a cross-site frame or on `NEVER` hosts; the queue asks first on sites `queueLinks.known` does not list.
- Sensitive questions fill only from Sensitive answers; salary, criminal history, date of birth never.

## Tests (Python 3 + Chrome, Windows)
`python test/automated/test_m1.py` … `test_m4.py`, `test_workday.py`, `test_widgets.py`, `test_audit.py`, `test_paylocity.py`, `test_rules.py`, `test_prefill.py`.
- `harness.py` / `cdp.py` drive headless Chrome; `workday-sim.js` simulates Workday on fixtures.
- `test/rules-cases.html` — real-form wordings found by Field audits (race, phone type, resume, education, safety).
- `test/automated/prefill-cases.html` (`test_prefill.py`) — pre-filled boxes, "+1" phone, resume parser, page validation.
- `test/regressions.html` — self-running browser page (serve the project root); one check per fixed bug.
- `test/review-cases.html` — self-running checks for Review job: wordings plus real listings in `test/fixtures/listings/`.
- `test/score-cases.html` — self-running checks for the score, skills, places, review preferences and their backup.
- `test/sheet-cases.html` — self-running checks for the Google Sheet link, with the script run against a made-up sheet.
- `test/queue-cases.html` — self-running checks for the queue, account login and link reading (`queue-site.html` is a made-up Workday, `any-site.html` every other layout).
- `test/upload-cases.html` — self-running checks for resume boxes; add a new layout here first.
- `test/question-cases.html` — self-running table of wordings, each answered by two opposite people; add any new or misread wording here first.
- `test/choice-cases.html` — self-running checks for degree and language-level lists; add a new list wording here first.
- `test/widgets.html` — stand-ins for Oracle/react-select/SmartRecruiters/Lever/Workable/Ashby widgets.
- `test_m3.py --freeze` rewrites Greenhouse `expected.json` after intentional matching changes.
- `make_fake.py` rebuilds `test/fake-profile.json`.

## Avoid reading unless needed
- `test/fixtures/**` — large saved page markup. Only open when a fixture test fails or you
  are building an adapter; search with narrow patterns, never dump whole files.
- `test/greenhouse-live-results.md` — generated output of `live_greenhouse.py`.
