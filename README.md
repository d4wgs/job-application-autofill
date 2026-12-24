# Job Application Autofill (personal, v0.1)

A small Chrome extension for filling your own job applications.

**What works:** setup, backup, **Workday autofill** (the main filler), **Greenhouse
autofill** (including embedded forms), **resume upload**, the Experimental generic filler
and the **application tracker**.

## Install

First, get the files. Either:

- On the GitHub page, click **Code → Download ZIP** and unzip it somewhere permanent, or
- `git clone https://github.com/d4wgs/job-application-autofill.git`

Then:

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
4. Click the puzzle-piece icon in the toolbar and pin **Job Application Autofill**.
5. Click the extension icon, then **Open settings**.

Nothing needs to be installed or built.

**Choose the folder's permanent home first.** Chrome identifies an unpacked extension by
its folder path. If you move or rename the folder, Chrome treats it as a new extension
and your saved data will not appear. Removing the extension deletes its data. In both
cases, export a backup first.

## Update, or move to another computer

- **Update:** run `git pull` in the folder (or download the ZIP again and replace the files
  in the same folder), then reload the extension as described below.
- **Another computer:** your answers and resumes are not in this repository. Install there,
  then use **Back up and restore** (below) to export on the old computer and import on the
  new one. The backup file holds your personal data: move it privately, never commit it and
  never send it to a friend.

## Reload after editing the code

1. Go to `chrome://extensions`.
2. Click the circular arrow on the extension's card.
3. Refresh any open settings tab.

If something is wrong, an **Errors** button appears on the card.

## Common application questions

In settings, **Common application questions** holds answers asked on almost every
application: address lines, city, state, ZIP or postal code, country and "How did you hear
about us?", country phone code, phone device type and "Have you worked for this company before?". Fill in what you want used; an empty box is left for you on the form. These
answers apply to every role profile. A role profile's saved answer for the same question
must say the same thing, or the field is marked Needs review.

Work authorization, sponsorship, disability, veteran status, gender, race and ethnicity are
filled only from your **Sensitive answers** (see below), never from a role profile's saved
answers. Salary, criminal history and date of birth are never filled.

## Bullet points that wrap

Bullet points copied from a PDF resume often carry a line break in the middle of a bullet.
When a description is a bullet list (lines starting with •, -, *, or 1.), a line that does
not start with a bullet is joined to the bullet above it before filling, so each bullet
arrives as one line. Text without bullets is filled exactly as typed.

## Languages

Under **Languages** in settings, add each language with its Reading, Speaking and Writing
levels (type them as the form shows them, e.g. Fluent) and tick "I am fluent" if it applies.
They are shared by all role profiles. On Workday, a Languages block is added for each saved
language (Add / Add Another is clicked) and filled. An empty Education section also gets one
block for your saved school.

## Sensitive answers and consent boxes (your choice, off until you fill them in)

By default the extension leaves sensitive questions for you. Under **Sensitive answers** you
can save one answer each for: work authorization, identity/work-authorization verification,
visa sponsorship, 18 or older, Armed Forces service, veteran status, race/ethnicity,
Hispanic or Latino, gender and disability. Wordings your answer may not fit are left for you:
"authorized to work **without** sponsorship?", "are you **under** 18?", and whether you can do
the job with an accommodation. A question is answered only when its box has an
answer; type it as the form's option reads (capital letters do not matter). For a race
checkbox list ("select all that apply"), type the choice without "(United States of America)",
and separate several with ";". If any choice is not on the list, nothing is ticked. These answers apply to every role profile
and are never taken from role-profile saved answers. Filled ones are marked
"Sensitive: your preset answer was used. Check it." Salary, criminal history and date of birth
are always left for you.

**Tick terms and consent boxes** (a switch, off by default) lets the Workday filler tick terms
and conditions, consent and "I certify" checkboxes. Marketing and text-message sign-ups are
never ticked. Turning it on means agreeing to terms you may not have read: each ticked box is
listed in the results so you can read it before you submit.

## Work experience and education dates

- **Education** has a Start date (From) and Graduation date (To), plus GPA ("Overall
  Result (GPA)" on Workday).
- **Work experience** holds one entry per job: title, company, location, From, To,
  "I currently work here" and a role description. Use **Move up/down** to keep the most
  recent job first. Title, company, location and dates are shared by all role profiles.
- **Bullet points per role profile:** under **Role profiles**, "Job descriptions for this
  profile" has one box per saved job. What you type there is used for that job when that
  role profile is active; an empty box falls back to the job's default description.
  Duplicating a profile copies them; deleting a job removes them. All of it is in backups.
- The Workday filler uses these for the Work Experience and Education blocks.

## Add a role profile

1. In settings, under **Role profiles**, type a name (for example "Credit Analyst") and
   click **Create**.
2. Choose a PDF resume (10 MB or smaller).
3. Click **Add answer** for each saved answer. Copy the question exactly as the form
   words it.

**Duplicate** copies a profile with its resume and answers, so you can adjust the copy.

## Autofill a page

1. Open the application page.
2. Click the extension icon and pick a role profile.
3. Click **Autofill this page**. Nothing is filled before this click.
4. Click the icon again at any time to see the results for that page.
5. Check every field yourself, then submit yourself. The extension never submits.

| Result | Meaning |
| --- | --- |
| Filled | The value was entered and read back, and the page did not mark it as invalid |
| Needs review | Unknown, unclear, unsupported or sensitive. Left for you. Also a value the page itself says is not valid (a phone format, say), with the page's own error message when it shows one |
| Failed | A value was entered but the page did not keep it. (Workday swaps a text box for a new copy after you leave it; the filler re-finds the box before checking, so this no longer shows Failed for boxes that did fill.) |
| Skipped | The field already had something in it |

**Boxes that already hold something are never changed.** Workday's "Autofill with Resume",
Lever and iCIMS fill boxes from your resume, often wrongly. When the extension knows what a
pre-filled box should hold, it compares the two: the same value shows Skipped ("It matches
your profile"), a different one shows Needs review, and you decide. (The values are not
repeated in the results, which never hold your data.) A phone
box holding only a dial code such as "+1" counts as empty and gets your number.

Old results are removed when the page reloads or its address changes.

### Workday (main filler)

Workday applications (`*.myworkdayjobs.com`) are detected automatically and the popup says
"Used: Workday". Workday shows one step at a time, so click **Autofill this page** again on
each step (My Information, My Experience, Application Questions). The extension never
clicks Save and Continue.

| Workday field | What happens |
| --- | --- |
| Text boxes (name, address, city, ZIP, phone, GPA, job title, company, location, description) | Typed in |
| Dropdowns (Country, State, Phone Device Type, Degree, Yes/No questions) | Opened, the option matching your saved answer is clicked, then checked |
| "How did you hear about us?" | Searched for (like typing the first letters), then looked up inside each category if needed |
| Country Phone Code | Searched for; "+1 (United States)" picks "United States of America (+1)", never Canada |
| School or University, Field of Study | Searched for, and the exact match is chosen |
| Work experience dates | Month and year typed in; "I currently work here" ticked for your current job |
| Education From/To | Year only on Workday |
| Work Experience blocks | One block per saved job. If there are fewer blocks than jobs, **Add Another** is clicked |
| Resume/CV | Your role's resume is attached unless one is already uploaded |

Safety rules on Workday:
- A dropdown or picker is set only when one option matches your saved value exactly
  (with safe spellings: "IL" and "Illinois", "United States" and "United States of America").
  No match means **Needs review**.
- A Work Experience or Education block that already holds a different job or school is
  left alone, so nothing lands in the wrong entry. Workday often pre-fills these from your
  resume; matching entries only get their empty boxes filled.
- Employer questions (relatives at the company, referrals, conflicts of interest) are
  filled only from a saved answer whose question matches exactly. Work authorization,
  sponsorship and Voluntary Disclosures questions are filled only from your Sensitive answers.
- "Have you worked for this company before?" uses your common answer, but is left for
  you when the question names a company from your work experience.
- Checkboxes ticked: "I currently work here", "I am fluent in this language", and terms or
  consent boxes only when "Tick terms and consent boxes" is on. Preferred name and SMS
  opt-in are never ticked.

### Any other site (Oracle, Lever, Ashby, Workable, SmartRecruiters, iCIMS and others)

Outside Workday, the extension recognises fields by how they work rather than by site, so
most application forms are handled without site-specific code:

| Field style | Seen on | What happens |
| --- | --- | --- |
| Plain text box | everywhere | Typed in |
| Dropdown list (`<select>`) | everywhere | The matching option is chosen |
| Box that suggests as you type | Oracle (Country, ZIP, address), Greenhouse, Ashby | Your value is typed and the matching suggestion picked. For a list (country, state, school, degree) the option must match exactly, or the box is cleared and left for you. For free text (address, ZIP, city, location, company) what you typed stays if no suggestion fits |
| Button that opens a list | SmartRecruiters | Opened, and the matching option clicked |
| Radio buttons, also drawn ones | Lever, Workable | The matching answer is clicked |
| Yes / No buttons | Ashby | The matching button is clicked |
| Group of checkboxes | Lever, Greenhouse | Ticked only when your saved answer names each choice (separate several with `;`) |
| Single checkbox | everywhere | Ticked only when your answer is Yes, or for a consent box when the switch is on |
| Rich-text editor | Ashby, Lever | Your saved answer is typed in |
| Fields inside web components (shadow DOM) | SmartRecruiters | Found and filled like the others |

**Boxes that fill other boxes.** Some sites fill one box from another: a ZIP code fills
and locks City, a country changes the address boxes. So Country, ZIP code, State and City
are filled first (in that order), the extension waits for the page to finish reacting after
each list choice, and a box the page filled itself is reported as Skipped ("The page filled
this from another answer. Check that it is right."), not overwritten. If the page changes
a box after the extension filled it, that box shows Needs review. A box the page filled
itself is also compared with your profile: a different value shows Needs review.

**List choices are confirmed.** A list choice counts only when the box shows it and the list
has closed. Lists that ignore clicks are tried with the arrow keys and Enter. If neither
works, the half-typed text is removed and the field shows Needs review.

**Self-identification answers.** Your Sensitive answers also match the usual other
wordings of the same answer, for example "I am not a protected veteran" also picks "Not a
Protected Veteran", "Yes, I am Hispanic or Latino" ticks a single "I am Hispanic or Latino"
box, and "I don't wish to answer" picks "Decline to Self-Identify". Nothing else is guessed.

The extension still never clicks Submit, Next, Continue, Save, Apply, Back or Delete.
Oracle was not tested on a live posting; the Oracle-style boxes were tested on a stand-in
page (`test/widgets.html`). After filling, check every field.

### Greenhouse

Greenhouse forms (on `job-boards.greenhouse.io`, or embedded in an employer's careers
page) are detected automatically and the popup says "Used: Greenhouse". When a
Greenhouse form is found, nothing else on the page is filled, such as a newsletter box
on the employer's site.

### Resume upload

- The selected role profile's PDF is attached only to a file box whose visible title is
  clearly "Resume" or "CV" (for example "Resume/CV"). The list is `resumeTitles` in
  `lib/fieldMap.js`.
- Greenhouse hides the real file box behind an **Attach** button. By your decision, that
  hidden box may be used when a visible group titled Resume or CV owns it. No other hidden
  field is ever filled.
- Cover letter boxes are never touched. A box that already shows a file is skipped.
- If the attachment cannot be confirmed afterwards, it is marked **Needs review**.
- The resume is attached **before** anything is typed, then the extension waits for the page
  to settle (up to 5 seconds). Lever and Ashby read the file and rewrite other boxes, and
  iCIMS reloads the page when a file is chosen; filling afterwards means nothing typed is
  lost. Boxes the page filled from your resume are compared with your profile (see above).
  On iCIMS, click **Autofill this page** again after the page reloads.
- **The website may upload the file to its server as soon as it is attached**, before
  you press Submit. Only autofill pages you intend to apply to.

### Field audit (find what the filler can't handle yet)

Click **Field audit (fills nothing)** in the popup on any application page. It types,
clicks and adds nothing. It saves a report to
`Downloads\Job Applications\Field audits\<platform>_<site>_<date>.json` listing:

- every field found, what Autofill would do with it, and why (`fields`);
  fields marked `notHandledYet` are a kind the filler skips today (date pickers, say);
- things that look like inputs but were not recognized (`uncovered`), grouped by a guessed
  pattern (date picker, file upload, slider, phone number, custom dropdown...) with a
  short piece of their markup.

No profile values or text you typed are copied, and the page address is saved without its
query string. Run it on each site you apply through, then give the files to your coding
assistant: each new pattern becomes a stand-in in `test/widgets.html` and a handler in
`content/controls.js`, which then works on every site that uses it.

## Track your applications

1. On a job page, click the extension icon, then **Save to tracker**. That one click saves
   the job; there is nothing to type. Autofill first if you want the answers it filled
   recorded; it is not required. Nothing is ever saved unless you click the button.
2. Company, job title and URL are read from the page where it makes them clear:
   - **Greenhouse** pages, including embedded ones: from the page title.
   - **Workday**: the title from the job heading, and the company from the first part of
     the address (`citi.wd5.myworkdayjobs.com` gives "Citi"; correct it if the real name
     differs).
   - **Any other site** that describes the job in a standard schema.org `JobPosting` block
     (many job sites publish one for Google's job search). A page listing several jobs is
     ignored, because it is not one job.

   If the page shows neither a company nor a title, the tab's title is saved as the job
   title and a form opens so you can correct it. Otherwise click **Edit saved details** if
   you want to change anything.
3. Status starts at **Saved**. Saving does not mean you applied, and autofill never
   changes the status. After you submit, change it to **Applied** yourself (in the popup's
   Edit form or in settings).
4. If the job is already in the tracker (the same URL, or the same company and job title),
   nothing new is added; the popup opens the saved entry instead.

### The Excel file

After every save, edit, status change or delete, the whole tracker is written to
**`Downloads\Job Applications\job-tracker.xlsx`**, replacing the previous copy. Newest jobs
are first, the header row stays in place as you scroll, and each column has a filter.

- **Close the file in Excel before saving a job.** Excel locks a file it has open, so the
  update fails. The popup tells you; your tracker entry is still saved. Close Excel and the
  next save catches up, or click **Update Excel file now** in settings.
- The file is rebuilt from the tracker each time, so **don't type in it**: changes made in
  Excel are overwritten. Make changes in the extension instead.
- Chrome shows its download icon briefly each time. The file stays; the extension removes
  the entry from Chrome's download list to keep it tidy.
- Turn it off in settings under **Application tracker**. **Delete all data** leaves the file
  as it is. The file is not encrypted and lists your answers, so keep it private.

The entry also records the role profile, resume file name and **answers used**: the saved
answers the extension filled on that page. They are a copy taken at that moment, so
editing a role profile later never changes them. You may have edited them on the page
before submitting, so they show what was filled, not necessarily what was sent.

In settings, under **Application tracker**, you can:

- filter by status, change a status straight from the table (each change is kept in the
  entry's status history), and open a company's posting;
- **Edit** company, title, URL, status and notes, and see answers used and the history;
- **Delete** an entry (it asks first);
- **Export CSV** for Excel or Google Sheets. Cells that start with `=`, `+`, `-` or `@`
  get a leading `'`, so a page title can never run as a spreadsheet formula. The CSV is
  not encrypted and lists your answers, so keep it private like a backup.

Only `http://` and `https://` addresses can be saved, so a link in the tracker can
never run code. The tracker is included in backups.

## Back up and restore

- **Export backup** downloads one `.json` file with everything, including resumes.
- **Import backup** checks the file first, then asks before replacing all current data.
- **Delete all data** removes everything the extension has stored.

The backup is **not encrypted**. This project folder is inside OneDrive, so do not save
backups here unless you want them synced to the cloud, and never commit them to Git.

## Try it with fake data

Import `test/fake-profile.json`. This **replaces** your current data, so do it before
entering real details, or export a backup first.

## Running tests

### Mock form

In a terminal, in this folder, run:

```
python -m http.server 8000 --bind 127.0.0.1 --directory test
```

Then open <http://localhost:8000/mock-form.html>. Press `Ctrl+C` in the terminal to stop.

1. Import `test/fake-profile.json` in settings (this replaces your data).
2. On the mock form, click the icon, then **Autofill this page**.
3. Expect **Filled 15, Needs review 8, Failed 1, Skipped 1**, plus a note about an
   embedded frame from `127.0.0.1`. The "Failed" box is built to reject values. The
   resume box now shows the fake resume's name.
4. The **Submit count** at the top must stay **0**.
5. Click **Autofill this page** again. Nothing should change or be duplicated.
6. Reload the page and open the popup. The old results should be gone.
7. Switch to "Credit Analyst", reload, and autofill. The long answer should change.
8. Click **Save to tracker**. The mock form names no company, so the job is saved with the
   tab title and a form opens. **Answers used (2)** should list "Why are you interested in
   this role?" and "How did you hear about us?". Type a company, click **Save changes**,
   then check the entry under **Application tracker** in settings.
9. Open `Downloads\Job Applications\job-tracker.xlsx` in Excel. The job should be on the
   first data row. Close Excel before saving another job.

### Regression checks (browser only)

Checks for bugs fixed on 2026-12-23. No Chrome extension or Python tests involved. In this folder:

```
python -m http.server 8001 --bind 127.0.0.1
```

Open <http://localhost:8001/test/regressions.html>. The last line should say **0 failed**.

### Settings, by hand

1. The card on `chrome://extensions` should show no **Errors** button.
2. Change a field, close Chrome completely, reopen it. The change and both resumes
   should still be there (use **Download copy** to open a resume).
3. Export a backup, click **Delete all data**, then import that backup.
4. Click each delete button and press **Cancel**. Nothing should be removed.
5. Rename a text file to `test.pdf` and upload it. It should be refused.

### Automated (optional, needs Python 3, Windows and Chrome)

```
python test/automated/test_m1.py
python test/automated/test_m2.py
python test/automated/test_m3.py
python test/automated/test_m4.py
python test/automated/test_workday.py
python test/automated/test_widgets.py
python test/automated/test_paylocity.py
python test/automated/test_audit.py
python test/automated/test_rules.py
```

`test_widgets.py` fills `test/widgets.html`, one form with stand-ins for the field styles
of Oracle, Greenhouse (react-select), SmartRecruiters, Lever, Workable and Ashby.

They run the real extension in a hidden Chrome window with a temporary profile, so your
own Chrome data is not touched. Python is only needed for testing. `test_m3.py` and
`test_m4.py` also
needs `openssl` (included with Git for Windows). It serves the saved Greenhouse forms in
`test/fixtures/greenhouse/` under the real `job-boards.greenhouse.io` address, but only
inside that temporary Chrome.

If you change matching on purpose, review the new results and save them as the new
expectations with `python test/automated/test_m3.py --freeze`.

### Live dry run on real Greenhouse postings

```
python test/automated/live_greenhouse.py https://job-boards.greenhouse.io/COMPANY/jobs/ID
```

It uses fake data and a role profile with **no resume**, never submits, and writes a
field-by-field table to `test/greenhouse-live-results.md`. Postings close often, so
replace the addresses with open ones.

### Saved Workday pages (fixtures)

`test/fixtures/workday/citi/` holds the structure of a real Workday application (My
Information, My Experience, Application Questions, and the pop-up lists), with every
typed value, selection and personal detail removed. `meta.json` lists what was observed
live. `test/automated/workday-sim.js` makes those saved pages behave like Workday did, so
`test_workday.py` can run the real extension against them. It is a stand-in: a change
that passes there should still be tried on a real application.

### Saved Greenhouse forms (fixtures)

Each folder in `test/fixtures/greenhouse/` holds the form markup of one public posting,
with scripts, frames and any typed values removed. `expected.json` is the reviewed
result for that form.

## Add a field synonym

Use this when a field shows "No match" although you have the value.

1. Open `lib/fieldMap.js`.
2. Find the list for that value, for example `phone`.
3. Add the label in lower case without punctuation: `"E-mail Address:"` becomes
   `"e mail address"`.
4. Reload the extension, then refresh the page.

The **whole** label must match. This is deliberate: a blank field is better than a
wrong one. Do not add one phrase to two lists, or the field will be marked unclear.

For a question that is not in your profile, add a saved answer in settings instead.

## Add a site adapter

An adapter tells the extension how one platform differs. `content/adapters/greenhouse.js`
is a short real example.

1. Copy `content/adapters/greenhouse.js`, for example to `content/adapters/example.js`.
2. Rename `JAH.adapters.greenhouse` to your name and change `id` and `name`.
3. Save a few real forms as fixtures first, and build from them, not from memory.
4. Make `matches(document, location)` return `true` only on that platform.
5. Change only what differs in `findFields`, `fill`, `verify` or `getJobInfo`.
6. Add the file to `CONTENT_FILES` in `popup/popup.js`, before `content/engine.js`.
7. If the platform embeds forms in other sites, add its address to
   `host_permissions` in `manifest.json`.
8. Test it on real postings without submitting before relying on it.

## Files

| File | What it does |
| --- | --- |
| `manifest.json` | Tells Chrome what the extension is and what it may access |
| `lib/storage.js` | All saving and loading |
| `lib/backup.js` | Export, import and checking of backup files |
| `lib/tracker.js` | Turns tracker entries into a safe CSV file |
| `lib/excel.js` | Builds the tracker's `.xlsx` file and writes it to Downloads |
| `lib/fieldMap.js` | Label synonyms and the never-fill and sensitive word lists |
| `content/engine.js` | Matching, safety decisions, filling and checking |
| `content/dom.js` | Reads labels and finds every field on a page |
| `content/audit.js` | The read-only Field audit report |
| `content/controls.js` | How to fill and check each kind of field (lists, suggestion boxes, radios, Yes/No buttons, rich editors) on any site |
| `content/adapters/` | Platform-specific behaviour (`workday.js`, `greenhouse.js`, `paylocity.js`, `generic.js`) |
| `popup/` | The window behind the toolbar icon |
| `options/` | The settings page |
| `test/` | Mock form, fake data, saved Greenhouse forms and tests |

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Save your data in this browser |
| `unlimitedStorage` | Stops Chrome from clearing your resumes when disk space is low |
| `activeTab`, `scripting` | Fill the page you are on, only when you click |
| `downloads` | Write the tracker's Excel file to `Downloads\Job Applications` (Chrome lists this as "Manage your downloads") |
| `https://*.greenhouse.io/*` | Reach Greenhouse forms embedded in employer sites |

The extension's own code makes no network requests, and its content security policy
(`connect-src 'none'`) makes Chrome block them on the extension's pages. The websites
you fill can still send what is in their forms, sometimes before you press Submit.

## Known limitations

- Greenhouse was tested on 6 real postings from different employers (one embedded) with
  fake data, **without attaching a resume**. Resume upload is tested only on saved forms.
- On Greenhouse, list boxes (Country, School, Degree, Discipline, yes/no questions) are
  filled only when the live list shows an exact match; on saved pages they are left for you.
- Oracle, Lever, Ashby, Workable and SmartRecruiters styles were tested on a stand-in page
  that copies how their fields behave, not on the real sites. A site whose lists respond
  only to real typing or mouse movement may still leave some fields as Needs review.
- One embedded Greenhouse form cleared every box once, right after the first change. The
  extension now retries once, only for boxes that are empty again.
- **Workday** was built from one employer's application (Citi) and tested against those
  saved pages. Other employers may use extra question types; anything unknown is left as
  Needs review. Only one school is filled; extra Education blocks are left for you.
- The tracker reads company and title on Greenhouse and Workday, and elsewhere only from a
  schema.org `JobPosting` block. That block reader was tested on hand-made pages, not on live
  sites; where a site has no such block, you type the details.
- The tracker does not know whether you submitted; you set each status yourself.
- The Excel file was checked in Excel 16 on this computer with fake data. It can't be
  updated while Excel has it open.
- Never filled: date pickers outside Workday, lists that take several choices, passwords,
  ID and payment details, sensitive questions without a Sensitive answer, consent boxes
  (unless the switch is on; tested on Workday), marketing sign-ups, and file boxes other
  than a clearly labeled resume box.
- The sensitive-question check works from word lists. Unusual wording can slip through,
  and some harmless questions are held back. Only saved answers and profile values can
  ever be entered, so always check the form before submitting.
- Frames embedded from other websites (except Greenhouse) cannot be filled.
- Fields inside closed "shadow DOM" components are not detected (open ones are).
- Fields that appear after you click Autofill need another click.
- A multi-step form that changes without changing its address may still show old results.
- Graduation date fills only into month pickers.
- Data is stored unencrypted on this computer. Anyone using your Windows account can read it.
- Data does not sync between computers or Chrome profiles. Use export and import.
- Editing the same item in two visible settings windows at once can leave one showing
  old text. Refresh it.
