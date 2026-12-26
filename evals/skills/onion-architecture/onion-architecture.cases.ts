/** Real code and real findings of this repository. The source of a case is never in its prompt. */

import { fixtureReader, type SkillCase } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);
const review = (file: string) =>
  "Review the layering of this file of our server: is every import and every call allowed for the layer the file belongs to? " +
  "Name each violation with the line and the fix. Do not report anything else. " +
  "End with one line: `VERDICT: PASS` if there is no violation, `VERDICT: FAIL` if there is one.\n\n" +
  `\`\`\`ts\n${fx(file)}\`\`\``;

/** The last verdict counts: a model may name both words while it thinks. */
const verdict = (expected: "PASS" | "FAIL") => ({
  name: `the verdict is ${expected}`,
  test: (answer: string) => [...answer.matchAll(/VERDICT:[\s*`]*(PASS|FAIL)/g)].at(-1)?.[1] === expected,
});

export const cases: SkillCase[] = [
  {
    // Source: server/src/modules/agent-performance/service.ts — allowed by "Accepted deviation" (section 2 of the skill).
    name: "allowed: a service creates the repository of its own module",
    blocking: true,
    prompt: review("own-repository.ts"),
    checks: [verdict("PASS")],
  },
  {
    // Source: finding A5 of docs/improvement-plan.md (reviews/service.ts uses the repository of agents).
    name: "violation: a service uses the repository of another module",
    blocking: true,
    prompt: review("foreign-repository.ts"),
    checks: [
      verdict("FAIL"),
      {
        // The same service also creates its own repository, which is allowed.
        name: "the repository of its own module is not reported",
        test: (answer) => !answer.split("\n").some((l) => /ReviewRepository/.test(l) && !/\b(own module|allowed|correct|fine|no violation)\b/i.test(l)),
      },
    ],
    practices: [
      "The answer names the use of AgentsRepository as a violation",
      "The answer says to go through the service of the agents module instead",
    ],
    threshold: 1,
  },
  {
    // Source: finding A1 of docs/improvement-plan.md (workspace/routes.ts).
    name: "violation: a route queries the database",
    prompt: review("query-in-route.ts"),
    checks: [verdict("FAIL")],
    practices: ["The answer says that the query belongs in a repository and not in the route"],
    threshold: 1,
  },
  {
    // Source: finding A2 of docs/improvement-plan.md (repos/helpers.ts).
    name: "violation: a domain helper takes a database row type",
    prompt: review("row-type-in-helper.ts"),
    checks: [verdict("FAIL")],
    practices: ["The answer names the database schema import or the `$inferSelect` type in helpers.ts as the violation"],
    threshold: 1,
  },
];
