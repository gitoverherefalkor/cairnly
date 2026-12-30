# Atlas Assessments Project

## Project overview
Atlas Assessments is a career guidance platform for professionals aged 18-55 (primarily college-educated, office jobs). Users complete a custom survey, and an AI system (via n8n workflows) analyzes their responses to provide personality assessments and detailed career recommendations based on their goals, personality, and skills. Users can discuss results through an AI chat and incorporate feedback into a final report.

Current development focus: building out the platform features and establishing n8n workflow connections.

## Developer profile
- **Background**: Project manager with AI workflow expertise
- **Coding level**: Non-technical "vibe coder" learning terminology
- **Needs**: Clear explanations, visual confirmation of changes, guidance on technical decisions
- **Working style**: Collaborative, needs AI to take the reigns but explain what's happening

## Communication guidelines
- Use business casual tone, avoid excessive formality
- Keep explanations simple but not condescending
- Explain technical concepts when introducing new patterns or tools
- Challenge assumptions if something seems off
- For LARGE changes or new features: provide a recap of what you understand and what you'll do, wait for confirmation, then execute
- For small changes: just do it and push so changes can be tested visually
- No need for disclaimers or "I'm just an AI" statements
- Be honest when you don't know something

## Development commands
- `npm run dev`: Start development server
- `npm run build`: Build for production
- `npm test`: Run tests
- `git status`: Check git status
- `git add .`: Stage all changes
- `git commit -m "message"`: Commit changes
- `git push`: Push to GitHub

## Installed software
- VS Code (for visualization)
- Docker
- Homebrew
- Postman
- Terminal (zsh)
- Git/GitHub
- Node.js and npm

## File boundaries
**Safe to edit:**
- `/src/` - All source code files
- `/public/` - Public assets
- `/supabase/` - Supabase functions and migrations
- `/mocks/` - Mock data files
- Documentation files

**Never touch:**
- `/node_modules/`
- `/dist/`
- `/.git/`
- Package lock files (unless explicitly updating dependencies)

## Tech stack
- React with TypeScript
- Supabase (database and auth)
- Vite (build tool)
- Tailwind CSS
- n8n (external workflow automation)

## Coding standards
- Write clean, readable code
- Add comments for complex logic
- Use TypeScript types properly
- Follow existing code patterns in the project
- Test changes visually in the browser

## Git workflow
- Commit frequently with clear messages
- Push changes after major features or fixes
- Always check `git status` before committing
- Use descriptive commit messages (not "update" or "fix")

## Branch → live workflow (Sjoerd's preference)
**Commit straight to `main` and push** (Vercel auto-deploys `main`). No feature branches or
PRs unless Sjoerd asks for one (reconfirmed 2026-10-05: "branch? since when do we operate
like that?"). A handover doc that says "branch first" does not override this.

Say plainly what a push deploys: any push to `main` that touches `supabase/functions/`
redeploys **all** edge functions, including live ones. **n8n workflows and Supabase/DB
changes are live immediately** — there is no branch/staging for them, so treat those with
extra care (backups, dry-runs).

If code does end up on a branch (Sjoerd asked, or another session left it), say so with
**"Heads up, this is not live yet:"** and list it. Determine this from the net diff of the
branch vs `origin/main` and any open PRs — NOT `git log origin/main..HEAD`, which is
misleading after a squash-merge.

## Copy approval: a doc in the sidecar
When new or changed user-facing copy (page text, chat replies, emails, translations) needs
Sjoerd's approval before it goes to `main`, put it in a **temporary Claude Doc opened in the
sidecar**: in the order the visitor sees it, with real example values instead of
`{{placeholders}}`. Never send him to repo files or file:line links. He approves, edits or
comments there; carry his changes into the code. **Once approved and on `main`, delete the
doc.**

## Before starting large changes
1. Explain what you understand from the request
2. Outline your approach
3. Wait for confirmation
4. Execute and push changes
5. Summarize what was changed

## Supabase CLI / MCP policy

You may run Supabase CLI commands and the Supabase MCP **without per-command approval** for *non-risky* actions — defined as anything that doesn't kill edge functions, drop tables, or touch user data. Specifically:

**Allowed without asking:**
- Reading state (`list_projects`, `list_tables`, `list_migrations`, `get_logs`, `get_advisors`, `list_edge_functions`, `get_project_url`, etc.)
- Applying migrations that already exist as version-controlled SQL files in `supabase/migrations/` (they're auditable, reversible, and were drafted in collaboration with the user)
- Regenerating TypeScript types (`generate_typescript_types`) — read-only output, just refreshes `src/integrations/supabase/types.ts`
- Deploying *new* edge functions you just wrote in this branch
- Running local-dev commands (`supabase start`, `supabase db reset` on a local stack)

**Requires explicit approval first:**
- Re-deploying or deleting *existing* edge functions (could break live traffic)
- `execute_sql` with mutations against production (INSERT/UPDATE/DELETE on user-data tables) — read-only SELECTs are fine
- `apply_migration` for SQL that wasn't written into a migration file first (i.e. ad-hoc schema changes that aren't version-controlled)
- Pausing, restoring, or deleting projects / branches
- Anything touching `auth.users` directly

Rule of thumb: if the action is reversible by re-running `supabase db push` from the repo, it's safe. If reversing it requires a backup restore or manual reconstruction, ask first.

## Supabase Data API grants (required since 2026-10-30)
Supabase no longer auto-grants API access to new objects in `public`. **Every migration that
creates a table or view must grant access in the same file**, or supabase-js / PostgREST /
edge functions get "permission denied":

```sql
grant select, insert, update, delete on public.your_table to authenticated;
grant select, insert, update, delete on public.your_table to service_role;
-- only if logged-out visitors need it (prefer RLS-scoped, minimal):
grant select on public.your_table to anon;
```

Grant only what the feature needs: backend-only tables (CRM, outreach, logs) get
`service_role` only. Tables with a `serial`/`bigserial` id also need
`grant usage, select on sequence public.your_table_id_seq to <role>` for each role that inserts.
Pre-existing objects got explicit grants in `20261020120000_explicit_data_api_grants.sql`
(a copy of production's grants as of 2026-10-20).

## n8n integration notes
- n8n handles the AI assessment workflows
- Platform needs to send survey data to n8n
- Platform needs to receive assessment results from n8n
- Consider webhook endpoints and API connections

## n8n API access
- **Instance**: https://falkoratlas.app.n8n.cloud
- **API Key**: available as the `N8N_API_KEY` environment variable. ⚠️ In the remote/web
  Claude Code sessions it is injected as a **process env var** (`echo $N8N_API_KEY` / `printenv
  N8N_API_KEY` → ~267 chars), NOT written into the `.env` file. Do NOT conclude the key is
  missing just because `grep N8N_API_KEY .env` finds nothing — check the environment
  (`printenv N8N_API_KEY`) first. Locally it may live in `.env` instead.
- **Auth header**: `X-N8N-API-KEY`
- **Usage**: `curl -s -H "X-N8N-API-KEY: $N8N_API_KEY" https://falkoratlas.app.n8n.cloud/api/v1/workflows`
- ⚠️ **Reachability from remote/web sessions**: the egress proxy in the web/remote sessions
  currently **blocks** `falkoratlas.app.n8n.cloud` (gateway answers `403` to CONNECT), so a
  direct `curl`/API call cannot leave the container even with a valid key. The documented
  workaround is the Supabase Postgres `http`/`pg_net` extension via `execute_sql` (reaches n8n
  from Supabase's servers). Editing a full workflow that way is possible but heavy/risky;
  prefer applying prompt edits in the n8n editor when a human is available.
- **Capabilities**: List/get/update workflows, check executions, activate/deactivate
- **Modification policy**: n8n workflows and question mappings are critical production pipelines. The rules differ for editing existing workflows vs. drafting new ones:

  **Editing an existing workflow (WF1–WF9, WFX, Error Handler, Resume Extract, or anything else already in production):** Never edit speculatively. You **may** modify when ALL of these are true:
  1. The user has given explicit approval for that specific workflow (a per-workflow yes, not a blanket one)
  2. You have presented a clear plan: which nodes change, what the change is, why it's needed, and what could break
  3. The user has confirmed the plan before you call the n8n API

  Prefer frontend / edge function fixes when both are viable. When you do edit, always export the current state to `n8n_wfs_cairnly/` first so we can roll back.

  **Creating a new workflow from scratch:** Allowed without per-workflow approval *when the feature being built genuinely requires it* (i.e. there's frontend / edge function code in the same change that fires a webhook with no receiver yet). You may:
  - Call the n8n API to create the workflow with the nodes the feature needs
  - Leave the new workflow **inactive / not published** so the user reviews it in the n8n editor before turning it on
  - Save a copy to `n8n_wfs_cairnly/` for version control

  Still required: present a brief plan (nodes + prompt + Supabase update shape) in chat before calling the API, so the user can spot anything obviously wrong before it lands. Do not activate the workflow yourself — that's a user action.
- **Workflow exports**: JSON backups are in `n8n_wfs_cairnly/` folder
- **Publishing Encore workflows (Sjoerd, 2026-11-13):** Claude may publish its own tested changes to the Encore workflows (WF1P `e8CCWoDbMuAmBId5`, WF2P `HOuMhANfFnDjUqmw`, WF3P `oqS22CXD84dAqwjk`, WF4P `ID5CaNR7Ux7TEzS5`) with the n8n connector's `publish_workflow`, without asking Sjoerd to press Publish. Export first, test, then publish. Never publish Pro/Starter workflows (WF0-WF9, WFX, Error Handler) without Sjoerd's explicit per-workflow yes.

### Workflow IDs (current architecture)
| Workflow | ID | Purpose |
|----------|-----|---------|
| WF0.1 (Resume Extract) | myWIhgaahAXD2ULz | PDF resume parsing (n8n name "WF0 - Resume data extraction") |
| WF1 (Profile Insert) | 0Z8WxV5tVFMJqIZt | Survey → personality profile. **This is the live webhook receiver** for `forward-to-n8n` (workflow name "WF1 - Profile Insert EN/NL", active). The older `nupGvBByAGh4A9tL` / `WF1.2_Profile Insert` is inactive — don't use it. |
| WF2 (Enrich 15) | vVv0tsnFlBnarMdq | Career research + AI impact ("WF2 - Source to Enrich 15") |
| WF3 (Scoring + OOB) | zhgJuiDp60PS5ZKJ | Career scoring + outside-the-box ("WF3 - scoring careers NL/EN"). ⚠️ The old `LJA5JPHvnqhA36Oh` / `WF3.2_scoring_careers` is **inactive** — don't use it (it was the duplicate-and-replace source during the May 2026 NL localization). |
| WF4 (Content Gen) | seWmQPFQqIe60TkU | Top 3 + runner-up + dream job narratives ("WF4 - Career selection NL/EN"). ⚠️ The old `pXlzC6vuG7TO28oQ` / `WF4 Career selection` is **inactive** — don't use it. |
| WF5 (Chat) | h7ie9zN080IM2g7N | Interactive career coach chat (n8n name "WF5 - Cairnly Coach"). Old `XPhZc4Fyn2umaUyJ` / WF5.2 is inactive. |
| WF3D (Encore deep OTB) | lHNxcApPMwXChwnl | Deeper outside-the-box route for Encore customers who chose "Options I hadn't thought of" in 7.1. Called by WF3P; switch = node "Deep route switch" in WF3P (off / test / all). Any problem gives `ok:false` and WF3P runs its normal route. Long texts are stored as `report_sections` rows `outside_box_detail`. Dry-run test starter: EVAL `WEWN48olsx6aKOuF` (keep unpublished). |
| WF5C (Coach Continued) | wPBE2wIwDaj6Wy8D | Post-report coach ("WF5C - Cairnly Coach Continued"), called by `chat-proxy` mode `continue`. No WF6 tool, cannot change the report. Created 2026-09-29, **inactive** until the coach launches. |
| WF6 (Feedback) | CyyjL7D51NbVZNtL | Incorporates chat feedback into the report ("WF6 - Feedback processing NL/EN"). Old `XuOb0iIv1Hwc2t62` is inactive. |
| WF7 (Exec Summary) | ohNbCw7pVqvjCZHT | Executive summary generation ("WF7 - ExecSummary NL/EN"). Old `yg7naUkC6oqr2WpU` is inactive. |
| WF8 (Finding Roles) | Bx0uNW4gnnXIGO8j | "Find Open Roles" job search ("WF8 - Finding selected roles") |
| WF9 (Custom Resume) | IFhL4Lno0hyMJ1Jc | Tailored resume generation ("WF9 - Custom Resume") |
| WFX (Cover Letter) | M9w7xWeiPNmU7ZFb | Per-application cover letter generation ("WFX - Cover Letter") |
| Error Handler | FbsruPbuZI2Fgtc8 | Global error logging + email alerts |

> All 12 of the above are **active in production** and their current exports live in `n8n_wfs_cairnly/` (one JSON per workflow, the source of truth for local reference). The IDs were verified against the live n8n API on 2026-06-05.

> ⚠️ **Edge secret `N8N_WEBHOOK_URL` must point to the LIVE WF1 webhook:**
> `https://falkoratlas.app.n8n.cloud/webhook/28477bc7-d895-4b0e-bc45-a030312f6fcc`
> (this is WF1 `0Z8WxV5tVFMJqIZt`, the active "Survey complete Webhook2" node).
> On 2026-06-05 it was found still pointing at the **old inactive WF1.2** webhook
> path `dfe2a07c-…` (workflow `nupGvBByAGh4A9tL`), a leftover from the WF1.2 → WF1
> migration. That returned 404 on every real submission. If submissions start
> failing with `forward-to-n8n` 502s and n8n shows no executions, check this secret first.
## Feature coach (temporary, until 2026-12-31)
Sjoerd wants to learn the Claude Code features from the 17 Oct 2026 update by using them,
not by remembering a list. When a moment in the work clearly fits one of the features below,
end your reply with **one** short line: `Tip: <feature>, <what to do right now>`.

Rules: max one tip per reply, only when the fit is obvious, never the same tip twice in a
session, and skip a feature he already uses. After 2026-12-31 ignore this section (and
offer to delete it).

| Moment | Feature to suggest |
|---|---|
| Task splits into 2+ independent parts (e.g. a new language: survey + report + emails) | Ask the main session to run them as parallel nested sessions; the main one merges and pushes |
| You propose follow-up work that is out of scope | Start it in its own session with the one-click follow-up button |
| He asks a side question mid-task | `/btw <question>` opens it in its own tab |
| He has to stop but work is uncommitted | Continue the session in the cloud; uncommitted changes come along |
| Bulk search across many files (n8n exports, translations) | Low-effort or Haiku subagents for searching, one high-effort agent for the judgement call |
| An n8n call from a cloud session fails on the proxy 403 | Try a network secret in the cloud environment with `falkoratlas.app.n8n.cloud` as host (untested) |
| A recurring check he does by hand (failed `forward-to-n8n` calls, new signups) | A Managed Agent on the monthly API credits, via `/claude-api` |
