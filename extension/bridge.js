// Re-injection is needed after extension reloads; retain only one listener per page.
(() => {
if (globalThis.__inkwellBridgeListener) removeEventListener("message", globalThis.__inkwellBridgeListener);
// Runs only on Inkwell's own website. When the connect page hands over the sign-in, pass it to the extension.
const receive = async (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data = event.data;
  if (!data || data.source !== "inkwell-page") return;
  if (data.type === "ping") {
    postMessage({ source: "inkwell-ext", type: "ready" }, location.origin);
  } else if (data.type === "auth-state") {
    let ok = false;
    try {
      const reply = await chrome.runtime.sendMessage({ type: "auth-state", auth: data.auth });
      ok = !!(reply?.ok && reply.value);
    } catch { /* A reloaded or disabled extension cannot acknowledge this page. */ }
    if (data.requestId) postMessage({ source: "inkwell-ext", type: "auth-synced", requestId: data.requestId, ok }, location.origin);
  } else if (data.type === "website-signed-out" && location.pathname === "/connect.html") {
    await chrome.runtime.sendMessage({ type: "website-signed-out" });
  } else if (data.type === "connect" && location.pathname === "/connect.html") {
    const auth = { open: !!data.open, refreshToken: data.refreshToken, apiKey: data.apiKey, email: data.email, name: data.name, uid: data.uid };
    try {
      const reply = await chrome.runtime.sendMessage({ type: "connect", auth });
      if (reply?.ok && reply.value) postMessage({ source: "inkwell-ext", type: "connected" }, location.origin);
      else postMessage({ source: "inkwell-ext", type: "connect-error", error: reply?.error || "The extension could not accept this sign-in. Reload the extension and this page, then try again." }, location.origin);
    } catch {
      postMessage({ source: "inkwell-ext", type: "connect-error", error: "The extension was reloaded or could not start. Reload this page, then try connecting again." }, location.origin);
    }
  }
};
globalThis.__inkwellBridgeListener = receive;
addEventListener("message", receive);

postMessage({ source: "inkwell-ext", type: "ready" }, location.origin);

chrome.runtime.sendMessage({ type: "auth-watch" }).catch(() => {});
})();
