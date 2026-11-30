// Runs in the Inkwell page's MAIN world. Observe its existing Firebase session even
// when the deployed website predates the extension bridge notifications.
(async () => {
  const key = "__inkwellExtensionAuthWatch";
  if (!globalThis[key]) {
    globalThis[key] = (async () => {
      const website = await import(new URL("/auth.js", location.origin).href);
      const ctx = await website.startAuth();
      function publish(user) {
        return new Promise((resolve) => {
          const requestId = crypto.randomUUID();
          const finish = (ok) => { clearTimeout(timer); removeEventListener("message", receive); resolve(ok); };
          function receive(event) {
            if (event.source !== window || event.origin !== location.origin || event.data?.source !== "inkwell-ext" ||
                event.data.type !== "auth-synced" || event.data.requestId !== requestId) return;
            finish(event.data.ok === true);
          }
          const timer = setTimeout(() => finish(false), 2500);
          addEventListener("message", receive);
          const auth = !ctx.enabled ? { open: true } : user ? {
            uid: user.uid, refreshToken: user.refreshToken, apiKey: ctx.auth.app.options.apiKey,
            email: user.email || "", name: user.displayName || (user.email || "").split("@")[0],
          } : null;
          postMessage({ source: "inkwell-page", type: "auth-state", auth, requestId }, location.origin);
        });
      }
      if (ctx.enabled) ctx.fb.onIdTokenChanged(ctx.auth, (user) => { void publish(user); });
      return { sync: async () => publish(ctx.enabled ? await website.currentUser(ctx) : null) };
    })();
  }
  try { return await (await globalThis[key]).sync(); }
  catch { delete globalThis[key]; return false; } // A network failure is not a sign-out.
})();
