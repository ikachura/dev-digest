# Workflow retro ledger

One row per `/workflow-retro` run, newest last, to see the trend between runs. Cost is the equivalent at API
list prices, not a bill. The full reports stay local in `/retros/` (they quote session messages).

| Date | Run | Cost | Main session | Agents | Max parallel | Tool calls | Cache read | Output | Main lesson |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-24 | HW04 Blast Radius (feature) | $48.48 | $27.74 | 13 | 3 | 842 | 97.75M | 553.5k | A long main session cost more than all agents: start each homework in a new one |
| 2026-12-25 | L05 SDD agents (process setup) | $14.88 | $14.03 | 2 | 1 | 197 | 18.62M | 144.7k | The pipeline was tested in parts; run it on a real feature before changing it further |
| 2026-12-25 | L05 lab: SPEC-01 and SPEC-02 through the pipeline | $107.14 | $57.12 | 20 | 3 | 1514 | 210.92M | 1.07M | Review by another model and bug reviews found what tests and architecture review passed; long main sessions still cost more than the agents |
| 2026-12-25 | HW05 PR Brief (feature) | $60.21 | $22.71 | 11 | 2 | 843 | 107.27M | 606.1k | The worst defect, a saved result made from data of two versions, passed the spec, the plan, another model and all tests; only the bug review found it |
