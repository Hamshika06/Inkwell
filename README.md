# Inkwell

**Know what you’re agreeing to before you click “I agree.”**

Inkwell reads privacy policies and shows what the policy says about your data, with the exact sentences behind its findings. It also looks for practical ways to limit data use, such as opt out links, privacy settings, and request contacts.

**Try it live:** [inkwell-846713605562.us-east1.run.app](https://inkwell-846713605562.us-east1.run.app/)

## What Inkwell does

Enter a privacy policy URL, paste its text, or upload a `.txt` or `.md` file. Inkwell analyzes the policy and provides:

- **A report card** with eight checks about data sales, targeted ads, sharing, location collection, retention, deletion, opt outs, and policy changes.
- **Exact evidence sentences** from the policy for you to inspect.
- **Possible next steps:** links to settings and opt out pages, plus prepared access, deletion, or opt out emails when the policy provides a contact address. Inkwell never sends these messages for you.
- **A topic breakdown** showing which parts of the policy the classifier found for each topic.
- **A Data Map** showing who the policy says receives your data, with links back to the supporting sentences and available ways to limit sharing.
- **Common questions** and a paragraph by paragraph document view.
- **Text and JSON exports** of the analysis.

The report card’s eight checks and the model’s five classification topics serve different purposes. The checks make findings easier to act on; the topics organize paragraphs in the policy breakdown.

## Use the web app

1. Open the [Inkwell app](https://inkwell-846713605562.us-east1.run.app/).
2. Paste policy text, enter a policy or website URL, or upload a `.txt` or `.md` file.
3. If you entered a website URL and Inkwell finds a likely policy page, confirm that it found the right page.
4. Select **Check**.
5. Review the report card, open findings to inspect their cited sentences, and follow any steps you choose.
6. Explore **Topics**, **Common questions**, and **Document** in the full breakdown.
7. Open **Data Map** to explore named recipients and the policy evidence for each connection. Where the report offers an action to limit a practice, the map shows its effect on your exposure score.

Use the sample policy in the app to try a check without submitting a policy of your own.

### Free checks and accounts

You can check a policy without signing in. Guest checks:

- Accept policies up to **300 KB**.
- Are rate limited.
- Show a limited preview: the report card is not included.
- Are not saved to your dashboard.

A free account provides the full report card and enables:

- A dashboard of saved checks.
- Side by side policy comparison.
- Saved priorities, choices, and completed steps.
- Reviews of Inkwell.

The API accepts up to **1 MB** of policy text for signed in checks, with a maximum of **200 paragraphs** per analysis. Sign in with Google, GitHub, or email and password when those methods are configured for the deployment. Email and password accounts must confirm their email address.

## Reading a report

Each report card check has a plain language finding and, when available, exact supporting sentences. The wording checks distinguish some important differences. For example, a statement that a company does not sell data should not be treated the same as a statement that it may sell data.

Inkwell can show **Not mentioned** when it finds no matching wording. That means the system did not find a matching clause; it does not prove that the policy is silent on the subject or that the practice does not happen.

The topic breakdown classifies paragraphs into five broad topics:

1. Data Collection & Use
2. Data Sharing
3. User Rights & Choices
4. Data Security & Retention
5. Policy Scope & Changes

A paragraph can have multiple topics or no topic. The breakdown is a model classification, not a determination that the policy provides adequate protections.

### Suggested actions

Inkwell may find links in the policy, settings pages, or a privacy email address. Depending on the evidence, it can:

- Open a relevant settings or opt out page.
- Prepare an opt out, access, or deletion email for you to review and send.
- Show general guidance when the policy does not provide a direct contact.

Review links and email drafts before acting. Inkwell does not submit web forms or send email for you.

## How it works

The API serves one **RoBERTa-base** model, fine tuned and recorded as `roberta-five-class-seed42`. It divides policy text into paragraphs and classifies each paragraph against the five topics listed above. The report card uses separate wording based checks to produce its eight findings and supporting sentences. The Data Map uses policy evidence and the report’s available actions to show data-sharing relationships and how taking an action changes the exposure score.

The model was trained on OPP-115, PolicyIE, and GoPPC examples mapped to the five topics. On its recorded combined test set, it achieved **0.798 macro-F1** and **0.804 micro-F1**. These are classifier scores on that evaluation data; they do not guarantee accuracy on every policy or measure legal compliance. See [API and model details](api/README.md) and [experiment documentation](Documentation/EXPERIMENTS.md).

Other SVM, DistilBERT, and ten category model runs in the repository are research artifacts. The current API serves the five topic RoBERTa model only.

## Chrome extension

The Chrome extension lets you check a site’s privacy policy from the browser toolbar. It reads the page only after you click to check it. The extension can show a saved result, surface policy linked actions, and help with rights requests.

It can also:

- Highlight optional sign up fields, preselected marketing boxes, and location controls.
- Turn on Global Privacy Control (GPC) to send a “do not sell or share” signal, after you grant the requested permission.
- Block location for a site if you grant the optional browser permission.
- Track a rights request after you confirm that you sent it, with reminders around the response deadline.

Request tracking is stored in the browser and is not uploaded to the Inkwell dashboard. The extension does not mark an email as sent just because it opened your email app. See [extension instructions](extension/README.md) for features, permissions, data storage, and sign in.

The extension is not yet available in the Chrome Web Store. You can install the current version from the project on GitHub:

1. Open the [Inkwell GitHub repository](https://github.com/Hamshika06/Inkwell) and select **Code → Download ZIP** for the branch that contains the extension.
2. Extract the downloaded ZIP.
3. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
4. Select **Load unpacked** and choose the extracted `extension/` folder—the folder containing `manifest.json`.
5. Pin Inkwell from Chrome’s extensions menu, then select its icon on a site.

Chrome requires the extension to be loaded unpacked this way; this is a developer-mode install rather than a Chrome Web Store installation. To get updates, download and extract the latest repository ZIP, then load the updated `extension/` folder from `chrome://extensions`.

The extension uses the live server by default. To use a local server, open its account menu, choose **Settings**, and enter `http://127.0.0.1:7860` under **Advanced: Inkwell server**.

## Run Inkwell locally

The API also serves the web frontend, so one server runs the app and API. Use Python 3.10 and start the server from the repository root.

### Requirements

- Python 3.10
- Internet access on first startup to download the model files.
- Read access to the Hugging Face weights repository. If it is private, provide a read token through `HF_TOKEN`.

Model weights are not stored in this repository. The first startup downloads approximately **500 MB** of weights into a cache outside the project. Later starts reuse the cached files. If sign in is enabled in your deployment, Firebase settings are also required; see [Deployment instructions](Documentation/DEPLOYMENT.md).

### Windows

From the repository root:

```bat
api\run_local.cmd
```

The script creates or reuses `api\.venv`, installs the pinned dependencies, and starts the app. Open [http://localhost:7860](http://localhost:7860).

### macOS or Linux

From the repository root:

```sh
python3.10 -m venv api/.venv
api/.venv/bin/pip install -r api/requirements-encoders.txt
api/.venv/bin/uvicorn api.app:app --port 7860
```

Then open [http://localhost:7860](http://localhost:7860). The app may show **Warming up** while the model downloads and loads.

For a frontend only development server, see [web/README.md](web/README.md). For Docker, Cloud Run, Firebase Hosting, Vercel, authentication, and Firestore setup, follow [Deployment instructions](Documentation/DEPLOYMENT.md).

## Data and privacy

The API does not log submitted policy text or write it to disk. It analyzes the text and then discards it.

For signed in users, the dashboard can save the company name, report and quoted evidence, choice, completed steps, earlier results, and a SHA-256 fingerprint of the policy text. It does **not** save the full policy text. Guest checks are not saved to the dashboard.

The extension saves up to 30 site reports, including supporting excerpts and a text fingerprint, in the browser. Request tracking is also kept in the browser. Signing out clears the extension’s saved reports, tokens, and request notifications. See [extension privacy and permissions](extension/README.md#permissions-and-why).

## Limitations

- Results depend on the text provided, the model’s topic classifications, and wording based checks. Missed clauses, unusual phrasing, exceptions, and ambiguous statements can affect findings.
- **Not mentioned** means no matching wording was found; it is not proof that a topic is absent.
- The Data Map’s exposure score reflects the actions selected in the report. It is not a calibrated measure of harm or a complete privacy rating.
- The analysis is not legal advice or a legal compliance assessment.
- Policy fetching supports public HTTP and HTTPS pages. Some sites block automated access; when that happens, paste the policy text instead.

## Repository guide

- `api/` — API server, model loading, and API documentation
- `web/` — static website and app
- `extension/` — Chrome extension
- `inkwell/` — classification, report card, and analysis logic
- `configs/` — topic schemas and dataset label mappings
- `runs/` — model metadata, thresholds, and evaluation results
- `Documentation/` — deployment, experiments, and scoring research notes

## Team and course

Inkwell is a Token Economy project for DATA/MSML 641: Natural Language Processing at the University of Maryland, Fall 2026.
