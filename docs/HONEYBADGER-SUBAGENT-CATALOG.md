# HONEYBADGER Subagent Catalog — Tailored Design

**Date:** 15 December 2026
**Status:** Design document only. No code, SQL, migration, deploy or upload is authorised by this document.
**Pattern source:** DeerFlow subagent catalog (built-in agents, three definition sources, custom agents, delegation-scope allowlists, external ACP agents, no nested spawning), rebuilt natively for HONEYBADGER.
**Runtime:** Cloudflare Worker `honeybadger-api` + existing `hb2_jobs` background queue + Supabase HB2 schema + OpenRouter AI + Brevo email.
**Standing gates (unchanged):** single human admin; global send cap 0 until concurrency tests pass; drafts only; no auto-publish; no auto-send; never submit an application or contact an organisation without the applicant's separate explicit approval for that specific application; Jotform banned permanently; applicant/admin email never displayed; no real applicant data before production is finished; CVs are not antivirus-scanned and never claimed safe.

---

## 1. Layman summary

Think of HONEYBADGER as a small company with one human boss (you) and a team of specialist AI workers. The **catalog** is the staff list: each worker's name, job description, which tools they may touch, how long they may work, and how much money they may spend.

- The **planner** breaks a big goal into small search tasks.
- **Searchers and fetchers** find and open official pages.
- The **extractor** copies the facts (deadline, email, requirements) with proof quotes.
- The **verifier and scorer** check the facts are real and flag scams.
- The **matcher** checks if an applicant truly fits.
- The **drafter** writes the letter using only the applicant's real documents.
- **Follow-up** watches deadlines and replies.
- **Memory** remembers goals, outcomes and organisation behaviour.

No worker can publish, send, or contact anyone. Those tools simply do not exist for agents. Only you publish; only the applicant approves sending. Workers cannot hire their own workers — only the lead orchestrator delegates, one level deep. Every worker has a time limit and a money limit, and you have one kill switch that stops all agents immediately.

---

## 2. Catalog concept

The catalog is the set of agent definitions the lead orchestrator can delegate to. Each definition is a record:

| Field | Meaning |
|---|---|
| `name` | Lowercase letters, digits, hyphens; unique; used as the agent type in jobs |
| `display_name` | Human label shown in admin UI |
| `description` | One line the orchestrator uses to decide when to delegate |
| `system_prompt` | The agent's instructions (admin-visible only, never public) |
| `tools` | Allowlist of tools the agent may call; anything not listed is denied |
| `disallowed_tools` | Explicit deny list, merged with the permanent deny list (§7) |
| `model_tier` | `cheap` (extraction/search), `standard` (planning/matching), `strong` (synthesis/drafting) — mapped to OpenRouter models in settings, never hard-coded per agent |
| `max_turns` | Maximum model/tool rounds per job |
| `timeout_seconds` | Wall-clock limit per job |
| `token_budget` | Maximum tokens per job |
| `cost_cap_usd` | Maximum model spend per job |
| `enabled` | Disabled definitions leave the runtime catalog immediately |
| `source` | `builtin`, `config`, or `managed` (§4) |
| `version` | Incremented on every edit; snapshotted into each run |

DeerFlow's two built-ins (`general-purpose` inheriting every tool, `bash` with sandbox shell) are **not** copied. A general-purpose agent with every tool is the opposite of HONEYBADGER's gate model, and there is no sandbox shell on Cloudflare Workers. Every HONEYBADGER agent is a narrow specialist with a small allowlist.

---

## 3. Built-in agents

All ten ship in code as read-only built-ins. Parameters (turns, timeout, budget, enabled) can be overridden in admin settings; tools and prompts cannot be widened from settings (§4).

| Agent | Job | Tools allowed | Tools denied (examples) | Model tier | Max turns | Timeout | Token budget | Cost cap / job |
|---|---|---|---|---|---|---|---|---|
| `planner` | Break a goal into 4–12 sub-queries + target source types | none (reasoning only, JSON out) | search, fetch, db write | standard | 3 | 60s | 8k | $0.01 |
| `searcher` | Run one query against the approved search provider / source feeds | `search` | fetch, extract, db write | cheap | 2 | 30s | 4k | $0.005 + provider query cost |
| `fetcher` | Fetch up to 10 pages, SSRF/robots-guarded, hash snapshots | `fetch_url` | search, model reasoning beyond classification | cheap | 2 | 120s | 2k | $0.002 |
| `extractor` | Page → template fields + evidence quotes | `read_snapshot`, `write_evidence`, `write_draft_fields` | publish, search, fetch | cheap | 4 | 90s | 16k | $0.01 |
| `verifier` | Re-check deadline/link/email/eligibility against official page evidence | `read_evidence`, `fetch_url` (official domain only), `write_verdict` | edit draft fields, publish | standard | 4 | 90s | 12k | $0.01 |
| `scorer` | Authenticity band from deterministic signals + soft text signals | `read_evidence`, `read_source_health`, `write_score` | publish, reject, fetch | cheap | 2 | 30s | 6k | $0.005 |
| `matcher` | Requirement-by-requirement eligibility verdicts with gap plan | `read_profile` (consented), `read_opportunity`, `write_match` | draft, send, contact | standard | 4 | 60s | 12k | $0.01 |
| `drafter` | Evidence-based letter/essay with claim ledger | `read_profile` (consented), `read_documents` (consented), `write_application_draft` | send, queue, contact, publish | strong | 5 | 120s | 24k | $0.03 |
| `follow-up` | Watch deadlines/extensions/closures; prepare follow-up drafts + reminders | `read_opportunities`, `read_applications`, `write_notification`, `write_followup_draft` | send, contact organisation | cheap | 3 | 60s | 8k | $0.005 |
| `memory` | Summarise applicant/org patterns from consented outcomes | `read_outcomes` (consented), `write_memory` | draft, send, publish, read other applicants | cheap | 3 | 60s | 8k | $0.005 |

### Inputs and outputs (contracts)

- **planner** — In: goal text + filters (category, country, deadline window). Out: JSON plan `{queries[], source_priority[], max_fetches, max_model_calls}`. Invalid JSON = job fails, no partial run.
- **searcher** — In: one query + provider. Out: candidate links `{title, url, domain, snippet, provider, cost}`. Snippets are evidence *candidates* only, never truth.
- **fetcher** — In: URL list. Out: snapshot hash + extracted text reference + fetch status. Honours robots.txt (404 allow, other failure fail-closed), https/public hosts only, 10s timeout, 2MiB cap — same guards as Stage 8 discovery.
- **extractor** — In: snapshot. Out: template fields (about, eligibility, benefits, requirements, how to apply, deadline, funding type) each with evidence row `{field, value, source_url, quote (<25 words), quote_hash, retrieved_at, confidence}`. A field not in the source stays empty, never guessed.
- **verifier** — In: draft + evidence. Out: per-field verdict `confirmed | contradicted | unverifiable` + reason. Separate prompt from extractor so the checker is not the writer.
- **scorer** — In: evidence + source health. Out: band `high | medium | low | blocked-for-review` + signal list. Never auto-rejects, never auto-publishes; low/hard-flag only warns the admin.
- **matcher** — In: applicant profile (AI-processing consent required) + published opportunity. Out: verdicts `meets | does_not_meet | unknown | cannot_tell` per requirement + gap plan with dates. "Unknown" is a first-class answer.
- **drafter** — In: consented profile/documents + opportunity + applicant answers. Out: draft + claim ledger (every claim tagged to a document/profile source; unsupported claims marked `needs_confirmation` and block approval until resolved).
- **follow-up** — In: published opportunities + sent/approved applications. Out: notifications, deadline-change flags, follow-up *drafts*. Sending a follow-up remains gated and unbuilt until its dedicated design is approved.
- **memory** — In: consented outcomes. Out: applicant-visible memory notes (view/delete in Settings, as built Stage 10). Aggregates only across applicants; never another applicant's content.

---

## 4. Three definition sources, precedence, conflicts

Adapted from DeerFlow's built-in → config → managed, with HONEYBADGER's safety inversion: **higher layers may narrow, never widen.**

| Source | Defined in | Who changes it | Takes effect |
|---|---|---|---|
| Built-in | Worker code | Developer release | Next candidate version |
| Config defaults | Settings table defaults seeded with the Worker | Developer release | Next candidate version |
| Managed | Admin UI **Settings → Agents**, stored in DB | Single human admin | Immediately (next job claim) |

**Precedence:** built-in definitions are the floor of safety. Config defaults set starting parameters. Managed overrides may change only: `enabled`, `max_turns` (down or up within a hard ceiling of 2× built-in), `timeout_seconds` (within ceiling), `token_budget` and `cost_cap_usd` (down freely, up only within ceiling), `model_tier`, and `description`/`display_name`. Managed overrides may **never** add tools, remove permanent denies, or edit built-in system prompts. Custom managed agents (new names) may be created only from an existing built-in template, inheriting its tool allowlist or a subset.

**Conflict handling:** a managed definition whose name collides with a built-in is stored as a parameter override of that built-in, shown with an "override" marker — it never replaces the built-in's tools or prompt. A managed custom agent colliding with a config name is excluded from the runtime catalog and shown with a conflict marker until renamed. Every edit increments `version` and writes an audit record (hashed IDs only, no raw email).

This differs from DeerFlow, where managed definitions can carry full system prompts and tool lists. HONEYBADGER deliberately removes that power: a compromised or mistaken settings edit must not be able to grant an agent a publish or send capability — which is impossible anyway, because those tools do not exist in the agent tool registry (§7).

---

## 5. Delegation scope

- The **lead orchestrator** is not an AI admin and has no UI identity; it is deterministic Worker code plus the `planner` agent for query decomposition. It sees the full enabled catalog.
- Each run (research run, matching batch, drafting request) carries an **allowlist snapshot**: the exact agent names + definition versions permitted for that run, written into run metadata at start.
- The allowlist is **enforced again at job claim**: when `hb2_jobs` claims a job, the Worker checks the job's agent against the run's snapshot. A job naming an agent outside the snapshot fails closed with a plain-language reason, even if the catalog changed mid-run.
- Scope presets: `research` (planner, searcher, fetcher, extractor, verifier, scorer), `applicant-assist` (matcher, drafter, memory), `watch` (follow-up, scorer), `none` (delegation off; used when the kill switch is on).
- The catalog shown to any agent prompt lists only the agents in that run's scope; agents never see the full catalog, prompts, or settings.

---

## 6. No nested spawning

Agents cannot create jobs for other agents. The `task`/delegate tool does not exist in any agent allowlist, and the job-insert path rejects inserts whose origin is an agent job rather than the orchestrator. Parallelism is achieved by the orchestrator fanning out sibling jobs on the queue (e.g. 8 searcher jobs, 40 fetcher jobs), never by agents spawning children. This keeps depth = 1, budgets countable, and every job traceable to one run and one human-visible goal.

---

## 7. Security: gates enforced by tool absence

The strongest control is that dangerous tools are **not in the registry at all**:

- No `publish`, `send_email`, `queue_application`, `contact_organisation`, `approve`, or `change_cap` tool exists for any agent. Publishing is an admin UI action; sending is the existing gated outbox/claim path driven by applicant approval and the global cap.
- **Recipient lock:** when live sending is eventually authorised, the recipient must equal the evidence-confirmed application email for that opportunity. No free-typed recipients, for agents or humans. This makes spam-relay abuse structurally impossible.
- **Evidence required:** a draft cannot be published if deadline, apply link, or apply email lacks a confirmed evidence row. The publish validation checks evidence, not agent confidence.
- **Consent checks in tools:** `read_profile`/`read_documents` refuse unless the applicant's AI-processing consent is active; withdrawal freezes matcher/drafter/memory for that applicant.
- **Hash-bound approval untouched:** drafter output enters the existing draft → approve (content hash) → queue flow. Any edit after approval invalidates approval, as today.
- **Prompt-injection posture:** fetched page text is data, never instructions. Extractor/verifier prompts state this; tool calls are validated against the allowlist regardless of page content; quotes are length-capped and hash-stored, full pages are not retained as truth.
- **Privacy:** logs and audit carry hashed identifiers only; email never displayed in UI, logs, or agent outputs; provider names never shown publicly; no company-information footer.
- **Kill switch:** one admin switch (`agents_enabled`) stops all new agent job claims immediately; in-flight jobs finish their current step and stop. A second switch pauses a single source after 3 consecutive fetch failures (circuit breaker).

---

## 8. External ACP agents — rejected/deferred

DeerFlow can delegate to external agent processes (Claude Code, Codex) over the Agent Client Protocol. For HONEYBADGER this is **rejected for now**:

- ACP agents run as separate processes on a paid server running 24/7; HONEYBADGER runs free on Cloudflare Workers. This adds monthly cost and a second stack to maintain.
- Applicant documents and profiles would flow through third-party agent processes outside the Worker's consent, audit and redaction controls.
- ACP agents bypass the catalog, capacity and cost ledger in DeerFlow's own design — exactly the controls HONEYBADGER needs most.
- Coding agents (Claude Code/Codex) solve a developer problem HONEYBADGER does not have in production; they remain useful *outside* the product, as contributors, not runtime components.

**Future adapter boundary (if ever revisited):** an external agent could only be admitted as a catalog entry with the same contract as built-ins — narrow tool allowlist enforced by the Worker, per-job token/cost caps, allowlist snapshot, no publish/send tools, data minimisation (no raw documents), and explicit founder approval naming provider, price and data flow. Until then: no ACP, no external agent processes.

---

## 9. Admin UI — Settings → Agents

Single human admin only; applicant accounts never see the catalog.

- **Catalog list:** name, display name, source (built-in/config/managed/override/conflict), enabled toggle, model tier, max turns, timeout, cost cap, jobs today, spend today, failure rate.
- **Detail view:** description, system prompt (read-only for built-ins), tool allowlist and permanent deny list, parameter overrides with ceilings shown, version history, recent jobs with plain-language failure reasons.
- **Actions:** enable/disable, edit parameters within ceilings, create custom agent from a built-in template (subset tools only), reset override to built-in defaults, global kill switch, per-source circuit-breaker reset.
- **Run view:** for each research run — goal, scope snapshot, jobs by agent, evidence count, draft count, cost so far vs budget, blocked reasons, cancel button.
- Design follows the current system: warm editorial, Newsreader/DM Sans/JetBrains Mono, static honey jelly logo, one codebase phone + laptop, bare Lucide-style icons, 19 languages (admin UI English-first like the rest).

---

## 10. Job schema mapping to `hb2_jobs`

No new queue. Agent work rides the existing Stage 10 job system (claim lock, stale-job recovery, backoff, dead-letter, dedupe keys).

| Catalog agent | `hb2_jobs` type | Notes |
|---|---|---|
| planner | `research_plan` | One per run; output creates sibling jobs via orchestrator |
| searcher | `research_search` | One per sub-query; dedupe by run + query hash |
| fetcher | `research_fetch` | One per URL batch (≤10); dedupe by run + URL hash |
| extractor | `research_extract` | One per snapshot |
| verifier | `research_verify` | One per draft |
| scorer | `research_score` | One per draft; also reused by discovery |
| matcher | `matching` | Existing type; per applicant/opportunity pair or batch |
| drafter | `drafting` | Existing type; consent-checked at claim |
| follow-up | `follow_up` / `deadline_scan` | Existing types; drafts/notifications only |
| memory | `memory_update` | Existing type; consented outcomes only |

Each job payload carries: `run_id`, `agent_name`, `agent_version`, `scope_snapshot_id`, `budget` (remaining turns/tokens/cost), and `idempotency_key`. Claim-time checks, in order: kill switch → agent enabled → scope snapshot contains agent+version → consent (where applicable) → budget remaining → execute. Any failure is a plain-language blocked reason on the job, never a silent retry loop. Dead-letter jobs surface in the admin overview with reasons.

New tables (research runs, evidence) remain **[NEEDS APPROVAL: migration]** items from the contributor documents; the catalog itself can ship first as code + settings rows, since agent definitions are configuration, not applicant data.

---

## 11. Cost caps and kill switch

Per-job caps are in §3. Run- and system-level caps sit above them:

| Limit | Starting value |
|---|---|
| Sub-queries per research run | 12 |
| Pages fetched per run | 40 |
| Model calls per run | 60 |
| Wall-clock per run | 10 minutes |
| Research runs per day (global) | 20 |
| Daily AI spend ceiling | Small fixed amount set by founder; on reaching it, all agent jobs pause and admin is notified |
| Monthly AI spend ceiling | Founder-set; hard stop, no auto-top-up |
| Target model cost per published verified opportunity | < $0.05, measured from the first run |

Every job logs model, tokens and estimated cost. The admin overview shows spend today/month, cost per run, and cost per published listing. Reaching any cap blocks new claims with a plain reason; it never degrades into cheaper silent behaviour or partial publishing. Search-provider query costs count against the same run budget. Paid search remains a founder budget decision with exact price; free tiers first.

---

## 12. Evaluation

Before agent output is trusted beyond admin-reviewed drafts:

1. **Golden set:** 100–200 hand-labelled real opportunities from ≥20 sources (deadline, apply link, apply email, eligibility, funding). 20% held out from prompt tuning.
2. **Targets:** deadline exact match ≥95%; apply link valid/correct ≥98%; apply email exact match ≥99%; **fabricated-field rate 0%**; copied-sentence guard failures 0.
3. **Scam set:** known-bad listings (fee requests, free-mail contacts, lookalike domains, swapped apply links) — scorer must flag ≥80% as low/blocked, with <5% false warnings on known-good.
4. **Draft set:** sampled drafts checked for unsupported claims; target <1 in 50 drafts containing a claim the applicant marks untrue; 100% of approved drafts fully claim-traced.
5. **Regression rule:** any prompt/model/catalog change re-runs the sets; a change that raises fabricated-field rate above 0 is rejected.
6. **Catalog tests:** allowlist enforcement (agent calling a non-listed tool fails), scope snapshot enforcement at claim, kill switch stops claims, budget exhaustion blocks with reason, disabled agent leaves catalog, override cannot widen tools.

---

## 13. Staged build plan

Each stage is a normal HONEYBADGER stage: mock-tested, candidate preview, no production deploy without approval naming version + traffic, cap stays 0.

1. **Stage A1 — Catalog registry.** Agent definitions in code, settings overrides, Settings → Agents UI (list/detail/enable/parameters), kill switch, claim-time scope/budget checks on existing job types. No new agent behaviour yet; existing discovery/matching/drafting jobs gain catalog metadata.
2. **Stage A2 — Evidence capture.** Evidence rows for extractor output (migration approval required), publish validation requiring confirmed deadline/link/email evidence, admin evidence panel. Ships before or with research runs, never after.
3. **Stage A3 — Research runs.** Planner + searcher/fetcher/extractor/verifier/scorer fan-out on the queue, run budgets, admin run view, drafts only. First proof point: one run finds real, verified, publishable opportunities the founder did not already know.
4. **Stage B — Multi-query fan-out + search provider.** Approved search API (free tier first, exact price decision for paid), provider abstraction, direct source feeds first, unofficial feed as fallback only.
5. **Stage C — Authenticity scoring + source health.** Deterministic signals, source health scores, fraud checklist in admin review, report-this-listing feeding source health.
6. **Stage D — Matcher/drafter hardening.** Structured eligibility verdicts, claim ledger enforcement, coaching-mode drafting, Assisted Apply (applicant sends from own email) as first live apply path while cap remains 0.
7. **Stage E — Memory judging.** Outcome learning with consent, applicant-visible memory, aggregate insights only.

Concurrency tests, production deploy, cron triggers and live-send authorisation remain separate gated steps in the existing launch sequence; nothing in this catalog design changes them.

---

## 14. What this design deliberately does not do

- No general-purpose agent with every tool; no bash/sandbox agent.
- No AI admins, no agent branding in the UI, no second human admin.
- No nested spawning, no agent-created jobs, no ACP/external agent processes.
- No auto-publish, auto-send, auto-reject, or organisation contact by agents — the tools do not exist.
- No success/placement fees charged to applicants.
- No waitlist collecting applicant information before production is finished.
- No paid service without a founder budget decision naming exact price.

**Bottom line:** DeerFlow's catalog idea — named specialists, explicit tools, budgets, allowlists, one delegation level — is adopted. DeerFlow's platform — Python/LangGraph, paid server, general-purpose and bash agents, external ACP processes — is not. HONEYBADGER gets the teamwork, on its free Worker, inside its gates, under one human admin.
