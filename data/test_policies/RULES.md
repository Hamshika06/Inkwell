# Test set labelling rules

Read the whole policy, then answer all 8 questions. For each answer, copy the proof
sentence exactly from the .txt file (no rewording). For "Not mentioned", leave the proof empty.

## The 8 questions and the allowed answers

| # | Question | Allowed answers |
|---|---|---|
| 1 | Sells your data | Yes / Says they don't / Says they don't, with exceptions / Only if you agree / Only if the company is sold / Not mentioned |
| 2 | Uses your data for targeted ads | Yes / Says they don't / Not mentioned |
| 3 | Shares your data with other companies | Yes / Says they don't / Not mentioned |
| 4 | Collects your location | Yes / Says they don't / Not mentioned |
| 5 | Says how long it keeps your data | Keeps some data indefinitely / States a time limit / Time limit for some data only / No clear time limit / Not mentioned |
| 6 | Lets you delete your data | Yes / Says you can't / Not mentioned |
| 7 | Lets you opt out | Yes / Says you can't / Not mentioned |
| 8 | Tells you before the policy changes | Yes, they'll tell you / Can change it without telling you / Not mentioned |

## Rules for tricky cases

1. Selling means giving data for money **or anything of value**. "In exchange for", "may be
   considered a sale", and "sharing for cross-context behavioural advertising" (California's
   wording) all count as Yes.
2. Describing a right is not a sale. "You have the right to opt out of the sale of your
   information" doesn't say they sell. Answer Q1 from other sentences; it does count for Q7.
3. A merger or acquisition clause alone ("if we are acquired, your data may transfer") is
   "Only if the company is sold", not Yes.
4. "As long as necessary" with no end date is "No clear time limit". If some data has an end
   date and the rest doesn't, it's "Time limit for some data only".
5. Cookies or pixels used for ads count as targeted ads (Q2 Yes).
6. Sharing with service providers (payment, hosting, delivery) counts as sharing (Q3 Yes).
7. A "Do Not Sell or Share" link counts as an opt-out (Q7 Yes).

## Team decisions (agreed by everyone before labelling)

A. The policy says both Yes and No for the same question: the riskier answer wins. Put the
   other sentence in the note.
B. A right applies only to some people: answer Yes and add the note "region: california"
   (or "region: eu_uk" / "region: us_states").
C. "Changes posted on this page" with no other notice: "Can change it without telling you".
   Answer "Yes, they'll tell you" only for an email, in-app message or banner.
D. The proof needs two sentences: put the main one in proof and the other in the note.
E. Location from IP address only: answer Yes and add the note "approximate only".
J. Data kept "unless and until you ask us to delete it" (Shopify template; P55 Brooklinen,
   P57 Ugmonk): "No clear time limit", not "Keeps some data indefinitely". Use "indefinitely"
   only when the policy says indefinitely, forever or permanently (P48 Panic). Decided by
   Hamshika, 2026-11-28.

## Decisions still open (agree before tagging test-set-v1)

These cases came up while labelling. Each is labelled one way for now; the team should
confirm or change it, add the rule above as F–I, and fix the affected rows.

F. "Will notify you" of changes with no email, in-app message or banner named
   (P01 Ulta, P29 AccuWeather, P32 Zillow, P38 Dropbox). Currently: "Yes, they'll tell you".
   "Appropriate measures" with no channel (P18 Peloton, P39 Letterboxd) is currently
   "Can change it without telling you".
G. Data deleted a fixed time after you close your account, but kept while the account is
   open. Currently mixed: P19 Lose It! "States a time limit"; P20 Nike, P38 Dropbox, P40 Bumble
   "Time limit for some data only"; P17 Strava, P24 Vimeo "No clear time limit".
H. No sale statement, but ad data is shared with partners (P06 Uber, P18 Peloton, P24 Vimeo,
   P37 Substack, P39 Letterboxd). Settled for policies with a merger clause: rule 3 applies,
   so these (and P17 Strava) are "Only if the company is sold", like P10 Deezer. Still open:
   should ad-partner sharing itself count as a sale (Yes)?
I. A deletion right only for one group of users, such as teen accounts (P33 Venmo).
   Currently: "Not mentioned".

## How the labels were made

Labels were AI-drafted and then checked against the policy text by the person in
labelled_by. ai_changed = yes if the checker changed the answer or proof, no if they kept
it, unknown if they don't remember.

## Labelling sheet columns

The finished labels are in labels.csv:

policy_id, company, policy_file, question_id, question, answer, proof, note, labelled_by, ai_changed

Run `python scripts/check_test_labels.py` after any edit. It checks every answer is
allowed and every proof is copied exactly from text/Pxx.txt.

## Training overlap

Ten test companies (Netflix, Shein, Telegram, Discord, Strava, Nike, Vimeo, Quizlet,
Zillow, Dropbox) also appear in the GoPPC training data. Train on
data/final_combined_fivecls_data_noleak/, made by `python scripts/remove_test_overlap.py`,
not on the original combined folder.

## Small-company slice (P41–P60)

Twenty policies from small companies: indie software (Plausible, Fathom, Buttondown, Pinboard,
Kagi, Mullvad, Overcast, Panic, Omni Group, Cultured Code, Simple Analytics, Ghost, Flexibits,
Carrd) and small Shopify stores (Death Wish Coffee, Tattly, Brooklinen, Ugmonk, Chubbies) plus
Bellroy. Label them with the same rules into labels.csv.

P56–P60 are held back: do not look at the report card's answers on them while fixing rules.
Score them only at the end, to get an honest number for policies the rules weren't tuned on.

Labels: P41–P55 in `labels_small_draft.csv`, P56–P60 in `labels_holdout_draft.csv`. Drafted by
AI and checked by Hamshika (2026-11-28); only the two decision-J rows were changed. Report 1.3.0
scored 0.80 on P56–P60 (baseline 0.82), against 0.95 on P41–P55, which the rules were tuned on. Don't fix rules from the P56–P60 errors; once they're
used for fixing, collect a new held-back set.

## Hidden set v2 (P61–P70)

Ten more small companies, collected 2026-11-28 for an honest before/after test of the
retention and changes model: Obsidian, Standard Notes, Transistor, Ko-fi (small apps);
Fishwife, Fly By Jing, Brightland (small Shopify stores); Salt & Straw, Philz Coffee,
Tartine Bakery (local food businesses). None appears in the training data (checked with
`remove_test_overlap.py`'s matcher). Pura Vida was dropped because its page is Vera Bradley's
corporate policy, and Zingerman's because its policy page couldn't be reached.

Labels are in `labels_holdout_v2_draft.csv` (AI draft, drafted from the policy text only).

Rules for this set:
- Nobody runs the report card or the model on P61–P70 until the model is ready.
- Then score report 1.3.0 and the model on it once each, and report both numbers.
- Don't fix rules or retrain because of its errors. If that happens, collect a new set.
- P56–P60 stop being hidden: they can now be used for fixing.

Judgement calls to check: P61 ads, P63 changes, P64 sale, P66 delete, P68 changes, P69 ads.
Fishwife (P65) is an unfinished Shopify template that says "Our Site sells Personal
Information"; it is labelled as written.
