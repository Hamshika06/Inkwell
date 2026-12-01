// The "Check with Inkwell" bookmark page: the button to drag to the bookmarks bar, how to use it, and answers.
import { currentUser, startAuth, toggleTheme } from "./auth.js";
import { bookmarkletSource, markBookmarkSeen } from "./bookmarklet.js";
import { mountMenus } from "./menu.js";
import { mountShell } from "./shell.js";
import { initTour } from "./tour.js";

const $ = (id) => document.getElementById(id);

markBookmarkSeen();  // The "New" badge in the menu can go now.
const link = $("bookmarklet");
link.setAttribute("href", bookmarkletSource(location.origin));
// Clicking it here would just open another Inkwell tab: explain that it's meant to be dragged.
link.addEventListener("click", (e) => { e.preventDefault(); $("getp-click-note").hidden = false; });

$("theme").addEventListener("click", toggleTheme);
mountMenus(document.querySelector(".nav-links")); mountShell("get.html");
(async () => {
  let signedIn = false;
  try {
    const ctx = await startAuth();
    signedIn = !ctx.enabled || !!(await currentUser(ctx));
    if (ctx.enabled && signedIn) { $("nav-signin").hidden = true; $("nav-cta").textContent = "Open Inkwell"; }
  } catch { /* server asleep: the page still works */ }
  initTour({ signedIn });
})();
