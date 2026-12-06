# Inkwell: Reading Privacy Policies Before “I Agree”

## 1. Problem and users

Privacy policies explain what organizations collect, why they collect it, who receives it, and what choices a person has. In practice, policies are long, use legal and technical language, and distribute relevant details across sections. People often accept terms without locating the details that matter to them. The result is an information gap: a user may technically have access to a disclosure without having a practical way to understand or act on it.

Inkwell is for people deciding whether to use a website or service, and for people who want to revisit that choice later. It is designed for non-specialists who need a quick orientation and a path to inspect the underlying policy language. Before Inkwell, a user might search a policy manually, skim headings, or rely on a broad impression of a company. Those approaches can miss exceptions and scattered disclosures. Inkwell does not replace reading the policy; it helps the reader find likely relevant passages and possible next steps.

The project also serves researchers and developers exploring privacy-policy NLP. OPP-115, PolicyIE, and GoPPC provide annotated examples, but their taxonomies and annotation coverage differ. The project maps them to a shared five-topic scheme for paragraph classification, while separately developing plain-language report-card checks. This distinction matters: the classifier groups passages by topic; it does not determine whether a company is trustworthy or legally compliant.

## 2. Product

Inkwell is a web application with a companion Chrome extension. In the web app, a person can paste text, upload a text or Markdown file, or submit a public policy URL. The system retrieves or accepts the text, divides it into paragraphs, and applies a five-class RoBERTa-base classifier. The user sees topic coverage, a document view, common questions, and a data map with supporting policy sentences. A separate set of wording-based checks produces an eight-item report card covering sales, targeted advertising, sharing, location, retention, deletion, opt-outs, and policy changes. Findings link to exact sentences where available.

Users can explore the report without an account; guest results have a limited preview and rate limits. Accounts provide saved reports and comparison features. The extension lets a user initiate a policy check from a site, and offers optional browser controls such as Global Privacy Control and blocking site location access. It can prepare a rights-request email, but the user reviews and sends it. Request tracking is local to the browser and begins only after the user confirms that a request was sent.

The high-level path is:

```mermaid
flowchart LR
    U[User: URL, pasted text, or upload] --> F[Fetch or accept policy text]
    F --> P[Split into paragraphs]
    P --> M[RoBERTa: five topic labels per paragraph]
    P --> R[Rule-based report-card checks]
    M --> V[Topics, FAQs, document view, data map]
    R --> V
    V --> E[Evidence sentences and optional next steps]
    E --> U
```

The API hosts the web frontend and model inference. It does not log or persist submitted policy text. For signed-in users, the application can save report findings, quoted evidence, choices, and a SHA-256 text fingerprint, but not the complete policy. The extension stores a limited number of results locally. This architecture keeps the evidence visible alongside the system’s interpretation, so the user can check whether a passage supports a result.

## 3. NLP method and evaluation

The live classifier is RoBERTa-base, fine-tuned as a multi-label paragraph classifier. It assigns each paragraph scores for five broad topics: Data Collection & Use, Data Sharing, User Rights & Choices, Data Security & Retention, and Policy Scope & Changes. A paragraph may receive more than one label or none. Long paragraphs are split into overlapping windows up to 512 tokens; the maximum score over windows is used for that paragraph. Per-class thresholds turn scores into displayed labels. The report-card checks are separate wording rules and do not use the RoBERTa output to decide their verdicts.

The combined dataset contains 10,417 rows drawn from OPP-115, PolicyIE, and GoPPC: 7,379 training, 1,307 validation, and 1,731 test rows. The class mapping harmonizes the source taxonomies. The split design keeps policies in one split, preserves OPP-115’s original split, and creates policy-level validation splits for PolicyIE and GoPPC. Near-duplicate texts across splits were removed. Where a source did not annotate a class, that label is masked from the loss and evaluation rather than treated as negative. Validation was used to select epochs and class thresholds; the held-out test set was reserved for final evaluation.

The principal metric is macro-F1, the average F1 across the five topics. It gives less frequent topics equal weight to common topics. Micro-F1 pools decisions across labels and is also reported as an overall summary. On the seed-42 held-out test set, the model achieved **0.798 macro-F1** and **0.804 micro-F1**. Test macro-F1 by source was 0.755 for OPP-115, 0.812 for PolicyIE, and 0.810 for GoPPC. These are results on a row-level benchmark, not guarantees for a complete policy or a measure of user comprehension.

The project’s documented traditional baseline is a one-vs-rest linear SVM using TF-IDF unigram and bigram features, trained on OPP-115. It achieved **0.700 macro-F1** and **0.746 micro-F1** on the OPP-115 test set. The five-class combined-data RoBERTa result should not be presented as a direct apples-to-apples improvement over this ten-category SVM: the task labels and datasets differ. A same-task SVM comparison on the combined five-class split is not recorded in the repository. Earlier experiments on the ten-category OPP-115 task show RoBERTa test macro-F1 0.740 versus SVM 0.700, but that is a different model configuration and label set.

The five-class model’s per-topic F1 shows where performance varies: Data Collection & Use 0.829, Data Sharing 0.813, User Rights & Choices 0.773, Data Security & Retention 0.754, and Policy Scope & Changes 0.824. Label support is uneven, and the test set includes 204 positives for Policy Scope & Changes compared with 705 for Data Collection & Use. The smallest category, Data Security & Retention, has 214 positives. Errors can arise from ambiguous policy language, long or mixed-topic paragraphs, differences in source annotation conventions, and the imperfect mapping of distinct datasets into broader categories. The benchmark also cannot establish whether the system identifies every relevant clause in a whole policy. The product appropriately treats “not mentioned” as “no matching wording found,” not proof that the practice is absent.

## 4. User evidence

Project session notes document testing with two users, Srinidhi and Sriram. Both found the analysis useful for understanding policies and noticing potential concerns; they also praised the instructions and ease of use. The browser extension worked on niche sneaker websites. These observations are encouraging but come from a small, qualitative sample. The repository does not document a larger controlled usability study or a measured change in comprehension or decision quality.

The same session produced concrete problems. On a 34-inch monitor, the interface felt too narrow and mobile-like. One user saw a blank area in the report card while refreshing. A policy named “Privacy Notice” could be missed by document detection. Another tester suggested alerts for critical concerns so users would not need to initiate every check. In an earlier product test, the “Sells your data” check returned “Yes” despite a sentence saying the company did not sell personal information for monetary compensation; two of its three cited quotes were wrong, including a denial misread around curly quotation marks and a sentence describing a user’s right to know. Testers also found raw model confidence scores and JSON export unhelpful, and reported that saved policies needed improvement.

The team’s follow-up included recognizing alternative document titles such as “Privacy Notice,” plus a regression set covering five positive and two negative synthetic document examples. That verifies intended behavior on those fixtures, not broad real-world detection accuracy. The landing page and analysis flow were redesigned, with a guided onboarding, animated analysis state, explanations of privacy terms, and a “Where your data goes” map. Pasted page source handling was also improved by stripping HTML and splitting long text blocks. The notes explicitly state that desktop layout and refresh concerns had not yet been validated with users after these changes. Critical-issue alerts remained proposed. This is a useful distinction between feedback that prompted implementation and feedback whose resolution has actually been demonstrated.

## 5. Ethics and limitations

**Data rights and provenance.** Training relies on published policy datasets with different taxonomies and coverage. The repository flags an important restriction: OPP-115 permits research, teaching, and scholarship use. This conditions redistribution and deployment of derived artifacts, and should be reviewed whenever the model or data are shared. Some dataset labels are masked where annotations are unavailable; treating unknown labels as negative would create misleading supervision. The five-class mapping improves operational consistency but necessarily discards distinctions from the original annotation schemes. Policy text can also contain personal or confidential information if users paste material beyond a public policy, so the interface should continue to discourage submission of unrelated sensitive text.

**Privacy and security.** The project’s stated design is to discard submitted policy text after analysis and avoid logging it. Signed-in reports retain quoted evidence and findings, not full policy text; the extension stores excerpts and fingerprints locally. Users should understand that saving a report is still saving information about a company and a policy, and that external infrastructure such as cloud hosting, Firebase authentication/storage, and font delivery is involved. The privacy policy documents account deletion and provider roles. The extension’s page reading is user-initiated, while optional permissions for GPC and location blocking have broader effects and should remain clearly explained at the moment they are requested.

**Bias and uneven performance.** A multi-source dataset reflects the writing styles, sectors, time periods, languages, and annotation assumptions represented in those sources. It may perform differently on newer policies, non-US contexts, short notices, or policies from organizations underrepresented in the training data. Topic prevalence is imbalanced, and performance on less frequent classes is less certain. A model that misses a deletion or retention clause could hide a useful user option; a false positive can create unnecessary concern. Because a report card can influence user choices, concise language must not imply certainty beyond the evidence.

**Handling mistakes.** Inkwell’s central safeguard is to show supporting text and let users inspect it. The product should preserve uncertainty, avoid treating model classifications as legal conclusions, and make correction/reporting paths easy to find. Links and draft emails are suggestions for users to review; the system does not send requests or claim that a company complied. “Not mentioned” is a search result, not a factual assertion. The exposure indicator is based on actions checked off and is not a calibrated measure of harm or proof that a company changed its practices.

Inkwell is therefore best understood as a reading aid: it can reduce the effort of locating relevant language, but users should verify important findings in the cited policy and seek qualified advice for legal questions. Its value depends on keeping evidence visible, evaluating on policies beyond the training sources, and testing whether people interpret the output as intended.
