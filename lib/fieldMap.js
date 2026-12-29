// The words used to recognise form fields. This is the file to edit when a
// form uses wording the extension does not know yet.
//
// Write everything in lower case with single spaces and no punctuation.
// "E-mail Address:" on a page becomes "e mail address" before it is compared.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // A field is recognised only when its WHOLE label equals one of these.
  const synonyms = {
    firstName: [
      "first given name", "given first name", "first name legal", "legal given name", "your first name", "first name given name", "applicant first name",
      "first name", "firstname", "given name", "legal first name", "fname"],
    middleName: ["middle name", "legal middle name"],
    lastName: [
      "last family name", "last name legal", "legal family name", "your last name", "last name family name", "last name surname", "applicant last name", "legal surname",
      "last name", "lastname", "surname", "family name", "legal last name", "lname"],
    preferredName: [
      "preferred given name", "what is your preferred name", "name you prefer to be called",
      "preferred name", "preferred first name", "nickname"],
    // Made from your first and last name.
    fullName: ["full name", "name", "legal name", "full legal name", "your name", "your full name", "candidate name", "applicant name"],
    email: [
      "personal email", "personal email address", "primary email", "primary email address", "contact email", "preferred email", "preferred email address", "your email address", "email id",
      "email", "email address", "e mail", "e mail address", "your email"],
    // A second box for the same address.
    confirmEmail: [
      "confirm email", "confirm email address", "confirm your email", "confirm your email address", "re enter email", "re enter email address", "reenter email",
      "retype email", "retype email address", "repeat email", "verify email", "verify email address", "email confirmation", "email address confirmation",
    ],
    phone: [
      "primary phone", "primary phone number", "contact number", "contact phone", "contact phone number", "preferred phone", "preferred phone number", "best phone number", "personal phone number", "your phone number", "phone mobile", "mobile telephone", "mobile telephone number", "daytime phone", "cell",
      "phone", "phone number", "mobile", "mobile number", "mobile phone",
      "mobile phone number", "telephone", "telephone number", "cell phone", "cell phone number",
    ],
    addressLine1: [
      "street address 1", "home address line 1", "home street address", "residential address", "address street",
      "address", "address line 1", "address 1", "address1", "street address", "street address line 1",
      "street", "home address", "mailing address", "current address",
    ],
    addressLine2: [
      "address line 2", "address 2", "address2", "street address line 2", "apartment suite",
      "apt suite", "apartment suite unit", "apt suite unit",
    ],
    city: [
      "city of residence", "home city", "town city", "city or town",
      "city", "current city", "city town"],
    state: [
      "state region", "state territory", "state province region", "province state", "province", "state of residence", "home state", "us state", "state or territory",
      "state", "state province", "state or province", "county state"],
    postalCode: [
      "zip postal", "zip code postal code", "home zip code", "5 digit zip code", "postal code zip",
      "zip", "zip code", "zipcode", "postal code", "postcode", "zip postal code", "postal zip code",
      "zip or postal code", "postal code zip code", "zip post code", "zip postcode",
    ],
    country: [
      "country", "country region", "country of residence", "country region of residence", "current country", "country you live in",
      "which country do you live in", "what country do you live in", "country where you live",
    ],
    // Made from your city and state ("Chicago, IL").
    location: [
      "current location city state", "what is your current location", "where do you currently live", "where do you live", "where are you currently based", "what city and state do you live in", "what city and state do you currently live in", "what is your current city and state", "city and state of residence", "please provide your current city and state", "location city state",
      "location", "current location", "your location", "city and state", "city state", "location city",
      "where are you located", "where are you currently located", "where are you based", "current city and state",
    ],
    // From your work experience: the job marked current, or else your first job.
    currentCompany: [
      "current company", "current employer", "most recent employer", "most recent company", "present employer", "company name current",
      "latest employer", "name of latest employer", "name of current employer", "name of most recent employer", "current employer name",
    ],
    currentTitle: ["current title", "current job title", "current role", "current position", "most recent job title", "most recent title"],
    linkedinUrl: [
      "linkedin page", "linkedin link", "linkedin account", "linkedin profile link", "link to linkedin profile", "link to your linkedin profile", "your linkedin profile", "your linkedin url", "linkedin address", "what is your linkedin profile", "what is your linkedin url", "please provide your linkedin profile", "please provide your linkedin url", "please provide a link to your linkedin profile", "linkedin com profile",
      "linkedin", "linked in", "linkedin url", "linkedin profile", "linkedin profile url",
    ],
    websiteUrl: [
      "website", "web site", "website url", "personal website", "portfolio",
      "portfolio url", "portfolio website", "portfolio or website", "website or portfolio",
      "website blog or portfolio", "website portfolio or blog", "blog or portfolio",
    ],
    phoneType: ["phone device type", "phone type", "device type", "type of phone"],
    countryPhoneCode: ["country phone code", "phone country code", "country code", "country calling code"],
    howHeard: [
      "how did you hear about us", "how did you hear about this job", "how did you hear about this position",
      "how did you hear about this role", "how did you hear about this opportunity", "how did you find us",
      "how did you find this job", "where did you hear about us", "where did you hear about this job",
      "where did you find this job", "source", "application source",
    ],
    school: [
      "name of school", "current school", "school attended", "university attended", "college or university", "institution name", "name of institution", "educational institution", "what school do you attend", "what university do you attend", "which university do you attend", "what college or university do you attend",
      "school", "school name", "university", "college", "college university", "institution",
      "school or university", "school university", "university name", "college name",
    ],
    degree: [
      "degree level", "type of degree", "degree pursued", "degree program type",
      "degree", "degree type"],
    major: [
      "major field of study", "major area of study", "course of study", "majors", "degree major", "primary major",
      "major", "field of study", "area of study", "discipline"],
    graduationDate: [
      "anticipated graduation date", "expected graduation", "anticipated graduation", "graduation month and year", "expected graduation month and year", "expected date of graduation", "when do you graduate", "when will you graduate", "what is your expected graduation date", "what is your anticipated graduation date",
      "graduation date", "expected graduation date", "grad date"],
    gpa: [
      "current gpa", "undergraduate gpa", "cumulative grade point average", "gpa cumulative", "what is your current gpa",
      "gpa", "grade point average", "cumulative gpa", "overall gpa", "overall result gpa", "overall result"],
  };

  // Standard values of the HTML autocomplete attribute.
  // "url" is left out on purpose: forms use it for many different links.
  const autocomplete = {
    "given-name": "firstName",
    "family-name": "lastName",
    nickname: "preferredName",
    email: "email",
    tel: "phone",
    "tel-national": "phone",
    "additional-name": "middleName",
    name: "fullName",
    "address-line1": "addressLine1",
    "address-line2": "addressLine2",
    "address-level2": "city",
    "address-level1": "state",
    "postal-code": "postalCode",
    "country-name": "country",
    organization: "currentCompany",
    "organization-title": "currentTitle",
  };

  // Names shown in the popup.
  const keyNames = {
    firstName: "first name", middleName: "middle name", lastName: "last name", preferredName: "preferred name",
    email: "email", confirmEmail: "email", phone: "phone", addressLine1: "address line 1", addressLine2: "address line 2",
    city: "city", state: "state", postalCode: "ZIP or postal code", country: "country",
    linkedinUrl: "LinkedIn URL", websiteUrl: "website", howHeard: "\"how did you hear about us\" answer",
    phoneType: "phone device type", countryPhoneCode: "country phone code", previouslyEmployed: "\"worked here before\" answer", school: "school", degree: "degree",
    major: "major", graduationDate: "graduation date", gpa: "GPA",
    fullName: "first and last name", location: "city and state", currentCompany: "current company (work experience)",
    currentTitle: "current job title (work experience)",
    workAuthorized: "work authorization answer", workVerification: "identity and work verification answer",
    sponsorship: "sponsorship answer", over18: "\"18 or older\" answer", armedForces: "armed forces answer",
    veteran: "veteran status answer", race: "race/ethnicity answer", hispanic: "Hispanic or Latino answer",
    gender: "gender answer", disability: "disability answer",
    transgender: "transgender answer", sexualOrientation: "sexual orientation answer", pronouns: "pronouns answer",
    backgroundCheck: "background check answer", drugScreen: "drug screen answer", workStatus: "work authorization status",
    nonCompete: "non-compete answer", relatives: "\"relatives working here\" answer", relocate: "relocation answer", onsite: "on-site work answer",
    travel: "travel answer", aiOptOut: "AI opt-out answer", futureContact: "\"contact me about other jobs\" answer",
    referred: "\"referred by an employee\" answer", meetsMinimum: "\"meet the minimum qualifications\" answer", contactEmployer: "\"contact your current employer\" answer",
    contactAtWork: "\"contact you at work\" answer", discharged: "\"ever discharged from a job\" answer", excluded: "\"excluded from federal programs\" answer",
    professionalLicense: "professional license answer", references: "professional references", essentialFunctions: "\"essential functions of the job\" answer",
    background: "education or work experience",
  };

  // Questions worded differently by every employer, recognised by their start.
  // Used only when no saved answer matches the question exactly.
  const questionPatterns = {
    previouslyEmployed: [
      // Not "worked for at least 2 years in..." or "worked at a bank": those are about experience.
      /^(have|did) you (ever )?(previously )?(been employed by|worked (for|at)|work (for|at))\b(?! ((least|most|more|over|an?|at (least|most))\b|any (?!of\b)|\d))/,
      // "...been employed or worked at Aon", "...previously interned or worked at Goldman Sachs"
      /^(have|did) you (ever )?(previously )?(been employed|interned|worked) (or|and) (been employed|interned|worked) (by|for|at|with)\b/,
      /^are you (a )?(current or )?(former|previous|past) employee\b/,
      /^have you (ever )?been an? (employee|contractor|contract worker)( or (employee|contractor|contract worker))? (of|at|for|with)\b/,
      /^were you .{0,60}(employed by|an employee of|worked (for|at))\b/,
    ],
    // Education asked as a question (iCIMS). Filled from your Education settings.
    degree: [
      /^what (degree|type of degree) (will you be graduating with|are you (pursuing|working towards|earning|completing))$/,
      /^what is your degree$/,
    ],
    major: [/^what (is|are) your (intended |declared )?majors?( s)?$/, /^what is your (field|area) of study$/],
    gpa: [/^what is your (cumulative |overall )?(gpa|grade point average)$/],
    // "How did you hear about All Options?": any company name after "about".
    professionalLicense: [/^(if applicable )?(please )?(enter|provide|list|state)\b.{0,60}\b(of|for) your (current )?professional licen[cs]e\b/],
    // At most two: that is what the setting holds.
    references: [/^(?!.*\b(three|four|five|3|4|5|personal|character)\b)(please )?(provide|list|enter|give)\b.{0,120}\b(business|professional|work)( (or|and) (business|professional|work))? references$/],
    // Put together from your education and work experience.
    background: [/^i (feel|believe)( that)? .{0,20}\b(education|training|experience)\b.{0,50}\bqualif(y|ies) me for\b/],
    howHeard: [/^(how|where) did you (first )?(hear|learn|find out) about (us|this|the|[a-z0-9])/],
  };

  // Previously-employed questions about a firm other than the employer (its auditor, say,
  // or one of the Big Four accounting firms).
  const thirdPartyFirm =
    /\b(llp|auditors?|audit firm|accounting firm|partner|pricewaterhousecoopers|pwc|kpmg|deloitte|ernst (and )?young|ey)\b/;

  // Sensitive questions that are never filled, whatever you saved.
  const neverAnswer = [
    /salary|compensation|\bwages?\b|hourly rate|(expected|desired|current|base|minimum) pay|pay (expectation|rate|range|requirement)/,
    /criminal|convict|felony|misdemeanou?r|arrest/,
    /date of birth|birth ?date|birthday|\bdob\b/,
  ];

  // ---------- safety lists ----------
  // These are regular expressions tested against the cleaned-up text.
  // Anything matching is never filled, even if you saved an answer for it.

  const neverFill = [
    /password|passcode|\bpin\b|captcha|\botp\b|one time (code|password)|verification code/,
    /security (code|question|answer)/,
    /social security|\bssn\b|\bsin number\b|passport|national (id|identification|insurance)/,
    /tax (id|identification)|taxpayer|drivers? ?licen[cs]e|government (issued )?id/,
    /bank (account|name|routing|detail|information)|routing number|account number|\biban\b|swift code/,
    /credit card|debit card|card number|\bcvv\b|\bcvc\b|card expir/,
  ];

  const sensitive = [
    // work authorization and sponsorship
    /authori[sz](ed|ation) .{0,30}work|work authori[sz]|legally (authori|eligible|entitled|permitted|able)/,
    /eligib(le|ility) .{0,20}work|right to work|sponsorship|(require|need)s? .{0,40}sponsor/,
    /\bvisa\b|\bh ?1 ?b\b|immigration|citizen|green card|permanent resident|nationality/,
    // criminal history
    /criminal|convict|felony|misdemeanou?r|arrest|background check|drug (test|screen)/,
    // pay
    /salary|compensation|\bwages?\b|hourly rate|(expected|desired|current|base) pay/,
    /pay (expectation|rate|range|requirement)/,
    // protected characteristics
    /disab|accommodation|veteran|military|armed forces/,
    /\braces?\b|racial|ethnic|hispanic|latin[oax]\b|gender|\bsex\b|sexual orientation|transgender|lgbt|pronoun/,
    /date of birth|birth ?date|birthday|\bdob\b|\bage\b|18 years|(over|least) 18|religio|marital|pregnan/,
  ];

  const consent = [
    /consent|\bi agree\b|agree to|acknowledge|i certify|certify that|attest/,
    /terms and conditions|terms of (use|service)|privacy (policy|notice)/,
    /signature|\be ?sign\b|i confirm|i understand|i declare|declaration/,
  ];

  // Which of your preset "Sensitive answers" a sensitive question asks for.
  // Matched against the question's own label, in this order; the first match wins.
  // A sensitive question that matches none (salary, criminal history...) is left for you.
  const sensitiveKeys = [
    // "What is your current U.S. work authorization status?": answered with a status, not Yes or No.
    ["workStatus", /^(what|which|please|select|indicate|current|your|u ?s|work|citizenship|immigration|visa)\b.*\b(work authori[sz]ation|immigration|citizenship|visa|work permit) status\b/],
    ["workVerification", /submit verification|verification of (both )?your identity|proof of (your )?(identity|work authori[sz])/],
    ["sponsorship", /sponsor/],
    ["workAuthorized", /authori[sz]ed to work|legally (authori|eligible|entitled|permitted)|eligib(le|ility) .{0,20}work|right to work/],
    ["over18", /18 years|(over|least) 18\b|age of 18/],
    ["veteran", /veteran/],
    ["armedForces", /armed forces|military|national guard|served in the/],
    // Only "are you willing to submit to a background check / drug screen", never a
    // question about your record.
    ["backgroundCheck", /^(?!.*(convict|felony|misdemeano|arrest|criminal (record|history|offen))).*\b(willing|agree|consent) to (submit to|undergo|complete|take) (an? )?.{0,30}background (check|screen|investigation)/],
    ["drugScreen", /^(?!.*(convict|felony|misdemeano|arrest|criminal)).*\b(willing|agree|consent) to (submit to|undergo|complete|take) (an? )?.{0,20}drug (test|screen)/],
    ["transgender", /transgender/],
    ["sexualOrientation", /sexual orientation/],
    ["pronouns", /pronoun/],
    ["hispanic", /hispanic|latin[oax]\b/],
    ["race", /\braces?\b|racial|ethnic/],
    ["gender", /\bgender\b|\bsex\b/],
    ["disability", /disab/],
  ];

  // Wordings a preset answer does not fit, although the question matches above. Your
  // "No" to sponsorship is not the answer to "authorized to work without sponsorship?",
  // for example. These are left for you.
  const sensitiveUnclear = {
    sponsorship: /\bwithout\b.{0,80}sponsor|^(are|do) you .{0,40}(authori|eligib|entitled|permitted|right to work).*sponsor/,
    over18: /under (the age of )?18|younger/,
    disability: /accommodat|essential (job )?(functions|duties)|able to perform/,
  };


  // A statement answered from a list ("you confirm that your answers are accurate"): treated like a
  // terms box. Consent to checks, AI, recording or messages is always left for you.
  const statement = /accurate|truthful|\btrue\b|terms (and|of)|privacy (policy|notice|statement)|acknowledge|certify/;
  const statementOther = /background|credit|drug|artificial|\bai\b|record(ed|ing)|\btext\b|\bsms\b|contact|arbitrat|non ?compet/;

  // Consent boxes that are really marketing sign-ups: never ticked, even when
  // "Tick terms and consent boxes" is on.
  const marketingOptIn = /text message|\bsms\b|marketing|newsletter|promotion|job alert|talent (community|network)|receive (emails|updates|communications)/;

  // Section headings that make every field below them sensitive.
  const sensitiveHeadings = [
    /self identif|equal (employment )?opportunity|\beeoc?\b|demographic|voluntary disclosure|diversity information|veteran information|disability information/,
  ];

  // If the label or group title mentions these, the field is probably not about you.
  const otherSubject =
    /reference|referee|referral|referr(er|ed by)|emergency|spouse|parent|guardian|recruiter|supervisor|employer|company|work experience|employment history|previous (job|position)/;

  // The same idea for section headings (a shorter list, to avoid false alarms).
  const otherSubjectHeadings =
    /references|referee|emergency contact|work experience|employment history|work history/;

  // A file box is a resume box only if its visible label or group title is
  // one of these. A box that also mentions "cover" is never treated as a resume.
  const resumeTitles = [
    "resume", "cv", "resume cv", "resume or cv", "cv resume", "upload resume", "upload your resume",
    "attach resume", "attach your resume", "resume upload", "resume file", "cv or resume", "resume upload only",
    "upload your cv",
  ];

  // "Upload your Resume/CV (PDF or DOCX, max 5 MB)": every word is about attaching a resume.
  // Any other word ("Autofill with resume", "Resume and cover letter") makes it something else.
  const RESUME_WORDS = new Set(("resume resumes cv curriculum vitae upload uploading attach attachment add your my a an the file files document pdf doc docx txt rtf odt word " +
    "max maximum size limit mb kb up to of or and in as format formats type types accepted allowed supported only is are drop drag here it browse choose select from " +
    "computer device click button required optional please new current latest no selected chosen for this position job application").split(" "));
  function isResumeTitle(title) {
    if (resumeTitles.includes(title)) return true;
    const words = String(title || "").split(" ").filter(Boolean);
    return words.length <= 40 && /\b(resume|cv|curriculum vitae)\b/.test(title) && words.every((word) => RESUME_WORDS.has(word) || /^\d+(mb|kb)?$/.test(word));
  }

  // Frames from these hosts are page furniture, so the popup never reports them.
  const ignoredFrameHosts = [
    "recaptcha.net", "google.com", "gstatic.com", "googleapis.com", "hcaptcha.com", "challenges.cloudflare.com",
  ];

  // US states, so "IL" can pick "Illinois" in a dropdown and the other way round.
  const usStates = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
    CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
    FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana",
    IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
    MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
    MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
    NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
    OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
    SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
    VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin",
    WY: "Wyoming",
  };

  JAH.fieldMap = {
    synonyms, autocomplete, keyNames, neverFill, sensitive, consent, sensitiveKeys, marketingOptIn,
    sensitiveHeadings, otherSubject, otherSubjectHeadings, usStates, questionPatterns,
    isResumeTitle, ignoredFrameHosts, thirdPartyFirm, neverAnswer, sensitiveUnclear, statement, statementOther,
  };
})();
