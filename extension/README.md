# Inkwell for Chrome

A toolbar button that checks a site's privacy policy before you agree, and shows the quickest way to limit each thing.
It reads the policy only when you press **Check policy**. On sites you have already checked, the toolbar badge shows the number of answers worth knowing from the saved result.

## What it does

1. **Click the Inkwell icon** on any site. Check a policy and see its summary without an account. Create an account or sign in to unlock the detailed answers and privacy action steps. Signing in or out on the website updates the extension through the same-origin bridge. The account menu opens Settings and My requests, and signs out of both places.
2. **Quick wins on sign-up pages.** It outlines the email field (use a hidden email), optional fields (leave them empty)
   and pre-ticked marketing boxes (untick them). If the site already has your location, **Block location** turns that off.
3. **Check policy.** The policy link found on the page is read by the Inkwell server (`/fetch-policy`, then public `/summary` for signed-out visitors or authenticated `/report` for accounts).
4. **Summary first.** A saved result opens immediately, with a colour strip, concern count, and check date. Signed-out visitors see sign-up/sign-in buttons; account holders can open every answer. Quick wins, deletion/opt-out guides, GPC controls, email drafts and request tracking require an account. Rechecking compares a SHA-256 fingerprint of the policy text; merely reopening a result does not check whether the live policy changed.

   **The card.** Each answer is red (worth knowing), yellow (not clearly answered) or green (in your favour). The colours
   describe answers, not the company, and there's no overall score. Each red line says how long it takes to limit:

   | Label | What the button does |
   |---|---|
   | ⚡ **Fix now** | Turns on "don't sell or share my data" (Global Privacy Control), or blocks location for the site |
   | ⚙ **In settings · ~2 min** | Opens the site's own settings page: from our hand-checked list, a link on the policy page, or the ad-industry opt-out |
   | ✉ **Request · up to 45 days** (1 month in the EU/UK) | Opens a pre-written email in your email app; Inkwell tracks the deadline |
   | — **Comes with the service** | Nothing to switch off; the choice is whether to use it |

5. **See the full report on Inkwell** opens `app.html?url=…`, which checks the policy on the website.
6. **Use your rights.** Green deletion and opt-out answers with supporting evidence become buttons. Get a copy appears only when a supporting access sentence is found. Each opens the exact policy sentence and paragraph, a policy-linked or checked company page, and a request email when the policy supplies an address. No address is guessed. GPC has its own switch on the opt-out screen. Site opt-outs can be marked complete.
7. **My requests** (`requests.html`) tracks a request only after you confirm you sent the email or submitted a website form. Requests are isolated by account in this browser; they are not uploaded to the website dashboard. The response target is 45 days in the US/other region, or one calendar month in the EU/UK (including month-end clamping). Exceptions and extensions can apply. Reminders run every six hours, five days before the target and again after it passes. Overdue cards include editable-channel guidance, a copyable reminder, policy contact details, and official complaint directories after a confirmed reminder ([USAGov](https://www.usa.gov/state-attorney-general), [EDPB](https://www.edpb.europa.eu/about-edpb/our-members_en), [ICO](https://ico.org.uk/make-a-complaint/)). Opening an email does not mark it sent.
8. **Rate Inkwell.** A strip under the card (and an item in Settings): tapping a star opens the review form on the
   Inkwell site (`reviews.html?write=1&stars=N&site=…`) with that rating filled in; halves can be picked there.

## Try it (unpacked)

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this `extension` folder.
2. Pin Inkwell from the puzzle-piece menu.
3. It talks to the live server by default. To use a local server instead, open the popup’s account menu → Settings, then
   **Advanced: Inkwell server**, and enter `http://127.0.0.1:7860`.

Guest summaries require deploying the updated `api/app.py` with its public `/summary` endpoint (300 KB text limit and a per-address hourly allowance). Detailed `/report` responses remain authenticated when Firebase is configured. Shared sign-in requires deploying the matching website changes in `web/auth.js`, `web/account.js`, `web/app.js`, `web/login.js`, and `web/connect.js`. The website publishes Firebase session changes and waits for a sign-out acknowledgment before redirecting. The extension only receives those messages; it does not poll or read the website’s saved Firebase session. The live server needs this version deployed (it adds `connect.html`, `app.html?url=` and the `fixes` list in
`/fetch-policy`).

## Permissions, and why

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | Read the current page for its policy link and sign-up form, only when you click the icon |
| `tabs` | Match the current site to its saved report to restore the toolbar badge; no background page reading |
| `storage` | Your settings, your sign-in, your requests (this browser only) |
| `alarms`, `notifications` | Request reminders |
| `declarativeNetRequest` | Add the `Sec-GPC: 1` header when "don't sell or share" is on |
| Inkwell server and `securetoken.googleapis.com` | Call the Inkwell API, and keep your sign-in fresh |
| *Optional* `<all_urls>` | Asked only when you turn on "don't sell or share": the signal goes to every site |
| *Optional* `contentSettings` | Asked only when you press **Block location** |

The full policy text is never stored. Up to 30 site reports, including supporting excerpts and a text fingerprint, are saved locally across browser restarts. Signing out clears these reports, tokens and request notifications. Requests stay in their account’s local list and are hidden from other accounts and guests.

## Sign-in handoff

`connect.html` on the Inkwell site posts the Firebase refresh token to `bridge.js`. That's the extension's only script on
web pages, and it runs only on Inkwell's configured website origin and supported localhost development origins. The website’s shared auth module publishes session changes to the bridge; the extension validates the sender’s origin. The background worker exchanges the refresh token for short-lived
ID tokens at `securetoken.googleapis.com`. If your Firebase API key has HTTP-referrer restrictions in Google Cloud, add the
extension's origin (`chrome-extension://<id>/*`) to them.

## Publishing (Chrome Web Store)

- One-time $5 developer fee. Zip this folder; the store asks for screenshots and a privacy disclosure.
- Disclose: the policy link you check is sent to the Inkwell server; nothing is collected in the background.
- Before publishing, add a `key` to `manifest.json` (or use the store's ID) so the extension ID stays fixed.

## Files

`manifest.json` · `background.js` (sign-in, GPC, reminders) · `popup.html/.css/.js` (the popup) · `scan.js` (runs in the
page on click) · `bridge.js` (sign-in handoff on Inkwell's site) · `gpc.js` (`navigator.globalPrivacyControl`) ·
`requests.html/.css/.js` (My requests) · `common.js` (shared helpers and email templates)

## Regression checks

Run `node --experimental-vm-modules --test tests/extension.test.mjs` from the repository root. The tests use mocked Chrome APIs and a DOM harness to check rights evidence, request confirmation/deduplication, account isolation, missing contacts, overdue drafts, calendar-month targets, and bridge-origin validation.

For manual verification, reload the unpacked extension, check a policy, reopen it to see the summary and badge, and open the green rights buttons. Test GPC permission accept/deny, website sign-in/out in both directions, and reminders in Chrome. Browser rendering and real Chrome permission prompts are not covered by the DOM harness.
