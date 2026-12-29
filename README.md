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

## Common questions

Many employers ask the same things in different words: non-compete agreements, relatives who work
there, relocating, working on site, travel, opting out of AI in hiring, being contacted about
other jobs, being referred, meeting the minimum qualifications, contacting your current employer, past dismissals, exclusion from
federal programs, a professional license and references. A Yes to dismissals or exclusion is left for you to explain. Answer each once under **Common questions** in settings and it is used whatever the
wording or company name. An empty one is left for you.

### Questions worded the other way round

Yes/No questions, sensitive ones included, are read for what they really ask. If your answer to
"Are you authorized to work in the US?" is Yes, then "Are you **not** authorized to work in the
US?" gets No, and so do "unable to", "ineligible", "under 18" and "is there any reason you cannot".
"Authorized to work without sponsorship?" uses both of your answers. A question that asks for more
than you saved ("travel 75% of the time") is answered only when your answer still settles it: a No to
travel is a No to 75%, a Yes is not enough. Your role profiles' saved answers work the same way for a question that
differs only by a "not".

Left for you, with the reason: two questions in one, a condition ("but", "unless", "if yes"), a
double negative, "Aren't you...?", another country, and details your answers do not cover. An option
such as "Yes, but I will require sponsorship" is never picked for a plain Yes.

## Languages

Under **Languages** in settings, add each language with its Reading, Speaking and Writing
levels (type them as the form shows them, e.g. Fluent) and tick "I am fluent" if it applies.
They are shared by all role profiles. Comprehension and Overall are optional: left empty, they use
your other three levels when those are all the same. Lists word levels and degrees differently
("5 - Fluent", "Bachelors Degree", "BA/BS"), so the option that means the same is chosen, never one that
claims more than you saved. If none fits, the result names what the list offers. On Workday, a Languages block is added for each saved
language (Add / Add Another is clicked) and filled. An empty Education section also gets one
block for your saved school.

## Sensitive answers and consent boxes (your choice, off until you fill them in)

By default the extension leaves sensitive questions for you. Under **Sensitive answers** you
can save one answer each for: work authorization, identity/work-authorization verification,
visa sponsorship, 18 or older, Armed Forces service, veteran status, race/ethnicity,
Hispanic or Latino, gender, transgender, sexual orientation, pronouns, disability, background check,
drug screen, and your U.S. work authorization status (for lists that
ask for "U.S. Citizen" and the like instead of Yes or No). Reversed wordings get the opposite answer
(see Common questions above). Wordings your answer may not fit, such as whether you can do
the job with an accommodation, are left for you. A question is answered only when its box has an
answer; type it as the form's option reads (capital letters do not matter). For a race
checkbox list ("select all that apply"), type the choice without "(United States of America)",
and separate several with ";". If any choice is not on the list, nothing is ticked. These answers apply to every role profile
and are never taken from role-profile saved answers. Filled ones are marked
"Sensitive: your preset answer was used. Check it." Salary, criminal history and date of birth
are always left for you.

**Tick terms and consent boxes** (a switch, off by default) lets the Workday filler tick terms
and conditions, consent and "I certify" checkboxes. It also answers lists that ask you to confirm
your answers are accurate. Consent to background checks, recording or AI is left for you. Marketing and text-message sign-ups are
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

## Review a job before applying

1. Open the job, on any site: Workday, Greenhouse, Lever, Ashby, SmartRecruiters, a company's own career page and
   so on. A results list with one job open beside it works too; a plain list of jobs or an application form does not.
2. Click the extension icon (it opens on **Review job**) and click **Review this listing**.

It shows the title, company, location, work arrangement, salary and years of experience,
then warnings (no visa sponsorship, a licence, a graduation window, commission-only pay,
a closed listing) and the required and preferred qualifications. It also says whether the
listing counts internships as experience.

If the listing sits in a part of the page that comes from another site, the popup offers to open that part in its
own tab. Review it there.

**Applied before?** It then compares the job with your Google Sheet, your tracker and the queue, by link, or by company
and title. A red box means you already applied, with the date, row and stage. A yellow one means you started it, or
applied for a job with a close title. The same title with a different link could be another opening, and it says so.

**Add to queue** appears for jobs scoring 75 or more. Choose the resume first. The job waits in the queue until you start it.

### The score

Fill in **Job review preferences** in settings to get a score from 1 to 100. 75 or more is
"Worth applying", 50 to 74 "Maybe", below 50 "Probably skip".

| Part | Points | How it is judged |
| --- | --- | --- |
| Experience | 30 | Years required against yours: full points if you meet it (or are within three months), 80% up to one year short, 40% up to two, 10% beyond. When no years are given, a title like "Senior" or "Junior" is used instead, for half the points |
| Requirements | 30 | How close each requirement is to your skills, saved jobs and education. Required ones count double, a degree counts half. Weighs less when fewer than four can be compared |
| Kind of work | 20 | How close the duties are to work you have done, and the title to your target titles |
| Salary | 10 | Middle of the range: half at your lowest, full at your target, 30% if only the upper part reaches your lowest, nothing if even the top is below it |
| Location | 10 | Both the place and the work arrangement must suit you |

**Similar counts, not only the same words.** The score knows about 55 kinds of work and how related they are, so reconciling
bank accounts earns most of the points for "resolve trade breaks", and Power BI most of those for Tableau. Under
Requirements it lists what is **Strong**, **Close** (and what of yours it was compared with) and a **Gap**.
Requirements it cannot compare, such as "strong communicator", are left out. It uses the descriptions of your saved
jobs, so the more those say, the better it judges.

- When both the requirements and the work are unlike anything you have done, the score stays at **30 or below**.
- A listing that asks for over two years more than you have stays **below 50**.
- A part the listing or your settings do not cover is left out and the rest is scaled up, so
  missing information never lowers the score. The popup says how many parts were used.
- There is no score with fewer than two parts, or without experience or requirements.
- A **dealbreaker** you ticked keeps the score at 20 or below and is named at the top.
- When a listing does not say whether internships count, the score leaves them out, and the
  score with them is shown beside it.
- It is a set of written rules, not AI, so it can miss an unusual wording. Weights are at the top of `lib/jobScore.js`,
  kinds of work and how related they are in `lib/fit.js`, tools in `lib/skills.js`.
- Your work experience and education are compared inside the extension and never sent to the page.
- Preferences are saved apart from your profile, never put in a form, and included in backups.
  Each review is scored again with your current preferences when the popup opens.

### Reading the facts

- **Not listed** means the listing does not say, or its wording was unclear. Nothing is guessed.
- **Where this came from** shows the sentence behind each fact.
- Hourly pay is shown as listed, with a yearly estimate (hours x 2,080).
- It only reads: nothing on the page is clicked, typed or scrolled, and nothing is sent anywhere.
- The review stays with the tab, so it is still there when you reopen the popup, until the
  page shows a different job.

## Autofill a page

1. Open the application page.
2. Click the extension icon, open the **Autofill** tab and pick a role profile.
3. Click **Autofill this page**. Nothing is filled before this click.
4. Click the icon again at any time to see the results: on a page you filled, it opens on **Autofill**.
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

### Fill several applications at once

1. Click the extension icon, then **Fill several applications**. A full page opens; keep it open.
2. Paste job links, one per line (20 at most), pick a resume and click **Add to queue**, or add jobs from
   **Review job**. Nothing opens yet, and each row lets you change its resume.
3. Click **Start filling**, or **Start** on one row. The first time, Chrome asks for access to those sites. Each link opens in its own tab and fills at the same time as the others (2, 4 or 6 at once).
   The list shows which ones need you, and so does the number on the extension icon.
4. A step with nothing left to answer is moved on for you (Apply, Next, Save and Continue), up to
   the last page. When something is missing, the list asks you a short version of the question,
   with the page's own choices. Your answer goes into the form and the application carries on.
5. Check each application marked **Ready to submit**, then submit it yourself.

**Answer common questions once** (above the list) shows the ones you have no answer for yet. Fill it in and the queue
stops asking them, whatever the wording. More than three questions on one row stay folded until you click them.

**Pause** stops the queue: no new tabs, no filling, no buttons pressed. A step being filled at that moment is finished
first. It stays paused, also after closing the page, until you press **Resume**.

| State | Meaning |
| --- | --- |
| Not started | Waits until you press Start |
| Needs you | A question, a login or a page it could not handle |
| Ready to submit | The last page, or a one-page form with everything required filled |
| Submitted | The site showed its confirmation, or said you had already applied |
| Submitted and closed | The same, and you closed the tab |
| Tab closed | Closed before a confirmation was seen |

- **Applied before:** each row is compared with your sheet, tracker and queue. **Start filling** leaves out a job you
  already applied for; **Apply anyway** on its row opens it. A pasted link may show its title only once it is open: then
  it stops there and asks you. Workday addresses name the employer in short, so there a match by title is only a remark.
- What needs you is at the top. **Retry all stuck** tries those again that do not wait for an answer, a login or access.
- **What is saved:** an answer to a new question is saved, and other applications waiting for it
  carry on too. One marked "Used for this application only" is not saved.
- **Only in the tab:** salary, criminal history, date of birth, terms, files and sensitive
  questions without a preset are never asked in the list. **Go to tab** scrolls to the first one.
- **Skip this step for now** tries the page's Next button without the answer. It works only if the
  site allows it. **Come back later** sets an application aside without holding up the others.
- Things to come back to (skipped answers, values that differ from your profile) do not stop a step.
  They are named under the application before you submit.
- Add more links at any time. Nothing already in the list changes.
- When a page refuses a phone number, ZIP code or web address, its other usual formats are tried once.

- Works with any employer or hiring site. Workday, Lever and Ashby links go straight to the
  form. On other sites it presses a clear **Apply** button; when it cannot find one, press it
  yourself. The form then fills by itself, also when it opens in a new tab.
- Paste the employer's own link. LinkedIn, Handshake, Runway and other job boards are skipped.
- If an application moves to a site Chrome has not allowed yet, click **Allow access** in the
  list. That allows every https site, but the queue only works in tabs it opened. You can take
  it back on the extension's page in Chrome, under Site access.
- It never presses Submit, an Apply button once the form was filled, or a Next button beside words
  saying that going on submits or agrees to something. Create Account and Sign In are pressed only
  while "Create accounts and sign in for me" is on (it is, unless you switch it off). To press Apply
  and Next yourself too, switch off "Press Apply and Next for me". Answers on steps it moves past are not checked
  by you, so use the last page to read them all.
- The list is kept when Chrome closes. Unfinished applications come back as **Not started**, and starting one opens it
  from the beginning; what the site saved for you may still be there. A step already
  filled is not filled again unless you reload its tab or click **Fill again**.
- Tabs stay in the background unless you switch on "open an application as soon as it needs
  something I can't answer here".

### Job accounts (Create Account and Sign In)

Save one email and password under **Job account login** in settings. The queue fills them when
an application asks and presses the button, or click **Fill account form** in the popup and press
it yourself.

- The queue makes one account per application at most, then signs in with it. When the site says
  the account exists, it signs in instead; when the login is refused, it tries Create Account once.
- It stops for you at a robot check, an email to confirm, terms you have not allowed, or any other
  message from the site.
- It remembers which sites it made or used an account on (the address only, on this computer), to
  try Sign In first there.

- Works on Workday and on other sites with a clear sign-in or create-account form. It also fills
  your name and phone there, and pages that ask for your email first.
- On a site it does not know, the queue waits until you check the address and click **Fill my login**.
- Never filled: pages without `https`, Google, Microsoft, LinkedIn and similar logins, forms
  from another website inside the page, change-password forms, and one-time codes.
- The password is stored on this computer **without encryption**, like your other data. It is
  never put in a backup file, so type it again after moving to another computer.
- If one employer's site leaks a password you use everywhere, every account with it is exposed.
  Use one you use nowhere else. Chrome's own "Suggest strong password" is safer.
- The terms box is ticked only if "Tick terms and conditions" is on in settings.

### Workday (main filler)

Workday applications (`*.myworkdayjobs.com`) are detected automatically and the popup says
"Used: Workday". Workday shows one step at a time, so click **Autofill this page** again on
each step (My Information, My Experience, Application Questions). The popup never
clicks Save and Continue; only the application queue does.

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
| Box that suggests as you type | Oracle (Country, ZIP, address), Greenhouse, Ashby | Your value is typed and the matching suggestion picked. For a list (country, state, school) the option must match exactly, or the box is cleared and left for you; a degree may be worded differently if it means the same. For free text (address, ZIP, city, location, company) what you typed stays if no suggestion fits |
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

The popup never clicks Submit, Next, Continue, Save, Apply, Back or Delete. Only the application
queue presses Apply, Next, Create Account and Sign In, and nothing ever presses Submit.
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

## Google Sheet

Adds submitted applications to your own sheet's **Tracker_RESET** tab. The application queue adds
one once the site confirms it was submitted. Ones you remove, or close before submitting, are not
added. If you pressed Submit and closed the tab before a confirmation was seen, the list offers
**I submitted it: add to my sheet**. For an application filled from the popup, click
**I submitted this: add to Google Sheet** after you submit.

**Set up** (once), under **Google Sheet** in settings:

1. Click **Copy script**. It holds a private key for your sheet, so don't share it.
2. In your sheet, open **Extensions > Apps Script**, delete what is there, paste and save.
3. **Deploy > New deployment**, type **Web app**. Execute as **Me**, access **Anyone**.
4. Authorize it. Google warns that the app isn't verified, because you made it yourself.
5. Paste the **Web app URL** into settings and click **Connect**.

"Anyone" means the address answers without a Google sign-in. Without the private key the script
does nothing; with it, it can only add applications, read the dropdown choices, and read each row's role, company, date,
stage and link for the "applied before" check. A copy of those is kept on this computer until you disconnect.

**Columns**, found by their headings in row 1 (**Role**, **Company Name** and **Apply Date** are
required). Role, company, date and **Posting Link** come from the application. **Role Category**
is worked out from the title by fixed rules. **Fit** comes from the job score (75 or more Strong,
50 to 74 Medium, below 50 Stretch) and is empty when the listing can't be scored. You choose
**Source**, and a **Resume Version** for each role profile, in settings. Only empty cells are
written; a value a dropdown doesn't offer is left out. The **Days Outstanding** formula is copied
down. Other columns (referral, response, stage, interviews) are left alone.

- **Duplicates:** nothing is added for a posting link already in the sheet, or for the same role
  and company with no link and a date. Without a date, that row's empty cells are filled.
- **Offline:** a row that can't be sent is kept. It is retried when you open the queue page, or
  with **Try the sheet again** there.
- **Disconnect** in settings. Your sheet is not changed. The connection is never in a backup.
- **When the script changes** (after an update), copy and paste it again, then
  **Deploy > Manage deployments**, edit, and pick **New version**.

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

   If the page does not show both a company and a title, a form opens so you can add what is
   missing. With neither, the tab's title is saved as the job title. Otherwise click **Edit saved details** if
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
- Connecting a Google Sheet turns the Excel copy off; you can tick it again.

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
Do the same with <http://localhost:8001/test/review-cases.html>, which checks the Review job
tab against wording examples and 11 saved public listings (`test/fixtures/listings/`), and with
<http://localhost:8001/test/score-cases.html>, which checks the score, its preferences and their backup.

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
python test/automated/test_prefill.py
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
6. Add the file to `CONTENT_FILES` in `lib/filler.js`, before `content/engine.js`.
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
| `lib/sheet.js` | Adds submitted applications to your Google Sheet; holds the script you paste into it |
| `lib/applied.js` | Compares a job with your sheet, tracker and queue; hands reviewed jobs to the queue |
| `lib/fieldMap.js` | Label synonyms and the never-fill and sensitive word lists |
| `lib/questions.js` | Works out what a Yes/No question really asks, however it is worded |
| `lib/choices.js` | Matches your degree and language levels to a list that words them differently |
| `lib/jobReview.js` | Turns a listing's text into facts (years, salary, arrangement, warnings) |
| `lib/jobScore.js` | Scores those facts against your job review preferences, with reasons |
| `lib/fit.js` | How close a requirement, the duties or a title is to your background |
| `lib/skills.js` | Skills the score knows, and other ways listings write them |
| `content/jobReader.js` | Reads the job listing on the page, for the Review job tab |
| `content/engine.js` | Matching, safety decisions, filling and checking |
| `content/dom.js` | Reads labels and finds every field on a page |
| `content/audit.js` | The read-only Field audit report |
| `content/controls.js` | How to fill and check each kind of field (lists, suggestion boxes, radios, Yes/No buttons, rich editors) on any site |
| `content/adapters/` | Platform-specific behaviour (`workday.js`, `greenhouse.js`, `paylocity.js`, `generic.js`) |
| `popup/` | The window behind the toolbar icon |
| `queue/` | The full-page application queue |
| `lib/filler.js` | Runs the filler in a tab, for the popup and the queue |
| `lib/queueLinks.js` | Reads the links you paste into the queue |
| `content/account.js` | Fills Create Account and Sign In boxes, on any site |
| `content/advance.js` | Presses Apply, Next, Create Account and Sign In for the queue |
| `content/stage.js` | Tells the queue which step a tab is on |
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
| Optional: the job sites you queue | Fill the tabs the application queue opens. Chrome asks the first time for each site |

The extension's only network requests go to your own script address on `script.google.com`
(which answers from `script.googleusercontent.com`), and only after you connect a Google Sheet.
They carry your private key and, for each application, role, company, category, date, source,
fit, resume version name and posting link. The content security policy makes Chrome block every
other address on the extension's pages. The websites you fill can still send what is in their
forms, sometimes before you press Submit.

## Known limitations

- **Review job** was checked on 6 Greenhouse and 5 Workday listings. Other sites work only when
  they have a `JobPosting` block or clear job text, and were tested on hand-made pages. It
  matches words, not meaning, so unusual wording can be missed. On Workday the company can be
  a legal name, such as "Fidelity Service Company, Inc."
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
- The tracker does not know whether you submitted; you set each status yourself. This is separate
  from the Google Sheet, which the queue updates on a confirmation.
- The Google Sheet link was tested against a made-up sheet, not yet a real one.
- The Excel file was checked in Excel 16 on this computer with fake data. It can't be
  updated while Excel has it open.
- **Accounts outside Workday**: the forms of SuccessFactors, ADP and Taleo were read live and
  tested as copies. Other sites (iCIMS, Oracle, UKG and more) use the same general rules, untested.
- **The application queue** was tested on made-up pages, not on real applications, including pressing
  Next and recognising a confirmation. An unusual confirmation page may not show as Submitted.
- Never filled: date pickers outside Workday, lists that take several choices, passwords (except
  your saved login on account forms),
  ID and payment details, sensitive questions without a Sensitive answer, consent boxes
  (unless the switch is on; tested on Workday), marketing sign-ups, and file boxes other
  than a clearly labeled resume box.
- Questions are read with word rules, checked on about 240 wordings written for that test. A new wording
  can still be left for you or, rarely, be misread.
- The sensitive-question check works from word lists. Unusual wording can slip through,
  and some harmless questions are held back. Only saved answers and profile values can
  ever be entered, so always check the form before submitting.
- From the popup, frames embedded from other websites (except Greenhouse) cannot be filled. The
  queue can fill them once you have clicked **Allow access**.
- Fields inside closed "shadow DOM" components are not detected (open ones are).
- Fields that appear after you click Autofill need another click.
- A multi-step form that changes without changing its address may still show old results.
- Graduation date fills only into month pickers and MM/YYYY boxes.
- Data is stored unencrypted on this computer. Anyone using your Windows account can read it.
- Data does not sync between computers or Chrome profiles. Use export and import.
- Editing the same item in two visible settings windows at once can leave one showing
  old text. Refresh it.
