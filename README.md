<div align="center">

<img src="assets/logo.svg" width="76" height="76" alt="" />

# MetanoiaDocs

**A self-hosted workspace for teams and AI agents.**

Write together, assign work to an agent, and review its proposed edits before they reach your pages.

<a href="https://github.com/Xephyr-Labs/metanoiadocs/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Xephyr-Labs/metanoiadocs/actions/workflows/ci.yml/badge.svg"></a> <a href="https://hub.docker.com/r/hmsajjad/metanoiadocs"><img alt="Docker pulls" src="https://img.shields.io/docker/pulls/hmsajjad/metanoiadocs?logo=docker&label=docker%20pulls"></a> <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a> <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-one%20container-brightgreen.svg"> <img alt="Seat limits: none" src="https://img.shields.io/badge/seat%20limits-none-blueviolet.svg">

<a href="https://railway.com/new/template?template=https%3A%2F%2Fgithub.com%2FXephyr-Labs%2Fmetanoiadocs"><img src="https://railway.com/button.svg" alt="Deploy on Railway" height="40" /></a> <a href="docs/coolify.md"><img src="assets/coolify-button.svg" alt="Deploy on Coolify" height="40" /></a> <a href="docs/helm.md"><img src="assets/kubernetes-button.svg" alt="Deploy on Kubernetes" height="40" /></a> <a href="#-quick-start"><img src="assets/docker-button.svg" alt="Self-host with Docker" height="40" /></a>

<sub><a href="#-quick-start">Quick start</a> · <a href="#%EF%B8%8F-deploy-it-somewhere">Deploy</a> · <a href="#-whats-in-the-box">Features</a> · <a href="server/openapi.yaml">API</a> · <a href="CONTRIBUTING.md">Contributing</a></sub>

</div>

<br/>

<p align="center">
  <img src="assets/screenshots/doc-comments.png" alt="A launch plan open in MetanoiaDocs, with a comment thread in the side panel" width="1000" />
</p>

Run one app container and Postgres. Invite your whole team for free.

### Start with real work

- **Plan a project.** Open **Workflows** below **Tasks** in the sidebar, or choose **Menu → Workflows** on a phone. Select **Start a workflow** to preview a product launch, team onboarding, content calendar, research sprint or incident review. Each template creates a project with three milestones, a shared brief and private meeting notes. You can also start from **Home**.
- **Check a change.** Open **Decisions** in a task project to review old wording, check a plan and give agents current instructions. [Try it with a sample change](docs/decisions.md).
- **Automate a task.** In **Workflows**, select a project and choose **Manage rules → New rule**. Try setting progress to 100% when a task moves to Done. Move a task to Done, then check **Run history** for the result.
- **Bring your Notion pages.** Choose **Home → Import → Notion** and select a Markdown & CSV export with subpages. Review pages, databases, attachments and skipped files privately before choosing **Share with team**. Select the same export again to undo an unchanged import. [Check what transfers](docs/notion-import.md).
- **Delegate a task.** Connect a [runner](runner/), assign a task to an agent and review its work. For a read-only connection, see [browser authorization](docs/mcp-browser.md).

---

<details>
<summary><b>See the workspace in screenshots</b></summary>


<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/home.png" alt="Home with what needs you, recent pages and your tasks" />
      <p align="center"><sub><b>Home</b> — what needs you, today's meetings, where you left off, and your tasks.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/board.png" alt="Kanban board with epics, stories and bugs across four columns" />
      <p align="center"><sub><b>Board</b> — epics, stories and bugs with points, progress and dependencies.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/workflows.png" alt="Workflows listing active and paused rules for two projects, with Manage rules and Run history controls" />
      <p align="center"><sub><b>Workflows</b> — see what triggers each rule and whether it is active.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/notion-preview.png" alt="Notion import preview showing the Interviews database and its column mapping before confirmation" />
      <p align="center"><sub><b>Notion import</b> — check the mapping and sharing notice before you import.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/gantt.png" alt="Gantt view with dependency arrows and a milestone" />
      <p align="center"><sub><b>Gantt</b> — hand-rolled, dependency arrows included, no third-party chart library.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/table.png" alt="Editable task table with status, assignees, dates and progress" />
      <p align="center"><sub><b>Table</b> — every cell writes straight through. Multiple assignees per task.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/calendar.png" alt="Month calendar with task cards spanning their start and due dates" />
      <p align="center"><sub><b>Calendar</b> — the whole span, not just the due date. Drag an edge to move it; weeks grow to fit.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/inbox.png" alt="Inbox dialog listing a comment, a mention, a suggestion and an assignment" />
      <p align="center"><sub><b>Inbox</b> — mentions, assignments, suggestions and replies. Reply, snooze or archive on the spot. In-app, by email, and as Web Push when the tab is closed.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/canvas.png" alt="A retro board on the canvas with three columns of coloured stickies" />
      <p align="center"><sub><b>Canvas</b> — stickies, ready-made boards, dot voting and a shared timer, on any page.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/ai-approval.png" alt="An agent's edits shown as tracked changes in the page, with accept and reject beside each one" />
      <p align="center"><sub><b>Suggestions</b> — an agent proposes, a person accepts or rejects, change by change.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/doc-dark.png" alt="The same launch plan in dark mode" />
      <p align="center"><sub><b>Dark mode</b> — full parity, one toggle (⌘J).</sub></p>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="assets/screenshots/mobile-doc.png" alt="The launch plan on a phone" width="46%" />
      <img src="assets/screenshots/mobile-home.png" alt="Home on a phone" width="46%" />
      <p align="center"><sub><b>Phone</b> — the same app, responsive; installable as a PWA.</sub></p>
    </td>
  </tr>
</table>

<sub>Everything in these screenshots is a fictional demo workspace seeded for the README.</sub>

</details>

## ✨ What's in the box

| Area | What you get |
|---|---|
| **Write together** | Live editing, comments, voice notes, read-aloud playback, suggestions, history and a design canvas |
| **Plan work** | Boards, tables, timelines, sprints, dependencies and forms. Formulas can use other formulas and totals from linked rows. |
| **Automate work** | Project templates, conditional rules, manual actions and per-project run history |
| **Meet** | Google Calendar, meeting notes and follow-up tasks |
| **Find work** | Search pages and tasks together, or browse spaces, folders and tags |
| **Connect agents** | Model Context Protocol (MCP), a task queue, reviewable edits and an activity history |
| **Host it yourself** | Docker, Postgres, invite-only accounts, an Android app and offline editing for open pages |

<details>
<summary><b>Write together</b> — the full list</summary>

<br/>

- **Real-time collaboration** — live multi-cursor editing and presence over Yjs (Hocuspocus). Open a page and you see where everyone already is, not just where they move next. No save button.
- **Rich block editor** — headings, lists, to-dos, tables, databases, code, LaTeX, images, embeds, toggles, columns, callouts, mermaid.
- **Reading controls** — Serif or Mono, smaller text, full width — per person, from the page menu.
- **Comments & @-mentions** — threaded, block-anchored; tag a teammate for an in-app, email, and push notification. Tag yourself to leave a reminder.
- **Suggesting mode** — switch a page to Suggesting and your edits show as tracked changes, struck out and underlined in place, with a card beside each one. Whoever can edit the page accepts or rejects them one by one or all at once.
- **Page roles and guest links** — per page, choose whether the team can view, comment, suggest or edit. A public link can let a guest read, or comment under a name, without an account.
- **Listen** — the button under a page's title reads the page aloud, or just the text you selected. English only. The voice runs in the browser, so nothing you listen to is sent anywhere.
- **Verified pages** — mark a page as checked, with an owner and how often to look at it again. It asks for review when the time comes.
- **Voice notes** — record straight into a page (`/voice`) or a comment. With a Deepgram key set per workspace, each note gets a transcript.
- **Version history** — automatic snapshots as you write; browse them rendered, see what changed between two, restore in place (the restore is itself undoable), or open any version as a copy.
- **Page templates** — mark any page as a template and it joins the Templates list beside the built-in ones. Starting from it copies the page as it is drawn — tables, images, columns, embedded databases and all — because the copy is of the document itself, not of a rendering of it. A template is an ordinary page: it stays in search and in the sidebar, and is edited like anything else.
- **Designs** — a canvas beside the docs: shapes, connectors, frames, freehand, images, PNG export. A design *is* a document, so it shares, files, searches and versions like one.
- **Canvas boards** — any page has a canvas side. Drop coloured stickies, or start from a ready-made board: retro, start/stop/continue, brainstorm, kanban. Vote with dots, and run a timer everyone sees.
- **Slides** — a page can be a deck too: add slides, present full screen, export as PDF.
- **Charts** — bar, line, pie and scatter blocks, fed by their own data or a database on the page.

</details>

<details>
<summary><b>Plan the work</b> — the full list</summary>

<br/>

- **Projects** — kanban, backlog, table, gantt, calendar, gallery and a dashboard over one set of tasks; sprints, epics/stories/bugs, points, hour estimates, dependencies, milestones, several assignees per task.
- **Notes** — open the full board from the sidebar. Choose colored tiles or a list, search by text or tag, star notes to pin them, and open a card to edit it in place. Drag order and archive are local to this browser. Press `q` outside an editor for quick capture. Select lines to turn them into a checklist. Ctrl/⌘+Enter saves, and an unfinished draft survives a refresh in the same tab when browser storage is available.
- **Split view** — on desktop, open a document and choose Split view beside the editing controls. Review a saved page or task alongside your editor. Compare highlights changes in the saved Markdown of two pages.
- **Knowledge** — open a project or choose New map to combine a project with selected documents, or use up to 100 documents alone. Saved maps are personal and read the latest accessible sources when opened. Review completed work, decisions and open items, explore the Evolution timeline, or inspect links in Connections. Document hints use English headings and wording, so check the linked evidence. A date mentioned in a document may differ from the actual event date. The overview works without AI. In Ask, review the excerpts before sending your question and excerpts to the configured AI provider.
- **Quick capture** — `n` opens one line over whatever is on screen; Enter files it in a database and puts you back where you were. Shift+Enter keeps the box open.
- **Bulk actions** — pick rows with the checkboxes, a shift-click range, or `x`, then set a status, an assignee or a sprint on all of them at once. `j`/`k` walk the list, Enter opens.
- **Repeating tasks** — every day, every weekday, every week, every two weeks, every month. Finishing one is what makes the next, so nothing piles up while you are away, and a late finish lands in the future rather than already overdue.
- **Workload** — open hours per person, with the count of unsized tasks printed beside each bar rather than quietly treated as zero.
- **Row templates** — a named starting point for a row: the status, type, people, estimate and property values it begins with, and optionally the headings its page opens with. They sit on the New button. A template is not a row — it lives in its own table, so it can never appear on a board, in a count or in a sweep.
- **Tasks across projects** — one view of everything assigned to you, or anyone, filtered by project, status, kind, or the focus areas tagged on a task's page. Filters are chips; saved per view.
- **Deadline reminders** — a one-line summary of what is pending each morning *where you are*, then a nudge the day before something is due, on the day, and every day it stays late. Every day boundary in the app — due today, one day late, 8am — is read in the zone your browser reports, so a workspace spread over three continents has three mornings rather than the server's one. Whoever handed the work over hears about the day it lands and the days it slips, with the name of whoever is carrying it. In-app, push, and one email a day rather than one per task.
- **Databases** — a project is a database and every row is a page. Add columns (text, number, select, date, checkbox, person, URL, file, relation) and embed a live view of one in any document with `/database`.
- **Charts** — turn a view into a bar, line or donut chart, stacked if you like; click a bar to see the rows behind it.
- **GitHub on a task** — paste an issue or pull request link and its state shows on the task, refreshed when you ask. Private repositories need `GITHUB_TOKEN` and `GITHUB_REPOSITORIES` on the server.
- **Automation rules** — open **Workflows → Manage rules** or **Database settings → Automations** inside a project. Create, edit, pause, duplicate or delete a rule. Copies start paused so you can check the conditions and actions before enabling them.
- **Triggers** — run a rule on task creation, assignment or a status change. Date and inactivity rules run on an hourly check and fire once per matching task. Manual rules appear as buttons on tasks. Rules cannot trigger one another.
- **Run history** — select a project in **Workflows** and open **Run history** to see the task, time and outcome of each recent run. The server keeps up to 50 runs per rule and shows the latest 50 across the project. Deleting a rule also removes its history.
- **Intake forms** — publish a link anyone can fill in, with no account and no seat. Choose which of the database's own properties it asks for and which it insists on; answers land in those columns, validated the same way a signed-in write is, and a choice has to be one of the choices. What they send arrives as a task, with the details as its first comment. People, relations and files are never offered — answering one means knowing what is already in the workspace, which the link deliberately does not grant. Turn it off and the link is dead.
- **Task ↔ page linking** — a task can link to the page that specifies it, and a page shows the tasks that point at it.

</details>

<details>
<summary><b>Meet</b> — the full list</summary>

<br/>

- **Your Google Calendar** — each person connects their own calendar; nobody sees anyone else's. Off until an admin adds a Google OAuth client and the server has `CALENDAR_TOKEN_KEY` — see [docs/GOOGLE-CALENDAR.md](docs/GOOGLE-CALENDAR.md).
- **Your team chat** — open pages beside a conversation, turn messages into tasks and pages, and get mentions as direct messages. Mattermost today; see [docs/TEAM-CHAT.md](docs/TEAM-CHAT.md).
- **Calendar page** — day, week and month views of your primary calendar, in your profile's time zone, with a current-time line. Declined meetings stay visible, struck through, so you can change your answer.
- **Invites** — click or drag an empty slot to make a meeting: teammates or any email address, a description, and a Google Meet link if you want one. Google sends the invites. Edit or cancel a meeting you organised (one occurrence of a repeating one); accept, decline or say maybe to one you were invited to.
- **Meeting notes** — Start notes on any meeting makes a private page for it. Make tasks turns its to-do lines into tasks; Suggest tasks asks Ask AI and creates only the ones you accept. Then copy an edited recap to share.
- **Today on Home** — today's meetings, with Join and Start notes, between what needs you and where you left off.

</details>

<details>
<summary><b>Find and organise</b> — the full list</summary>

<br/>

- **Spaces** — separate areas for teams or subjects, Notion-style. Each has its own sidebar, members and Home; move a page, folder or database between them and what belongs to it moves too.

- **Sidebar** — nested pages, folders (each with its own page and link), projects, favorites, and team-wide pins. Tags, Trash and Drive live under Docs.
- **Search** — hybrid full-text + fuzzy search over pages, and tasks by name or by key: typing `MD-14` into ⌘K lands on that task. The palette also jumps to databases and runs commands.
- **Search by meaning** — ask "what did we decide about pricing" and find the page that never says "pricing". Needs an AI provider in Settings and a Postgres with [pgvector](https://github.com/pgvector/pgvector) (the bundled Postgres does not have it); page text is sent to that provider to be indexed. Without them, search stays keyword and fuzzy.
- **Google Drive** — an admin connects one shared drive or folder, read-only. Its files can be browsed under Docs, turn up in search, attach to tasks, and be read by agents. Everyone in the workspace sees them.
- **Keyboard** — `?` lists every shortcut. `⌘K` or `/` to search, `g h`/`g t`/`g d`/`g i` to go somewhere, `c` to make one, `n` to capture one, `j`/`k`/`x`/Enter in a task list. A bare letter is never a shortcut while you are typing.
- **Ambient intelligence** — per-doc related pages, tag and link suggestions, extracted tasks / decisions / deadlines, duplicate and stale detection. Computed in Postgres on save. **No LLM, no external calls.**
- **Import** — drop in `.md` or `.docx` (front matter, nested lists, tables, inline marks and images survive), a PDF, or a zip of a whole Confluence space, Obsidian vault or Markdown folder. Or read a **CSV** straight into a database: columns are matched to properties by name, unmatched ones can become new properties, and a dry run shows what would happen — how many rows survive, which line is wrong and why — before anything is written.
- **Export** — any view as a **CSV**: the filters, the sort and the visible columns you are looking at, because that is what "export this" means.
- **Export** — any page as **Markdown**, **Word** or **PDF**; any canvas as **PNG**.
- **Public share links** — publish any page read-only, enforced by the server. Or publish an intake form, which is the same idea pointing the other way.
- **Calendar subscription** — a per-person `.ics` address for the tasks assigned to you that have dates. Paste it into Google Calendar, Apple Calendar or Outlook; revoke it by asking for a new one.
- **Offline** — the app opens to the workspace you left, not an error, and a page you have open keeps taking edits and syncs them when you are back.

</details>

<details>
<summary><b>Let the machines in</b> — the full list</summary>

<br/>

- **MCP server** — Claude Desktop/Code, Cursor and friends can search, read and write your docs, tasks and slide decks *as you* over the [Model Context Protocol](https://modelcontextprotocol.io), stdio or remote HTTP. See [`mcp/`](mcp/).
- **Agents that take tasks** — assign a task to an agent account, or `@mention` one in a comment, and the work goes on a queue. [`runner/`](runner/) polls that queue on *your* machine and hands each run to Claude Code, Codex, opencode, Copilot CLI or any command of yours; the reply comes back as a comment. Nothing here reaches into your machine — the runner reaches out.
- **Webhooks** — POST every workspace event to a URL you control, signed with HMAC-SHA256 over a timestamped payload, retried, with a delivery log that says whether a hook quietly stopped working.
- **REST API** — the whole surface above, described in [`server/openapi.yaml`](server/openapi.yaml) and served by a running instance at `/api/openapi.yaml`.
- **AI edits need approval** — an edit from Ask AI or an agent account becomes a suggestion, never a change to the page. Ask AI's go to the person who asked; an agent's wait for anyone who can edit the page, who reviews it like any suggestion. An admin can trust an agent's token to let it write directly.
- **AI governance** — every change records whether a person, an agent account, or the copilot made it, and the workspace shows which. See [AI governance](#-ai-governance).
- **AI assist** — optional OpenAI-compatible copilot with page context and tools, configured in Settings. Answers cite the pages, tasks and comments they came from. Bring your own key; it is off by default.

</details>

<details>
<summary><b>Run it yourself</b> — the full list</summary>

<br/>

- **Invite-only auth** — username/password or magic link; admins invite by email.
- **One container** — serves the UI, the REST API and the `/sync` WebSocket from one origin. Postgres is the only dependency.
- **Idempotent schema** — created and migrated on every boot; there are no migration steps.
- **Web Push** — VAPID keys generate themselves on first use and live in the database.
- **Android app** — a small Capacitor wrapper with native push, pointed at your own server. See [`mobile/`](mobile/).

</details>

## 🤖 AI governance

Agents and copilots write to this workspace. So the workspace records **who
wrote what** — and "who" has two different answers, because one column cannot
carry both.

**Which account.** An agent signs in with a personal access token and writes as
a normal user. Marking the account is enough to tell it apart, and only an admin
can do it — never on themselves. An account calling itself a person is the claim
worth protecting.

**Which hand.** Ask AI forwards *your* cookie and calls the same routes you do,
so there is no second account to mark: the edit is yours either way. Every write
therefore records whether you typed it or the copilot made it for you.

**Who approves.** A machine never edits a page directly unless an admin says so.
Its edit shows as a tracked change on the page, and turns up in Home's *Needs you* and in
the inbox; a person accepts or rejects it change by change. Ask AI's drafts are
for the person who asked. An agent's are for anyone who can edit the page — except
the agent itself, which never decides on its own work. An admin can mark one of an
agent's API tokens as trusted, and that token writes directly.

That flag is never taken from the client. A bare header would let any caller
stamp their edits "human", or blame the copilot for something it did not do — so
the copilot proves itself with a nonce minted at boot and never sent to a
browser. Anything else is a person, whatever it claims.

The mark sits beside the name under a page's title: a sparkle for a copilot edit, a
bot for an agent account. A person typing gets no mark: the exception is the signal.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/ai-approval.png" alt="An agent's two suggested edits on an incident review, with Accept all and Reject all above the page" />
      <p align="center"><sub><b>Approval</b> — what an agent wants to change, in place, waiting for a person.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/ai-governance.png" alt="Members settings with an agent account marked, and the admin menu open on Mark as a person" />
      <p align="center"><sub><b>Control</b> — admins see which accounts are agents and change it from the member list.</sub></p>
    </td>
  </tr>
</table>

The activity marks come from your own database. The remote MCP endpoint requires authentication. Browser authorization is optional and off by default.

## 🚀 Quick start

Requires [Docker](https://docs.docker.com/get-docker/) with Compose. Nothing to
clone, nothing to build — pull the published image:

```bash
curl -fsSL https://raw.githubusercontent.com/Xephyr-Labs/metanoiadocs/main/docker-compose.deploy.yml -o docker-compose.yml
docker compose up -d
```

Open **http://localhost:8092**. A fresh instance has no accounts, so the first
visit shows a **setup screen** — the account you create there is the admin.
Nobody can sign in before that, and the screen is gone the moment the admin exists.

<details>
<summary><b>Plain <code>docker run</code>, no Compose</b></summary>

```bash
docker pull hmsajjad/metanoiadocs:latest

docker network create metanoia

docker run -d --name metanoia-db --network metanoia \
  -e POSTGRES_USER=metanoia \
  -e POSTGRES_PASSWORD=change-me \
  -e POSTGRES_DB=metanoiadocs \
  -v metanoia-data:/var/lib/postgresql/data \
  postgres:16-alpine

docker run -d --name metanoiadocs --network metanoia -p 8092:3000 \
  -e DATABASE_URL=postgresql://metanoia:change-me@metanoia-db:5432/metanoiadocs \
  -e BASE_URL=http://localhost:8092 \
  hmsajjad/metanoiadocs:latest
```

The `metanoia-data` volume holds your documents — the containers are disposable,
that isn't. Already have a Postgres? Point `DATABASE_URL` at it, drop `--network`,
and give the database user rights to create tables.
</details>

<details>
<summary><b>Build from source</b></summary>

```bash
git clone https://github.com/Xephyr-Labs/metanoiadocs.git && cd metanoiadocs
cp .env.example .env
docker compose up -d --build
```

The bundled `docker-compose.yaml` builds the image locally instead of pulling it.
Unattended installs can skip the setup screen by setting `ADMIN_EMAIL` and
`ADMIN_PASSWORD` before the first boot.
</details>

To invite teammates: **Settings → Members → Invite** by email. With
`AUTH_DEV_MODE=true` (the default) the sign-in and invite links are printed to
`docker compose logs server`, so you can try the whole flow before wiring up SMTP.

For production, put a TLS reverse proxy (Caddy, nginx, Traefik) in front of `:8092`
and set `BASE_URL` to your `https://` domain. Push notifications need HTTPS.

## ☁️ Deploy it somewhere

<div align="center">

<a href="https://railway.com/new/template?template=https%3A%2F%2Fgithub.com%2FXephyr-Labs%2Fmetanoiadocs"><img src="https://railway.com/button.svg" alt="Deploy on Railway" height="40" /></a> <a href="docs/coolify.md"><img src="assets/coolify-button.svg" alt="Deploy on Coolify" height="40" /></a> <a href="docs/helm.md"><img src="assets/kubernetes-button.svg" alt="Deploy on Kubernetes" height="40" /></a> <a href="#-quick-start"><img src="assets/docker-button.svg" alt="Self-host with Docker" height="40" /></a>

</div>

<br/>

| Host | What you get | Guide |
|---|---|---|
| **Railway** | Railway builds the Dockerfile and runs it. Add a Postgres, point `DATABASE_URL` and `BASE_URL` at it, and there is no server to maintain. | [docs/railway.md](docs/railway.md) |
| **Coolify** | The same two containers on a box you own. Coolify generates the domain, the TLS certificate and the database password. | [docs/coolify.md](docs/coolify.md) |
| **Kubernetes** | One Deployment, one Service, optionally one Postgres — the chart in [`charts/metanoiadocs`](charts/metanoiadocs). | [docs/helm.md](docs/helm.md) |
| **Docker** | The quick start above. One image, one Postgres, one port. | [above](#-quick-start) |

Whichever you pick, set **`BASE_URL`** to the address people actually type. Emailed
sign-in links and Web Push notifications are both built from it, so a value that
does not match produces links that go nowhere.

## ⚙️ Configuration

Everything is an environment variable (see [`.env.example`](.env.example)):

| Variable | Default | Purpose |
|---|---|---|
| `DB_PASSWORD` | `metanoia` | Password for the bundled Postgres. Set it for real deployments. |
| `BASE_URL` | `http://localhost:8092` | Public URL used in emailed links and push notifications. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | Together, create the admin at first boot instead of showing the setup screen. |
| `AUTH_DEV_MODE` | `true` | Log sign-in/invite links instead of emailing them. |
| `ALLOWED_EMAIL_DOMAINS` | `*` | Comma-separated allowlist for sign-in; `*` = any, empty = deny-all. |
| `TRASH_RETENTION_DAYS` | `30` | How long trashed pages are kept before they are purged. |
| `REMINDER_HOUR` | `8` | Hour of **each person's own day** the task reminders and the daily summary go out. |
| `STALE_MONTHS` | `6` | A doc untouched this long gets a "stale" badge in the intelligence rail. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | generated | Bring your own Web Push keys; otherwise a pair is made on first use and stored in the database. |
| `SMTP_HOST` … `SMTP_FROM` | — | SMTP for real emails, needed once `AUTH_DEV_MODE=false`. |
| `AGENT_RUN_STALE_MIN` | `30` | Minutes before a claimed agent run nobody reported on goes back on the queue. |
| `CALENDAR_TOKEN_KEY` | — | Encrypts people's Google Calendar connections (`openssl rand -base64 32`). Unset keeps the calendar hidden; changing it disconnects everyone. |

## ⬆️ Upgrading

Back up the database, pull the new image, restart:

```bash
docker compose exec -T db pg_dump -U metanoia -Fc metanoiadocs > backup-$(date +%F).dump
docker compose pull && docker compose up -d
```

Building from source instead? `git pull && docker compose up -d --build`.

When an upgrade changes how documents are stored, the server converts them on
its first boot, before it starts answering requests. Each conversion runs once and
is recorded in the `data_migrations` table. `docker compose logs server | grep migrate`
shows what it did. A large workspace takes longer to come up that first time.

Browser tabs that were open during the upgrade pick up the new app on their
next load.

**The BlockSuite 0.27 editor upgrade** converts two things in every page and draft:
callout icons (`prop:emoji` → `prop:icon`) and image alignment
(`prop:mnAlign` → `prop:textAlign`). The old fields are kept. Rolling back to an
older image therefore still shows icons and alignment, but not changes made after the
upgrade. To return to exactly the pre-upgrade state, stop the server and restore the dump:

```bash
docker compose stop server
docker compose exec -T db pg_restore -U metanoia -d metanoiadocs --clean < backup-YYYY-MM-DD.dump
```

## 🧱 Architecture

```
                 ┌─────────────────────────── server (:8092) ───────────────────────────┐
Browser ── HTTPS ─┤  Express — REST API  ·  Hocuspocus /sync (Yjs)  ·  static React SPA   │
  AI agent ─ MCP ─┤  /mcp (streamable HTTP, personal API tokens)                          │
                 └───────────────────────────────┬──────────────────────────────────────┘
                                                 │
                                   Postgres (docs, Yjs state, tasks, users, push subscriptions …)
```

| Path | What it is |
|---|---|
| `web-react/` | React 18 + Vite + TypeScript + Tailwind + Radix; BlockSuite 0.27.5 editor, vendored in `web-react/vendor/blocksuite/`; PWA with a push-capable service worker. |
| `server/` | Express + Postgres + Hocuspocus (Yjs) sync; magic-link/password auth; the intelligence layer (`intelligence.js`), search, exports, notifications and Web Push. |
| `mcp/` | Stdio MCP server exposing the workspace to AI agents via personal API tokens. The same tools are served over HTTP at `/mcp`. |
| `mobile/` | The Android app (Capacitor). |
| `runner/` | Zero-dependency CLI that runs an agent account's queued work on your own machine. `npx metanoiadocs-runner`. |
| `charts/` | Helm chart — one Deployment, one Service, optionally one Postgres. |
| `docker-compose.yaml` | `db` + `server`, building the image from source. |
| `docker-compose.deploy.yml` | The same stack pulling the published [`hmsajjad/metanoiadocs`](https://hub.docker.com/r/hmsajjad/metanoiadocs) image — the one-command deploy above. |

Per-doc intelligence signals are computed synchronously on each save and
backfilled for existing docs on the first boot after upgrading.

## 🛠️ Development

Run the two halves directly, with hot reload:

```bash
# 1. Postgres (or the compose one):  docker compose up -d db
# 2. API + sync
cd server && npm install && DATABASE_URL=postgres://… npm start   # :8092
# 3. UI — the Vite dev server proxies /api and /sync to :8092
cd web-react && npm install && npm run dev                        # :5173
```

The editor is [BlockSuite](https://github.com/toeverything/blocksuite), which is
no longer published to npm after 0.22.4. It is built from a pinned commit of
AFFiNE's monorepo and committed as tarballs in `web-react/vendor/blocksuite/`,
so `npm install` needs no registry access for it and every install gets the same
build. To move to a newer BlockSuite, run
`web-react/scripts/blocksuite/build.sh <AFFiNE commit>`, then commit the new
tarballs and `package-lock.json`. The pinned commit is in
`web-react/vendor/blocksuite/SOURCE`.

Tests: `npm test` in `web-react/` (vitest), `node --test` in `server/` and
`runner/`, and end-to-end suites in [`e2e/`](e2e/) that run against a throwaway
compose stack (`e2e/<suite>/run.sh`). CI runs the unit tests on Node 22 and
publishes the image, tagged `sha-<commit>`, on every merge to `main`.

Design work in this repo follows a small written system — one type family, a
neutral chrome with the accent reserved for meaning, every control designed for
all its states. The tokens live in `web-react/src/index.css`.

### Performance

The production build precompresses large JavaScript and CSS files with gzip. The server keeps the originals for clients that request them. Projects, Tasks, Calendar and Drive load their view code on demand. Workflows fetches a single summary across projects and loads rule details when you open the editor.

<details>
<summary><b>Local benchmark</b> — 50 projects in Chromium</summary>

| Measurement | Before | After |
|---|---:|---:|
| Desktop Home | 1,484 ms | 873 ms |
| Phone Home | 1,430 ms | 889 ms |
| Desktop Workflows | 872 ms | 138 ms |
| Phone Workflows | 1,076 ms | 314 ms |
| Requests for automation summaries | 50 | 1 |
| Main JavaScript file transferred | 2,493,575 bytes | 608,959 bytes |

These are single observations from a local production build with 50 projects and three rules. Chromium used a 1400 × 900 desktop viewport and an emulated Pixel 7, with service workers disabled, 60 ms simulated latency and a 20 Mbps download limit. Actual times depend on the device, network and server.

Home timing starts at navigation and ends when **Start a workflow** appears. Workflows timing starts with the navigation click or tap and ends when the first rule appears. The phone menu was already open. Transfer size covers the main JavaScript file only.

The [browser checks](e2e/workspace-start/run.mjs) verify that Workflows makes one summary request. The [asset check](e2e/asset-delivery.mjs) compares compressed files with their originals and checks both delivery modes. The [typing benchmark](e2e/perf-typing.mjs) measures browser work per keystroke on short and long documents.

</details>

## 📱 Mobile

Use the bottom bar for **Home**, **Docs**, **Tasks** and **Inbox**. Open **Menu** for projects, **Workflows** and **Settings**. In a document table, swipe vertically to move through the page or horizontally to see more columns. Tap a visible row or column handle to open its options.

<p align="center">
  <img src="assets/screenshots/mobile-workflows.png" alt="Workflows on a phone with a project selector, rule controls and active and paused rules" width="300" />
</p>

MetanoiaDocs is a responsive web app. Add it to your home screen as a **PWA** —
the shell works offline and push notifications arrive with the app closed. There is
also an **Android app** in [`mobile/`](mobile/): a Capacitor wrapper that asks for
your server's address, then adds native push and the back button. (The editor core
is web-only, so a React Native port isn't practical.)

## 🤝 Contributing

Issues and PRs are welcome — bug fixes, features, docs, all of it.
[CONTRIBUTING.md](CONTRIBUTING.md) covers the setup, what the code looks like
and how a change gets merged. Be kind; we follow a
[Code of Conduct](CODE_OF_CONDUCT.md).

Found a vulnerability? Report it privately — see [SECURITY.md](SECURITY.md), not
a public issue.

## 📄 License

[MIT](LICENSE) © Xephyr Labs and the MetanoiaDocs contributors.
Bundles [BlockSuite](https://github.com/toeverything/blocksuite) (MIT) — see [NOTICE](NOTICE).
