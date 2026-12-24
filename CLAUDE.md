# Job Application Autofill — notes for the coding assistant

Personal Chrome MV3 extension, no build step. Load unpacked from this folder.
README.md is user-facing docs: read only the section you need, not the whole file.

## Code map
- `manifest.json` — permissions, CSP (`connect-src 'none'`; never add network calls)
- `lib/storage.js` — all saving/loading (chrome.storage.local)
- `lib/backup.js` — export/import/validate backup JSON
- `lib/tracker.js` — tracker entries → safe CSV
- `lib/fieldMap.js` — label synonyms, never-fill and sensitive word lists, `resumeTitles`
- `content/engine.js` — matching, safety decisions, fill, verify
- `content/dom.js` — label reading, field discovery (incl. open shadow DOM)
- `content/controls.js` — fill/verify per field kind (text, select, combo, radio, boxes, checkbox, Yes/No choice, rich) for any ATS
- `content/audit.js` — read-only Field audit (popup button → JSON in Downloads\Job Applications\Field audits); `uncovered` = unrecognized widgets
- `content/adapters/workday.js` (main platform), `greenhouse.js`, `paylocity.js`, `generic.js`
- `popup/` — toolbar popup; `CONTENT_FILES` in `popup.js` lists injected scripts in order
- `options/` — settings page

## Rules
- Never submit forms or click Save and Continue. Blank beats wrong: no fuzzy matching.
- Sensitive questions fill only from Sensitive answers; salary, criminal history, date of birth never.

## Tests (Python 3 + Chrome, Windows)
`python test/automated/test_m1.py` … `test_m4.py`, `test_workday.py`, `test_widgets.py`, `test_audit.py`, `test_paylocity.py`, `test_rules.py`, `test_prefill.py`.
- `harness.py` / `cdp.py` drive headless Chrome; `workday-sim.js` simulates Workday on fixtures.
- `test/rules-cases.html` — real-form wordings found by Field audits (race, phone type, resume, education, safety).
- `test/automated/prefill-cases.html` (`test_prefill.py`) — pre-filled boxes, "+1" phone, resume parser, page validation.
- `test/regressions.html` — self-running browser page (serve the project root); one check per fixed bug.
- `test/widgets.html` — stand-ins for Oracle/react-select/SmartRecruiters/Lever/Workable/Ashby widgets.
- `test_m3.py --freeze` rewrites Greenhouse `expected.json` after intentional matching changes.
- `make_fake.py` rebuilds `test/fake-profile.json`.

## Avoid reading unless needed
- `test/fixtures/**` — large saved page markup. Only open when a fixture test fails or you
  are building an adapter; search with narrow patterns, never dump whole files.
- `test/greenhouse-live-results.md` — generated output of `live_greenhouse.py`.
