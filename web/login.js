import { applySavedTheme, currentUser, describeAuthError, isVerified, safeNext, startAuth, syncExtensionSignOut } from "./auth.js";

applySavedTheme();
const $ = (id) => document.getElementById(id);
const next = safeNext(new URLSearchParams(location.search).get("next"));
const RESEND_SECONDS = 60;
let ctx = null;
let mode = "signin";
let cooldown = null;

const TAGLINES = [
  "Know what you agreed to, before you agree.",
  "Do they sell your data? Get the answer, and the sentence that proves it.",
  "Every answer comes with the sentence it's based on.",
  "Find the opt-out link they buried in paragraph 37.",
  "Privacy policies are long. Checking one takes a minute.",
];

function rotateTaglines() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let i = 0;
  setInterval(() => {
    const el = $("tagline");
    el.classList.add("fade");
    setTimeout(() => { i = (i + 1) % TAGLINES.length; el.textContent = TAGLINES[i]; el.classList.remove("fade"); }, 450);
  }, 4200);
}

function message(text, ok = false) {
  $("auth-msg").textContent = text;
  $("auth-msg").classList.toggle("ok", ok);
  $("auth-msg").hidden = !text;
}

function busy(on) {
  for (const id of ["google", "github", "submit", "forgot"]) $(id).disabled = on;
}

function setMode(next) {
  mode = next;
  const signup = mode === "signup";
  $("mode-signin").setAttribute("aria-selected", String(!signup));
  $("mode-signup").setAttribute("aria-selected", String(signup));
  $("name-field").hidden = !signup;
  $("password-hint").hidden = !signup;
  $("forgot-row").hidden = signup;
  $("password").autocomplete = signup ? "new-password" : "current-password";
  $("submit").textContent = signup ? "Create account" : "Sign in";
  $("auth-title").textContent = signup ? "Create your account" : "Welcome back";
  $("auth-sub").textContent = signup ? "It's free. You get the full report and your opt-out links." : "Sign in to see your full privacy report cards.";
  message("");
}

/** After signing in: the paste page (never the dashboard), opening with a short welcome. */
function done() {
  const target = new URL(next.startsWith("/dashboard.html") ? "/app.html" : next, location.origin);
  const plain = target.pathname === "/app.html" && !target.searchParams.has("open") && !target.searchParams.has("recheck");
  if (plain) target.searchParams.set("welcome", mode === "signup" ? "new" : "back");
  location.replace(target.pathname + target.search + target.hash);
}

/* ---------- Email confirmation ---------- */

function startCooldown(seconds) {
  clearInterval(cooldown);
  let left = seconds;
  const tick = () => {
    $("resend").disabled = left > 0;
    $("resend").textContent = left > 0 ? `Resend email in ${left}s` : "Resend email";
    if (left-- <= 0) clearInterval(cooldown);
  };
  tick();
  cooldown = setInterval(tick, 1000);
}

function showVerify(user) {
  $("auth-ui").hidden = true;
  $("verify-ui").hidden = false;
  $("verify-email").textContent = user.email;
  $("auth-title").textContent = "Check your inbox";
  $("auth-sub").textContent = "Confirm your email address to start using Inkwell.";
  message("");
  startCooldown(0);
}

async function sendVerification(user) {
  // The link's confirmation page offers "Continue", back to this page.
  await ctx.fb.sendEmailVerification(user, { url: new URL("login.html", location.href).href });
  startCooldown(RESEND_SECONDS);
}

async function afterSignIn(user) {
  if (await isVerified(user)) return done();
  showVerify(user);
}

async function checkVerified() {
  message("");
  $("verified").disabled = true;
  try {
    if (await isVerified(ctx.auth.currentUser)) return done();
    message("We can't see your confirmation yet. Open the link in the email, then try again.");
  } catch (error) {
    message(describeAuthError(error));
  } finally {
    $("verified").disabled = false;
  }
}

async function resend() {
  message("");
  $("resend").disabled = true;
  try {
    await sendVerification(ctx.auth.currentUser);
    message(`A new link is on its way to ${ctx.auth.currentUser.email}.`, true);
  } catch (error) {
    message(describeAuthError(error));
    $("resend").disabled = false;
  }
}

async function useDifferentEmail() {
  await ctx.fb.signOut(ctx.auth);
  await syncExtensionSignOut();
  $("verify-ui").hidden = true;
  $("auth-ui").hidden = false;
  $("password").value = "";
  setMode("signup");
  $("email").focus();
}

async function withProvider(provider) {
  const { fb, auth } = ctx;
  message(""); busy(true);
  try {
    await fb.signInWithPopup(auth, provider);
    done();
  } catch (error) {
    if (error.code === "auth/popup-blocked") return fb.signInWithRedirect(auth, provider);
    message(describeAuthError(error));
  } finally {
    busy(false);
  }
}

async function submitEmail(event) {
  event.preventDefault();
  const { fb, auth } = ctx;
  const email = $("email").value.trim(), password = $("password").value, name = $("name").value.trim();
  if (!email) return message("Enter your email address.");
  if (!password) return message("Enter your password.");
  if (mode === "signup") {
    if (!name) return message("Choose a username.");
    if (password.length < 8) return message("Choose a password with at least 8 characters.");
  }
  message(""); busy(true);
  try {
    if (mode === "signup") {
      const { user } = await fb.createUserWithEmailAndPassword(auth, email, password);
      await fb.updateProfile(user, { displayName: name });
      showVerify(user);
      await sendVerification(user);
    } else {
      const { user } = await fb.signInWithEmailAndPassword(auth, email, password);
      await afterSignIn(user);
    }
  } catch (error) {
    message(describeAuthError(error));
  } finally {
    busy(false);
  }
}

async function forgotPassword() {
  const email = $("email").value.trim();
  if (!email) { $("email").focus(); return message("Enter your email above, then choose “Forgot password?” again."); }
  busy(true);
  try {
    await ctx.fb.sendPasswordResetEmail(ctx.auth, email);
    message(`If an account exists for ${email}, a reset link is on its way.`, true);
  } catch (error) {
    // Same answer whether or not the account exists, so this page can't be used to probe emails.
    if (error.code === "auth/user-not-found") message(`If an account exists for ${email}, a reset link is on its way.`, true);
    else message(describeAuthError(error));
  } finally {
    busy(false);
  }
}

async function main() {
  rotateTaglines();
  try {
    ctx = await startAuth();
  } catch (error) {
    $("auth-loading").hidden = true;
    return message(`${error.message}. Is the server running?`);
  }
  $("auth-loading").hidden = true;
  if (!ctx.enabled) { $("auth-off").hidden = false; return; }
  $("verified").addEventListener("click", checkVerified);
  $("resend").addEventListener("click", resend);
  $("different").addEventListener("click", useDifferentEmail);
  $("google").addEventListener("click", () => withProvider(new ctx.fb.GoogleAuthProvider()));
  $("github").addEventListener("click", () => withProvider(new ctx.fb.GithubAuthProvider()));
  $("mode-signin").addEventListener("click", () => setMode("signin"));
  $("mode-signup").addEventListener("click", () => setMode("signup"));
  $("email-form").addEventListener("submit", submitEmail);
  $("forgot").addEventListener("click", forgotPassword);
  $("reveal").addEventListener("click", () => {
    const show = $("password").type === "password";
    $("password").type = show ? "text" : "password";
    $("reveal").textContent = show ? "Hide" : "Show";
    $("reveal").setAttribute("aria-label", show ? "Hide password" : "Show password");
  });
  if (new URLSearchParams(location.search).get("mode") === "signup") setMode("signup");

  const user = await currentUser(ctx);
  if (user) {  // Already signed in.
    try {
      await afterSignIn(user);
    } catch (error) {
      showVerify(user);
      message(describeAuthError(error));
    }
    return;
  }
  try { if (await ctx.fb.getRedirectResult(ctx.auth)) return done(); } catch (error) { message(describeAuthError(error)); }
  $("auth-ui").hidden = false;
}

main();
