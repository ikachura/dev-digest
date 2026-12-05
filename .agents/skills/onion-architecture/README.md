# onion-architecture

Agent skill + import checker that enforce Onion Architecture in `server/`
(Fastify 5 + Drizzle + adapters behind ports). Rules: [SKILL.md](SKILL.md).

## Files
- `SKILL.md` — layers, import rules, placement table, recipes, mandatory check.
- `scripts/check-onion.mjs` — zero-dependency Node script; scans `server/src` imports,
  assigns each file a layer by its role, fails (exit 1) on violations not in the baseline.
- `baseline.json` — 26 violations that existed on 2026-12-05 when the rule was introduced.
  It may only shrink: fix → `--update-baseline`.

## Decisions
- **Layers map onto existing file roles**, not new folders: `routes.ts` = presentation,
  `service.ts` = application, `repository.ts` / `adapters/` / `db/` = infrastructure,
  `helpers/constants/types/status` + `@devdigest/shared` + reviewer-core = domain.
  No module restructure; rules apply to new and changed code.
- **Ports already exist**: interfaces in `vendor/shared/adapters.ts`, implementations in
  `adapters/`, wiring in `platform/container.ts`. The skill makes that the only path to IO.
- **`import type { Container }`** is allowed in application/presentation: the container is
  the DI contract (a typed bag of ports), not an implementation.
- **Service → own repository** is an accepted deviation: the repository class acts as the
  module's persistence port. Introducing repository interfaces everywhere would add
  ceremony without changing behaviour today.
- **Enforcement = script, not ESLint**: no new dependency (installs are blocked on the
  author's machine). Not yet wired into CI — a possible follow-up
  (`.github/workflows/` server job: `node .agents/skills/onion-architecture/scripts/check-onion.mjs`).

## Sources
- Jeffrey Palermo — [The Onion Architecture, part 1](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/) (2008): core ring, dependencies inward, infrastructure at the edge.
- Alistair Cockburn — [Hexagonal Architecture (Ports & Adapters)](https://alistair.cockburn.us/hexagonal-architecture/): ports in the core, adapters outside — the model our `adapters/` already follows.
- Robert C. Martin — [The Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) (2012): the dependency rule.
- Martin Fowler — [Presentation-Domain-Data Layering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html): why routes, domain and data stay separate.
- Project code: `server/src/vendor/shared/adapters.ts`, `server/src/platform/container.ts`, `server/src/modules/agents/*` (reference module), server/AGENTS.md.
