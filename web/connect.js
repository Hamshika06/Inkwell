// Hands this browser's Inkwell sign-in to the Inkwell extension, then the extension closes this tab and
// returns the person to the page they were checking. The extension's small script on this site (bridge.js)
// receives the message; nothing is sent anywhere else. Without the extension, the page says so.
import { currentUser, isVerified, startAuth } from "./auth.js";

const $ = (id) => document.getElementById(id);
const say = (title, message, showActions = false) => {
  $("title").textContent = title; $("message").textContent = message; $("actions").hidden = !showActions;
  const retry = $("retry-connect");
  if (retry) retry.hidden = title !== "Couldn't connect";
};
const mode = new URLSearchParams(location.search).get("mode") === "signup" ? "signup" : "signin";
const toLogin = () => location.replace(`login.html?mode=${mode}&next=${encodeURIComponent("/connect.html")}`);

/** Resolves true once the extension answers on this page, false after a few seconds without it. */
function extensionPresent() {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { removeEventListener("message", onMessage); resolve(false); }, 3000);
    function onMessage(event) {
      if (event.source !== window || event.origin !== location.origin || event.data?.source !== "inkwell-ext" || event.data.type !== "ready") return;
      clearTimeout(timer); removeEventListener("message", onMessage); resolve(true);
    }
    addEventListener("message", onMessage);
    postMessage({ source: "inkwell-page", type: "ping" }, location.origin);
  });
}

function send(payload) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      removeEventListener("message", onMessage);
      resolve({ ok: false, error: "The extension did not respond. Reload it in chrome://extensions, then reload this page and try again." });
    }, 10000);
    function onMessage(event) {
      if (event.source !== window || event.origin !== location.origin || event.data?.source !== "inkwell-ext") return;
      if (!["connected", "connect-error"].includes(event.data.type)) return;
      clearTimeout(timer); removeEventListener("message", onMessage);
      resolve({ ok: event.data.type === "connected", error: event.data.error });
    }
    addEventListener("message", onMessage);
    postMessage({ source: "inkwell-page", type: "connect", ...payload }, location.origin);
  });
}

async function main() {
  let ctx;
  try { ctx = await startAuth(); } catch { return say("The server is waking up", "Reload this page in a minute.", false); }
  if (new URLSearchParams(location.search).get("mode") === "signout") {
    if (ctx.enabled) await ctx.fb.signOut(ctx.auth);
    postMessage({ source: "inkwell-page", type: "website-signed-out" }, location.origin);
    return say("You’re signed out", "You’re signed out of Inkwell and the extension.", true);
  }
  let payload = { open: true };  // Sign-in is off on this server: the extension needs no account.
  if (ctx.enabled) {
    const user = await currentUser(ctx);
    if (!user) return toLogin();
    if (!(await isVerified(user).catch(() => true))) return toLogin();
    payload = { uid: user.uid, refreshToken: user.refreshToken, apiKey: ctx.auth.app.options.apiKey,
                email: user.email || "", name: user.displayName || (user.email || "").split("@")[0] };
  }
  if (!(await extensionPresent())) {
    return say("You're signed in", "The Inkwell extension isn't installed in this browser, so there's nothing to connect. You can keep using Inkwell here.", true);
  }
  const result = await send(payload);
  if (result.ok) say("Extension connected", "Taking you back to the page you were checking. You can close this tab if it stays open.");
  else say("Couldn't connect", result.error || "Reload the extension and this page, then try again.", true);
}

document.getElementById("retry-connect")?.addEventListener("click", () => location.reload());
main();
