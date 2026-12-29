// What a Yes/No question really asks, however it is worded.
//
//   "Are you authorized to work in the US?"        your answer as it is
//   "Are you NOT authorized to work in the US?"    the opposite of your answer
//   "Are you authorized to work in Canada?"        something else: left for you
//
// read(text) finds which of your answers a question is about and whether it is turned around.
// answer(meaning, facts) works out Yes or No from your settings. Neither guesses: a question with
// a condition, two negatives, two parts or a detail your answer does not cover is "held" (left for
// you, with the reason). Pure functions, used in the page and in the popup.

(function () {
  "use strict";

  const JAH = (globalThis.JAH = globalThis.JAH || {});

  // ---------- 1. tidy the words ----------

  const NEGATIVE_START = /^\W*((are|do|does|did|is|was|were|have|has|had|would|could|should|will|can)n['’]?t|won['’]?t|can['’]?t) (you|your|it|there)\b/i;

  function words(raw) {
    return String(raw || "")
      .replace(/[‘’]/g, "'")
      // "US" the country, before "us" the pronoun disappears in lower case.
      .replace(/\bU\.\s?S\.(\s?A\.?)?(?=\W|$)|\bUSA\b|\bUS\b(?!-)|\b[Uu]nited [Ss]tates( [Oo]f [Aa]merica)?\b|\b[Tt]he us\b/g, " usa ")
      .replace(/\bU\.\s?K\./g, "UK").replace(/\be\.\s?g\./gi, "such as").replace(/\bi\.\s?e\./gi, "such as").replace(/\b(inc|co|corp|ltd|vs|no|st)\.(?=\s)/gi, "$1")
      .toLowerCase()
      .replace(/\bcan['’]?t\b|\bcannot\b/g, "can not").replace(/\bwon['’]t\b|\bwont\b/g, "will not")
      .replace(/\b(are|do|does|did|is|was|were|have|has|had|would|could|should)n'?t\b/g, "$1 not")
      .replace(/\bi'm\b/g, "i am").replace(/\bi've\b/g, "i have").replace(/\byou're\b/g, "you are").replace(/\byou've\b/g, "you have")
      .replace(/\beighteen\b/g, "18").replace(/\btwenty[ -]one\b/g, "21").replace(/\bsixteen\b/g, "16");
  }
  const plain = (text) => text.replace(/[^\p{L}\p{N}%]+/gu, " ").replace(/\s+/g, " ").trim();

  // Words that say no. "~" marks each one, so that "unwilling to" reads like "not willing to".
  function markNegatives(text) {
    return ` ${text} `
      .replace(/ (?:otherwise )?ineligible (?=(?:for|to) participat)/g, " excluded ") // from a program: not a "no"
      .replace(/ (whether|if) or not /g, " whether ").replace(/ or not(?= (you|$))| or not $/g, " ").replace(/ not only /g, " ").replace(/ not limited to /g, " including ")
      .replace(/ (is|are) there (any reason|anything)( which| that| why)?( would| might| may| could| will| can)? (prevents?|precludes?|stops?|keeps?|prohibits?)( you)? from /g, " can you ~ ")
      .replace(/ (is|are) there any reasons?( why| that)? you (can|could|would|may|might|are|will|do|should) not (be (able|unable) to )?/g, " can you ~ ")
      // "without restriction" and "any restrictions on your right to work": see `soft`.
      .replace(/ (?:is|are|do you have)(?: there)? any (?:restrictions?|limitations?) (?:on|to) your (?:legal )?(?:ability|right|eligibility|authori[sz]ation) to work /g, " can you ~ legally unrestricted work ")
      .replace(/ without (any )?(restrictions?|limitations?) /g, " unrestricted ")
      .replace(/ (prohibited|barred|prevented|precluded) from /g, " ~ able to ")
      .replace(/ unable /g, " ~ able ").replace(/ unavailable /g, " ~ available ").replace(/ unwilling /g, " ~ willing ").replace(/ ineligible /g, " ~ eligible ")
      .replace(/ (unauthori[sz]ed|unverified) /g, " ~ authorized ").replace(/ non (hispanic|veteran|disabled|citizen|usa)/g, " ~ $1")
      .replace(/ (do you|you|i|do) (have no|not have (any|an)|not have) objections? to /g, " are you willing to ")
      .replace(/ (refuse|decline|object|opposed|oppose|averse|hesitant|reluctant)( to)? /g, " ~ willing to ").replace(/ (an? |any )?objections? to /g, " ~ willing to ")
      .replace(/ (lack|free of|free from|exempt from) /g, " ~ have ")
      .replace(/ (not|never|no|without|neither|nor|none) /g, " ~ ").replace(/ (not|never|no|without|neither|nor|none) /g, " ~ ")
      .replace(/\s+/g, " ").trim();
  }

  // ---------- 2. find the question in the text ----------

  const START = /\b(are|do|does|did|have|has|is|will|would|can|could|may|were|was) (you|your|there|any|we|sponsorship|either)\b/;
  const WH = /^(please )?(\W*)(what|which|how|when|where|why|who|whom|describe|explain|list|provide|enter|specify (your|the)|select (your|the)|choose|tell us (about|why|how))\b/;
  const OFFER = /\b(if|once|when|upon|should) (you (are |were |receive |be )?|we )?(hired|selected|offered|employed|extended|hire you|a job offer|an offer|receive an? (job )?offer|required|requested|needed|necessary|applicable)( (an?|the) (job|position|role|offer|employment)| an? (job )?offer)?/g;

  // Returns { text, form } or { held } or null (not a Yes/No question).
  function find(raw) {
    let held = "";
    const text = words(raw)
      // "If no, simply type no" only says what a No looks like, and "with or without accommodation" leaves nothing out.
      .replace(/\bif (no|not)\b,?\s*(then )?(please )?(simply |just )?(type|enter|write|put|answer)\s*["'“]?no\b["'”]?\.?/g, " ")
      .replace(/\b(either )?with (or|and\/or) without (an? |any )?(reasonable )?accommodations?( for a disability)?\b/g, " ")
      .replace(/\(([^()]*)\)/g, (all, inside) => {
        if (/^\s*(s|es|required|optional|yes\s*\/\s*no|y\s*\/\s*n)\s*$/.test(inside)) return "";
        if (/^\s*(this|please|note|such as|for example|including|or equivalent|for )/.test(inside) && !/\b(without|unless|except|under)\b/.test(inside)) return " ";
        if (/\b(without|unless|except|excluding|not|under)\b/.test(inside)) held = "It has a condition in brackets.";
        return " ";
      });
    if (/\b(answer|select|choose|check|mark|enter|respond|reply|tick|type)\b[^.?]{0,15}["'“]?\b(yes|no)\b/.test(text)) return { held: "It says itself when to answer Yes or No." };
    const parts = text.match(/[^.?!;\n]+[.?!;\n]*/g)?.map((part) => part.trim()).filter((part) => /\p{L}/u.test(part) && !/^\W*(yes|no)( ?(or|\/) ?(yes|no))?\W*$/.test(part)) || [];
    let asked = parts.filter((part) => /\?/.test(part));
    if (!asked.length) asked = parts.length > 1 ? parts.filter((part) => START.test(plain(part))) : parts;
    if (!asked.length) return null;
    if (asked.length > 1) return { held: "It asks more than one thing." };

    const question = asked[0].includes("?") || parts.length === 1;
    let body = plain(asked[0].replace(OFFER, " ").replace(/\bif (you are|you're|there is|there are) (an? )?(good |better |suitable |strong )?(fit|match|suitable|qualified)\b/, " ").replace(/\bif (they|we|positions?|roles?|jobs?|opportunities) (become|are|have)\b.*$/, " "));
    if (/^if (yes|no|so|not|you answered)\b/.test(body)) return { held: "It depends on an earlier answer." };
    body = body
      .replace(/^(please )?(also )?(indicate|state|confirm|specify|verify|advise|tell us|let us know)( to us)?( below)? (whether|if|that)( or not)? you /, "whether you ")
      .replace(/^whether you (are|have|will|can|would|do|could|were)\b/, "$1 you").replace(/^whether you /, "do you ")
      .replace(/^i (am|have|will|can|would|do|could)\b/, (all, verb) => `${verb === "am" ? "are" : verb} you`).replace(/^i /, "do you ").replace(/\bmy\b/g, "your");
    // "Do you now, or will you in the future, need...": one question about both.
    body = body.replace(/^do you( now| currently| presently)? or will you( ever)?( (in|at any time in) the future)? /, "will you now or in the future ");
    // "Are you serving, or have you ever served...", "Are you now, or have you ever been, employed by...": ever, today included.
    const NOW = "(?:now |currently |presently )?";
    body = body
      .replace(new RegExp(`^are you ${NOW}serving(?: in)? or have you (?:ever |previously )?served `), "have you ever served ")
      .replace(new RegExp(`^have you (?:ever |previously )?served(?: in)? or are you ${NOW}serving `), "have you ever served ")
      .replace(new RegExp(`^(?:are|do) you ${NOW}(?:been |employed (?:by |with )?|work(?:ing)? (?:for |at )?)?or have you (?:ever |previously )?(?:been )?(employed|worked) `), "have you ever $1 ")
      .replace(/^have you ever employed /, "have you ever been employed ")
      .replace(new RegExp(`^have you (?:ever |previously )?(?:worked|been employed)(?: for| at| by| with)? or (?:are|do) you ${NOW}(?:employed (?:by|with)|work(?:ing)? (?:for|at)) `), "have you ever worked for ");
    body = body.replace(new RegExp(`^are you ${NOW}or have you (?:ever |previously )?been `), "have you ever been ");
    const statement = /^\W*i('| )/.test(asked[0]) || /^\W*i (am|have|will|can|do|would|require|need)\b/.test(plain(asked[0]));
    const start = START.exec(body);
    if (start) {
      if (/\bif\b|\bunless\b/.test(body.slice(0, start.index))) return { held: "It has a condition." };
      if (WH.test(body)) return null;
      body = body.slice(start.index);
    } else if (WH.test(body) || /\bstatus$/.test(body)) return null;
    return { text: body, form: Boolean(start) || (question && /\?/.test(asked[0])), statement, held };
  }

  // ---------- 3. what it is about ----------

  const NEED = "(?:need|require|seek|want|request|depend on|rely on|necessary|needing|requiring|seeking)";
  const WILLING = "(?:willing|able|open|prepared|ready|agree|agreeable|consent|comfortable|available|okay|ok|amenable|happy|commit|can you|will you|would you)";
  const COUNTRIES = /\b(canada|canadian|mexico|uk|united kingdom|britain|british|england|scotland|ireland|irish|eu|european union|europe|schengen|germany|german|france|french|spain|spanish|italy|italian|portugal|netherlands|dutch|belgium|switzerland|swiss|austria|poland|polish|czech|hungary|romania|bulgaria|greece|sweden|norway|denmark|finland|iceland|estonia|latvia|lithuania|ukraine|russia|turkey|israel|uae|dubai|saudi arabia|qatar|egypt|south africa|nigeria|kenya|india|indian|pakistan|bangladesh|sri lanka|china|chinese|hong kong|taiwan|japan|japanese|korea|singapore|malaysia|indonesia|philippines|thailand|vietnam|australia|australian|new zealand|brazil|argentina|chile|colombia|peru|costa rica|luxembourg)\b/;
  const PLACE = "(?:usa|this country|the country|country|jurisdiction|location of)";

  // key: the setting. core: the question is about it. word: its last word; a "not" after it is about something else.
  // hold: details the setting does not cover. strict: asks for more than the setting says, so only a No can be passed on.
  // loose: asks for less, so only a Yes can. onlyNo: a Yes needs your own explanation. now: about today only.
  const TOPICS = [
    {
      key: "workVerification",
      core: new RegExp(`\\b(provide|submit|present|produce|furnish|show|verify)\\b.{0,70}\\b(proof|verification|documents?|documentation|evidence)\\b.{0,70}\\b(identity|eligib\\w*|authori[sz]\\w*|right to work|legal\\w*)\\b|\\bverification of (both )?your identity\\b|\\b(verify|prove) your (identity|(legal )?(right|eligibility|authori[sz]ation) to work)\\b`),
      word: /\b(proof|verification|documents?|documentation|evidence|identity)\b/,
    },
    {
      key: "sponsorship",
      core: new RegExp(`\\b${NEED}\\b.{0,90}\\bsponsor\\w*|\\bhave to sponsor\\b|\\bsponsor\\w*\\b.{0,30}\\b(needed|required|necessary)\\b|\\b(${NEED})\\b.{0,50}\\b(visas?|work permit|immigration (support|assistance|petition))\\b|\\bwork\\w*\\b.{0,60}~ (?:.{0,30}\\b)?(sponsor\\w*|visas?)|\\bcontinue\\b.{0,30}\\b~ .{0,20}sponsor`),
      word: /\b(sponsor\w*|visas?|work permit|immigration (support|assistance|petition))\b/,
      after: /^( \w+){0,3} ~ (be )?(required|needed|necessary)\b/,
      hold: /^(have|did|were|has|was) |\b(understand|aware|acknowledge|spouse|dependents?|previous(ly)?|sponsor (others|someone)|eligible for sponsor\w*|type of|travel\w*|(have|hold|possess|on) (an? )?(\w+ )?visa)\b/,
      strict: /\b(h ?1 ?b|transfer|opt|cpt|stem|tn|e 3|green card|permanent resident|within|before joining)\b/,
      countries: true,
    },
    {
      key: "workAuthorized",
      core: new RegExp(`\\b(legal(ly)?|lawful(ly)?)\\b.{0,30}\\b(authori[sz]ed|eligible|entitled|permitted|able|allowed|right|work|employed|employable|verified)\\b|\\bauthori[sz](ed|ation)\\b.{0,40}\\b(work|working|employment|employed)\\b|\\b(work|employment) (authori[sz]ation|eligibility)\\b|\\b(eligib(le|ility)|entitled|right|permission|permitted)\\b.{0,30}\\b(work|working|employment|employed)\\b|\\bvalid work permit\\b|\\b(verified|allowed|cleared|approved|able|documented|can you|authori[sz]ed)\\b.{0,40}\\b(work|working|employed|employment)\\b.{0,40}\\b${PLACE}\\b`),
      word: /\b(work|working|employment|employed|employable|permit|authori[sz]ation|eligibility)\b/,
      hold: /\b(weekends?|overtime|nights?|shifts?|hours|holidays?|clearance|expir\w*|opt|cpt|stem|ead|h ?1 ?b|f ?1|tied|based on|obtain|apply|applied|renew\w*|need|require[sd]?|extension|remotely|temporar\w*|ever|previously|spouse|classified|teleworks?|restrictions?|limitations?|pending|limited|specific|certain|particular|only|denied|refused|revoked|lost|lose|citizens? of|sector|industry|union|other than|student|years?|months?|have you been|awaiting|waiting|contractor|self employed)\b/,
      // Someone who needs sponsorship is often limited to one employer or a number of hours.
      soft: /\b(any (us |usa )?(employer|company)|full time|permanent(ly)?|indefinite(ly)?|unrestricted|duration|on a permanent basis|now and in the future)\b/,
      countries: true,
    },
    {
      key: "over18",
      core: /\b(at least|over|above|older than|minimum( age)?( of)?|under|below|younger than|less than|attained|reached|turned)\b.{0,25}\b(1[4-9]|2[0-5])\b(?= ?$| (years? )?(of age|old|by|at the time|as of|and|to|when|on|if|in order|prior|before)\b)|^are you\b.{0,40}\b(1[4-9]|2[0-5]) years?$|\b\d\d( years?)?( of age| old)?( or| and) (older|over|above|younger|under)\b|\b\d\d years (of age|old)\b|\bage of \d\d\b|\bare you an? (legal )?(minor|adult)\b/,
      word: /\b(\d\d|minor|adult)\b/,
      hold: /\b(experience|children|dependents?|drive|licen[cs]e|alcohol|lift|pounds|lbs|between|gpa|months|work permit|parental)\b/,
      ages: true,
    },
    {
      key: "armedForces",
      core: /\b(serv(e|ed|ing)|member|active duty|enlisted|part of)\b.{0,60}\b(armed forces|armed services|military|national guard|reserves?|army|navy|air force|marines?|marine corps|coast guard|uniformed services)\b|\bmilitary service\b/,
      word: /\b(armed forces|armed services|military|national guard|reserves?|army|navy|air force|marines?|marine corps|coast guard|uniformed services)\b/,
      hold: /\b(discharged?|obligations?|leave|spouse|family|related|benefits|court|contractor|experience|convicted|leadership|customers?|clients?|selective|other than|foreign|another|worked?|working)\b/,
      strict: /\b(currently|now|active|presently)\b|^are you (an? )?(\w+ )?(serving|member|part of|enlisted)/,
    },
    {
      key: "veteran", fact: "veteranAny",
      core: /\bveterans?\b/, word: /\bveterans?\b/,
      hold: /\b(spouse|family|organi[sz]ations?|hire|hiring|experience|preference|benefits|affairs|programs?|support|helped?|work(ed|ing)? with|child|widow)\b/,
      strict: /\b(disabled|recently separated|campaign|wartime|medal|combat|special disabled)\b/,
    },
    {
      key: "disability",
      core: /\bdisab(ility|ilities|led)\b/, word: /\bdisab(ility|ilities|led)\b/,
      hold: /\b(accommodat\w*|perform|essential|insurance|benefits|leave|caregiver|family|spouse|child|discriminat\w*|work(ed|ing)? with|experience|related|act|regardless|aware|understand)\b/,
      strict: /\b(prevents?|limits?|affects?|requires?|interferes?|impairs?|physical|mental|learning|visible|temporary|permanent)\b/,
    },
    {
      key: "hispanic",
      core: /\b(hispanic|latin[oax])\b/, word: /\b(hispanic|latin[oax])\b/,
      hold: /\b(white|black|asian|spouse|parents?|fluent|speak|communit\w*|clients?|organi[sz]ations?)\b/,
    },
    { key: "transgender", core: /\btransgender\b/, word: /\btransgender\b/, hold: /\b(cisgender|binary|non conforming|gay|lesbian|bisexual|lgbt\w*)\b/ },
    {
      key: "backgroundCheck",
      core: new RegExp(`\\b(${WILLING}|submit|undergo|complete|take)\\b.{0,60}\\bbackground (checks?|screen\\w*|investigations?|verification)\\b`),
      word: /\bbackground\b/, asked: true,
      hold: /^(have|did|has|were) |\b(ever|fail\w*|results?|pass(ed|ing)?|reveal|find|show|credit|convict\w*|felony|arrest\w*|explain|pay|cost|consumer|continuous|ongoing|understand|aware)\b/,
    },
    {
      key: "drugScreen",
      core: new RegExp(`\\b(${WILLING}|submit|undergo|complete|take)\\b.{0,80}\\bdrug( and alcohol)? (tests?|testing|screen\\w*)\\b`),
      word: /\bdrug\b/, asked: true,
      hold: /^(have|did|has|were) |\b(ever|fail\w*|results?|pass(ed|ing)?|positive|explain|pay|cost|random|ongoing|understand|aware|marijuana|cannabis)\b/,
    },
    {
      key: "nonCompete",
      core: /\b(non ?compet\w*|non ?solicit\w*|restrictive covenants?)\b|\b(agreements?|contracts?|covenants?)\b.{0,60}\b(restrict|prevent|prohibit|limit|preclude|interfere|conflict|impair|affect)|\bcontractual (obligations?|restrictions?|commitments?)\b/,
      word: /\b(contractual|non ?compet\w*|non ?solicit\w*|covenants?|agreements?|contracts?)\b/,
      hold: /\b(willing|will you sign|agree to|expired|understand|enforce\w*|previously|past|violat\w*|breach\w*|sued|copy|provide)\b/,
      loose: /\b(signed|ever)\b/,
    },
    {
      key: "relatives",
      core: /\b(relatives?|family( members?)?|immediate family|related to|relationship with)\b.{0,90}\b(work\w*|employ\w*)\b/,
      word: /\b(relatives?|family|related|relationship)\b/,
      hold: /\b(friends?|know|acquaint\w*|government|officials?|clients?|competitors?|auditors?|vendors?|suppliers?|customers?|leave|business|caregiv\w*|refer\w*|former(ly)?|previous(ly)?|ever|past)\b/,
      strict: /\b(immediate|spouse|same (department|team|office))\b/,
    },
    {
      key: "relocate",
      core: new RegExp(`\\b(${WILLING}|consider\\w*|interested|like|do you)\\b.{0,60}\\brelocat\\w*`),
      word: /\brelocat\w*/,
      hold: /^(have|did|has|were) |\b(assist\w*|packages?|reimburs\w*|already|previously|need|require[sd]?|have to|plan\w*|commut\w*)\b/,
      strict: /\b(international\w*|abroad|overseas|outside|multiple|frequent\w*|every|immediately|days|weeks)\b/, countries: "strict",
      loose: /\b(located|live|living|local|reside|based)\b.*\bor\b/, // someone local can also say Yes
    },
    {
      key: "onsite",
      core: new RegExp(`\\b${WILLING}\\b.{0,90}\\b(on ?site|in (the |our |an? )?(\\w+ )?office|in person|hybrid)\\b`),
      word: /\b(on ?site|office|in person|hybrid)\b/,
      hold: /^(have|did|has|were) |\b(remote\w*|interviews?|meet|need|require|prefer|visa)\b/,
      strict: /\b(weekends?|nights?|overnight|holidays?|overtime|24|evenings?)\b/, countries: "strict",
    },
    {
      key: "travel",
      core: new RegExp(`\\b${WILLING}\\b.{0,60}\\btravel\\w*`), word: /\btravel\w*/,
      hold: /^(have|did|has|were) |\b(history|expenses?|reimburs\w*|need|visa|own|vehicle|car|licen[cs]e|enjoy)\b/,
      strict: /%|\b(unrestricted|percent|international\w*|abroad|overseas|passport|days?|weeks?|weekly|daily|nights?|overnight|extensive\w*|frequent\w*|half|\d+|heavy|heavily|most|weekends?)\b/, countries: "strict",
    },
    {
      key: "aiOptOut",
      core: /\bopt(ing|ed)? ?out\b.{0,90}\b(artificial intelligence|ai|automated)\b|\b(artificial intelligence|ai|automated)\b.{0,90}\bopt(ing|ed)? ?out\b/,
      word: /\b(artificial intelligence|ai|automated)\b/, asked: true, hold: /\b(understand|aware|ability|option|right to)\b/,
    },
    {
      key: "futureContact",
      core: /\b(contact\w*|consider\w*|keep|retain\w*|kept|notified|reach out)\b.{0,70}\b(future|other|another|additional|similar)\b.{0,50}\b(roles?|positions?|jobs?|openings?|vacanc(y|ies)|opportunit(y|ies)|employment)\b/,
      word: /\b(roles?|positions?|jobs?|openings?|vacanc(y|ies)|opportunit(y|ies)|employment)\b/, asked: true,
      hold: /\b(text|sms|marketing|newsletter|third part(y|ies)|partners|understand|references?)\b/,
    },
    {
      key: "essentialFunctions",
      core: /\b(able|capable|can you|could you)\b.{0,60}\b(perform\w*|carry(ing)? out|fulfill?\w*)\b.{0,60}\b(functions?|duties|responsibilities|tasks)\b/,
      word: /\b(functions?|duties|responsibilities|tasks)\b/,
      hold: /\b(accommodat\w*|disab\w*|experience|describe|lift\w*|pounds|lbs|travel|hours|overtime|weekends?|nights?)\b/,
    },
    {
      key: "referred",
      core: /\b(were|are|been) (you )?(being )?(personally )?referred\b|^(did|has|have) .{0,50}\brefer(red)? you\b/,
      word: /\brefer(red)?\b/,
      hold: /\b(who|whom|name|others|agency|recruiter|recruiting|school|university|other (positions?|jobs?|roles?)|willing)\b/,
    },
    {
      key: "meetsMinimum",
      core: /\b(meet|satisfy|possess|have|fulfill?)\b.{0,40}\b(minimum|basic|required)\b.{0,30}\b(qualifications?|requirements?)\b/,
      word: /\b(qualifications?|requirements?)\b/,
      hold: /\d|\b(years?|degree|bachelor\w*|licen[cs]\w*|certif\w*|physical|vaccin\w*|age|legal|following|travel|visa|clearance|gpa|preferred)\b/,
    },
    {
      key: "contactEmployer",
      core: /\bcontact (with )?(your |the )?(current|present) (employer|supervisor|manager)\b/,
      word: /\b(employer|supervisor|manager)\b/,
      hold: /\b(previous|former|past|prior|references?|before|after|until|have you)\b/,
    },
    {
      key: "contactAtWork",
      core: /\bcontact you at (your )?(current |present )?(place of (employment|work|business)|work|workplace|employer|job|office)\b/,
      word: /\b(employment|work|business|workplace|employer|job|office)\b/,
      hold: /\b(previous|former|past|before|after|until|only)\b/,
    },
    {
      key: "discharged",
      core: /\b(have|were) you (ever |previously )*(been )?(involuntarily )?(discharged|terminated|fired|dismissed|asked to resign)\b/,
      word: /\b(discharged|terminated|fired|dismissed|resign)\b/, onlyNo: true,
      hold: /\b(laid off|layoffs?|let go|reduction|military|armed|school|lease|benefits)\b/,
    },
    {
      key: "excluded",
      core: /\b(excluded|debarred|sanctioned|suspended)\b.{0,160}\b(medicare|medicaid|federal\w*|government\w*|health ?care)\b/,
      word: /\b(excluded|debarred|sanctioned|suspended)\b/, onlyNo: true,
      hold: /\b(licen[cs]e|school|student|crimes?|charged|understand|family|spouse)\b/,
    },
    {
      key: "previouslyEmployed",
      core: { test: (text) => (JAH.fieldMap.questionPatterns.previouslyEmployed || []).some((pattern) => pattern.test(text)) ||
        /^(are|were|have) you (currently |presently |ever |previously )?(been )?(an? )?(current )?(employed (by|with|at)|employee of|working (for|at)) (?!an? )/.test(text) || /^do you (currently |presently |now )?work (for|at) (?!(an?|least|more|over|any) )/.test(text) },
      word: /\b(employed|employees?|worked|work|working|interned|contractor|contract worker)\b/,
      hold: /\b(another|elsewhere|competitors?|government|federal|similar|appl(y|ied)|interviewed|referral|referred|references?|spouse|recruiter|terminated|fired|discharged|different name|another name|other names?|eligible for rehire|rehire\w*)\b/,
      strict: /\b(within|last|past \w+ (years?|months?|days)|currently|presently|do you|are you working|are you employed|current employee|since|intern|interned|contractor)\b/,
    },
  ];
  const SENSITIVE = new Set(["workVerification", "sponsorship", "workAuthorized", "over18", "armedForces", "veteran", "disability", "hispanic", "transgender", "backgroundCheck", "drugScreen", "workStatus", "essentialFunctions"]);

  // "Are you a U.S. citizen (or permanent resident)?": worked out from your work authorization status.
  function citizenship(text) {
    const base = text.replace(/~ /g, "");
    const any = [];
    if (/\b(usa|american|us) citizens?\b|\bcitizens? of (the )?usa\b|\busa citizenship\b/.test(base)) any.push("citizen");
    if (/\bpermanent residents?\b|\bgreen card\b/.test(base) && !/\b(need|require|sponsor\w*|apply)\b/.test(base)) any.push("resident");
    if (/\b(usa|us) persons?\b/.test(base)) any.push("citizen", "resident");
    if (!any.length) return null;
    const meaning = { key: "workStatus", any: [...new Set(any)], flip: false };
    if (/\b(dual|other|another|foreign|naturali[sz]ed|born|renounce\w*|spouse|proof|understand|require[sd]?)\b/.test(base)) meaning.hold = "It asks for a detail about your citizenship.";
    else if (/\b(refugee|asylee|asylum|protected|visa|authori[sz]\w*|eligible|otherwise|national)\b/.test(base)) meaning.loose = true;
    return meaning;
  }

  const UNCLEAR = /\b(willing|able|open|ready|agree|prepared|happy) to ~|\b(but|unless|except|although|though|however|because|if|regardless|with or ~|whether)\b/;
  const SECOND = /\b(and|or) (are|do|will|have|can|would|is|did|does|were) (you|your|~|there)\b/;

  // The meaning of a question, or null when it is not a Yes/No question.
  // { key, flip, hold, strict, loose, also, soft, any, countries }; key "" when it matches none of your answers.
  function read(raw) {
    if (!String(raw || "").trim()) return null;
    const found = find(raw);
    if (!found) return null;
    const about = (text) => TOPICS.filter((topic) => topic.core.test(text));
    if (!found.text) {
      // Held before reading: name the setting only to say what it is about.
      const text = plain(words(raw));
      const topic = about(markNegatives(text).replace(/~ /g, ""))[0];
      return { key: topic?.key || "", flip: false, form: true, hold: found.held };
    }

    let body = ` ${found.text} `;
    let also = null;
    // "...without sponsorship", "...and will not need sponsorship": the second half of one question.
    const early = TOPICS.find((topic) => topic.key === "workAuthorized");
    const spot = / (?:without|(?:and |who |that )?(?:(?:do|will|would) )?(?:you )?not )(?:[a-z0-9]+ ){0,12}?(?:sponsor\w*|visas?)\b(?: (?:now|or|and|in|the|future|from|an|a|any|employer|support|status|at|time|by|our|company))*/.exec(body);
    if (spot && early.core.test(markNegatives(body.slice(0, spot.index))) && !/\bsponsor/.test(body.slice(0, spot.index))) {
      also = [["sponsorship", false]];
      body = `${body.slice(0, spot.index)} ${body.slice(spot.index + spot[0].length)}`;
    }
    let text = markNegatives(plainKeep(body));
    if (/\bopt(ing|ed)? ?out\b/.test(text) && !/\b(artificial intelligence|ai|automated)\b/.test(text)) text = text.replace(/\bopt(ing|ed)? ?out\b( of| from)?/, "~");
    const base = text.replace(/~ ?/g, "").trim();
    const negatives = (text.match(/~/g) || []).length;
    const reject = (key, hold) => ({ key, flip: false, form: true, hold });

    let topics = about(base);
    if (/~ .{0,40}\b(sponsor\w*|visas?)\b/.test(text) && !topics.some((topic) => topic.key === "sponsorship")) topics = topics.concat(TOPICS[1].core.test(text) ? [TOPICS[1]] : []);
    const has = (key) => topics.some((topic) => topic.key === key);
    const drop = (...keys) => { topics = topics.filter((topic) => !keys.includes(topic.key)); };

    const citizen = citizenship(text);
    if (citizen) {
      if (has("workAuthorized") && !citizen.loose) citizen.loose = true;
      drop("workAuthorized", "sponsorship");
      if (topics.length) return reject("workStatus", "It asks more than one thing.");
      if (/~/.test(text.slice(text.search(/\b(citizen\w*|residents?|persons?|green card)\b/)))) citizen.hold = "It has a second part.";
      return finish(citizen, null);
    }
    if (has("workVerification")) drop("workAuthorized", "sponsorship");
    if (has("sponsorship") && has("workAuthorized")) {
      // "Will you need sponsorship to be authorized to work?" is only about sponsorship.
      const need = base.search(new RegExp(`\\b${NEED}\\b|\\bsponsor`));
      const auth = base.search(/\b(legal\w*|lawful\w*|authori[sz]\w*|eligib\w*|entitled|right to work|permi\w+)\b/);
      if (auth < 0 || need < auth) drop("workAuthorized");
      else if (/~/.test(text) && !/\b(and|or)\b.*\bsponsor/.test(base)) { drop("sponsorship"); also = [["sponsorship", false]]; text = text.replace(/~(?=[^~]*\b(sponsor|visa))/, ""); }
      else return reject("sponsorship", "It asks about work authorization and sponsorship in one.");
    }
    if (has("relocate") && has("onsite")) drop("onsite");
    if (has("referred")) drop("previouslyEmployed"); // "referred by an employee of Acme"
    if (has("veteran") && /\bdisabled veteran/.test(base)) drop("disability");
    if (topics.length === 2 && has("veteran") && has("armedForces") && / or /.test(base) && !negatives) {
      if (topics.some((topic) => topic.hold.test(base))) return reject("veteran", "It asks for a detail your saved answer does not cover.");
      return { key: "veteran", any: ["veteranAny", "armedForces"], flip: false, form: true };
    }
    if (topics.length === 2 && has("backgroundCheck") && has("drugScreen") && !negatives) {
      if (topics.some((topic) => topic.hold.test(base))) return reject("backgroundCheck", "It asks for a detail your saved answer does not cover.");
      return { key: "backgroundCheck", fact: "backgroundCheck", also: [["drugScreen", true]], flip: false, form: true };
    }
    if (topics.length === 2 && has("over18") && has("workAuthorized") && !negatives && / and /.test(base) && !/\b(under|below|younger|minor)\b/.test(base) && /\b18\b/.test(base)) {
      const auth = topics.find((topic) => topic.key === "workAuthorized");
      if (!auth.hold.test(base) && !COUNTRIES.test(base) && !UNCLEAR.test(text)) return { key: "workAuthorized", fact: "workAuthorized", also: [["over18", true]], flip: false, form: true };
    }
    if (topics.length > 1) return reject(topics[0].key, "It asks more than one thing.");
    if (!topics.length) return found.form ? { key: "", flip: false, form: true } : null;

    const topic = topics[0];
    if (found.statement && topic.asked) return null; // "I consent to...": a consent, not a question
    return finish({ key: topic.key, fact: topic.fact || topic.key, ...(also && { also }) }, topic);

    function finish(meaning, topic) {
      const count = (text.match(/~/g) || []).length;
      const held = (reason) => ({ ...meaning, flip: false, form: true, hold: reason });
      if (meaning.hold) return held(meaning.hold);
      if (found.held) return held(found.held);
      if (NEGATIVE_START.test(String(raw))) return held("\"Aren't you...\" can be answered both ways.");
      if (UNCLEAR.test(text)) return held("It has a condition.");
      if (SECOND.test(text)) return held("It asks more than one thing.");
      if (count > 1) return held("It has more than one negative.");
      // "Are you able to work without relocating?" is not "Are you not able to relocate?".
      if (["relocate", "onsite", "travel", "backgroundCheck", "drugScreen"].includes(meaning.key) && /\b(willing|able|open|work|available|comfortable|start|join)\b.* ~/.test(text)) return held("It has a second part with a negative.");
      if (/\bno longer\b/.test(found.text)) return held("It asks about a change.");
      const out = { ...meaning, flip: count === 1, form: true };
      if (!topic) return out;
      if (topic.hold?.test(base)) return held("It asks for a detail your saved answer does not cover.");
      if (count) {
        // A "not" that comes after the subject belongs to something else.
        const last = topic.word.exec(text);
        const rest = last ? text.slice(last.index + last[0].length) : "";
        if (/~/.test(rest) && !topic.after?.test(rest) && !(topic.key === "sponsorship" && /\bwork\w*\b.*~/.test(text))) return held("It has a second part with a negative.");
      }
      if (topic.strict?.test(base)) out.strict = true;
      if (topic.loose?.test(base)) out.loose = true;
      if (topic.onlyNo) out.onlyNo = true;
      if (topic.soft?.test(base)) out.soft = ["sponsorship", false];
      if (topic.key === "sponsorship") {
        const now = /\b(currently|now|today|presently|at this time|at present)\b/.test(base);
        const later = /\b(future|ever|any time|later|eventually)\b/.test(base);
        if (now !== later) out.strict = true;
      }
      if (topic.countries) {
        const named = COUNTRIES.exec(base.replace(/\bnew mexico\b/g, ""))?.[0];
        if (named && topic.countries === "strict") out.strict = true;
        else if (named) return held("It names another country.");
      }
      if (topic.ages) {
        const ages = [...new Set((base.match(/\b\d\d\b/g) || []).map(Number))];
        if (ages.length > 1 || /\bor (younger|under)\b/.test(base)) return held("It is about another age.");
        const under = /\b(under|below|younger than|less than)\b|\ba( legal)? minor\b/.test(base);
        if (under) out.flip = !out.flip;
        if (ages.length && ages[0] < 18) out.loose = true;
        if (ages.length && ages[0] > 18) out.strict = true;
      }
      if (topic.key === "veteran" && /\bprotected\b/.test(base)) out.fact = "veteranProtected";
      if (topic.key === "previouslyEmployed" && JAH.fieldMap.thirdPartyFirm.test(base)) return held("This asks about working for another firm (an auditor or partner firm).");
      return out;
    }
  }
  const plainKeep = (text) => text.replace(/\s+/g, " ").trim();

  // ---------- 4. your answers ----------

  // Yes, No or null (not saved, "prefer not to say", or more than a Yes or No).
  function truth(key, value) {
    const text = String(value || "").trim();
    if (/\b(but|unless|except|only|if|however)\b/i.test(text)) return null;
    if (/^(yes|y|true)\b/i.test(text)) return true;
    if (/^(no|n|false|none)\b/i.test(text)) return false;
    if (key === "disability") return /^i do(n['’]t| not) have/i.test(text) ? false : /^i have/i.test(text) ? true : null;
    if (key === "hispanic") return /^(i am )?not hispanic/i.test(text) ? false : /^(i am )?hispanic/i.test(text) ? true : null;
    return null;
  }

  function facts(data) {
    const mine = { ...data.profile, ...data.sensitive };
    const out = {};
    for (const topic of TOPICS) out[topic.key] = truth(topic.key, mine[topic.key]);
    const veteran = String(mine.veteran || "").toLowerCase();
    const notAny = out.veteran === false || /\bnot a veteran\b|no military service/.test(veteran);
    const isProtected = /protected veteran/.test(veteran) && !/\bnot\b/.test(veteran);
    out.veteranAny = isProtected || out.veteran === true ? true : notAny || out.armedForces === false ? false : null;
    out.veteranProtected = isProtected ? true : notAny || /not a protected veteran/.test(veteran) ? false : null;
    const status = String(mine.workStatus || "").toLowerCase();
    if (status.trim() && !/\b(or|not|non)\b/.test(status)) {
      out.citizen = /citizen/.test(status);
      out.resident = !out.citizen && /permanent resident|green card/.test(status);
    }
    const country = String(data.profile?.country || "").trim().toLowerCase();
    out.elsewhere = Boolean(country) && !/^(us|usa|u\.s\.a?\.?|united states.*)$/.test(country);
    return out;
  }

  // { value: true | false | null, reason }
  function answer(meaning, have) {
    const none = (reason) => ({ value: null, reason });
    if (meaning.hold) return none(meaning.hold);
    let value;
    if (meaning.any) {
      const list = meaning.any.map((name) => have[name] ?? null);
      value = list.includes(true) ? true : list.includes(null) ? null : false;
    } else value = have[meaning.fact || meaning.key] ?? null;
    if (value === null) return none("");
    for (const [name, wanted] of meaning.also || []) {
      if (have[name] === null || have[name] === undefined) { if (value) return none("It also asks about something you have not answered."); }
      else if (have[name] !== wanted) value = false;
    }
    if (meaning.soft && value && have[meaning.soft[0]] !== meaning.soft[1]) return none("Your sponsorship answer may change this one.");
    if (meaning.key === "workAuthorized" && have.elsewhere) return none("Your country is not the United States, so check which country it means.");
    if (meaning.onlyNo && value) return none("A Yes here needs your own explanation.");
    if ((meaning.strict && value) || (meaning.loose && !value)) return none("It asks for something more exact than your saved answer.");
    return { value: meaning.flip ? !value : value, reason: "" };
  }

  // ---------- 5. options that say more than Yes or No ----------

  // Set by engine.fill() for the question being answered: { value, facts }.
  const now = { says: null };
  const TAIL = /^(yes|no|y|n|true|false)\b[\s,.:;–—-]+(.+)$/i;

  // "Yes, but I will require sponsorship" is not the option for a plain Yes.
  function allows(option) {
    const tail = TAIL.exec(String(option || "").trim())?.[2];
    if (!tail) return true;
    if (/\b(but|however|except|unless|although|only|if|in the future|later|with (a |an )?(visa|sponsor\w*|h ?-?1))\b/i.test(tail)) return false;
    if (!now.says) return true;
    const meaning = read(tail);
    return !meaning?.key || answer(meaning, now.says.facts).value === true;
  }

  // Picks among options such as "Yes, I am authorized" or full sentences. Returns an index or -1.
  function choose(options) {
    if (!now.says) return -1;
    const start = now.says.value ? /^(yes|y|true)\b/i : /^(no|n|false)\b/i;
    const real = options.map((text, index) => ({ text: String(text || "").trim(), index })).filter(({ text }) => text && !/^[\s\-–—.]*((please )?(select|choose)|make a selection|no selection)\b|^[\s\-–—.]*$/i.test(text));
    const same = real.filter(({ text }) => start.test(text));
    if (same.length) {
      const fitting = same.filter(({ text }) => allows(text));
      return fitting.length === 1 ? fitting[0].index : -1;
    }
    // Every option a sentence about you: the one that is true, when all the others are false.
    const judged = real.filter(({ text }) => !/\b(prefer not|wish|decline|declines|choose not|not want)\b/i.test(text)).map(({ text, index }) => {
      const meaning = read(text);
      return { index, value: meaning?.key ? answer(meaning, now.says.facts).value : null };
    });
    const right = judged.filter((item) => item.value === true);
    return right.length === 1 && judged.length > 1 && judged.every((item) => item.value !== null) ? right[0].index : -1;
  }

  // ---------- 6. your own saved questions ----------

  // "Do you not have a CPA?" and a saved "Do you have a CPA?" differ only by the "not".
  function canon(raw) {
    if (NEGATIVE_START.test(String(raw || ""))) return null;
    const text = markNegatives(plain(words(raw)));
    const count = (text.match(/~/g) || []).length;
    if (count > 1) return null;
    if (count && !/^((are|do|did|have|will|would|can|could|were) you|i (am|do|did|have|will|would|can|could|was)) ((currently|now|ever) )?~/.test(text)) return null;
    return { base: text.replace(/~ ?/g, "").replace(/\s+/g, " ").trim(), flip: count === 1 };
  }

  // The answer to `question` from a saved one that only differs by a negative, or "".
  function fromSaved(question, answers) {
    const asked = canon(question);
    if (!asked?.base) return "";
    const found = new Set();
    for (const item of answers) {
      const saved = canon(item.question);
      if (!saved || saved.base !== asked.base) continue;
      const value = String(item.answer).trim();
      if (saved.flip === asked.flip) found.add(value);
      else if (/^(yes|no)$/i.test(value)) found.add(/^yes$/i.test(value) ? "No" : "Yes");
      else return "";
    }
    return found.size === 1 ? [...found][0] : "";
  }

  // A long question in a few words, for the queue page (which also shows the full wording).
  function short(text) {
    const whole = String(text || "").replace(/\s+/g, " ").trim();
    if (whole.length <= 120) return whole;
    const bare = whole.replace(/\s*\([^()]*\)/g, "");
    const asked = (bare.match(/[^.?!:]+\?/g) || []).map((part) => part.trim());
    let best = asked.find((part) => part.length > 12) || bare;
    // "Have you ever been: excluded, ...?": what comes before the colon is part of the question.
    if (/^\p{Ll}/u.test(best)) best = (bare.match(/[^.?!]+\?/g) || []).map((part) => part.trim()).find((part) => part.includes(best)) || best;
    return best.length <= 140 ? best : `${best.slice(0, 137).replace(/\s+\S*$/, "")}...`;
  }

  JAH.questions = { short, read, facts, answer, truth, allows, choose, fromSaved, now, SENSITIVE };
})();
