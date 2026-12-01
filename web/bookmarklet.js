// The "Check with Inkwell" bookmark (a bookmarklet): a bookmark whose address is a small script. Clicked on any page,
// it takes that page's text and address, opens Inkwell in a new tab and hands them over with postMessage.
// app.html?from=bookmark shows where the text came from and checks it only when asked.
// It runs nothing of ours inside the other site and calls no API from it, so site security rules (CSP, CORS) and
// third-party cookie blocking don't get in the way, and sign-in works as usual in the Inkwell tab.
import { el } from "./shared.js";

const USED = "inkwell-bm-used", SEEN = "inkwell-bm-seen";
const get = (k) => { try { return !!localStorage.getItem(k); } catch { return false; } };
const set = (k) => { try { localStorage.setItem(k, "1"); } catch { /* not remembered */ } };

/** True once the bookmark has brought a page to Inkwell in this browser. */
export const bookmarkUsed = () => get(USED);
export const markBookmarkUsed = () => set(USED);
/** True once someone has seen the bookmark page (or used the bookmark): the "New" badge can go. */
export const bookmarkSeen = () => get(SEEN) || get(USED);
export const markBookmarkSeen = () => set(SEEN);

/** The bookmarklet's address, for an Inkwell site at `origin`. The script is dependency-free: it runs on the other page. */
export function bookmarkletSource(origin) {
  const code = function (O) {
    var root = document.querySelector("main, article, [role=main]");
    var from = root && root.innerText.length > 1500 ? root : document.body;
    var lines = (from.innerText || "").split(/\n+/).map(function (l) { return l.replace(/[ \t ]+/g, " ").trim(); })
      .filter(function (l) { return l; });
    var data = { source: "inkwell-bookmarklet", url: location.href, title: document.title, text: lines.join("\n\n").slice(0, 900000) };
    var w = window.open(O + "/app.html?from=bookmark", "_blank");
    if (!w) { alert("Inkwell: your browser blocked the new tab. Allow pop-ups for this site, then click the bookmark again."); return; }
    var tries = 0, timer = setInterval(function () {
      try { w.postMessage(data, O); } catch (e) { /* tab still loading */ }
      if (++tries > 120) clearInterval(timer);
    }, 500);
    window.addEventListener("message", function (e) {
      if (e.origin === O && e.data && e.data.type === "inkwell-got-it") clearInterval(timer);
    });
  };
  return `javascript:(${code.toString().replace(/\s*\n\s*/g, " ")})(${JSON.stringify(origin)});void 0`;
}

/**
 * The draggable "Check with Inkwell" button. Dragging it to the bookmarks bar makes the bookmark; clicking it here
 * would only open another Inkwell tab, so a click shows `hint` (or a short note under the button) instead.
 */
export function bookmarkButton({ cls = "", hint = null } = {}) {
  const note = hint || el("span", { class: "bm-hint", role: "status", hidden: true }, "Drag it to your bookmarks bar instead of clicking it.");
  const a = el("a", { class: `bm-btn ${cls}`.trim(), href: "#", draggable: "true", title: "Drag me to your bookmarks bar",
    onclick: (e) => { e.preventDefault(); note.hidden = false; } },
    el("img", { src: "logo.svg?v=2", alt: "" }), "Check with Inkwell");
  a.setAttribute("href", bookmarkletSource(location.origin));
  a.addEventListener("dragstart", () => markBookmarkSeen());
  return hint ? a : el("span", { class: "bm-wrap" }, a, note);
}
