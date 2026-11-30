"""Privacy report card: plain-language checks with polarity, each backed by exact sentences.

Every check reads sentences, not whole paragraphs, so "We do not sell your data" and "Sharing for ads
may count as a sale" in the same policy are told apart. A check's verdict is one of:
  found    - the policy says the company does it
  denied   - the policy says the company doesn't
  missing  - nothing in the text addresses it (not proof either way)
plus check-specific states for retention and policy changes. Wording-based and deterministic: no model
output enters a verdict, and nothing is generated. Evidence offsets index the submitted text.
"""
import re
from dataclasses import dataclass

VERSION = "1.3.0"
I = re.IGNORECASE

# Negation in the same sentence: "we do not / don't / never / will not ... <verb>".
NOT = r"(?:do(?:es)?\s+not|don['’]?t|doesn['’]?t|never|will\s+not|won['’]t|shall\s+not|(?:have|has)\s+not|cannot)"
# An exception turns a denial back into a yes: "we do not share ... except with our partners".
EXCEPTION = re.compile(r"\b(?:except|unless|other\s+than|apart\s+from|with\s+the\s+(?:\w+\s+)?exceptions?|"
                       r"without\s+your\s+(?:\w+\s+)?(?:consent|permission))\b", I)
# Names of opt-out links ("Do Not Sell or Share My Personal Information") must not read as a denial.
LINK_NAMES = re.compile(r"[\"“']?do\s+not\s+(?:sell|share)(?:\s*(?:or|and|/)\s*(?:sell|share))?\s+my\s+(?:personal\s+)?(?:info(?:rmation)?|data)[\"”']?", I)


@dataclass(frozen=True)
class Check:
    id: str
    title: str
    kind: str              # "risk": found is bad. "right": found is good.
    found: tuple           # Sentence patterns meaning "they do it".
    denied: tuple = ()     # Sentence patterns meaning "they say they don't".
    strip_link_names: bool = False


def _rx(*patterns):
    return tuple(re.compile(p, I) for p in patterns)


DATA = r"(?:data|information|info)"
CHECKS = (
    Check("sale", "Sells your data", "risk", ()),  # Scored by sale() below.
    Check("ads", "Uses your data for targeted ads", "risk",
          _rx(r"\b(?:targeted|interest[- ]based|personali[sz]ed|behaviou?ral|tailored|cross[- ]context)\s+(?:ads|advertis\w*)",
              r"\badvertis\w*\s+(?:partners?|networks?|companies|providers?)\b",
              r"\b(?:share|disclose|provide|sell)\w*\b[^.;]{0,80}\badvertis\w*",
              r"\b(?:ads|advertis\w*)\b[^.;]{0,40}\b(?:based\s+on|tailored\s+to)\s+(?:your|you)\b",
              r"\b(?:direct|show|serve|send|deliver)\w*\s+(?:you\s+)?(?:relevant|personali[sz]ed|tailored|targeted)\s+(?:ads|advertis\w*)"),
          _rx(NOT + r"\s+(?:\w+\s+){0,2}(?:use|share|sell|disclose|show|serve)\b[^.;]{0,60}\b(?:ads|advertis\w*)",
              r"\bno\s+(?:third[- ]party\s+)?(?:ads|advertising)\b",
              r"\bno\s+(?:\w+\s+){0,2}(?:is|are|will\s+be)\s+(?:\w+\s+){0,2}(?:shared|used)\b[^.;]{0,60}\badvertis\w*"),
          strip_link_names=True),
    Check("sharing", "Shares your data with other companies", "risk",
          _rx(r"\b(?:share|disclose|provide|transfer|make\s+available|pass)\w*\b[^.;]{0,100}\b(?:third[- ]part\w*|partners?|affiliates?|vendors?|"
              r"service\s+providers?|other\s+companies|advertisers?|data\s+brokers?)\b",
              r"\b(?:third[- ]part\w*|partners?|advertisers?)\b[^.;]{0,60}\b(?:receive|collect|access)\w*\b[^.;]{0,40}\b" + DATA),
          _rx(NOT + r"\s+(?:\w+\s+){0,2}(?:share|disclose|rent|trade|provide|transfer)\b"),
          strip_link_names=True),
    Check("location", "Collects your location", "risk",
          _rx(r"\b(?:precise|gps|geo-?location|geolocation|location\s+(?:data|information|services)|your\s+location|approximate\s+location)\b",
              # A list of collected details that includes location: "device name, country, location, ...".
              r"(?:,|\band)\s*(?:your\s+)?location\b|\blocation\s*(?:,|\band\b)",
              # Country or city among device and visit details (not "transferred to another country").
              r"\b(?:device|browser|ip\s+address|operating\s+system|time\s+zone|visitors?)\b[^.;]{0,200}\b(?:country|city)\b|"
              r"\b(?:country|city)\b[^.;]{0,200}\b(?:device|browser|ip\s+address|operating\s+system|time\s+zone|visitors?)\b"),
          _rx(NOT + r"\s+(?:\w+\s+){0,2}(?:collect|track|use|store)\w*\b[^.;]{0,40}\blocation\b")),
    Check("delete", "Lets you delete your data", "right",
          _rx(r"\b(?:you\s+(?:can|may|could)|you\s+have\s+the\s+right\s+to|right\s+to|ask\s+us\s+to|request\s+(?:that\s+we\s+)?)(?:[^.;]{0,60})\b(?:delet\w*|eras\w*)\b",
              r"\b(?:request|requests|right)\b[^.;]{0,30}\b(?:deletion|erasure|removal)\b", r"\bdeletion\s+requests?\b",
              r"\byou\s+(?:choose|wish|want|would\s+like)\s+to\b[^.;]{0,50}\b(?:delet|eras|remov)\w*",
              r"\b(?:delet|eras|remov)\w*\b[^.;]{0,60}\byou\s+(?:can|may)\s+(?:submit|make|send)\s+a\s+request\b",
              r"\bwhen\s+you\s+delete\s+your\s+account\b"),
          # "We cannot delete data we are legally required to keep" limits a right; it doesn't refuse one.
          _rx(r"\b(?:cannot|can\s*not|can['’]t|unable\s+to|not\s+able\s+to)\s+(?:\w+\s+){0,3}(?:delete|erase)\b"
              r"(?![^.;]{0,60}\b(?:legal\w*|law|required|obligat\w*|retention)\b)")),
    Check("optout", "Lets you opt out", "right",
          _rx(r"\bopt(?:[- ]?out|ing\s+out)\b", r"\bunsubscribe\b", r"\bwithdraw\s+(?:your\s+)?consent\b",
              r"\bdo\s+not\s+(?:sell|share)(?:\s+or\s+share)?\s+my\b", r"\byour\s+privacy\s+choices\b",
              r"\b(?:turn|switch)\s+off\b[^.;]{0,40}\b(?:ads|advertis\w*|tracking|personali[sz]\w*|location|cookies)\b",
              r"\bobject\s+(?:at\s+any\s+time\s+)?to\s+(?:the\s+|our\s+)?(?:\w+\s+){0,3}processing\b", r"\bright\s+to\s+object\b",
              r"\byou\s+(?:can|may)\s+(?:disable|deactivate|turn\s+off)\b[^.;]{0,40}\b(?:setting|preference|tracking|behavio\w*|analytics|collection)\w*"),
          _rx(r"\b(?:cannot|can['’]t|not\s+able\s+to|unable\s+to)\s+opt[- ]?out\b")),
)

# ---------- Sale: its own rules, measured against the reviewed sale-v1 set (scripts/eval_report_sale.py) ----------

PERSONAL = r"(?:data|information|info|details|e-?mails?|e-?mail\s+address\w*|addresses|names|(?:customer|user|mailing|postal|marketing|subscriber)\s+lists?)"
# "We make money by selling software and hardware", "the buying and selling process": the company's products, not your data.
SELLS_PRODUCTS = r"(?![^.;]{0,40}\b(?:products?|goods|items|merchandise|tickets|software|hardware|apps?|subscriptions?|process)\b)"
SALE_FOUND = _rx(
    r"\b(?:sell|rent)(?:s|ing)?\b" + SELLS_PRODUCTS + r"[^.;]{0,100}\b" + PERSONAL + r"\b",
    r"\b" + PERSONAL + r"\b[^.;]{0,60}\b(?:sold|rented)\b",
    r"\b" + PERSONAL + r"\b[^.;]{0,40}\bwe\s+(?:may\s+)?(?:sell|rent)\b",
    # "may be considered a sale", "may constitute 'sharing' or the 'sale' of", "may qualify as the sale of".
    r"\b(?:constitut\w*|considered|deemed|qualify|qualif\w+\s+as|interpreted\s+as)\b[^.;]{0,120}?[\"“']?\b(?:sales?|selling)\b[\"”']?",
    r"\bsale\s+of\s+(?:your\s+)?personal\b")
# Things that aren't personal data: "we do not sell products to children" is not about your data.
NOT_DATA = r"(?![^.;]{0,40}\b(?:products?|goods|items|merchandise|tickets|services|alcohol|tobacco)\b)"
# A denial about one narrow kind of data is not a denial that they sell your data:
# "we will not sell your phone number", "text opt-in data will not be sold", "we don't sell data of anyone under 16".
# A denial that also names your information broadly ("name, address and phone number") is still a real no.
NARROW_DATA = re.compile(r"\b(?:phone\s+numbers?|text\s+messag\w*|sms|opt-?in\s+(?:data|consent)|health\s+(?:data|information)|"
                         r"sensitive\s+(?:personal\s+)?(?:data|information)|biometric)\b", I)
BROAD_DATA = re.compile(r"\b(?:personal(?:ly)?\s+(?:data|information|identifiable)|your\s+(?:information|data|details)|names?|"
                        r"(?:postal|mailing|home)?\s*address(?:es)?\b(?!\s*(?:book|bar)))", I)
AGE_ONLY = re.compile(r"\b(?:under|younger\s+than|below)\s+(?:the\s+age\s+of\s+)?(?:13|16|18|thirteen|sixteen|eighteen)\b", I)


def _narrow_denial(probe):
    return bool(AGE_ONLY.search(probe) or (NARROW_DATA.search(probe) and not BROAD_DATA.search(probe)))
# "We do not sell for money" or "as the term is commonly understood": a hedged no, so it never outweighs a yes.
HEDGED_DENIAL = re.compile(r"\bfor\s+(?:money|monetary|cash)|\bin\s+exchange\s+for\s+money|\bin\s+the\s+traditional\s+sense|"
                           r"\bas\s+(?:that|the)\s+term\s+is\s+(?:commonly|generally|traditionally)\s+understood", I)
# The user sells something ("if you sell something through us"): not the company selling your data.
USER_SELLS = re.compile(r"\b(?:you|users?|sellers?|merchants?)\s+(?:\w+\s+)?(?:sell|rent)\b", I)
# CCPA tables and headings that list the question rather than answer it: "whether we disclose, sell, or share".
DESCRIBES_SALE = re.compile(r"\bwhether\s+(?:or\s+not\s+)?(?:we|it)\b[^.;]{0,30}\b(?:sell|sold)|\bwe\s+sell\s+to\s*/\s*share\s+with\b", I)
WE_SELL = re.compile(r"\b(?:we|us|our)\b[^.;]{0,25}\b(?:sell|rent)", I)
SALE_DENIED = _rx(
    NOT + r"\s+(?:and\s+will\s+not\s+)?(?:[\w,“”\"']+\s+){0,3}[\"“']?(?:sell|rent)\w*\b" + NOT_DATA,
    r"\bnot\s+(?:based\s+on|from|by)\s+selling\b",
    r"\bno\s+(?:need|reason|intention|plans?)\s+(?:or\s+\w+\s+)?to\s+(?:[\w,]+\s+){0,2}(?:sell|rent)\b",
    r"\b(?:do|does)\s+not\s+have\s+actual\s+knowledge\s+that\s+we\b[^.;]{0,30}\b(?:sell|sold)",
    r"\bnot\s+(?:be\s+|been\s+)?(?:[\w,]+\s+){0,3}(?:sold|rented)\b",
    r"\bnot\s+(?:authori[sz]ed|permitted|allowed)\s+to\s+(?:[\w,]+\s+){0,3}(?:sell|rent)\b",
    r"\b(?:restricted|prohibited)\s+from\s+(?:[\w,]+\s+){0,3}(?:selling|renting)\b",
    r"\bnot\s+(?:the|our)\s+policy\b[^.;]{0,40}\bto\s+(?:sell|rent)\b",
    r"\b(?:no|none\s+of\s+(?:the|your))\s+(?:\w+\s+){0,3}(?:information|data)\b[^.;]{0,60}\b(?:will|is|are|shall)\s+(?:be\s+)?(?:\w+\s+){0,2}(?:sold|rented)\b",
    r"\bnot\s+in\s+the\s+business\s+of\s+selling\b", r"\b(?:have|has)\s+not\s+sold\b")
# After a denial: exceptions that still mean "no sale" (a payment processor, the law) versus ones that open the door.
# "Except as described in this policy": the exceptions are somewhere else, so it isn't a plain no.
ELSEWHERE = re.compile(r"\b(?:as|where)\s+(?:\w+\s+)?(?:described|outlined|explained|set\s+(?:forth|out)|stated|provided|noted|"
                       r"disclosed|listed|detailed)\b|\bexceptions?\s+(?:that\s+)?(?:we\s+)?(?:explain|describe|list)\w*\b|\bbelow\b", I)
CONSENT = re.compile(r"\b(?:consent|permission|opt(?:s|ed)?[- ]?in|you\s+(?:agree|choose|direct|ask|authori[sz]e))\b", I)
HARMLESS = re.compile(r"\b(?:service\s+providers?|payment|credit\s+card|process\w*|vendors?|contractors?|agents?|law|legal\w*|"
                      r"required|court|subpoena|affiliat\w*|subsidiar\w*|internal\w*)\b", I)
# "If we are acquired, your information may be among the transferred assets": in nearly every policy, and not a sale.
BUSINESS = re.compile(r"\b(?:merg(?:er|ed|e)|acquisition|acquired\s+by|bankrupt\w*|insolvenc\w*|reorgani[sz]ation|divestiture|"
                      r"change\s+(?:in|of)\s+(?:ownership|control)|corporate\s+(?:transaction|structure|change)|business\s+transfers?|"
                      r"(?:sale|transfer)\s+of\s+(?:all|some|part|a\s+portion|substantially)|(?:transferred|business)\s+assets|"
                      r"among\s+the\s+(?:transferred\s+)?assets|(?:buy|sell)\s+(?:or\s+(?:buy|sell)\s+)?(?:various|certain|some|all)?\s*"
                      r"(?:of\s+(?:our|its)\s+)?(?:assets|business(?:es)?|stores|units))\b", I)


def _exception_kind(phrase):
    """What an exception to "we don't sell" amounts to: consent, harmless (still no sale), elsewhere, or open."""
    if CONSENT.search(phrase):
        return "consent"
    if ELSEWHERE.search(phrase):
        return "exceptions"
    return "denied" if HARMLESS.search(phrase) else "found"


def sale(sents):
    found, denied, exceptions, consent, transfer = [], [], [], [], []
    for seg, a, b, text in sents:
        evidence = _evidence(seg, a, b, text)
        if BUSINESS.search(text):
            transfer.append(evidence)
            continue
        probe = LINK_NAMES.sub(" ", text)
        denial = next((m for rx in SALE_DENIED for m in [rx.search(probe)] if m), None)
        if denial and (_narrow_denial(probe) or HEDGED_DENIAL.search(probe)):
            # A no about phone numbers or minors, or a no "for money": not a general no. A yes elsewhere still counts.
            if any(rx.search(probe[denial.end():]) for rx in SALE_FOUND):
                found.append(evidence)
            continue
        if denial:
            before, after = probe[:denial.start()], probe[denial.end():]
            late, early = EXCEPTION.search(after), EXCEPTION.search(before)
            # An exception after the denial runs to the end of the sentence; one before it ends at the denial.
            kind = (_exception_kind(after[late.start():]) if late else
                    _exception_kind(before[early.start():]) if early else "denied")
            {"found": found, "denied": denied, "exceptions": exceptions, "consent": consent}[kind].append(evidence)
        elif (any(rx.search(probe) for rx in SALE_FOUND) and not (USER_SELLS.search(probe) and not WE_SELL.search(probe))
              and not DESCRIBES_SALE.search(probe)):
            found.append(evidence)
    if found:
        return _verdict("sale", "found", found, denied + consent)
    if denied:
        return _verdict("sale", "denied", denied, transfer)
    if exceptions:
        return _verdict("sale", "exceptions", exceptions, transfer)
    if consent:
        return _verdict("sale", "consent", consent, transfer)
    if transfer:
        return _verdict("sale", "transfer", transfer)
    return _verdict("sale", "missing", [])


RETAIN = re.compile(r"\b(?:retain\w*|retention|keep|keeps|kept|store|stored|storage\s+period|delete[sd]?|deletion|purge[sd]?)\b", I)
# "In the 12 months prior to ..." is a reporting window (CCPA disclosures), not how long data is kept.
LOOKBACK = re.compile(r"\b(?:in|during|over|for)\s+the\s+(?:past|prior|preceding|last|previous)\s+(?:\w+\s+){0,2}(?:months?|years?)\b|"
                      r"\b(?:\d+|twelve)\s*(?:\(\d+\)\s*)?months?\s+(?:prior|preceding|before)\b", I)
RESPONSE = re.compile(r"\b(?:respond|response|reply|replies|process\s+your\s+request)\b", I)
PERIOD = re.compile(r"\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|eighteen|twenty[- ]four|thirty|sixty|ninety)"
                    r"\s*(?:\(\d+\)\s*)?(?:days?|weeks?|months?|years?)\b", I)
FOREVER = re.compile(r"\b(?:indefinitely|forever|permanently|without\s+(?:a\s+)?time\s+limit|for\s+an\s+(?:unlimited|indefinite)\s+(?:time|period))\b", I)
# "Permanently delete", "erased forever", "it's gone forever": about deleting, the opposite of keeping.
# "Stored permanently in the memory of the device": the device, not the company.
NOT_KEEPING = re.compile(r"\b(?:permanently|forever|irreversibly)\s+(?:and\s+\w+\s+)?(?:delet|eras|remov|destroy|purg|anonymi[sz])\w*|"
                         r"\b(?:delet|eras|remov|destroy|purg)\w*\b[^.;]{0,30}\b(?:permanently|forever)\b|\bgone\s+forever\b|"
                         r"\b(?:stored|kept|saved)\s+permanently\s+(?:on|in)\b[^.;]{0,30}\bdevice\b", I)
VAGUE = re.compile(r"\b(?:as\s+long\s+as|for\s+the\s+(?:period|time)\s+(?:necessary|needed|required)|no\s+longer\s+than\s+(?:is\s+)?necessary|"
                   r"as\s+(?:needed|necessary|required)|until\s+(?:you|it\s+is\s+no\s+longer)|where\s+necessary|"
                   r"depends?\s+on\s+(?:different\s+|several\s+|various\s+)?(?:factors|criteria)|"
                   r"(?:length|amount)\s+of\s+time\s+we\s+need|determine\s+the\s+(?:appropriate\s+)?retention\s+period)\b", I)
# Not retention periods: ages ("users under 18 years of age") and cookie lifetimes ("persistent for 2 weeks").
AGE = re.compile(r"\b\d+\s*(?:\(\d+\)\s*)?years?\s+(?:of\s+age|old)\b|\bage\s+of\s+\d+|\b(?:under|over|younger\s+than|older\s+than)\s+\d+\b", I)
COOKIE_LIFE = re.compile(r"\bcookies?\b[^.;]{0,300}\b(?:persistent|expires?|sessional|session)\b|"
                         r"\b(?:persistent|expires?)\b[^.;]{0,300}\bcookies?\b", I)
CHANGE = re.compile(r"\b(?:chang\w*|updat\w*|modif\w*|revis\w*|amend\w*)\b", I)
POLICY = re.compile(r"\b(?:policy|policies|statement|notice|terms)\b", I)
NOTIFY = re.compile(r"\b(?:notify|notifying|inform|email|e-mail|alert|contact)\w*\s+(?:you|users|registered\s+users|members)\b|"
                    r"\b(?:prior|advance|prominent|reasonable\s+prior)\s+notice\b|\bnotice\s+(?:to\s+you|by\s+email)\b|"
                    r"\bask\s+for\s+your\s+consent\b|\blet\s+you\s+know\b|\bnotified\s+to\s+you\b|\balert\s+you\b|"
                    r"\b(?:by|via)\s+(?:sending\s+you\s+an?\s+)?(?:e-?mail|in-app|push\s+notification|a\s+notification)\b|"
                    r"\bsend(?:ing)?\s+you\s+(?:an?\s+)?(?:e-?mail|notification|notice)\b|"
                    # A notice on the website itself is a banner (rule C): "provide a notice on our website".
                    r"\b(?:provide|post|place|display)\w*\s+(?:a\s+|an\s+)?(?:\w+\s+)?notice\s+(?:on|in|through)\s+(?:our|the)\s+(?:website|site|services|app)\b", I)
# A notice that is only possible, only legal boilerplate, or only the updated date on the page: still "posted only".
WEAK_NOTICE = re.compile(r"\b(?:may|might|can)\s+(?:also\s+)?(?:elect\s+to\s+|choose\s+to\s+)?(?:provide|send|notify|give|post|inform)\b|"
                         r"\bin\s+some\s+cases\b|\bwhere\s+(?:expressly\s+)?required\s+by\s+(?:applicable\s+)?(?:\w+\s+)?laws?\b|"
                         r"\bif\s+possible\b|\battempt\s+to\b|\bnotif\w*\s+you\s+by\s+(?:updating|revising|changing|posting)\b|"
                         r"\b(?:providing|provide)\s+any\s+notice\s+required\b|"
                         # "We will notify you here", "inform you in a revised version": the page itself, nobody is told.
                         r"\b(?:notify|inform)\s+you\s+here\b|\b(?:inform|notify)\s+you\b[^.;]{0,40}\bin\s+(?:a|the)\s+revised\s+version\b|"
                         # "Take appropriate measures to inform you": no channel named (decision F).
                         r"\bappropriate\s+(?:measures|steps|means)\s+to\s+(?:inform|notify)\b", I)
# The policy says it can change, with no notice described: the reader is never told (rule C).
POSTED = re.compile(r"\b(?:we|us)\b[^.;]{0,30}\b(?:may|will|can|reserve\s+the\s+right\s+to)\b[^.;]{0,40}\b(?:chang|updat|modif|revis|amend)\w*|"
                    r"\b(?:revise|update|change)\s+the\s+(?:[\"“']?(?:last\s+)?(?:updated|effective|revised)[\"”']?\s+)?date\b|"
                    r"\b(?:effective|take\s+effect)\b[^.;]{0,30}\b(?:post|publish)\w*\b|\bpost(?:ing)?\s+(?:the\s+)?(?:revised|updated|new)\b|"
                    # Passive: "this policy may be updated", "our policies might change or be edited".
                    r"\b(?:policy|policies|notice|statement)\s+(?:may|might|will|can|could)\s+(?:\w+\s+)?(?:change|be\s+(?:updated|changed|edited|modified|revised|amended))\b|"
                    r"\bnew\s+version\s+will\s+be\s+(?:published|posted)\b|\bwe\s+(?:may|might)\s+make\s+changes\b", I)
SILENT_CHANGE = re.compile(r"\bwithout\s+(?:prior\s+|advance\s+|any\s+)?(?:notice|notifying|notification)\b|"
                           r"\b(?:continued|continuing)\s+use\b[^.;]{0,100}\b(?:accept\w*|agree\w*|consent\w*|acknowledg\w*|bound)\b", I)

# What each verdict means for the reader. tone: bad / good / unknown.
VERDICTS = {
    "sale": {"found": ("bad", "Yes, or it may count as a sale", "Your information can go to other companies in exchange for money or other value. In several US states you can tell them to stop."),
             "denied": ("good", "Says they don't", "The policy states they don't sell your information."),
             "exceptions": ("unknown", "Says they don't, with exceptions", "They say they don't sell, except in cases described elsewhere in the policy. Read those cases in the full breakdown."),
             "consent": ("good", "Only if you agree", "They say they won't sell your information unless you give permission."),
             "transfer": ("unknown", "Only if the company is sold", "They don't describe selling your data, but it would go to a new owner if the company is sold or merged. Almost every policy says this."),
             "missing": ("unknown", "Not mentioned", "The policy doesn't say either way. Look for a “Do Not Sell” link or ask them.")},
    "ads": {"found": ("bad", "Yes", "What you do is used to choose the ads you see, often with help from ad companies."),
            "denied": ("good", "Says they don't", "The policy says your data isn't used for targeted ads."),
            "missing": ("unknown", "Not mentioned", "No mention of targeted ads in the text you pasted.")},
    "sharing": {"found": ("bad", "Yes", "Other companies get some of your information. Who matters: advertisers and data brokers are a bigger deal than a payment processor."),
                "denied": ("good", "Says they don't", "The policy says your information stays with them."),
                "missing": ("unknown", "Not mentioned", "The policy doesn't say who else gets your data.")},
    "location": {"found": ("bad", "Yes", "They know roughly, or exactly, where you are."),
                 "denied": ("good", "Says they don't", "The policy says they don't collect your location."),
                 "missing": ("unknown", "Not mentioned", "No mention of location data.")},
    "delete": {"found": ("good", "Yes", "You can ask them to delete your information."),
               "denied": ("bad", "Says you can't", "The policy limits or refuses deletion."),
               "missing": ("unknown", "Not mentioned", "The policy doesn't say you can delete your data. Depending on where you live, you may still have that right.")},
    "optout": {"found": ("good", "Yes", "You can turn some of this off. The steps are under “Your steps”."),
               "denied": ("bad", "Says you can't", "The policy says you can't opt out."),
               "missing": ("unknown", "Not mentioned", "No opt-out described in the text you pasted.")},
    "retention": {"forever": ("bad", "Keeps some data indefinitely", "Some of your data may never be deleted."),
                  "limit": ("good", "States a time limit", "They say how long they keep your data."),
                  "mixed": ("unknown", "Time limit for some data only", "Some data has an end date; the rest is kept “as long as necessary”, which they decide."),
                  "vague": ("unknown", "No clear time limit", "“As long as necessary” means they decide how long. No end date is given."),
                  "missing": ("unknown", "Not mentioned", "The policy doesn't say how long your data is kept.")},
    "changes": {"silent": ("bad", "Can change it without telling you", "They can change the rules, and keeping on using the service counts as agreeing."),
                "notify": ("good", "Yes, they'll tell you", "You'll be notified before important changes."),
                "missing": ("unknown", "Not mentioned", "The policy doesn't say how you'll hear about changes.")},
}
TITLES = {"retention": "Says how long it keeps your data", "changes": "Tells you before the policy changes"}
ORDER = ("sale", "ads", "sharing", "location", "retention", "delete", "optout", "changes")


# Pasted page source: block tags end a line, so a heading never runs into the next sentence.
BLOCK_TAG = re.compile(r"</?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|table|section|article|header|footer|nav|main|aside|"
                       r"blockquote|dt|dd|dl|hr|body|html|head|title)\b[^<>]{0,400}>", I)
SENTENCE_BREAK = re.compile(r"(?<=[.!?])[\"”')\]]*\s+(?=[\"“(\[]?[A-Z0-9•\-])|\n+")


def sentences(segments):
    """Yield (segment, start, end, text) for each sentence, offsets into the submitted text.

    Boundaries are found on a same-length copy where block tags read as line breaks; the yielded
    text is always the exact submitted slice, so quotes still match what the user pasted.
    """
    for seg in segments:
        text, cursor = seg["text"], 0
        layout = BLOCK_TAG.sub(lambda m: "\n" * len(m.group()), text) if "<" in text else text
        for brk in SENTENCE_BREAK.finditer(layout):
            yield from _piece(seg, text, cursor, brk.start(), layout)
            cursor = brk.end()
        yield from _piece(seg, text, cursor, len(text), layout)


def _piece(seg, text, a, b, layout=None):
    layout = text if layout is None else layout
    while a < b and layout[a].isspace():
        a += 1
    while b > a and layout[b - 1].isspace():
        b -= 1
    if b - a > 3:
        yield seg, seg["start"] + a, seg["start"] + b, text[a:b]


def _evidence(seg, start, end, text):
    return {"segment_id": seg["id"], "start": start, "end": end, "text": text}


def _unique(evidence):
    seen = set()
    return [e for e in evidence if not (e["text"] in seen or seen.add(e["text"]))]


def _verdict(check_id, state, evidence, counter=()):
    tone, label, meaning = VERDICTS[check_id][state]
    evidence, counter = _unique(evidence), _unique(counter)
    check = next((c for c in CHECKS if c.id == check_id), None)
    return {"id": check_id, "title": check.title if check else TITLES[check_id], "state": state, "tone": tone,
            "label": label, "meaning": meaning, "evidence": list(evidence)[:3], "evidence_count": len(evidence),
            "counter": list(counter)[:2]}


def run_check(check, sents):
    found, denied = [], []
    for seg, a, b, text in sents:
        probe = LINK_NAMES.sub(" ", text) if check.strip_link_names else text
        if any(p.search(probe) for p in check.denied):
            (found if EXCEPTION.search(probe) else denied).append(_evidence(seg, a, b, text))
        elif any(p.search(probe) for p in check.found):
            found.append(_evidence(seg, a, b, text))
    if found:
        return _verdict(check.id, "found", found, denied)
    return _verdict(check.id, "denied", denied) if denied else _verdict(check.id, "missing", [])


def retention(sents):
    hits = {"forever": [], "limit": [], "vague": []}
    for seg, a, b, text in sents:
        if not RETAIN.search(text) or RESPONSE.search(text):
            continue
        kept = NOT_KEEPING.sub(" ", text)
        if FOREVER.search(kept) and not re.search(NOT + r"\b[^.;]{0,40}\b(?:indefinitely|forever|permanently)", kept, I):
            hits["forever"].append(_evidence(seg, a, b, text))
        elif PERIOD.search(AGE.sub(" ", LOOKBACK.sub(" ", text))) and not COOKIE_LIFE.search(text):
            hits["limit"].append(_evidence(seg, a, b, text))
        elif VAGUE.search(text):
            hits["vague"].append(_evidence(seg, a, b, text))
    if hits["forever"]:
        return _verdict("retention", "forever", hits["forever"], hits["limit"] + hits["vague"])
    if hits["limit"] and hits["vague"]:
        return _verdict("retention", "mixed", hits["limit"], hits["vague"])
    for state in ("limit", "vague"):
        if hits[state]:
            return _verdict("retention", state, hits[state])
    return _verdict("retention", "missing", [])


def changes(sents):
    silent, notify, posted = [], [], []
    # "We may change this policy. We will notify you of any changes.": the second sentence doesn't name the policy,
    # so a notice sentence also counts when one of the two sentences before it is about changing the policy.
    # (Sentences, not paragraphs: a paste with no blank lines is one long paragraph.)
    about_policy = [bool(CHANGE.search(t) and POLICY.search(t)) for _, _, _, t in sents]
    for i, (seg, a, b, text) in enumerate(sents):
        follows = any(about_policy[j] and sents[j][0]["id"] == seg["id"] for j in range(max(0, i - 2), i))
        if not (CHANGE.search(text) and (POLICY.search(text) or (follows and NOTIFY.search(text)))):
            continue
        if SILENT_CHANGE.search(text):
            silent.append(_evidence(seg, a, b, text))
        elif NOTIFY.search(text) and not WEAK_NOTICE.search(text):
            notify.append(_evidence(seg, a, b, text))
        elif NOTIFY.search(text) or WEAK_NOTICE.search(text) or POSTED.search(text):
            posted.append(_evidence(seg, a, b, text))
    if silent:
        return _verdict("changes", "silent", silent, notify)
    if notify:
        return _verdict("changes", "notify", notify)
    # Changes are described but nobody is told directly: the same as changing it without telling you.
    return _verdict("changes", "silent", posted) if posted else _verdict("changes", "missing", [])


# ---------- "What you can do": links, addresses and settings the policy itself gives ----------

URL = re.compile(r"\b(?:https?://|www\.)[^\s<>\"'()\[\]]+[^\s<>\"'()\[\].,;:!?]", I)
EMAIL = re.compile(r"\b[\w.+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b")
SETTINGS = re.compile(r"\b(?:Settings|Preferences|Account|Privacy|Profile)(?:\s*(?:>|›|→|»)\s*[A-Z][\w&' -]{1,30}?(?=\s*(?:>|›|→|»|[,.;)]|\s+(?:and|or|to|in|on|page|menu|tab|section)\b|$)))+")
NAMED_LINK = re.compile(r"[\"“]?(?:Do\s+Not\s+Sell(?:\s+or\s+Share)?\s+My\s+Personal\s+Information|Your\s+Privacy\s+Choices|Limit\s+the\s+Use\s+of\s+My\s+Sensitive\s+Personal\s+Information)[\"”]?", I)
ACTION_KINDS = (
    ("optout", "Opt out of ads, sale or sharing",
     re.compile(r"\bopt(?:[- ]?out|ing\s+out)\b|\bdo\s+not\s+(?:sell|share)\b|\bunsubscribe\b|\badvertis|\bcookie|\bwithdraw\s+(?:your\s+)?consent|\bprivacy\s+choices\b|\bmarketing\b", I)),
    ("rights", "Get a copy of your data, or have it deleted",
     re.compile(r"\bdelet|\beras|\baccess\b|\bcopy\b|\bcorrect|\bportab|\brights?\b|\brequest", I)),
    ("contact", "Ask their privacy team a question",
     re.compile(r"\bprivacy\b|\bdata\s+protection\b|\bquestions?\b|\bcontact\b|\bconcerns?\b|\bcomplain", I)),
)


def actions(sents):
    found, seen = [], set()
    for seg, a, b, text in sents:
        targets = []
        for m in URL.finditer(text):
            value = m.group()
            targets.append({"kind": "url", "value": value if value.lower().startswith("http") else "https://" + value})
        targets += [{"kind": "email", "value": m.group()} for m in EMAIL.finditer(text)]
        targets += [{"kind": "settings", "value": m.group().strip()} for m in SETTINGS.finditer(text)]
        targets += [{"kind": "named_link", "value": m.group().strip("\"“” ")} for m in NAMED_LINK.finditer(text)]
        if not targets:
            continue
        kind = next(((k, title) for k, title, rx in ACTION_KINDS if rx.search(text)), None)
        if kind is None:
            continue
        fresh = [t for t in targets if (kind[0], t["value"].lower()) not in seen]
        if not fresh:
            continue
        seen.update((kind[0], t["value"].lower()) for t in fresh)
        found.append({"type": kind[0], "title": kind[1], "targets": fresh[:3], "evidence": _evidence(seg, a, b, text)})
    rank = {k: i for i, (k, _, _) in enumerate(ACTION_KINDS)}
    found.sort(key=lambda x: rank[x["type"]])
    return found[:6]


def policy_title(segments):
    """The first paragraph when it reads like a heading, e.g. "Pigeonpost Privacy Policy"."""
    if not segments:
        return None
    first = segments[0]["text"].strip()
    if len(first) <= 90 and "\n" not in first and not first.endswith((".", ":", ";")) and re.search(r"\b(?:privacy|policy|notice|statement)\b", first, I):
        return first
    return None


# ---------- Plan: which practices apply, and which the policy itself lets you switch off ----------

# Whether a verdict means the practice applies to you (True), doesn't (False) or isn't settled by the text (None).
# Stated as fact, not judgment: the reader decides what matters through their own priorities.
APPLIES = {
    "sale": {"found": True, "denied": False, "consent": False},
    "ads": {"found": True, "denied": False},
    "sharing": {"found": True, "denied": False},
    "location": {"found": True, "denied": False},
    "retention": {"forever": True, "vague": True, "mixed": True, "limit": False},
    "delete": {"denied": True, "found": False},
    "optout": {"denied": True, "found": False},
    "changes": {"silent": True, "notify": False},
}
# How each practice reads when it applies, for the decision summary.
CONCERN = {
    "sale": "Can sell your data", "ads": "Uses your data for targeted ads", "sharing": "Shares your data with other companies",
    "location": "Collects your location", "retention": "Sets no end date for keeping your data", "delete": "Limits deleting your data",
    "optout": "Says you can't opt out", "changes": "Can change the policy without telling you",
}
# Which kinds of step can switch each practice off. "request" steps are emails to the policy's privacy address.
REMEDIES = {
    "sale": ("optout_link", "request_optout"),
    "ads": ("optout_link", "request_optout"),
    "sharing": ("optout_link", "request_optout"),
    "location": ("tip_location",),
    "retention": ("rights_link", "request_delete"),
}
NOTES = {
    "sharing": "Usually only partly: companies that run the service for them still get your data.",
    "location": "General advice for any app, not something this policy says.",
    "retention": "Deleting your data, or your account, is the way to put an end date on it.",
}


def _privacy_email(found_actions):
    """The policy's privacy address: from a rights or opt-out sentence first, then any contact sentence."""
    rank = {"rights": 0, "optout": 1, "contact": 2}
    emails = [(rank[a["type"]], "privacy" not in t["value"].lower(), t["value"])
              for a in found_actions for t in a["targets"] if t["kind"] == "email"]
    return min(emails)[2] if emails else None


def steps(checks, found_actions):
    """Concrete things to do, each traceable to the policy (or marked as general advice)."""
    by_id = {c["id"]: c for c in checks}
    out = []
    for a in found_actions:
        kind = {"optout": "optout_link", "rights": "rights_link"}.get(a["type"])
        if not kind:
            continue
        for t in a["targets"]:
            if t["kind"] == "email":
                continue  # Emails become pre-written requests below.
            title = (f"Use “{t['value']}” on their website" if t["kind"] == "named_link" else
                     f"Change it in {t['value']}" if t["kind"] == "settings" else
                     "Open the opt-out link the policy gives" if kind == "optout_link" else "Open the request link the policy gives")
            out.append({"id": f"{kind}-{len(out)}", "kind": kind, "title": title, "target": t,
                        "source": "policy", "segment_id": a["evidence"]["segment_id"]})
    email = _privacy_email(found_actions)
    if email:
        wants_optout = any(APPLIES[i].get(by_id[i]["state"]) for i in ("sale", "ads", "sharing"))
        if wants_optout:
            out.append({"id": "request_optout", "kind": "request_optout", "template": "optout", "to": email, "source": "policy",
                        "title": "Ask them to stop selling or sharing your data"})
        out.append({"id": "request_delete", "kind": "request_delete", "template": "delete", "to": email, "source": "policy",
                    "title": "Ask them to delete your data"})
        out.append({"id": "request_access", "kind": "request_access", "template": "access", "to": email, "source": "policy",
                    "title": "Ask for a copy of your data"})
    if by_id["location"]["state"] == "found":
        out.append({"id": "tip_location", "kind": "tip_location", "source": "general",
                    "title": "Turn off location access for this app or site",
                    "detail": "On your phone: Settings › Privacy › Location. In your browser: the site's permissions (lock icon)."})
    return out


def concerns(checks, plan_steps):
    """Each practice that applies: can the policy's own steps switch it off, or does it come with the service?"""
    out = []
    for c in checks:
        if not APPLIES[c["id"]].get(c["state"]):
            continue
        fixes = [st["id"] for st in plan_steps if st["kind"] in REMEDIES.get(c["id"], ())]
        out.append({"id": c["id"], "title": CONCERN[c["id"]], "fixable": bool(fixes), "steps": fixes, "note": NOTES.get(c["id"]) if fixes else None})
    return out


def company_name(title):
    """"Pigeonpost Privacy Policy (fictional sample)" -> "Pigeonpost"; None when there's no title."""
    if not title:
        return None
    title = re.sub(r"[\x00-\x1f\x7f]", " ", title)  # Control characters (a stray NUL from a pasted file) never reach the name.
    name = re.split(r"\s[:|–—-]\s|:", re.sub(r"\(.*?\)", " ", title))[0]
    name = re.sub(r"\b(?:online\s+|global\s+|consumer\s+|customer\s+)?(?:privacy|data\s+protection|cookie)\s+(?:policy|notice|statement)\b|"
                  r"\b(?:policy|notice|statement)\b", " ", name, flags=I)
    name = re.sub(r"['’]s\b", "", re.sub(r"\s+", " ", name)).strip(" ,.")
    return name or None


def build_report(segments):
    sents = list(sentences(segments))
    by_id = {c.id: run_check(c, sents) for c in CHECKS if c.found}
    by_id["sale"] = sale(sents)
    by_id["retention"], by_id["changes"] = retention(sents), changes(sents)
    checks = [by_id[i] for i in ORDER]
    for c in checks:
        c["applies"] = APPLIES[c["id"]].get(c["state"])
    tally = {tone: sum(c["tone"] == tone for c in checks) for tone in ("bad", "good", "unknown")}
    found_actions = actions(sents)
    plan_steps = steps(checks, found_actions)
    title = policy_title(segments)
    return {"version": VERSION, "title": title, "company": company_name(title), "checks": checks, "tally": tally,
            "actions": found_actions, "steps": plan_steps, "concerns": concerns(checks, plan_steps),
            "limitation": "Wording-based checks, not legal advice. A verdict is only as good as the text you pasted: "
                          "paraphrases, exceptions and missing sections can change it. Read the quoted sentence."}
