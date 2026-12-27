ALTER TABLE "eval_runs" DROP CONSTRAINT "eval_runs_case_id_eval_cases_id_fk";
--> statement-breakpoint
ALTER TABLE "eval_cases" DROP COLUMN "owner_kind";--> statement-breakpoint
ALTER TABLE "eval_cases" DROP COLUMN "owner_id";--> statement-breakpoint
ALTER TABLE "eval_cases" DROP COLUMN "input_files";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "case_id";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "actual_output";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "pass";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "recall";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "precision";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "citation_accuracy";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "duration_ms";--> statement-breakpoint
ALTER TABLE "eval_runs" DROP COLUMN "cost_usd";