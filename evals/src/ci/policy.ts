/**
 * How many runs decide a case in CI. Models vary, so one unlucky answer must not make a PR red, and
 * an outage must not look like a bad skill.
 *
 * Only `pass` and `fail` are votes. A run without a result is repeated once for the same vote; two in
 * a row end the case as `no_result`. Non-blocking: one vote. Blocking: a pass as the first vote ends
 * the case, else votes go on until 2 of 3 agree.
 */

export type Status = "pass" | "fail" | "no_result";

export interface Settled<A> {
  status: Status;
  reason?: string;
  attempts: A[];
}

export async function settle<A extends { status: Status; reason?: string }>(
  runOnce: (attempt: number) => Promise<A>,
  { blocking }: { blocking: boolean },
): Promise<Settled<A>> {
  const attempts: A[] = [];
  const run = async () => {
    const a = await runOnce(attempts.length + 1);
    attempts.push(a);
    return a;
  };

  const votes = { pass: 0, fail: 0 };
  for (;;) {
    let vote = await run();
    if (vote.status === "no_result") vote = await run();
    if (vote.status === "no_result") return { status: "no_result", reason: vote.reason, attempts };
    votes[vote.status]++;
    const first = votes.pass + votes.fail === 1;
    if (first && (!blocking || vote.status === "pass")) return { status: vote.status, attempts };
    if (votes[vote.status] === 2) return { status: vote.status, attempts };
  }
}
