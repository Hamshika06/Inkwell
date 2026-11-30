// Background worker: keeps the Inkwell sign-in, turns the "don't sell or share" signal on and off, and
// reminds people about requests that are due. It never reads pages by itself; the popup does that on a click.
import { DAY, apiBase, getSettings, listRequests, saveRequests, saveSettings, shortDate } from "./common.js";

async function badge(tabId, count) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#b8322a" });
  await chrome.action.setBadgeText({ tabId, text: count ? String(count) : "" });
}
async function restoreBadge(tabId, url) {
  try {
    const key = `result:${new URL(url).origin}`;
    const result = (await chrome.storage.local.get(key))[key];
    await badge(tabId, result?.report?.checks?.filter((c) => c.tone === "bad").length || 0);
  } catch { /* Browser-internal page or closed tab. */ }
}
chrome.tabs.onUpdated.addListener((id, change, tab) => { if (change.url || change.status === "complete") restoreBadge(id, tab.url); });
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try { const tab = await chrome.tabs.get(tabId); await restoreBadge(tabId, tab.url); } catch { /* Tab closed. */ }
});
const GPC_RULE = 1;
const ALL_TYPES = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest",
  "ping", "csp_report", "media", "websocket", "other"];

/* ---------- Sign-in ---------- */

/** A fresh Firebase ID token for API calls; "" when the server needs no sign-in; null when signed out. */
async function idToken() {
  const { auth } = await chrome.storage.local.get("auth");
  if (!auth) return null;
  if (auth.open) return "";
  const { token } = await chrome.storage.session.get("token");
  if (token && token.exp > Date.now() + 60_000) return token.value;
  const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(auth.apiKey)}`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: auth.refreshToken }),
  });
  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) await signOut();  // Revoked or expired.
    return null;
  }
  const data = await response.json();
  if ((await chrome.storage.local.get("auth")).auth?.refreshToken !== auth.refreshToken) return null;
  if (data.refresh_token && data.refresh_token !== auth.refreshToken) await chrome.storage.local.set({ auth: { ...auth, refreshToken: data.refresh_token } });
  await chrome.storage.session.set({ token: { value: data.id_token, exp: Date.now() + Number(data.expires_in || 3600) * 1000 } });
  return data.id_token;
}

async function signOut(website = false) {
  await listRequests(); // Migrate older requests while their owner is still known.
  await chrome.storage.local.remove("auth");
  const session = await chrome.storage.session.get(null);
  await chrome.storage.session.remove(Object.keys(session).filter((key) => key === "token" || key === "pending" || key.startsWith("result:")));
  const stored = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(stored).filter((key) => key.startsWith("result:")));
  for (const tab of await chrome.tabs.query({})) { if (tab.id) await badge(tab.id, 0); }
  const notifications = await chrome.notifications.getAll();
  for (const id of Object.keys(notifications)) { if (id.startsWith("request:")) await chrome.notifications.clear(id); }
  if (website) {
    const settings = await getSettings();
    await chrome.tabs.create({ url: `${apiBase(settings)}/connect.html?mode=signout`, active: false });
  }
}

function trustedSite(sender) {
  return getSettings().then((settings) => {
    try { return new URL(sender.url).origin === new URL(apiBase(settings)).origin; } catch { return false; }
  });
}
async function watchWebsite(sender) {
  if (!sender.tab?.id || sender.frameId && sender.frameId !== 0 || !(await trustedSite(sender))) return false;
  const result = await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [0] },
    world: "MAIN", files: ["auth-watch.js"] });
  return result[0]?.result === true;
}

/** Reattach after an unpacked-extension reload, including to already-open website tabs. */
async function syncWebsite() {
  const settings = await getSettings();
  const origin = new URL(apiBase(settings)).origin;
  const tabs = (await chrome.tabs.query({})).filter((tab) => {
    try { return new URL(tab.url).origin === origin; } catch { return false; }
  });
  const results = await Promise.allSettled(tabs.map(async (tab) => {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ["bridge.js"] });
    return watchWebsite({ tab, url: tab.url, frameId: 0 });
  }));
  return results.some((result) => result.status === "fulfilled" && result.value);
}

async function syncAuth(auth, sender) {
  if (!(await trustedSite(sender))) return false;
  if (!auth) {
    if ((await chrome.storage.local.get("auth")).auth) await signOut();
    return true;
  }
  // Older deployed connect pages send email but no uid. Keep that handoff working.
  if (!auth.open && (!auth.refreshToken || !auth.apiKey || (!auth.uid && !auth.email))) return false;
  const previous = (await chrome.storage.local.get("auth")).auth;
  const sameUser = previous?.open && auth.open || previous && !previous.open && !auth.open &&
    (previous.uid && auth.uid ? previous.uid === auth.uid : previous.email && previous.email === auth.email);
  if (previous && !sameUser) await signOut();
  const nextAuth = auth.open ? { open: true } : {
    ...(auth.uid || (previous?.email === auth.email && previous?.uid) ? { uid: auth.uid || previous.uid } : {}),
    refreshToken: auth.refreshToken, apiKey: auth.apiKey,
    email: auth.email || "", name: auth.name || "" };
  if (JSON.stringify(previous) !== JSON.stringify(nextAuth)) {
    await chrome.storage.local.set({ auth: nextAuth });
    await chrome.storage.session.remove("token");
  }
  return true;
}

/** The connect page on Inkwell's site handed over a sign-in: keep it, close that tab, go back to the checked page. */
async function connected(auth, sender) {
  if (!(await trustedSite(sender))) throw new Error("This website does not match the server in the extension’s Settings. Open Inkwell from the extension and try again.");
  if (!(await syncAuth(auth, sender))) throw new Error("The website sent incomplete sign-in data. Reload this page and try again.");
  const { returnTo } = await chrome.storage.session.get("returnTo");
  await chrome.storage.session.remove("returnTo");
  setTimeout(async () => {
    try { if (sender.tab?.id) await chrome.tabs.remove(sender.tab.id); } catch { /* already closed */ }
    if (returnTo) {
      try {
        const tab = await chrome.tabs.update(returnTo, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
      } catch { /* that tab was closed */ }
    }
  }, 1200);
  return true;
}

/* ---------- "Don't sell or share my data" (Global Privacy Control) ---------- */

async function applyGpc(on) {
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [GPC_RULE],
    addRules: on ? [{ id: GPC_RULE, priority: 1, condition: { urlFilter: "*", resourceTypes: ALL_TYPES },
      action: { type: "modifyHeaders", requestHeaders: [{ header: "Sec-GPC", operation: "set", value: "1" }] } }] : [],
  });
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ["gpc"] });
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: ["gpc"] });
  if (on) {
    await chrome.scripting.registerContentScripts([{ id: "gpc", matches: ["<all_urls>"], js: ["gpc.js"],
      runAt: "document_start", world: "MAIN", allFrames: true, persistAcrossSessions: true }]);
  }
}

/** On start: the switch stays on only while Chrome still allows it on every site. */
async function syncGpc() {
  const { gpc } = await getSettings();
  const allowed = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  if (gpc && !allowed) await saveSettings({ gpc: false });
  await applyGpc(gpc && allowed);
}

/* ---------- Request reminders ---------- */

async function checkRequests() {
  const requests = await listRequests();
  const now = Date.now();
  let changed = false;
  for (const r of requests) {
    if (r.status !== "waiting") continue;
    if (now > r.dueAt && !r.remindedLate) {
      notify(r.id, `${r.company} is late`, `They haven't answered your “${r.title}” request, due ${shortDate(r.dueAt)}. You can send a reminder.`);
      r.remindedLate = changed = true;
    } else if (now > r.dueAt - 5 * DAY && now <= r.dueAt && !r.remindedSoon) {
      notify(r.id, `${r.company} has five days left`, `Your “${r.title}” request is due ${shortDate(r.dueAt)}. Has it been answered?`);
      r.remindedSoon = changed = true;
    }
  }
  if (changed) await saveRequests(requests);
}

function notify(id, title, message) {
  chrome.notifications.create(`request:${id}`, { type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 1 });
}

/* ---------- Wiring ---------- */

chrome.runtime.onInstalled.addListener(() => { syncGpc(); syncWebsite(); chrome.alarms.create("requests", { periodInMinutes: 360 }); });
chrome.runtime.onStartup.addListener(async () => { syncGpc(); checkRequests(); syncWebsite();
  for (const tab of await chrome.tabs.query({})) restoreBadge(tab.id, tab.url);
});
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === "requests") checkRequests(); });
// Chrome may close the popup while it asks for a permission; finish what the person asked for here.
chrome.permissions.onAdded.addListener(async (added) => {
  const { pending } = await chrome.storage.session.get("pending");
  if (!pending) return;
  await chrome.storage.session.remove("pending");
  if (pending.gpc && added.origins?.includes("<all_urls>")) { await saveSettings({ gpc: true }); await applyGpc(true); }
  if (pending.block && added.permissions?.includes("contentSettings")) {
    await chrome.contentSettings.location.set({ primaryPattern: `${pending.block}/*`, setting: "block" });
  }
});
chrome.permissions.onRemoved.addListener(async (removed) => {
  if (removed.origins?.includes("<all_urls>")) { await saveSettings({ gpc: false }); await applyGpc(false); }
});
chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith("request:")) chrome.tabs.create({ url: chrome.runtime.getURL("requests.html") });
  chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handlers = {
    token: () => idToken(),
    "sign-out": () => signOut(!!message.website),
    "auth-state": () => syncAuth(message.auth, sender),
    "auth-watch": () => watchWebsite(sender),
    "sync-website": () => syncWebsite(),
    "website-signed-out": async () => {
      if (!(await trustedSite(sender))) return false;
      await signOut();
      if (sender.tab?.id && new URL(sender.url).pathname === "/connect.html") await chrome.tabs.remove(sender.tab.id);
      return true;
    },
    badge: () => badge(message.tabId, message.count),
    "connect-start": async () => {
      await chrome.storage.session.set({ returnTo: message.tabId });
      const settings = await getSettings();
      await chrome.tabs.create({ url: `${apiBase(settings)}/connect.html?mode=${message.mode === "signup" ? "signup" : "signin"}` });
      return true;
    },
    connect: () => connected(message.auth || {}, sender),
    "gpc-set": async () => { await saveSettings({ gpc: !!message.on }); await applyGpc(!!message.on); return true; },
    "check-requests": () => checkRequests(),
  };
  const handler = handlers[message?.type];
  if (!handler) return false;
  // Only origin-validated authentication messages may come from the website bridge.
  if (!["connect", "auth-state", "auth-watch", "website-signed-out"].includes(message.type) && sender.id !== chrome.runtime.id) return false;
  if (!["connect", "auth-state", "auth-watch", "website-signed-out"].includes(message.type) && sender.url && !sender.url.startsWith(chrome.runtime.getURL(""))) return false;
  Promise.resolve(handler()).then((value) => reply({ ok: true, value }), (error) => reply({ ok: false, error: String(error?.message || error) }));
  return true;
});
