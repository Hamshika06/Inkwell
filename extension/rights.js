// Evidence-backed rights and safe destinations, shared with regression tests.
export function safeUrl(value) {
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; }
}

export function rightFor(check) {
  return check.tone === "good" && check.evidence?.length && ["delete", "optout", "access"].includes(check.id) ? check.id : null;
}

export function accessCheck(text) {
  const match = text.match(/[^.!?\n]*(?:you (?:may|can|have the right to)|your right to|right to request)[^.!?\n]*(?:access (?:to )?(?:your|the) (?:personal )?(?:data|information)|(?:a )?copy of (?:your|the) (?:personal )?(?:data|information))[^.!?\n]*[.!?]?/i);
  if (!match || /\b(?:cannot|can't|not entitled|do not have)\b/i.test(match[0])) return null;
  return { id: "access", title: "Lets you get a copy", tone: "good", label: "Yes", evidence: [{ text: match[0].trim(), segment_id: text.slice(0, match.index).split(/\n[ \t]*\n/).length - 1 }] };
}

export function dueDate(sentAt, region) {
  const date = new Date(sentAt);
  if (region !== "eu") return sentAt + 45 * 86400000;
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, end));
  return date.getTime();
}
