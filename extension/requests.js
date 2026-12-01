// My requests: every request sent from the extension, its legal deadline, and a reminder when a company is late.
import { safeUrl } from "./rights.js";
import { DAY, TEMPLATES, el, listRequests, mailto, saveRequests, shortDate } from "./common.js";

const list = document.getElementById("list");

async function update(id, patch) {
  const requests = await listRequests();
  const i = requests.findIndex((r) => r.id === id);
  if (i >= 0) { requests[i] = { ...requests[i], ...patch }; await saveRequests(requests); }
  render();
}

async function remove(id) {
  await saveRequests((await listRequests()).filter((r) => r.id !== id));
  render();
}

function escalation(r) {
  if (!r.remindedAt) return null;
  const external = (title, href) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, title);
  return el("details", { class: "escalation" }, el("summary", {}, "Still no answer? Explore complaint options"),
    el("p", { class: "fine" }, "Keep your original request, the date you sent it, your reminder, and any replies. Use the official authority’s guidance to check which complaint process applies."),
    r.region === "eu" ? el("p", {},
      external("Find an EU/EEA data protection authority ↗", "https://www.edpb.europa.eu/about-edpb/our-members_en"), " · ",
      external("UK: ICO complaint options ↗", "https://ico.org.uk/make-a-complaint/"))
      : r.region === "other" ? el("p", { class: "fine" }, "Check the policy’s complaints section for the relevant privacy authority in your region.")
      : el("p", {}, external("Find your state’s attorney general ↗", "https://www.usa.gov/state-attorney-general")));
}

function row(r, auth) {
  const now = Date.now();
  const left = Math.ceil((r.dueAt - now) / DAY);
  const late = r.status === "waiting" && now > r.dueAt;
  const total = Math.max(1, (r.dueAt - r.sentAt) / DAY);
  const status = r.status === "done" ? el("span", { class: "st done" }, "Done")
    : late ? el("span", { class: "st late" }, `Overdue by ${Math.max(1, Math.ceil((now - r.dueAt) / DAY))} day${Math.ceil((now - r.dueAt) / DAY) === 1 ? "" : "s"}`)
    : el("span", { class: "st wait" }, `${Math.max(0, left)} days left`);
  const progress = r.status === "done" ? el("div", {}, el("small", {}, `Marked answered ${shortDate(r.doneAt || now)}`))
    : late ? el("div", {}, el("small", {}, "They haven't replied in time."))
    : el("div", {}, el("small", {}, `${left} day${left === 1 ? "" : "s"} left`),
      el("div", { class: "bar" }, el("i", { style: `width:${Math.min(100, Math.max(3, ((now - r.sentAt) / DAY / total) * 100))}%` })));
  const reminder = () => TEMPLATES.reminder.make(r.company, auth?.name || "[your name]", auth?.email || "[the email on your account]", r);
  const actions = [];
  if (late && r.to !== "Website form") actions.push(el("a", { class: "mini", href: mailto(r.to, reminder()) }, "Send reminder"));
  if (late) actions.push(el("button", { class: "mini ghost", onclick: () => update(r.id, { remindedAt: Date.now() }) }, r.remindedAt ? "Reminder sent ✓" : "I sent a reminder"));
  if (r.status !== "done") actions.push(el("button", { class: "mini ghost", onclick: () => update(r.id, { status: "done", doneAt: Date.now() }) }, "Mark answered"));
  else actions.push(el("button", { class: "mini ghost", onclick: () => update(r.id, { status: "waiting", doneAt: null }) }, "Reopen"));
  actions.push(el("button", { class: "mini ghost", title: "Remove from the list", onclick: () => remove(r.id) }, "Remove"));
  return el("li", { class: `rq${late ? " late" : ""}` },
    el("div", { class: "request-title" }, el("b", {}, `${r.company} · ${r.title}`)),
    el("div", {}, `Sent ${shortDate(r.sentAt)}`, el("small", {}, `Due ${shortDate(r.dueAt)} · to ${r.to}`)),
    status, progress, el("div", { class: "actions" }, actions),
    late ? el("div", { class: "overdue-help" },
      r.remindedAt ? "Still no answer after your reminder? Review the company’s contact and complaint process in its policy." : "Send a follow-up through the same channel you used for the original request.",
      safeUrl(r.policy) ? el("a", { href: safeUrl(r.policy), target: "_blank", rel: "noopener noreferrer" }, " Open policy and contact details ↗") : null,
      el("details", {}, el("summary", {}, "Ready-written reminder"),
        el("pre", { class: "reminder-draft" }, `${reminder().subject}\n\n${reminder().body}`),
        el("button", { class: "mini ghost", onclick: async (e) => {
          try { const draft = reminder(); await navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`); e.target.textContent = "Copied ✓"; }
          catch { e.target.textContent = "Select and copy the draft above"; }
        } }, "Copy reminder")),
      escalation(r),
      el("p", { class: "fine" }, "Keep a copy of your request and any replies. Response periods may have exceptions or extensions.")) : null);
}

async function render() {
  const [requests, { auth }] = await Promise.all([listRequests(), chrome.storage.local.get("auth")]);
  if (auth && !auth.open && !requests.length) {
    list.replaceChildren(el("li", { class: "empty" }, "No requests yet. Use a privacy-right button on the Inkwell card, then confirm when you have sent your request to track it here."));
    return;
  }
  if (!auth || auth.open) {
    list.replaceChildren(el("li", { class: "empty" }, "Sign in to view your requests and privacy action steps.",
      el("button", { class: "btn", onclick: async () => { await chrome.runtime.sendMessage({ type: "connect-start", mode: "signup" }); } }, "Sign up free")));
    return;
  }
  const order = (r) => (r.status === "done" ? 2 : r.dueAt < Date.now() ? 0 : 1);
  list.replaceChildren(...[...requests].sort((a, b) => order(a) - order(b) || a.dueAt - b.dueAt).map((r) => row(r, auth)));
}

chrome.storage.onChanged.addListener((changes) => { if (changes.auth || Object.keys(changes).some((k) => k.startsWith("requests"))) render(); });
render();

setInterval(render, 60000);
