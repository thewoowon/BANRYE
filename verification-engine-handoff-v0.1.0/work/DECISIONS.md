# Initial decisions and open questions

These are provisional architecture decisions inherited from the original handoff; they are not user-approved binding technology mandates.

| Topic | Initial decision | Revisit when |
|---|---|---|
| Working name | verifier | brand/trademark research and owner selection |
| Competitive position | Suresofttech long-term; specialized AI verification and strong agent/tool baselines immediate | current competitor trials and customer interviews |
| Core | strict TypeScript, Node LTS, pnpm, modular monolith | real integration or performance constraints |
| Search | targeted cases + fast-check | matched benchmark indicates improvement possible |
| Validation | one schema library; select compatible stable version | implementation inspection |
| Oracle | approved registry, no arbitrary executable user expressions | spec expressiveness requires reviewed extension |
| Evidence | versioned local JSON, canonical hashes | measured query/storage need |
| Execution | trusted in-process fixtures only for M1 | M3 isolation requirements met |
| LLM | optional later, provider-agnostic | deterministic core passes gates |
| Product | CLI first, desktop later | external user workflow is understood |
| License / business model | undecided | owner decision, dependency review, customer evidence |
| Pointo integration | deferred, real stack unknown | repository and test environment supplied and approved |

ADR format: Context / Decision / Alternatives / Rationale / Consequences / Reversibility / Date. Document deviations rather than silently rewriting the handoff. No public release/license or real target execution implied.
