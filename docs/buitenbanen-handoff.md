# Buitenbanen.nl: handoff brief for a new session

Written 2026-11-29 in a Cairnly session, as the starting point for a **new repo**
(`buitenbanen`). The new session should read this file first. It has the Cairnly repo
attached read-only as reference; it copies patterns, not files, unless this brief says so.

## What buitenbanen.nl is

The go-to site for outdoor jobs ("buitenbanen") in the Netherlands: construction,
landscaping, grid/energy technicians, water boards, nature management, agriculture,
and so on. The thesis is that AI hollows out office work and more people will want, or
need, work outside. The site does not depend on that timeline being right: the trades
shortage is already here, and so are the office workers who want out.

**Core visitor:** the office worker who wants out (career switcher). Tradespeople
looking for their next job bring traffic, but the switchers are where the value is.

## Decisions taken (2026-11-29)

| Decision | Choice |
|---|---|
| Brand | **Separate brand for now.** No Cairnly branding on the site. A "by Cairnly" tie-in may come later. |
| Code | **Own repo** (`buitenbanen`), separate from `cairnly`. |
| Database | **Recommended: its own Supabase project** (not yet confirmed by Sjoerd). Reason: two repos pushing migrations to one Supabase project gives two conflicting migration histories. Sharing data with Cairnly later goes through an API or a sync, not a shared database. |
| n8n | Same n8n instance as Cairnly (`falkoratlas.app.n8n.cloud`). New workflows are prefixed `BB -`, created **inactive**, and Sjoerd publishes them. Never touch Cairnly's workflows from this project. |
| Hosting | New Vercel project, deployed from the `buitenbanen` repo's `main`. |

## The product idea in one table

Cairnly's report describes each career in a fixed card (WF4, "Set Runner Up Prompt"
and "T3 Careers Prompt"). Half of that card is about the **job**, half about the
**person**. Buitenbanen publishes the job half. The person half is the later upsell.

| Cairnly card section | On buitenbanen.nl |
|---|---|
| Overview | Public: "What a grid technician actually does" |
| Typical tasks, schedule, pace | Public: "A day as …" |
| The practical stuff (money, schedule, energy) | Public, plus outdoor facts: % of the day outside, physical load, licences (B/BE/C, VCA), seasonal vs permanent, CAO |
| AI impact label (Minimal/Moderate/High/Severe/Critical) | Public. Must be honest: some outdoor jobs DO automate (agri robotics, drone inspection) |
| Move label | Public, as "Switching from an office job: small / medium / big step" |
| Reality Check | Public, generic version ("the honest downsides") |
| Why this fits you / What works for you | Locked: "Does this fit you?" (later, paid) |

The report groups become site sections:
- **Top matches →** profession pages (the backbone of the site and of SEO).
- **Runner-ups →** "Similar outdoor jobs" on every page, each with its trade-off named.
- **Outside-the-box →** a series of outdoor jobs people don't know exist (dike inspector, arborist, wind turbine technician, field ecologist).
- **Dream jobs + Feasibility →** honest pages for the romantic jobs (forest ranger): few openings, many applicants, and the realistic routes in.

## Rules that are not negotiable

1. **No scraping job boards.** Dutch/EU database right (CJEU *Innoweb v Wegener*, 2013)
   makes copying listings from Indeed, Nationale Vacaturebank, werk.nl etc. a legal risk.
   Allowed sources: public ATS job feeds (Recruitee, Homerun, Teamtailor, Greenhouse,
   Lever), employer career pages with `JobPosting` structured data, government
   (werkenvoornederland.nl, Defensie), paid job-ad feed networks, direct postings.
   Show a short summary of a vacancy and link to the original; never copy the full text.
2. **AI extracts facts from vacancies; it does not rewrite them.** A rewritten vacancy
   invents conditions the employer never offered. The long-form AI writing goes into
   profession pages, which last for years.
3. **Pages rendered on the server.** Cairnly is a Vite single-page app, which is weak for
   SEO. Buitenbanen uses Astro or Next.js (static or server-rendered), with structured
   data and `llms.txt`.
4. **Do not publish from Cairnly's `enriched_jobs` table.** Those rows are generated
   inside one person's report (salary and path tuned to that person), they are thin
   (max 3 tasks) and their AI-impact labels mix three different label eras. Buitenbanen
   builds its own catalogue: one row per profession, Dutch first.

## What to look at in the Cairnly repo (read-only reference)

| What | Where in `cairnly` | Use it for |
|---|---|---|
| The career card format and prompt rules | `n8n_wfs_cairnly/WF4 - Career selection NL_EN.json`, nodes "Set Runner Up Prompt", "T3 Careers Prompt", "Dream Job Feasibility" | Section order, tone, AI-impact wording rules, feasibility logic |
| Outside-the-box prompt | `n8n_wfs_cairnly/WF3 - scoring careers NL_EN.json`, node "Set Outside Box Prompt" | The outside-the-box series |
| Career field list | `src/integrations/supabase/types.ts`, table `enriched_jobs` | Starting point for the catalogue schema (then add the outdoor fields) |
| AI-impact level definitions | `docs/ai-impact-pill-proposal-2026-10-15.md`, `docs/jev-cairnly-ontwerp-2026-09-23.md` | One consistent AI-impact scale |
| SEO runbook | `docs/SEO_GROWTH_PLAYBOOK.md` and `.claude/commands/seo.md` | Built to be copied: copy both into the new repo as the playbook says |
| Supabase grant rule | `CLAUDE.md`, "Supabase Data API grants" | Every migration that creates a table grants access in the same file |
| Later upsell building blocks | WF0 (resume extract), WF9 (custom resume), WFX (cover letter) in `n8n_wfs_cairnly/` | Phase 4 only. Not before. |

## Data model, first draft

- `professions`: slug, title_nl, title_en, alternate titles, overview, day-in-the-life,
  typical tasks, salary range, schedule, physical_load, outdoor_share, licences,
  certifications, seasonality, entry routes (BBL, paid training, retraining),
  office-switch step (Move), AI impact level + explanation, honest downsides,
  group (core / outside-the-box / dream), related professions, reviewed_at, reviewed_by.
- `employers`: name, feed type + URL, region, sector, active.
- `vacancies`: source, external id, employer, profession_id, title, summary (short),
  region, extracted facts (licence, VCA, experience needed, paid training, hours,
  salary, seasonal), first_seen, last_seen, expired, canonical_url, dedupe key.
- `subscribers`: email, alert filters, double opt-in status.

## Phases

1. **Catalogue.** About 40 outdoor professions, written by an n8n `BB -` workflow in the
   Cairnly card format (public half only), including an outside-the-box set and a
   dream-job set. Sjoerd reviews in a Claude Doc before anything goes live.
2. **Site.** Profession pages, filters, waitlist / newsletter signup. Content first:
   profession pages take months to rank.
3. **Vacancies.** Feeds from about 100 employers, dedupe, match each vacancy to a
   profession, extract facts, expire old ones. Plus a check that flags profession pages
   the live vacancies contradict.
4. **Upsell.** "Does this fit you?" quick check (CV + ~5 questions, framed as a first
   impression, not a verdict) and a paid switch plan (route, training, CV translated
   for the new employer).

## Working with Sjoerd

Same as in Cairnly: non-technical, wants plain explanations and visual checks.
Commit straight to `main` and push; no branches or PRs unless he asks. For large
changes, recap the plan and wait for his yes. Copy that needs his approval goes in a
Claude Doc in the sidecar, in the order a visitor sees it, with real example values.

## Open questions for Sjoerd

- Own Supabase project for buitenbanen: yes? (recommended above)
- Astro or Next.js? (Astro is simpler for a content site. Next.js is the safer choice
  if the site gets accounts and paid features.)
- Netherlands only, or Flanders too?
