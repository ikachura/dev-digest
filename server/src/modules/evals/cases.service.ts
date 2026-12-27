import {
  checkEvalCase,
  EVAL_ERROR_CODES,
  EVAL_LIMITS,
  newSideLines,
  type EvalCase,
  type EvalCaseDraft,
  type EvalCaseInput,
  type PullEvalCases,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { draftFromFinding } from './draft.domain.js';
import { EvalCasesRepository } from './repository/cases.repo.js';
import { isUniqueViolation, withoutValues } from './repository/db-error.js';

/** Eval cases of an agent, made by hand or from a finding (SPEC-11). */
export class EvalCasesService {
  private repo: EvalCasesRepository;

  constructor(container: Container) {
    this.repo = new EvalCasesRepository(container.db);
  }

  /** The case form filled from a finding. Stores nothing (AC-4). */
  async draft(workspaceId: string, findingId: string): Promise<EvalCaseDraft> {
    const source = await this.repo.draftSource(workspaceId, findingId);
    if (!source) throw new NotFoundError('Finding not found');
    const draft = draftFromFinding(source);
    if (!draft) {
      throw new AppError(
        EVAL_ERROR_CODES.finding_undecided,
        'Accept or dismiss the finding first',
        409,
      );
    }
    return draft;
  }

  async ofPull(workspaceId: string, prId: string): Promise<PullEvalCases> {
    const cases = await this.repo.ofPull(workspaceId, prId);
    if (!cases) throw new NotFoundError('Pull request not found');
    return cases;
  }

  async create(workspaceId: string, agentId: string, input: EvalCaseInput): Promise<EvalCase> {
    assertValid(input);
    const findingId = input.finding_id ?? null;
    if (findingId && !(await this.repo.findingExists(workspaceId, findingId))) {
      throw new NotFoundError('Finding not found');
    }
    let created: Awaited<ReturnType<EvalCasesRepository['create']>>;
    try {
      created = await this.repo.create(
        workspaceId,
        agentId,
        { ...input, findingId },
        EVAL_LIMITS.cases,
      );
    } catch (err) {
      if (findingId && isUniqueViolation(err, 'eval_cases_finding_uq')) {
        throw new AppError(
          EVAL_ERROR_CODES.finding_has_case,
          'This finding already has an eval case',
          409,
          { case_id: await this.repo.caseIdOfFinding(workspaceId, findingId) },
        );
      }
      throw withoutValues(err);
    }
    if (created === 'no_agent') throw new NotFoundError('Agent not found');
    if (created === 'limit') {
      throw new AppError(
        EVAL_ERROR_CODES.case_limit,
        `An agent can have at most ${EVAL_LIMITS.cases} eval cases`,
        409,
      );
    }
    return created;
  }

  /** The agent and the finding of a saved case do not change. */
  async update(
    workspaceId: string,
    id: string,
    input: Omit<EvalCaseInput, 'finding_id'>,
  ): Promise<EvalCase> {
    assertValid(input);
    const saved = await this.repo.update(workspaceId, id, input).catch((err: unknown) => {
      throw withoutValues(err);
    });
    if (!saved) throw new NotFoundError('Eval case not found');
    return saved;
  }

  async delete(workspaceId: string, id: string): Promise<EvalCase> {
    const deleted = await this.repo.delete(workspaceId, id);
    if (!deleted) throw new NotFoundError('Eval case not found');
    return deleted;
  }
}

function assertValid(input: Omit<EvalCaseInput, 'finding_id'>): void {
  const problems = checkEvalCase(input, newSideLines(input.input_diff));
  if (problems.length > 0) {
    throw new AppError(EVAL_ERROR_CODES.invalid_case, 'The eval case is not valid', 422, {
      problems,
    });
  }
}
