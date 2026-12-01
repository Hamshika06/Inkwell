// The Inkwell popup. Nothing happens until the person clicks the toolbar icon; the policy is read only when
// they press "Check policy". Each red answer says how long it takes to limit, and the button does it:
//   ⚡ Fix now     a switch in the extension (the "don't sell or share" signal, blocking location)
//   ⚙ In settings opens the site's own settings page, found in the policy or on our hand-checked list
//   ✉ Request     a pre-written email; Inkwell tracks the legal deadline and reminds you
//   — Comes with the service   nothing to switch off; the choice is whether to use it
import { TEMPLATES, apiBase, deadline, el, getSettings, listRequests, mailto, saveRequests, saveSettings, shortDate } from "./common.js";
import { accessCheck, dueDate, rightFor, safeUrl } from "./rights.js";
import { highlightTips, scanPage } from "./scan.js";
import { classify, orbitSvg, readDataFlows } from "./orbit.js";

const root = document.getElementById("view");
const S = { settings: null, api: "", tab: null, auth: null, config: null, scan: null, result: null };
const TIP_TAGS = { email: "Use a hidden email →", optional: "Not required →", marketing: "Untick this →" };
const INDUSTRY_ADS = "https://optout.aboutads.info/";
const GPC_WORDS = /global\s+privacy\s+control|\bGPC\b|opt-out\s+preference\s+signal/i;
const TIERS = {
  now: { cls: "now", icon: "⚡", text: "Fix now" },
  set: { cls: "set", icon: "⚙", text: "In settings · ~2 min" },
  req: { cls: "req", icon: "✉", text: "Request" },
  none: { cls: "none", icon: "○", text: "Comes with the service" },
};

const show = (...nodes) => { root.replaceChildren(...nodes); root.scrollTop = 0; };
const msg = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra });
const link = (text, href) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
const openTab = (url) => chrome.tabs.create({ url });
const signedIn = () => !!S.auth && !S.auth.open;
const resultKey = () => `result:${new URL(S.tab.url).origin}`;

function setStatus(text, kind = "") {
  const box = document.getElementById("status");
  if (box) { box.textContent = text; box.className = `status ${kind}`; }
}

/** "https://www.pigeonpost.co.uk/signup" -> "Pigeonpost" (the same rule as the Inkwell server). */
function siteName(url = S.tab?.url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (/^[\d.]+$|^\[|^localhost$/.test(host)) return host;
    const labels = host.replace(/^www\./, "").split(".");
    const key = labels.length >= 3 && ["co", "com", "org", "net", "ac", "gov", "edu"].includes(labels.at(-2)) ? labels.at(-3)
      : labels.length >= 2 ? labels.at(-2) : labels[0];
    return key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  } catch { return "This site"; }
}

async function runInPage(func, args = []) {
  const [first] = await chrome.scripting.executeScript({ target: { tabId: S.tab.id }, func, args });
  return first?.result;
}

async function api(path, body, timeoutMs = 90000) {
  const headers = { "Content-Type": "application/json" };
  if (S.config?.enabled && signedIn()) {
    const token = await msg("token");
    if (!token?.ok || !token.value) throw Object.assign(new Error("Please sign in again."), { signedOut: true });
    headers.Authorization = `Bearer ${token.value}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(S.api + path, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) { await msg("sign-out"); throw Object.assign(new Error("Please sign in again."), { signedOut: true }); }
    if (!response.ok) throw new Error(data.detail || `Inkwell answered ${response.status}.`);
    return data;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Inkwell took too long to answer. If it was asleep, try again in a minute.");
    if (error instanceof TypeError) throw new Error("Can't reach Inkwell. It may be waking up; try again shortly.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs inside the open tab: the page's own text, split into paragraphs, and its links. This is the page as your browser
 * already shows it, so it works on sites that turn automated readers away or build their text with JavaScript.
 */
function readThisPage() {
  const clean = (t) => (t || "").replace(/[ \t\u00a0]+/g, " ").trim();
  const roots = [...document.querySelectorAll("main, article, [role=main], .policy, #policy, .privacy, #privacy")];
  const root = roots.sort((a, b) => b.innerText.length - a.innerText.length)[0];
  const from = root && root.innerText.length > 1500 ? root : document.body;
  const lines = from.innerText.split(/\n+/).map(clean).filter(Boolean);
  const paragraphs = [];
  let heading = "";
  for (const line of lines) {
    const looksLikeHeading = line.length < 90 && !/[.:;]$/.test(line) && line.split(" ").length <= 12;
    if (looksLikeHeading) { heading = heading ? `${heading}\n${line}` : line; continue; }
    paragraphs.push(heading ? `${heading}\n${line}` : line);
    heading = "";
  }
  while (paragraphs.length > 190) {  // the server reads up to 200 paragraphs: join neighbours until it fits
    for (let i = 0; i + 1 < paragraphs.length; i++) paragraphs.splice(i, 2, `${paragraphs[i]}\n${paragraphs[i + 1]}`);
  }
  const text = paragraphs.join("\n\n");
  const title = clean(document.title + " " + (document.querySelector("h1")?.innerText || ""));
  const words = (text.match(/personal (?:information|data)|your (?:information|data)|third[- ]part|cookies|we collect|privacy/gi) || []).length;
  const own = (text.match(/\b(?:this|our) (?:privacy |data )?(?:policy|notice|statement)\b/gi) || []).length;
  const named = /privacy|data[- ]?policy|privacy[- ]?notice/i.test(location.pathname + " " + (/^#!?\//.test(location.hash) ? location.hash : "") + " " + title);
  const links = [...from.querySelectorAll("a[href]")].slice(0, 600).map((a) => [clean(a.innerText || a.getAttribute("aria-label")).slice(0, 200), a.href]);
  return { url: location.href, title, text, links, isPolicy: text.length > 1200 && words >= 8 && (named || own >= 3) };
}

/* ---------- Start ---------- */

async function init() {
  S.result = null; S.right = null; S.scan = null; S.scanError = false; S.page = null;
  S.settings = await getSettings();
  S.api = apiBase(S.settings);
  // popup.html?tab=<id> opens the popup as a page about another tab (used by the automated test).
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  [S.tab] = forced ? [await chrome.tabs.get(forced)] : await chrome.tabs.query({ active: true, currentWindow: true });
  show(el("p", { class: "pad muted" }, "Opening Inkwell…"));
  S.auth = (await chrome.storage.local.get("auth")).auth || null;
  updateAccount();
  if (!S.config && S.auth) S.config = { enabled: !S.auth.open, guest: false };
  let cached;
  if (/^https?:/i.test(S.tab?.url || "")) {
    cached = (await chrome.storage.local.get(resultKey()))[resultKey()];
    if (cached) { S.result = cached; summaryView(); }
  }
  try {
    const response = await fetch(`${S.api}/auth-config`);
    if (!response.ok) throw new Error();
    S.config = await response.json();
  } catch {
    if (cached) return;
    return show(el("div", { class: "pad" }, el("p", {}, "Can't reach Inkwell right now. The server may be waking up."),
      el("button", { class: "btn", onclick: init }, "Try again")));
  }
  S.auth = (await chrome.storage.local.get("auth")).auth || null;
  updateAccount();
  if (!/^https?:/i.test(S.tab?.url || "")) {
    return show(el("div", { class: "pad" }, el("p", { class: "lead" }, "Open a website first"),
      el("p", {}, "Go to a site you're about to sign up for, then click the Inkwell icon again.")));
  }
  try { S.scan = await runInPage(scanPage); } catch { S.scan = null; S.scanError = true; }  // Some pages (like the Chrome Web Store) can't be read.
  try { S.page = await runInPage(readThisPage); } catch { S.page = null; }
  if (cached) return;
  homeView();
}

/* ---------- Not signed in ---------- */

function signedOutView() {
  show(el("div", { class: "pad" },
    el("p", { class: "lead" }, "You’re signed out"),
    el("p", {}, "Create a free account or sign in to see the detailed answers and privacy action steps."),
    el("button", { class: "btn", onclick: () => connect("signup") }, "Sign up free"),
    el("button", { class: "btn ghost", onclick: () => connect("signin") }, "I already have an account"),
    el("button", { class: "btn ghost", onclick: () => S.result ? summaryView() : homeView() }, S.result ? "Back to summary" : "Check a policy without an account"),
    el("p", { class: "fine" }, "We’ll bring you back to this page.")));
}

async function connect(mode) {
  await msg("connect-start", { mode, tabId: S.tab?.id });
  window.close();
}

/* ---------- Before checking: quick wins and the policy link ---------- */

function homeView() {
  const nodes = [];
  const who = S.auth?.name || S.auth?.email;
  if (who) nodes.push(el("p", { class: "who" }, "✓ Signed in as ", who));
  const tips = tipsBlock();
  if (tips) nodes.push(tips);
  if (S.page?.isPolicy) {
    nodes.push(el("p", { class: "tight" }, el("strong", {}, `This page is ${siteName()}'s privacy policy.`)),
      el("button", { class: "btn", id: "check", onclick: () => checkThisPage() }, "Check this page"),
      el("p", { class: "fine" }, "Read straight from your browser, so it works even on sites that block automated readers."),
      el("p", { class: "status", id: "status", role: "status" }));
    return show(el("div", { class: "pad" }, ...nodes));
  }
  const found = S.scan?.policy?.[0];
  const input = el("input", { type: "text", class: "input", placeholder: "https://…/privacy", "aria-label": "Link to the privacy policy", inputmode: "url" });
  const manual = el("form", { class: "manual", onsubmit: (e) => {
    e.preventDefault();
    const value = input.value.trim();
    if (value) check(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } }, input, el("button", { class: "btn ghost small", type: "submit" }, "Check"));
  if (found) {
    nodes.push(el("p", { class: "tight" }, el("strong", {}, `We found ${siteName()}'s privacy policy:`)),
      link(found.url.replace(/^https?:\/\//, ""), found.url),
      el("button", { class: "btn", id: "check", onclick: () => check(found.url) }, "Check policy"),
      el("details", { class: "fold" }, el("summary", {}, "Wrong page? Paste the right link"), manual));
    nodes.at(-3).className = "found-link";
  } else {
    nodes.push(el("p", { class: "tight" }, el("strong", {}, S.scanError ? "Couldn't inspect this page’s links." : "No privacy policy link found in the content we could inspect.")),
      el("p", { class: "fine" }, "If the footer loaded later, scan again. You can also paste the policy link:"),
      el("button", { class: "btn ghost", onclick: async (event) => {
        event.currentTarget.disabled = true;
        event.currentTarget.textContent = "Looking for the policy…";
        try { S.scan = await runInPage(scanPage); S.scanError = false; }
        catch { S.scan = null; S.scanError = true; }
        homeView();
      } }, "Scan again"), manual);
  }
  nodes.push(el("p", { class: "status", id: "status", role: "status" }));
  show(el("div", { class: "pad" }, ...nodes));
}

function tipsBlock() {
  if (!signedIn() || !S.settings.tips || !S.scan) return null;
  const site = siteName();
  const tips = S.scan.tips || [];
  const items = [];
  const item = (title, ...text) => el("li", {}, el("b", {}, title), el("span", {}, ...text));
  if (tips.some((t) => t.kind === "email")) {
    items.push(item("Use a hidden email", `Give ${site} a forwarding address instead of your real one: `,
      link("Firefox Relay", "https://relay.firefox.com/"), ", ", link("SimpleLogin", "https://simplelogin.io/"), ", or iCloud+ Hide My Email on Apple devices."));
  }
  const optional = tips.filter((t) => t.kind === "optional");
  if (optional.length) {
    items.push(item(optional.length === 1 ? `Leave “${optional[0].label}” empty` : `Leave ${optional.length} optional fields empty`,
      "They look optional. The less you give, the less there is to share."));
  }
  if (tips.some((t) => t.kind === "marketing")) items.push(item("Untick the marketing box", "It's already ticked. Unticking it keeps you off their marketing lists."));
  if (S.scan.location === "granted") {
    const button = el("button", { class: "mini", onclick: (e) => blockLocation(e.currentTarget) }, "Block location");
    items.push(item("This site can see your location", "You allowed it before. ", button));
  }
  if (!items.length) return null;
  if (tips.length) runInPage(highlightTips, [TIP_TAGS]).catch(() => {});
  return el("section", { class: "tips" },
    el("h3", {}, S.scan.signup ? `${items.length} quick win${items.length > 1 ? "s" : ""} before you sign up` : "Quick win"),
    el("p", { class: "fine" }, tips.length ? "Highlighted on the page. Each takes seconds." : "Takes a second."),
    el("ol", {}, items));
}

/* ---------- Reading the policy ---------- */

const samePage = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.origin === y.origin && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "") && (/^#!?\//.test(x.hash) ? x.hash : "") === (/^#!?\//.test(y.hash) ? y.hash : ""); } catch { return false; } };

/** Checks the page that's open, using the text your browser already has. */
async function checkThisPage() {
  const button = document.getElementById("check");
  if (button) button.disabled = true;
  setStatus("Checking what it says…", "busy");
  try {
    const data = await api(signedIn() ? "/report" : "/summary", { text: S.page.text, url: S.page.url, links: S.page.links });
    await showResult({ text: S.page.text, url: S.page.url, site: siteName(), fixes: data.fixes }, data.report || data.summary, !data.report);
  } catch (error) {
    if (error.signedOut) return signedOutView();
    setStatus(error.message, "error");
    if (button) button.disabled = false;
  }
}

async function check(url) {
  if (S.page?.isPolicy && samePage(url, S.tab.url)) return checkThisPage();
  const button = document.getElementById("check");
  if (button) button.disabled = true;
  setStatus(`Reading ${url.replace(/^https?:\/\//i, "").slice(0, 46)}…`, "busy");
  try {
    let page;
    try {
      page = await api("/fetch-policy", { url, confirmed: true }, 60000);
    } catch (error) {
      // The site turned our server away, or builds the page with scripts: your browser can still read it.
      if (!error.signedOut && /automated readers|JavaScript/i.test(error.message)) return cantReadLink(url);
      throw error;
    }
    if (page.status !== "ok") throw new Error("That page doesn't look like a privacy policy. Paste the policy's own link.");
    setStatus("Checking what it says…", "busy");
    const data = await api(signedIn() ? "/report" : "/summary", { text: page.text, url: page.url, links: page.links || [] });
    await showResult(page, data.report || data.summary, !data.report);
  } catch (error) {
    if (error.signedOut) return signedOutView();
    setStatus(error.message, "error");
    if (button) button.disabled = false;
  }
}

async function showResult(page, report, summaryOnly = false) {
  // Persist the report, never the full policy text. Access is shown only with an exact supporting sentence.
  const access = !summaryOnly && accessCheck(page.text);
  if (access && !report.checks.some((c) => c.id === "access")) report.checks.push(access);
  const previous = (await chrome.storage.local.get(resultKey()))[resultKey()];
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(page.text))), (v) => v.toString(16).padStart(2, "0")).join("");
  const flows = summaryOnly ? null : readDataFlows(page.text.split(/\n[ \t]*\n/).map((text, id) => ({ id, text })));
  S.result = { url: page.url, site: page.site || siteName(), fixes: summaryOnly ? [] : page.fixes || [], report, flows, summaryOnly, gpcMentioned: GPC_WORDS.test(page.text), at: Date.now(), fingerprint, changed: previous ? previous.fingerprint !== fingerprint : null };
  await chrome.storage.local.set({ [resultKey()]: S.result });
  const stored = await chrome.storage.local.get(null);
  const older = Object.keys(stored).filter((key) => key.startsWith("result:")).sort((a, b) => stored[b].at - stored[a].at).slice(30);
  if (older.length) await chrome.storage.local.remove(older);
  await msg("badge", { tabId: S.tab.id, count: report.checks.filter((c) => c.tone === "bad").length });
  summaryView();
}

/** The policy is on another page that our server can't read: open it, and the extension reads it from there. */
function cantReadLink(url) {
  show(el("div", { class: "pad" },
    el("p", { class: "tight" }, el("strong", {}, `${siteName(url)} doesn't let our server read its policy.`)),
    el("p", {}, "Open the policy page and click the Inkwell icon again. Inkwell will read it from your browser instead."),
    el("button", { class: "btn", onclick: () => { openTab(url); window.close(); } }, "Open the policy page"),
    el("button", { class: "btn ghost", onclick: () => homeView() }, "Back")));
}

/* ---------- The card ---------- */

function cardView() {
  if (!signedIn()) return signedOutView();
  if (S.result?.summaryOnly) return summaryView();
  const { report, site } = S.result;
  const concern = Object.fromEntries((report.concerns || []).map((c) => [c.id, c.title]));
  const red = [], yellow = [], green = [], handled = [];
  for (const c of report.checks) {
    if (c.tone === "bad") (S.settings.gpc && (c.id === "sale" || c.id === "sharing") ? handled : red).push(c);
    else if (c.tone === "good") green.push(c);
    else yellow.push(c);
  }
  const nodes = [
    el("p", { class: "tight" }, el("strong", {}, `${site}'s privacy policy`)),
    el("p", { class: "fine top0" }, "What to be aware of before you agree. Tap a line to see the sentence."),
    policyBar(),
  ];
  if (handled.length) {
    nodes.push(el("div", { class: "ok" }, el("i", {}, "✓"), el("span", {},
      el("b", {}, handled.length > 1 ? "Selling and sharing your data: " : handled[0].id === "sale" ? "Selling your data: " : "Sharing your data: "),
      `your browser is already telling ${site} not to (Global Privacy Control). Companies must follow it in California and several other US states; elsewhere it may be ignored.`,
      S.result.gpcMentioned ? ` ${site}'s policy mentions this signal.` : "")));
  }
  if (red.length) nodes.push(group("red", "Risky practices", red.map((c) => redLine(c, concern[c.id] || c.title))));
  if (yellow.length) nodes.push(group("yel", "Unclear", yellow.map((c) => line(c, c.title, el("small", {}, c.label)))));
  if (green.length) nodes.push(group("grn", "In your favor · rights you can use", green.map(rightLine)));
  nodes.push(
    el("p", { class: "status", id: "status", role: "status" }),
    S.result.flows?.recipients?.length ? mapBlock() : null,
    el("button", { class: "btn", onclick: () => openTab(`${S.api}/app.html?url=${encodeURIComponent(S.result.url)}`) }, "See the full report on Inkwell →"),
    rateStrip(site),
    el("p", { class: "fine" }, "Colours describe each answer, not the company. Wording checks, not legal advice. ",
      el("button", { class: "linklike", onclick: async () => { await chrome.storage.local.remove(resultKey()); await msg("badge", { tabId: S.tab.id, count: 0 }); S.result = null; homeView(); } }, "Check a different link")));
  show(el("div", { class: "pad" }, ...nodes));
}

/* ---------- Rate Inkwell: the stars open the review form on the Inkwell site ---------- */

function rateUrl(stars, site) {
  const q = new URLSearchParams({ write: "1" });
  if (stars) q.set("stars", String(stars));
  if (site) q.set("site", site);
  return `${S.api}/reviews.html?${q}`;
}

function rateStrip(site) {
  const stars = el("span", { class: "rate-stars", role: "group", "aria-label": "Rate Inkwell" },
    [1, 2, 3, 4, 5].map((n) => el("button", { type: "button", class: "rate-star", title: `${n} star${n > 1 ? "s" : ""}`,
      "aria-label": `Rate Inkwell ${n} out of 5`, onclick: () => openTab(rateUrl(n, site)) }, "★")));
  return el("div", { class: "rate" }, el("div", {}, el("b", {}, "Enjoying Inkwell?"), el("small", {}, "Tap a star to rate it on Inkwell.")), stars);
}

/* ---------- Where your data goes: a small button that opens the orbit ---------- */

// Red answers the extension can fix; the "don't sell or share" signal counts as limiting sale and sharing.
function mapFlows() {
  const { report, flows } = S.result;
  const concerns = report.checks.filter((c) => c.tone === "bad").map((c) => ({ id: c.id, fixable: fixFor(c).tier !== "none", steps: [] }));
  const isLimited = (c) => S.settings.gpc && (c.id === "sale" || c.id === "sharing");
  return classify(flows.recipients, concerns, isLimited);
}

function mapBlock() {
  if (!S.mapOpen) {
    return el("button", { class: "map-btn", "aria-expanded": "false", onclick: () => { S.mapOpen = true; cardView(); document.querySelector(".map-panel")?.scrollIntoView({ block: "nearest" }); } },
      el("span", { "aria-hidden": "true" }, "◎"), " Where does my data go?");
  }
  const flows = mapFlows(), site = S.result.site;
  const pick = flows.find((f) => f.key === S.mapPick) || flows.find((f) => f.kind === "limit") || flows[0];
  const art = el("div", { class: "map-art" });
  art.innerHTML = orbitSvg(flows, { company: site, selected: pick.key, compact: true, id: "orb-ext" });  // Escaped inside orbitSvg.
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) art.querySelectorAll("animateMotion").forEach((a) => a.parentElement.remove());
  art.addEventListener("click", (e) => { const g = e.target.closest(".planet"); if (g) { S.mapPick = g.dataset.key; cardView(); } });
  const check = pick.fix && S.result.report.checks.find((c) => c.id === pick.fix.id);
  const fix = check && fixFor(check);
  const say = { limit: `${pick.name} · you can limit this`, limited: "✓ You limited this", service: "Comes with using the service", some: "Only in some cases, such as when the law requires it" }[pick.kind];
  return el("section", { class: "map-panel", "aria-label": "Where your data goes" },
    el("p", { class: "tight" }, el("strong", {}, "Where your data goes")),
    art,
    el("div", { class: "map-pick", role: "group", "aria-label": "Who gets your data" }, flows.map((f) => el("button", {
      class: `map-chip k-${f.kind}${f === pick ? " on" : ""}`, "aria-pressed": String(f === pick), onclick: () => { S.mapPick = f.key; cardView(); } }, f.name))),
    el("p", { class: "map-key" }, el("span", { class: "k-limit" }, "● Inner: you can limit"), el("span", { class: "k-service" }, "● Middle: comes with it"), el("span", { class: "k-some" }, "○ Outer: only sometimes")),
    el("blockquote", { class: "map-quote" }, `“${pick.quote}”`),
    el("div", { class: "map-actions" },
      pick.kind === "limit" && fix?.run ? el("button", { class: "mini", onclick: (e) => fix.run(e.currentTarget) }, "✂ Fix it") : null,
      el("span", { class: "fine top0" }, say)),
    el("button", { class: "linklike map-fold", "aria-expanded": "true", onclick: () => { S.mapOpen = false; cardView(); } }, "▴ Fold the map"));
}

const group = (cls, title, lines) => el("section", { class: `grp ${cls}` }, el("h4", {}, el("i", {}), title, el("em", {}, String(lines.length))), lines);

function quote(c) {
  const evidence = c.evidence?.[0];
  const text = evidence?.text;
  return text ? el("blockquote", {}, `“${text}”`, evidence.segment_id !== undefined ? el("small", {}, ` ¶${evidence.segment_id + 1}`) : null) : el("p", { class: "fine" }, c.meaning);
}

function line(c, title, extra) {
  return el("details", { class: "line" }, el("summary", {}, el("span", { class: "t" }, title), extra || null), quote(c));
}

function redLine(c, title) {
  const fix = fixFor(c);
  const tier = TIERS[fix.tier];
  const due = deadline(S.settings.region);
  const label = fix.tier === "now" ? `${tier.text} · ${fix.effort}` : fix.tier === "req" ? `${tier.text} · up to ${due.text}` : tier.text;
  // One-click fixes are a real switch (slides and glows green); the others stay buttons.
  const button = !fix.button ? null : fix.tier === "now"
    ? el("label", { class: "fx-switch", title: fix.button, onclick: (e) => e.stopPropagation() },
        el("input", { type: "checkbox", "aria-label": `${fix.button}: ${title}`, onchange: (e) => {
          if (!e.target.checked) return;
          e.target.disabled = true;
          fix.run(e.target.closest(".fx-switch"));
        } }), el("span", { class: "fx-track", "aria-hidden": "true" }, el("span", { class: "fx-thumb" })))
    : el("button", { class: `mini${fix.tier === "req" ? " ghost" : ""}`, onclick: (e) => {
      e.preventDefault(); e.stopPropagation(); fix.run(e.currentTarget);
    } }, fix.button);
  return el("details", { class: "line fixrow" },
    el("summary", {}, el("span", { class: "t" }, title),
      el("span", { class: "meta" }, el("span", { class: `eff ${tier.cls}` }, `${tier.icon} ${label}`), button)),
    fix.note ? el("p", { class: "fine note" }, ...[fix.note].flat()) : null, quote(c));
}

/** The quickest way to limit one red answer, best first. */
function fixFor(c) {
  const { fixes, report, site } = S.result;
  const find = (...kinds) => { for (const k of kinds) { const f = fixes.find((x) => x.kind === k); if (f) return f; } return null; };
  const email = report.steps?.find((s) => s.kind === "request_delete")?.to;
  const where = (f) => (f.source === "known" ? `Opens ${site}'s own ${f.kind === "ads" ? "ad" : "privacy"} settings.`
    : `Opens “${f.text || f.label}”, linked from the policy.`);
  const open = (f) => ({ tier: "set", button: "Fix it", run: () => openTab(f.url), note: where(f) });
  switch (c.id) {
    case "sale":
    case "sharing": {
      const own = find("sale");
      // The button says what the person gets (the selling stops), not what we flip (the signal goes on).
      return { tier: "now", effort: "1 click", button: c.id === "sale" ? "Stop selling" : "Stop sharing", run: turnOnGpc, note: [
        "Tells every site you visit: don't sell or share my data (a browser signal called Global Privacy Control). Companies must follow it in California and several other US states; elsewhere it may be ignored. Chrome will ask to let Inkwell send it on all sites.",
        c.id === "sharing" ? " Companies that run the service for them still get your data." : "",
        own ? [" Or use ", link(own.text || "their own page", own.url), "."] : ""] };
    }
    case "ads": {
      const f = find("ads", "cookies", "settings");
      if (f) return open(f);
      return { tier: "set", button: "Fix it", run: () => openTab(INDUSTRY_ADS),
        note: `The policy links no ad settings. This ad-industry page turns off targeted ads from many ad companies at once, though not from ${site} itself.` };
    }
    case "location":
      return { tier: "now", effort: "1 click", button: "Block", run: (button) => blockLocation(button),
        note: "Stops this site from using your browser's location. Phone apps have their own setting." };
    case "retention":
    case "delete": {
      const f = find("delete", "rights", "settings");
      if (f) return open(f);
      if (email) return { tier: "req", button: "Send request", run: () => requestView("delete", email),
        note: `Asks ${site} to delete your data. Inkwell keeps track of the deadline for their reply.` };
      return { tier: "none", note: "The policy gives no way to change this." };
    }
    default:
      return { tier: "none", note: "This is how the service works; your choice is whether to use it." };
  }
}

/* ---------- One-click fixes ---------- */

async function turnOnGpc() {
  if (!signedIn()) return signedOutView();
  // Chrome may close the popup while it asks; the background worker then finishes the job (see "pending").
  chrome.storage.session.set({ pending: { gpc: true } });
  const allowed = await chrome.permissions.request({ origins: ["<all_urls>"] });
  if (!allowed) { chrome.storage.session.remove("pending"); resetSwitches(); return setStatus("Nothing changed: Chrome needs that permission to send the signal to every site.", "error"); }
  await msg("gpc-set", { on: true });
  chrome.storage.session.remove("pending");
  S.settings.gpc = true;
  if (S.right) rightsView(S.right); else if (S.result) cardView(); else settingsView();
}

function resetSwitches() {
  document.querySelectorAll(".fx-switch input").forEach((i) => { i.checked = false; i.disabled = false; });
}

async function blockLocation(button) {
  if (!signedIn()) return signedOutView();
  const origin = new URL(S.tab.url).origin;
  chrome.storage.session.set({ pending: { block: origin } });
  const allowed = await chrome.permissions.request({ permissions: ["contentSettings"] });
  chrome.storage.session.remove("pending");
  if (!allowed) { resetSwitches(); return setStatus("Nothing changed: Chrome needs permission to change this site's location setting.", "error"); }
  await chrome.contentSettings.location.set({ primaryPattern: `${origin}/*`, setting: "block" });
  setTimeout(() => button.replaceWith(el("span", { class: "done" }, "✓ Blocked")), 450);  // Let the switch finish sliding.
}

/* ---------- ✉ Request: written for you, deadline tracked ---------- */

function requestView(kind, to) {
  if (!signedIn()) return signedOutView();
  const site = S.result.site;
  const draft = TEMPLATES[kind].make(site, S.auth?.name || "[your name]", S.auth?.email || "[the email on your account]");
  const text = el("textarea", { class: "mail", rows: "9", "aria-label": "The email" });
  text.value = `Subject: ${draft.subject}\n\n${draft.body}`;
  const parts = () => {
    const m = text.value.match(/^Subject:\s*(.*)\n\n([\s\S]*)$/);
    return m ? { subject: m[1], body: m[2] } : { subject: draft.subject, body: text.value };
  };
  const after = el("div");
  const send = el("a", { class: "btn", href: mailto(to, draft), onclick: () => {
    send.href = mailto(to, parts());
  } }, "Open in my email app");
  show(el("div", { class: "pad" },
    el("button", { class: "linklike back", onclick: cardView }, "← Back"),
    el("p", { class: "tight" }, el("strong", {}, `Request: ${TEMPLATES[kind].title.toLowerCase()}`)),
    el("p", { class: "fine top0" }, `To: ${to}. You can edit the text first.`),
    text, send,
    el("button", { class: "btn ghost", onclick: async (e) => { await trackRequest(kind, to, parts().subject, after); e.target.disabled = true; } }, "I sent it · track my request"),
    el("button", { class: "btn ghost", onclick: async (e) => {
      try { const p = parts(); await navigator.clipboard.writeText(`${p.subject}\n\n${p.body}`); e.currentTarget.textContent = "Copied"; } catch { text.select(); }
    } }, "Copy the text instead"),
    el("p", { class: "fine" }, "A template, not legal advice. Nothing is sent unless you send it from your own email."), after));
}

/* ---------- Summary and account ---------- */
function updateAccount() {
  const button = document.getElementById("open-settings");
  if (S.auth && !S.auth.open) button.textContent = (S.auth.name || S.auth.email || "A").slice(0, 1).toUpperCase();
  else button.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>'; // Static outline for a signed-out profile.
  button.setAttribute("aria-label", "Account menu");
  button.title = "Account menu";
}

async function accountView() {
  const requests = await listRequests();
  show(el("div", { class: "pad account" },
    el("button", { class: "linklike back", onclick: () => S.result ? summaryView() : homeView() }, "← Back"),
    el("p", { class: "tight" }, el("strong", {}, S.auth?.name || S.auth?.email || "Your account")),
    el("p", { class: "fine" }, S.auth && !S.auth.open ? "Signed in · same account as the website" : "Using Inkwell without an account"),
    el("button", { class: "btn ghost", onclick: () => openTab(chrome.runtime.getURL("requests.html")) }, `My requests · ${requests.filter((r) => r.status === "waiting").length} open`),
    el("button", { class: "btn ghost", onclick: settingsView }, "Settings"),
    S.auth && !S.auth.open ? el("button", { class: "btn ghost danger", onclick: async () => {
      const response = await msg("sign-out", { website: true });
      if (!response?.ok) return setStatus("Couldn’t sign out. Try again.", "error");
      S.auth = null; S.result = null; signedOutView();
    } }, "Sign out (here and on the website)") : el("button", { class: "btn", onclick: () => connect("signin") }, "Sign in"),
    el("p", { id: "status", class: "status", role: "status" })));
}

function summaryView() {
  S.right = null;
  const { report, site, at, changed } = S.result;
  const bad = report.checks.filter((c) => c.tone === "bad");
  show(el("div", { class: "pad" },
    el("p", { class: "lead tight" }, site),
    el("p", { class: "fine top0" }, `Checked ${shortDate(at)} · ${changed === null || changed === undefined ? "saved result" : changed ? "policy changed since the last check" : "policy unchanged at last check"}`),
    el("section", { class: "summary-card" },
      el("div", { class: "answer-strip", "aria-label": "Policy answers" }, report.checks.map((c) => el("i", { class: c.tone === "bad" ? "red" : c.tone === "good" ? "grn" : "yel" }))),
      el("b", {}, `${bad.length} risky practice${bad.length === 1 ? "" : "s"}`),
      el("p", { class: "fine" }, bad.length ? (bad[0].title + (bad.length > 1 ? `, plus ${bad.length - 1} more.` : ".")) : "See the answers and supporting policy sentences.")),
    tipsBlock(),
    signedIn() ? el("button", { class: "btn", onclick: openDetails }, `See all ${report.checks.length} answers →`)
      : el("section", { class: "summary-card" },
        el("b", {}, "Turn this summary into action"),
        el("p", { class: "fine" }, "Create a free account to see all answers, deletion and opt-out steps, and track your requests."),
        el("button", { class: "btn", onclick: () => connect("signup") }, "Sign up free to see the next steps"),
        el("button", { class: "linklike small-link", onclick: () => connect("signin") }, "Already have an account? Sign in")),
    el("button", { class: "linklike small-link", onclick: () => S.page?.isPolicy && samePage(S.result.url, S.page.url) ? checkThisPage() : check(S.result.url) }, "Check policy again"),
    el("p", { class: "fine" }, "Saved results may be out of date. Check again to compare the policy."),
    el("p", { class: "status", id: "status", role: "status" })));
}

async function openDetails() {
  if (!signedIn()) return signedOutView();
  if (!S.result.summaryOnly) return cardView();
  setStatus("Loading your detailed report…", "busy");
  await check(S.result.url);
  if (signedIn() && S.result && !S.result.summaryOnly) cardView();
}

/* ---------- Policy-backed rights, quickest route first ---------- */
const RIGHT_LABELS = { delete: "Delete my data", optout: "Opt out", access: "Get a copy" };
function rightLine(c) {
  const kind = rightFor(c);
  if (!kind) return line(c, c.title, el("small", {}, c.label));
  return el("div", { class: "line right-row" },
    el("details", {}, el("summary", {}, c.title), quote(c)),
    el("button", { class: "mini ghost", onclick: () => rightsView(kind) }, `${RIGHT_LABELS[kind]} →`));
}

function policyBar() {
  // Access is an extra extracted right; the bar represents the report’s eight core questions.
  const checks = S.result.report.checks.filter((c) => c.id !== "access");
  const count = checks.filter((c) => c.tone === "bad").length;
  const order = { bad: 0, good: 2 };
  return el("section", { class: "summary-card policy-bar", "aria-label": `${count} of ${checks.length} privacy concerns identified` },
    el("p", { class: "policy-bar-count" }, el("b", {}, String(count)), ` of ${checks.length} privacy concerns identified`),
    el("div", { class: "answer-strip", "aria-hidden": "true" },
      [...checks].sort((a, b) => (order[a.tone] ?? 1) - (order[b.tone] ?? 1)).map((c) =>
        el("i", { class: c.tone === "bad" ? "red" : c.tone === "good" ? "grn" : "yel", title: c.title }))));
}

async function rightsView(kind) {
  if (!signedIn()) return signedOutView();
  S.right = kind;
  const { site, report } = S.result;
  const check = report.checks.find((c) => c.id === kind && rightFor(c));
  if (!check) return cardView();
  const completed = (await chrome.storage.local.get(`completed:${S.result.url}:optout`))[`completed:${S.result.url}:optout`];
  const steps = report.steps || [];
  const routeKinds = kind === "delete" ? ["delete", "rights"] : kind === "access" ? ["rights"] : ["ads", "sale", "cookies", "settings"];
  const fixes = S.result.fixes || [];
  let route = routeKinds.map((k) => fixes.find((f) => f.kind === k && f.source !== "industry" && safeUrl(f.url))).find(Boolean);
  const policyStep = steps.find((s) => s.kind === (kind === "optout" ? "optout_link" : "rights_link") && s.target?.kind === "url" && safeUrl(s.target.value));
  if (!route && policyStep) route = { url: policyStep.target.value, label: policyStep.title, source: "policy" };
  const instruction = steps.find((s) => s.kind === (kind === "optout" ? "optout_link" : "rights_link") && s.target?.kind === "settings");
  const to = steps.find((s) => s.kind === `request_${kind}`)?.to || steps.find((s) => s.kind === "request_delete")?.to;
  const cards = [];
  const stepCard = (title, ...children) => el("section", { class: "step-card" }, el("h3", {}, el("span", { class: "step-number" }, String(cards.length + 1)), title), ...children);
  if (route || instruction) {
    const track = el("div");
    cards.push(stepCard(kind === "optout" ? "Use their privacy controls" : "Quickest: their own request page",
      el("p", {}, instruction?.title || route?.label || "Follow the instructions on their page."),
      route ? el("p", { class: "fine" }, route.source === "known" ? "From Inkwell’s checked links." : "Linked from the policy.") : null,
      route ? link(`Open ${site} ${kind === "optout" ? "privacy settings" : "request page"} ↗`, safeUrl(route.url)) : null,
      el("button", { class: "mini ghost", onclick: async (e) => {
        if (kind === "optout") { await saveSettings({ [`completed:${S.result.url}:optout`]: true }); e.target.textContent = "✓ Marked complete"; }
        else { await trackRequest(kind, "Website form", `${RIGHT_LABELS[kind]} through website`, track); e.target.disabled = true; }
      } }, kind === "optout" ? completed ? "✓ Marked complete" : "I did it ✓" : "I submitted the request ✓"), track));
  }
  if (kind === "optout") {
    const toggle = el("input", { type: "checkbox", class: "switch", checked: S.settings.gpc, "aria-label": "Send Global Privacy Control", onchange: async (e) => {
      if (e.target.checked) { await turnOnGpc(); e.target.checked = S.settings.gpc; }
      else { await msg("gpc-set", { on: false }); S.settings.gpc = false; }
    } });
    cards.push(stepCard('Send the “Don’t sell or share” signal',
      el("label", { class: "opt" }, toggle, el("span", {}, "Sends Global Privacy Control to websites you visit. A site’s response depends on applicable law and its practices.")),
      el("p", { class: "status", id: "status", role: "status" })));
    // Unsubscribe instructions appear only when present in the supporting evidence.
    if (/unsubscribe/i.test(check.evidence.map((e) => e.text).join(" "))) cards.push(stepCard("Unsubscribe from marketing emails", el("p", {}, "Use the unsubscribe instructions in the policy sentence above.")));
  }
  if (to) {
    const draft = TEMPLATES[kind].make(site, S.auth?.name || "[your name]", S.auth?.email || "[the email on your account]");
    const text = el("textarea", { class: "mail", rows: "6", "aria-label": "Request email" });
    text.value = `Subject: ${draft.subject}\n\n${draft.body}`;
    const parts = () => { const m = text.value.match(/^Subject:\s*(.*)\n\n([\s\S]*)$/); return m ? { subject: m[1], body: m[2] } : { subject: draft.subject, body: text.value }; };
    const after = el("div");
    const email = el("a", { class: "mini", href: mailto(to, draft), onclick: () => { email.href = mailto(to, parts()); } }, "Open in email");
    cards.push(stepCard(route ? "Or send a request email" : "Send a request email",
      el("p", {}, `Addressed to ${to}, found in the policy.`), text,
      el("div", { class: "actions" }, email, el("button", { class: "mini ghost", onclick: async (e) => {
        try { await navigator.clipboard.writeText(text.value); e.target.textContent = "Copied ✓"; } catch { text.select(); }
      } }, "Copy text")),
      el("p", { class: "fine" }, "Send it from your email app, then confirm below to start tracking."),
      el("button", { class: "mini ghost", onclick: async (e) => { await trackRequest(kind, to, parts().subject, after); e.target.disabled = true; } }, "I sent it · track my request"), after));
  } else {
    cards.push(stepCard("Contact the company",
      el("p", {}, "The policy gives no request email address. Use the policy’s contact section to find a request channel."),
      link("Open policy and contact details ↗", safeUrl(S.result.url))));
  }
  const due = deadline(S.settings.region);
  show(el("div", { class: "pad" },
    el("button", { class: "linklike back", onclick: () => { S.right = null; cardView(); } }, `← Back to ${site}`),
    el("p", { class: "lead tight" }, `${RIGHT_LABELS[kind]}${kind === "optout" ? " at " : " from "}${site}`),
    el("p", { class: "fine" }, "The policy says you can. Pick the quickest way that works for you."),
    quote(check), cards,
    el("p", { class: "fine" }, `Tracked requests use ${due.text} as a response target for your selected region. Exceptions and extensions may apply.`),
    kind === "delete" ? el("p", { class: "fine" }, "Deleting your account may also delete your messages. Save anything you need first.") : null));
}

async function trackRequest(kind, to, subject, after) {
  if (!signedIn()) return signedOutView();
  const requests = await listRequests();
  const existing = requests.find((r) => r.policy === S.result.url && r.kind === kind && r.status === "waiting");
  if (!existing) {
    const sentAt = Date.now();
    await saveRequests([{ id: crypto.randomUUID(), company: S.result.site, policy: S.result.url, kind, title: TEMPLATES[kind].title,
      to, subject, sentAt, region: S.settings.region, dueAt: dueDate(sentAt, S.settings.region), status: "waiting" }, ...requests]);
    await msg("check-requests");
  }
  after.replaceChildren(el("div", { class: "ok" }, "✓ Added to ", el("button", { class: "linklike", onclick: () => openTab(chrome.runtime.getURL("requests.html")) }, "My requests")));
}

/* ---------- Settings ---------- */

function settingsView() {
  const back = () => (S.result ? signedIn() ? cardView() : summaryView() : S.config && (!S.config.enabled || (S.auth && !S.auth.open)) && S.tab ? homeView() : init());
  const toggle = (on, onchange) => el("input", { type: "checkbox", class: "switch", checked: on, onchange });
  const gpc = toggle(S.settings.gpc, async (e) => {
    if (e.target.checked) { e.target.checked = false; await turnOnGpc(); return; }
    await msg("gpc-set", { on: false }); S.settings.gpc = false;
  });
  const tips = toggle(S.settings.tips, async (e) => { S.settings.tips = e.target.checked; await saveSettings({ tips: e.target.checked }); });
  const region = el("select", { class: "input", onchange: async (e) => { S.settings.region = e.target.value; await saveSettings({ region: e.target.value }); } },
    el("option", { value: "us", selected: S.settings.region === "us" }, "United States (45 days)"),
    el("option", { value: "eu", selected: S.settings.region === "eu" }, "EU or UK (1 month)"),
    el("option", { value: "other", selected: S.settings.region === "other" }, "Somewhere else (we'll use 45 days)"));
  const server = el("input", { class: "input", type: "url", value: S.settings.api });
  const hasAccount = signedIn();
  show(el("div", { class: "pad" },
    el("button", { class: "linklike back", onclick: back }, "← Back"),
    el("p", { class: "tight" }, el("strong", {}, "Settings")),
    hasAccount ? el("label", { class: "opt" }, gpc, el("span", {}, el("b", {}, "Tell every site: don't sell or share my data"),
      "Sends the Global Privacy Control signal to every website you visit. In California and several other US states, companies must follow it.")) : null,
    el("label", { class: "opt" }, tips, el("span", {}, el("b", {}, "Show sign-up quick wins"),
      "Points out optional fields and pre-ticked boxes on sign-up pages, only when you open Inkwell.")),
    el("label", { class: "field" }, el("b", {}, "Where you live"), el("span", { class: "fine" }, "Sets how long companies have to answer your requests."), region),
    el("button", { class: "btn ghost", onclick: () => openTab(chrome.runtime.getURL("requests.html")) }, "My requests"),
    el("button", { class: "btn ghost rate-btn", onclick: () => openTab(rateUrl(0, S.result?.site)) }, "★ Rate Inkwell"),
    el("button", { class: "linklike small-link", onclick: () => openTab(`${S.api}/reviews.html`) }, "Read what others think"),
    el("p", { class: "fine" }, hasAccount ? `Signed in as ${S.auth.name || S.auth.email}. ` : "Not signed in. ",
      hasAccount ? el("button", { class: "linklike", onclick: async () => { await msg("sign-out", { website: true }); S.auth = null; signedOutView(); } }, "Sign out") : null),
    el("details", { class: "fold" }, el("summary", {}, "Advanced: Inkwell server"),
      el("p", { class: "fine" }, "For testing with a local server, use http://127.0.0.1:7860."),
      el("form", { class: "manual", onsubmit: async (e) => {
        e.preventDefault();
        const value = server.value.trim().replace(/\/+$/, "");
        if (!/^https?:\/\/[^/]+$/i.test(value)) return;
        await saveSettings({ api: value }); await msg("sign-out"); init();
      } }, server, el("button", { class: "btn ghost small", type: "submit" }, "Save")))));
}

document.getElementById("open-settings").addEventListener("click", accountView);
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;
  if (changes.auth) {
    S.auth = changes.auth.newValue || null;
    updateAccount();
    if (!S.auth && S.config?.enabled) { S.right = null; if (S.result) summaryView(); else homeView(); }
    else init();
  }
});
init();
