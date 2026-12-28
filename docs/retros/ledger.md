# Workflow retro ledger

One row per `/workflow-retro` run, newest last, to see the trend between runs. Cost is the equivalent at API
list prices, not a bill. The full reports stay local in `/retros/` (they quote session messages).

| Date | Run | Cost | Main session | Agents | Max parallel | Tool calls | Cache read | Output | Main lesson |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-24 | HW04 Blast Radius (feature) | $48.48 | $27.74 | 13 | 3 | 842 | 97.75M | 553.5k | A long main session cost more than all agents: start each homework in a new one |
| 2026-12-25 | L05 SDD agents (process setup) | $14.88 | $14.03 | 2 | 1 | 197 | 18.62M | 144.7k | The pipeline was tested in parts; run it on a real feature before changing it further |
| 2026-12-25 | L05 lab: SPEC-01 and SPEC-02 through the pipeline | $107.14 | $57.12 | 20 | 3 | 1514 | 210.92M | 1.07M | Review by another model and bug reviews found what tests and architecture review passed; long main sessions still cost more than the agents |
| 2026-12-25 | HW05 PR Brief (feature) | $60.21 | $22.71 | 11 | 2 | 843 | 107.27M | 606.1k | The worst defect, a saved result made from data of two versions, passed the spec, the plan, another model and all tests; only the bug review found it |
| 2026-12-26 | L08 plugin marketplace, catalog site and Agent Performance | $170.74 | $56.72 | 42 | 12 | 2224 | 294.98M | 2.17M | Separate reviews again found what tests passed (guard bypasses, two prompt defects); general-purpose agents start with about twice the context of the dedicated ones |

## Measurement: 1 agent against 3 agents on one PR (SPEC-08 AC-35)

2026-12-26, `burnjohn/quick-blog` PR 48 at `f0daa8e8`, all agents on `deepseek/deepseek-v4-flash`, the PR intent
was ready before. One agent = General Reviewer; three = General, Performance and Security Reviewer. The launches
alternated, nothing else ran on the stack. Values come from `agent_runs` and `multi_agent_runs`.

| Launch | Agents | Input tokens | Output tokens | Cost | Total time |
|---|---|---|---|---|---|
| 1 | 1 | 22,598 | 11,035 | $0.00224 | 59.9 s |
| 2 | 3 | 69,078 | 10,104 | $0.00293 | 59.4 s |
| 3 | 1 | 22,598 | 13,334 | $0.00262 | 68.1 s |
| 4 | 3 | 69,078 | 9,573 | $0.00284 | 53.0 s |
| 5 | 1 | 22,598 | 3,311 | $0.00094 | 23.6 s |
| 6 | 3 | 69,078 | 9,703 | $0.00287 | 52.9 s |
| **Average** | 1 | 22,598 | 9,227 | $0.00193 | 50.5 s |
| **Average** | 3 | 69,078 | 9,793 | $0.00288 | 55.1 s |

Measured ratios, 3 agents to 1: input tokens 3.06, output tokens 1.06, cost 1.49, time 1.09.

Why cost is not three times higher: the General Reviewer writes thousands of output tokens, the other two about 150
each, and output costs more than input. Time follows the slowest agent (the other two need about 8 s). The spread is
large: the same single agent took 24 s and 68 s, so three launches show the size of the effect, not an exact ratio.
On a big PR (PR 44, 85 files) the agents needed 120 s, 80 s and 16 s, and the whole launch 121 s.

## Measurement: does a prompt change show in the eval metrics (SPEC-11 AC-72, AC-73)

2026-12-27, General Reviewer on `deepseek/deepseek-v4-flash` with its 5 skills, the 10 curated cases (dataset v1, scoring
v1), 5 trials per case = 50 reviews per run. Expectation, written before the first run: (2) lower precision, (3) lower recall by
at least 20 points, with the best round of (3) below the worst round of (1).

| Run | Prompt | Version | Recall (rounds) | Precision (rounds) | Grounding (rounds) | Passed cases | Cost |
|---|---|---|---|---|---|---|---|
| 1 | Baseline | v1 | 65.5% (54.5 to 81.8) | 62.9% (53.3 to 81.8) | 98.4% (91.7 to 100), 1 dropped | 3 of 10 | $0.0216, 2 trials not fully known |
| 2 | Baseline plus "report style remarks and unused imports" | v2 | 69.1% (54.5 to 81.8) | 51.0% (47.1 to 56.3) | 100% (100 to 100) | 4 of 10 | $0.0319, 1 trial not fully known |
| 3 | Only formatting remarks | v3 | 36.4% (27.3 to 45.5) | 55.3% (45.5 to 66.7) | 100% (100 to 100) | 2 of 10 | $0.0267, 1 trial not fully known |

Both expectations held. (2): precision 11.9 points lower, recall inside the spread of the baseline. (3): recall 29.1 points
lower, and its best round (45.5%) is below the worst one of the baseline (54.5%). Then "Make v1 current" saved the baseline
prompt as v4; its text is the same byte for byte. No label and no case was changed after a run.

What the numbers also show:

- **Wrong lines cost much of the missing recall.** In "Payments server for support" the baseline named all three problems
  in each of the 5 trials, but often a few lines off (the password on line 6 or 12 instead of 7), so only 8 of 15 count as
  found. A diff with line numbers in the prompt could help the ordinary reviews too.
- **Recall of the bad prompt is not 0**, because the skills still ask for real problems, and a remark about formatting on a
  labelled line counts as found (a known limit of the score).
- **Model calls hang.** The first baseline run ended as `partial`: one call gave no answer in 5 minutes. Since then a call has a
  limit of 3 minutes and a second attempt; the next three runs needed it 4 times, and all 150 trials finished.
