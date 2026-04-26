# Agent Skills for GitHub Copilot Chat

**A VS Code extension providing 10 interactive slash commands for spec-driven, test-driven, and narrative-branching development.**

<table>
<tr><td><strong>Commands:</strong></td><td><code>/spec</code> • <code>/plan</code> • <code>/build</code> • <code>/test</code> • <code>/review</code> • <code>/ship</code> • <code>/simplify</code> • <code>/story</code> • <code>/visualize</code> • <code>/rescue</code></td></tr>
</table>

## Quick Start

### Install in VS Code

1. Clone or download this repo
2. `npm install && npm run compile`
3. `npm run package` → generates `agent-skills-0.1.0.vsix`
4. In VS Code: **Extensions** → **⋯** → **Install from VSIX…** → select the `.vsix`
5. Open GitHub Copilot Chat (`Cmd+Shift+I` / `Ctrl+Shift+I`)
6. Select `@agent-skills` participant and type a command like `/spec`

### Test Skills Locally (SDK Harness)

Test any skill offline without VS Code:

```sh
# Read-only mode (safe, no mutations)
npm run skill:run -- story tests/fixtures/inputs/story-feature-flags.txt

# Rescue skill with write permissions (isolated worktree)
npm run skill:run -- rescue tests/fixtures/inputs/rescue-prototype.txt --allow-rescue-writes
```

**Requirements:** Set one of `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, or `GITHUB_TOKEN` with Copilot API access.

Output: `tmp/skill-runs/<skill>-<timestamp>.md`

## Skills

### `/spec` — Spec-Driven Development

**When:** Starting a feature with unclear requirements  
**What:** Ask clarifying questions and produce a `SPEC.md` before any code

### `/plan` — Structured Planning

**When:** After spec review, before implementation  
**What:** Break `SPEC.md` into ordered tasks with acceptance criteria

### `/build` — TDD Implementation

**When:** Implementing a task  
**What:** RED → GREEN → REFACTOR → commit cycle

### `/test` — Test Automation & Bug Fixes

**When:** Writing tests or fixing bugs  
**What:** TDD cycle or Prove-It pattern (test first, then fix)

### `/review` — Five-Axis Code Review

**When:** Before merging  
**What:** Correctness, readability, architecture, security, performance

### `/ship` — Pre-Launch Checklist

**When:** Final safety gate  
**What:** Code + security + test review → GO/NO-GO with rollback plan

### `/simplify` — Complexity Reduction

**When:** Refactoring and cleanup  
**What:** Reduce code without changing behavior (one simplification at a time)

### `/story` — Narrative Branching

**When:** Breaking a task into reviewable chapters  
**What:** Propose sequenced chapter branches, wait for approval, create chapters one by one

### `/visualize` — PR Communication

**When:** Writing junior-dev-friendly PR descriptions  
**What:** Mermaid change map + Before/After narrative + user-visible delta

### `/rescue` — Prototype Decomposition

**When:** Oversized prototype branch  
**What:** Decompose into a story with reviewable chapters (safe by default, read-only mode)

## Development

### Setup

```sh
npm install
npm run compile        # TypeScript → JavaScript
npm run watch         # Auto-rebuild on changes
npm test              # Jest test suite
npm run lint          # ESLint
npm run format        # Prettier
```

### Debug in VS Code

1. Open this folder in VS Code
2. Press `F5` to launch Extension Development Host
3. Open Copilot Chat, use `@agent-skills` commands

### Project Structure

```
src/
  extension.ts              # Entry point, chat participant registration
  llm.ts                    # Helper for Copilot API
  commands/
    story.ts                # /story skill (narrative branching)
    visualize.ts            # /visualize skill
    rescue.ts               # /rescue skill
    build.ts, plan.ts, spec.ts, ...  # Other commands
tests/
  load-skill.test.ts        # Skill module loading tests
  prompts.test.ts           # SYSTEM_PROMPT content validation
  fixtures/
    inputs/                 # Input fixtures (feature-flags.txt, etc.)
    *.md                    # Expected output examples
scripts/
  run-skill.mjs             # SDK harness for offline skill testing
  load-skill.ts             # Dynamic skill loading utility
```

## Architecture

This extension is based on [starter-template](https://github.com/ericmikkelsen/starter-template) and inherits:

- Conventional Commits (`commitlint`)
- Automated versioning (`release-please`)
- Shared linting/formatting (`eslint`, `prettier`, `husky`)
- Pre-commit hooks (`lint-staged`)

**Reference documentation** for skills lives in `starter-template/.github/skills/` as SKILL.md files.

### Tool Safety

The `/rescue` skill runs in safe-by-default mode:

- **Read-only:** By default, no git tools available (safe for analysis)
- **Write mode:** Pass `--allow-rescue-writes` to use an isolated `git worktree` (your branch untouched)
- **Approval gate:** Proposals shown first; human must approve before branches created

See `scripts/run-skill.mjs` for implementation details.

## Contributing

1. Add skills to `src/commands/<skill>.ts` with `SYSTEM_PROMPT` + handler
2. Add tests to `tests/prompts.test.ts`
3. Add fixtures to `tests/fixtures/inputs/`
4. Follow [Conventional Commits](https://www.conventionalcommits.org/)
5. Run `npm test && npm run lint` before committing

## Publishing

### Generate VSIX

```sh
npm run package    # Creates agent-skills-0.1.0.vsix
```

### Publish to VS Code Marketplace

```sh
npm install -g @vscode/vsce
vsce publish       # Requires Azure DevOps PAT (see VS Code docs)
```

## References

- [Addy Osmani's Agent Skills](https://github.com/addyosmani/agent-skills) — original workflows
- [starter-template/.github/skills/](https://github.com/ericmikkelsen/starter-template/tree/main/.github/skills) — detailed workflow documentation
- [VS Code Extension API](https://code.visualstudio.com/api)
- [GitHub Copilot SDK](https://github.com/github/copilot-sdk-js)

## License

MIT
