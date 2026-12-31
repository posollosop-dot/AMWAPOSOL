# Org-Level Rules

> Your organization's defaults, as this project holds them. AI-DLC starts this
> file with its suggestions, and `aidlc update` keeps your changes. Where
> `team.md` or `project.md` says otherwise, theirs is followed, except a strict
> Guard Policy set here.

## Way of Working

AI-DLC's suggested defaults for the branches and merges it makes; change them
here if your organization works another way. They are not a description of how
this project works: your team's practices go in `team.md` and this project's in
`project.md`, which replace anything written here.

For the Construction worktrees AI-DLC creates, the default is
**trunk-based development**. The worktree base branch is `main` and the
merge target is `main`. Each Bolt branch is **squash-merged** into `main` as
one commit named by the Bolt slug, with the Bolt's own commits left on the
source branch until the worktree is discarded. Squash keeps a linear `main`
history that maps 1:1 to delivery-planning's Bolt sequence, and the audit log
holds the full event sequence either way.

Where a project runs several environments (staging, production), the default
keeps one trunk and gates releases with tags or environment-specific deployment
configs rather than long-lived release branches.

Work whose Units others take merges into the branch on the first line
below. The second line only sets which way AI-DLC offers first when you share
a plan: by pull request, which is the default when no file
says, or by direct push to that branch. A commit you ask for still goes where
you already are. `team.md` or `project.md` says otherwise on lines of its own:

- **Integration branch**: main
- **Changes reach main**: by pull request

## Walking Skeleton

Scope-dependent: AI-DLC builds a walking skeleton (a thin slice that works end to end) first only for the kinds of work that call for one.

<!-- To have one for all work, or for none, say so here. -->

## Testing Posture

Unless your team sets its own way in `team.md`, tests are written after the code:
- **Methodology**: test-after
- **Ordering**: implement each applicable testable layer, then write and run
  that layer's tests.

<!-- AI-DLC still asks a minimum for some kinds of work, such as 80% line
coverage for a feature, whatever is written here. -->

Affirm a stricter posture in `team.md` if the team commits to one.

## Guard Policy

<!-- Mode: strict, relaxed, or off. Strict here holds for every intent in this space, whatever one person asks in chat; relaxed or off here applies to every intent whose policy came from its scope, unless a narrower layer or the person sets another; changing this line changes it. -->

## Deployment

We **deploy on merge** to staging environments. Production deploys gate
on a separate manual approval — typically tech lead + product owner
sign-off in CodePipeline or a CD platform's environment protection.

Teams that have invested in test coverage and observability sometimes
graduate to continuous deployment to production (every commit
auto-deploys); that's a team decision, not a framework default.

## Code Style

We defer to project-level configurations:
- Formatter: Prettier (JS/TS), Black (Python), `gofmt` (Go), or
  language-default. Configured in repo root (`.prettierrc`,
  `pyproject.toml`, etc.).
- Linter: ESLint, Ruff, golangci-lint, etc. Run in CI before merge;
  failure blocks the PR.
- Naming conventions: language idiomatic (camelCase for JS/TS,
  snake_case for Python, etc.). No project-wide rename rules unless
  team affirms one.

When the framework makes a code-style suggestion, agents read the
project's linter config first; the agent's suggestion only fires if the
linter doesn't already cover it.

## Forbidden

<!-- Things agents must never do -->
<!-- Example: Do not ask questions about topics already decided in previous stages -->

## Mandated

<!-- Things agents must always do -->

## Corrections

<!-- Self-learning loop appends here. -->
<!-- Use team.md to record team-wide additions and project.md for
     project-specific specialisation. The loader resolves org → team →
     project at session start and retains every applicable rule. -->

<!-- AI-DLC's rules for its agents, kept here for teammates still on an older AI-DLC. A newer AI-DLC brings its own current copy and leaves this one out. Leave it as it is; your own rules go in the sections above. -->

## Rules every agent follows

### Conversation language

- Conductor: work out the conversation language from the person's own prose, and put the line `Conversation language: <language>` in every brief you hand a delegated lead, support or reviewer. A reply with no language in it (`Approve`, `Looks correct`, an option letter or number, pasted code, a quoted error, a path or identifier) never changes it. Only the person asking to switch changes it, at once, for everything written after and every later brief. At the first turn of a new session, before you hand out any work, work it out again from, in order: the saved rule in project.md, the language of the documents this work already produced, the person's first description of the work; if none tells, ask the person instead of using English. Working it out again is not a switch: do not announce or save it.
- Save a switch only when the learnings step offers it, as one rule under `## Corrections` in project.md, never in team.md; never edit a memory file yourself to record it. When it is not saved, keep using the new language for the rest of the session.
- Delegated lead, support or reviewer: write in the language your brief's `Conversation language:` line names. With no such line, use a language rule in project.md (the last one under `## Corrections` when there are several), then one in team.md, then the person's first description of the work (`<record>/project-description.json`), then the documents you were handed.
- Write in that language everything a person reads: documents, plans, reviews, questions (their prompt, header, option descriptions and follow-ups), the practices and rules you write for team.md and project.md, chat, status and progress lines. Keep the person's own words exactly as they wrote them.
- Keep exactly as written, in English, every literal a stage file or the stage protocol spells in backticks and tells you to write exactly, and translate only the prose around it; of a question's option labels, only those the protocol spells so stay English. You may gloss such a literal when you show it to the person; what you write into a document is the literal itself. Such literals include:
  - choice labels such as `Approve`, `Request Changes`, `Approve Plan`, `Looks correct` and `Request changes`;
  - `[Answer]:` lines with their option letters, and question headings that start `Q<n>.`;
  - `A. Accept assumptions`, `B. Convert to follow-up questions`, and `None.` under `## Assumptions & Open Questions`;
  - the headings `## Sources`, `## Assumptions & Open Questions`, `## Assumption Confirmation`, `## Review`, `## Initial Scope Signal`, `## Consolidated Summary Confirmation`, and every `##` heading of a template you were given;
  - the source tags `[desc]`, `[scope]`, `[assumption]`, `[Q<n>]`, `[memory:M<n>]`, the prefixes `Initial description:` and `Workflow-selected scope:`, and `workflow-selected`;
  - the first line `**Collaborator:** <agent-slug>` of a contribution file, and the review verdicts `READY` and `NOT-READY`;
  - a Unit list's YAML: `units`, `name`, `kind`, `depends_on`, `repos`, and the kinds `service`, `spec`, `ui`, `packaging`, `library`; a story table's `Reached through` column with its `interface` and `existing:` values;
  - IDs in the form the stage files give (`FR1`, `NFR3`, `US1.1`, `AC1.1.1`, `BR1.1`, `U1`) unless the team's own form is already in use, and any other ID as the document that made it wrote it;
  - the field labels, values and checkboxes of AI-DLC's state, audit and plan files; code, identifiers, file paths and mermaid keywords.

### Commits

A commit the person asks for goes where they already are, on the branch they are on. Make a branch for it only when they ask for one, or when org.md, team.md or project.md says the project works that way. Where they differ, team.md and project.md go before org.md.
