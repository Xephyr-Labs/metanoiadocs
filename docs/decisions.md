# Keep a project in sync after a decision

Open a task project and choose **Decisions** in its toolbar. On a phone, look for the book icon. Open a task and choose **Why this task?** to see direct links and project guidance. The panel says when no original reason was recorded.

## Try a change

1. In a sample project create a task called “Offer 14 days”. Add a sentence containing “14 days” to the project brief.
2. In **Decisions**, enter “14 days” as the previous wording, “30 days” as the replacement and a reason. Include a reference your whole team may see. Choose the project or a single active task. **Approve and check** records your decision immediately.
3. Read each match. Edit the proposed task title before saving or record a reason to keep an exception for up to 30 days. Editing the title or revising the decision ends the exception. An exception suppresses that rule for that task’s next agent run. It does not rewrite the page.
4. For an unambiguous match on an editable page, **Suggest replacement** creates an inline suggestion. Review it in the editor. Resolve existing suggestions there first. A pending suggestion stays in the page’s normal review process even if a rule changes later, so check its wording again before accepting.
5. Paste a draft into **Check a plan**. This evaluates wording against the project’s active decisions including task-specific ones. Check the scope and exceptions before acting. A clean result can still miss paraphrases.
6. **Revise decision** preserves earlier wording and evidence. Use **Retire** when the instruction stops applying. Only its creator or a human administrator can revise or retire it.

<img src="../assets/screenshots/decision-review.png" width="320" alt="A phone review shows an approved change from 14 to 30 days and the proposed task title." />

## What the team sees

Decisions apply to task projects. All signed-in team members can read shared project information. A person in the browser can approve a new decision, review individual changes and record results. The previous and current wording, reason, shared reference, task titles, exception reasons and reported evidence are team information. Write a shareable summary of private meetings. Never paste confidential material into these fields.

**Home** shows the latest ten relevant decisions you own or that apply to active work assigned to you. Marking them read is local to that browser and account. **Listen to briefing** uses the existing English voice on the device and includes due and overdue tasks and pages awaiting review.

**Saved questions** checks for an expected phrase on refresh. A check against the rule is shared. A check against a linked page is visible only to its creator. Missing access or incomplete coverage can leave a question unanswered. The check does not ask a model to judge correctness.

**Test evidence** can import the result, workflow name, commit and timestamp from a completed public [GitHub Actions run](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run). Paste the run URL without a query string or job suffix. This sends the repository and run identifier to GitHub without workspace credentials. It never executes commands. You can also record a manual result. Both are snapshots for the selected revision. Inspect what the test covered and when it ran. An unrelated passing build proves nothing about the instruction.

**Handover** previews and downloads a Markdown report with shared guidance, open work, exceptions and test references. It excludes page excerpts, page checks and attachment contents. Check shared text yourself before sending. This report is not a database backup.

## Limits and failure handling

- The review checks at most 500 open task titles and 100 accessible linked pages, up to 20,000 characters of indexed text each. These pages are the project brief and pages linked to open tasks. A scoped decision checks only its task. Search can lag live edits. Refresh after saving. Case-insensitive phrase matching checks word boundaries and earlier revisions. It can miss synonyms, formatted text and spelling changes.
- A project has up to 50 active rules. Each supports 50 revisions, 50 saved checks and 100 evidence entries. The panel warns when its search was truncated. If the reviewed title or revision changes, refresh and review again.
- Upgrade the [runner](../runner/README.md) with the server. Claiming work sends the applicable shared instructions and reasons, plus accessible task context. Task history shows the version sent and warns when applicable decisions change. Sending a rule cannot establish that the agent followed it. Review the result. Keep agent permissions limited to the intended work.
- A claimed run receives a heartbeat interval. Losing contact may cause the server to reassign it. Cancellation and claim checks cannot reverse external side effects. Avoid automating destructive operations.
- A [Notion preview](notion-import.md) is private until you share the whole import. Remove private content before sharing. Undo protects later edits and leaves shared files available.

## Evaluate the pilot

Use the [comparison sheet](decision-pilot.csv) with three consenting teams, ten real changes each. Include unchanged work, historical notes, renamed terms, legitimate exceptions and conflicting active sources. Never copy private source text into the sheet. Use an anonymous reference for each change.

Have an owner list affected work first. Compare the existing process with Decisions on the same permitted sources. Alternate which process runs first and use independent reviewers. Record every minute of preparation, review and follow-up. Score draft-only runs with the same model and settings. Have another reviewer adjudicate missed items and false alarms.

Suggested thresholds are at least 10 changes with a newly discovered actionable problem, 80% of warnings actionable, 80% of independently identified conflicts found and a 30% reduction in median human minutes per change. Count regressions separately. Stop on any disclosure or unintended write. Record whether two teams return for a fresh change and one agrees to a paid pilot. These are proposed targets, not measured outcomes.
