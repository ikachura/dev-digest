/** The provider or the judge gave no usable answer. It says nothing about the artifact under test. */
export class NoResultError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "NoResultError";
  }
}

export const OUT_OF_TIME = "the time of the job is over";

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
