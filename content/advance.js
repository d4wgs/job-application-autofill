// Moves a finished step on, for the application queue only, and only when its switch there is on
// ("Press Apply and Next for me", "Create accounts and sign in for me"). The ONLY file that presses
// a page's own Next, Save and Continue, Apply, Create Account or Sign In button.
//
// It never presses Submit, or anything beside words saying it submits or agrees (an account form's
// terms only when your settings allow it). It never touches a CAPTCHA.
// When it is not sure which button is the right one, it presses nothing.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});
  const norm = (text) => JAH.engine.normalize(text);
  const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();

  const BUTTONS = 'button, a, input[type="submit"], input[type="button"], [role="button"], sdf-button, spl-button';
  const NEXT = /^(next|next (step|page|section)|continue|continue (to|with) (the )?(next step|application|next page|next section)|save (and )?(next|continue|proceed)|proceed|go to (the )?next (step|page)|review|review (my |your )?application|continue application|(next|continue to|proceed to|save (and )?(continue|go) to)( [\p{L}\p{N}]+){1,5})$/u;
  // "Continue to Sign In", "Next job", "Continue with LinkedIn": not the next step of this form.
  const ELSEWHERE = /\b(submit|send|sign|log|login|register|account|pay|linkedin|indeed|google|facebook|apple|jobs?|search|results|home|site|website|slide|image|photo|video|article|month|week|day|year)\b/;
  const APPLY = /^((apply|continue) as (a )?guest|apply without (an )?account|enter (application )?manually|apply|apply (now|here|online|today|manually)|apply (for|to) (this |the )?(job|position|role|opening)|start (your |my |an )?application|i m interested|im interested|i am interested)$/;
  const SUBMIT = /^(submit|submit (my |your |the )?application|send (my |your |the )?application|finish and submit|apply)$/;
  // "By clicking Continue you submit your application": then the button is more than a Next.
  const BINDING = /\bby (clicking|selecting|pressing|choosing|continuing)\b[^.]{0,120}\b(submit|agree|certify|consent|acknowledge|accept)/i;

  const words = (node) => norm(node.value || tidy(node.textContent) || node.getAttribute("aria-label"));
  const visible = (selector) => JAH.controls.deepAll(document, selector).filter((node) => JAH.dom.isVisible(node));
  const isOff = (node) => node.matches(":disabled") || node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled");

  // Buttons with these words, not in the site's menu, and each only once (not a button inside a button).
  // inHeader: a job page often keeps its own Apply button in a <header>. One with a menu is the site's.
  function named(pattern, inHeader = false) {
    const found = visible(BUTTONS).filter((node) =>
      pattern.test(words(node)) && !(inHeader ? node.closest("header")?.querySelector('nav, [role="navigation"]') : node.closest("header")) && !node.closest('nav, [role="navigation"], [class*="carousel" i], [class*="slider" i], [class*="pagination" i]'));
    return found.filter((node) => !found.some((other) => other !== node && other.contains(node)));
  }

  const fieldsHere = () => {
    try { return JAH.engine.pickAdapter().findFields(document); } catch { return []; }
  };

  function click(node) {
    // A web component's own button is inside it.
    JAH.controls.click(node.shadowRoot?.querySelector("button") || node);
  }

  const isNext = (node) => NEXT.test(words(node)) && !ELSEWHERE.test(words(node));

  function nextButton() {
    const workday = [...document.querySelectorAll('[data-automation-id="pageFooterNextButton"]')].filter((node) => JAH.dom.isVisible(node));
    if (workday.length) return workday.length === 1 && isNext(workday[0]) ? workday[0] : null;
    let found = named(NEXT).filter(isNext);
    const all = found;
    if (found.length > 1) {
      // The one in the same form as the boxes, below them.
      const last = fieldsHere().pop()?.element;
      const form = last && (last.form || last.closest("form"));
      if (form) found = found.filter((node) => (node.form || node.closest("form")) === form);
      if (last) found = found.filter((node) => last.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
      // Taleo and others show the same button above and below the form.
      if (found.length !== 1 && all.length === 2 && words(all[0]) === words(all[1])) found = [all[1]];
    }
    return found.length === 1 ? found[0] : null;
  }

  // Is there a step after this one to go to?
  const canMove = () => { const button = nextButton(); return Boolean(button) && !isOff(button); };

  // Brings one box into view, by the name it has in the list.
  function show(label) {
    const field = fieldsHere().find((one) => one.label === label);
    (field?.container || field?.element)?.scrollIntoView({ block: "center" });
    return Boolean(field);
  }

  // "pressed", "submit" (this is the last page), "off", "binding" or "none".
  function next() {
    const button = nextButton();
    if (!button) return named(SUBMIT).length || /submit/i.test(document.querySelector('[data-automation-id="pageFooterNextButton"]')?.textContent || "") ? "submit" : "none";
    const around = (button.form || button.closest("form") || button.parentElement?.parentElement || button).textContent;
    if (BINDING.test(tidy(around))) return "binding";
    if (isOff(button)) return "off";
    click(button);
    return "pressed";
  }

  const pressedBefore = new WeakSet();

  // The job page's own Apply button. Pressed again when nothing came of it, but first the choices it
  // opened ("Apply Manually" in a menu or window). Returns "pressed" or "none".
  function apply() {
    // An Apply button that belongs to boxes on the page is that form's Submit.
    const sends = (node) => [...((node.form || node.closest("form"))?.elements || [])].some((box) => !["hidden", "submit", "button"].includes(box.type) && JAH.dom.isVisible(box));
    const usable = (pattern) => named(pattern, true).filter((node) => !isOff(node) && !sends(node) && !/\bmailto:|linkedin|indeed|google|facebook/i.test(`${words(node)} ${node.className} ${node.getAttribute("href") || ""}`));
    // Boxes of an application here, in a form or not: "Apply" would send it.
    const asked = fieldsHere().some((field) => !field.element.closest('header, footer, nav, [role="search"]') && (field.type === "file" || /\b(first|last|full|legal) ?name\b|\bphone\b|\b(resume|cv)\b/.test(norm(field.label))));
    if (asked) return "none";
    let found = usable(APPLY);
    // "Apply for Financial Analyst": only when the page has no plainer button and no second job.
    if (!found.length) {
      found = usable(/^apply (now )?(for|to) .+/).filter((node) => !/\b(other|similar|more|all) /.test(words(node)));
      if (new Set(found.map(words)).size > 1) return "none";
    }
    const newer = found.filter((node) => !pressedBefore.has(node));
    if (newer.length) found = newer;
    // The same button is often shown at the top and the bottom.
    const manual = found.filter((node) => /manually|guest|without/.test(words(node)));
    const button = (manual.length ? manual : found)[0];
    if (!button || (!manual.length && new Set(found.map(words)).size > 2)) return "none";
    pressedBefore.add(button);
    // A link that opens a new tab would be stopped as a pop-up, so it is followed here.
    const link = button.closest("a[href]");
    if (link && /^https:/.test(link.href) && link.target && link.target !== "_self") location.assign(link.href);
    else click(button);
    return "pressed";
  }

  // ---------- accounts ----------

  const ENTER = {
    account: /^(create|create (an |a |your |my |new )*(account|profile|login)( and continue)?|register( now)?|sign ?up( now)?|join|submit|continue|next)$/,
    signin: /^(sign ?in|log ?in|log ?on|enter|submit|continue|next|sign in and continue)$/,
    email: /^(next|continue|proceed|submit|get started|sign ?in|log ?in|continue with email)$/,
  };
  const TO_OTHER = {
    account: /^((not a (registered )?(user|member)( yet)?|new (user|candidate|here)|(dont|do not) have an account( yet)?|no account( yet)?)?( ?(create (an |a |your |my |new |one)*(account|profile|login)?|register( now| here)?|sign ?up( now| here)?))?)$/,
    signin: /^((already (have an account|registered|a (member|user))|returning (user|candidate)|have an account)?( ?(sign ?in|log ?in|log ?on)( here| now)?)?)$/,
  };
  const WORKDAY = { account: "createAccountSubmitButton", signin: "signInSubmitButton" };
  const byAuto = (name) => visible(`[data-automation-id="${name}"]`);

  // A robot check you can see. The small badge of the kind that asks nothing does not count.
  const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"], .g-recaptcha, .h-captcha, .cf-turnstile';
  const captcha = () => visible(CAPTCHA).some((node) => !node.closest(".grecaptcha-badge") && !node.matches('[data-size="invisible"], [src*="size=invisible"]'));

  // Presses the recognised account form's own button. { kind, consent }: consent is your terms setting.
  // "pressed", "captcha", "binding", "off" or "none".
  function enter({ kind, consent }) {
    const form = JAH.account.place();
    if (!form || form.kind !== kind) return "none";
    if (captcha()) return "captcha";
    let found = WORKDAY[kind] ? byAuto(WORKDAY[kind]) : [];
    let root = null;
    // Not past the form, or up to the whole page: a newsletter has a "Join" button too.
    for (let node = form.element; node && node !== document.body && !found.length && !root?.matches("form"); node = node.parentElement || node.getRootNode().host) {
      found = JAH.controls.deepAll(node, BUTTONS).filter((button) => ENTER[kind].test(words(button)) && JAH.dom.isVisible(button) && !button.closest("header, nav"));
      found = found.filter((button) => !found.some((other) => other !== button && other.contains(button)));
      root = node;
    }
    if (found.length !== 1) return "none";
    const [button] = found;
    const about = tidy((button.closest("form") || root || button.parentElement).textContent);
    if (!consent && kind !== "signin" && /\bby (clicking|selecting|creating|registering|signing up|continuing)\b[^.]{0,120}\b(agree|certify|consent|acknowledge|accept)/i.test(about)) return "binding";
    if (isOff(button)) return "off";
    // Workday lays a clear cover over the button, and listens there.
    const cover = button.parentElement.querySelector('[data-automation-id="click_filter"]');
    click(cover && JAH.dom.isVisible(cover) ? cover : button);
    return "pressed";
  }

  // From Sign In to Create Account ("account") or back ("signin"). "pressed" or "none".
  function other(kind) {
    const own = byAuto(kind === "account" ? "createAccountLink" : "signInLink");
    const found = own.length ? own : named(TO_OTHER[kind]).filter((node) => words(node));
    if (!found.length || new Set(found.map(words)).size > 1) return "none";
    click(found[0]);
    return "pressed";
  }

  // "Check your email to verify your account": only you can do that.
  function notice() {
    const text = tidy(document.body.innerText).slice(0, 20000);
    return /\b(verify your (account|email)|verification (email|link|code)|check your (email|inbox)|(sent|emailed) (you )?an? (email|link|code)|(email|link|code) (has been|was) sent|enter the code)\b/i.test(text);
  }

  // A button for the resume with no file box behind it: some sites make the box only when you press it.
  function resumeButton() {
    if (fieldsHere().some((field) => field.type === "file") || /\.(pdf|docx?)\b/i.test(document.body.innerText)) return "";
    const node = visible(BUTTONS).find((button) => /\b(upload|attach|add|choose|select)\b/.test(words(button)) && JAH.fieldMap.isResumeTitle(words(button)));
    return node ? tidy(node.textContent) || "Resume" : "";
  }

  // What the page says is wrong, in its own words.
  function errors() {
    const said = [];
    for (const field of fieldsHere()) {
      const complaint = JAH.dom.pageComplaint(field.element);
      if (complaint !== null) said.push(`${field.label}${complaint ? `: ${complaint}` : ""}`);
    }
    for (const node of visible('[role="alert"], [data-automation-id="errorMessage"], [data-automation-id="inputAlert"], [class*="error-message" i], [class*="field-error" i]')) {
      const text = tidy(node.textContent);
      if (text && text.length < 300 && !/\bcookies?\b/i.test(text) && !said.some((other) => other.includes(text)) && !/^(loading|saving|please wait|saved|success)/i.test(text)) said.push(text);
    }
    return [...new Set(said)].slice(0, 5).map((text) => text.slice(0, 200));
  }

  // Nothing required is empty, the page complains about nothing, and only Submit is left.
  function finished() {
    if (nextButton() || !(named(SUBMIT).length)) return false;
    const fields = fieldsHere();
    return fields.length > 0 && fields.every((field) => (!field.required || field.filled) && JAH.dom.pageComplaint(field.element) === null);
  }

  JAH.advance = { enter, other, notice, resumeButton, next, canMove, show, apply, errors, finished, SUBMIT };
})();
