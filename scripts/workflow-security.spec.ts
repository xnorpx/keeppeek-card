import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

type WorkflowStep = {
	uses?: string;
	with?: Record<string, string>;
};

type WorkflowJob = {
	if?: string;
	needs?: string | string[];
	steps?: WorkflowStep[];
};

type WorkflowDocument = {
	on?: Record<string, unknown> | string[];
	permissions?: Record<string, string>;
	jobs?: Record<string, WorkflowJob>;
};

const repoFullName = 'xnorpx/keeppeek-card';
const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const workflowsDir = resolve(repoRoot, '.github/workflows');
const workflowFiles = readdirSync(workflowsDir)
	.filter((fileName) => fileName.endsWith('.yml'))
	.sort();

const pinnedActionPattern = /^[^@\s]+@[0-9a-f]{40}$/;

const dependabotPullRequestJobs = new Set([
	'codeql.yml:analyze',
	'e2e.yml:e2e',
	'security.yml:dependency-review',
	'security.yml:workflow-security',
	'validate.yml:validate-hacs'
]);

describe('GitHub Actions security boundaries', () => {
	it('pins every third-party action to a 40-character commit SHA and disables checkout credentials', () => {
		expect(workflowFiles.length).toBeGreaterThanOrEqual(5);
		for (const fileName of workflowFiles) {
			const source = readFileSync(resolve(workflowsDir, fileName), 'utf8');
			const doc = Bun.YAML.parse(source) as WorkflowDocument;
			expect(doc.permissions, `${fileName} must declare explicit top-level permissions`).toBeDefined();
			for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
				for (const step of job.steps ?? []) {
					if (!step.uses || step.uses.startsWith('./')) continue;
					expect(
						step.uses,
						`${fileName}:${jobId} must pin ${step.uses} to a 40-character commit SHA`
					).toMatch(pinnedActionPattern);
					if (step.uses.startsWith('actions/checkout@')) {
						expect(
							step.with?.['persist-credentials'],
							`${fileName}:${jobId} checkout must set persist-credentials: false`
						).toBe(false);
					}
				}
			}
		}
	});

	it('restricts every workflow entry job to xnorpx or same-repo dependabot PRs', () => {
		const seenDependabotJobs = new Set<string>();
		for (const fileName of workflowFiles) {
			const source = readFileSync(resolve(workflowsDir, fileName), 'utf8');
			const doc = Bun.YAML.parse(source) as WorkflowDocument;
			const triggers = doc.on && !Array.isArray(doc.on) ? doc.on : {};
			const hasPullRequestTrigger = 'pull_request' in triggers;
			const hasScheduleTrigger = 'schedule' in triggers;

			for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
				const jobKey = `${fileName}:${jobId}`;
				const condition = String(job.if ?? '');
				const allowsDependabot = dependabotPullRequestJobs.has(jobKey);

				expect(condition, `${jobKey} must pin repository`).toContain(
					`github.repository == '${repoFullName}'`
				);
				expect(condition, `${jobKey} must pin actor`).toContain("github.actor == 'xnorpx'");
				expect(condition, `${jobKey} must pin triggering_actor`).toContain(
					"github.triggering_actor == 'xnorpx'"
				);

				if (allowsDependabot) {
					seenDependabotJobs.add(jobKey);
					expect(hasPullRequestTrigger, `${jobKey} must belong to a pull_request workflow`).toBe(
						true
					);
					expect(condition, `${jobKey} must allow dependabot[bot] on pull_request`).toContain(
						"github.actor == 'dependabot[bot]'"
					);
					expect(condition, `${jobKey} must require dependabot[bot] as PR author`).toContain(
						"github.event.pull_request.user.login == 'dependabot[bot]'"
					);
				} else {
					expect(condition, `${jobKey} must not grant dependabot[bot] access`).not.toContain(
						'dependabot[bot]'
					);
				}

				if (hasScheduleTrigger && condition.includes("github.event_name == 'schedule'")) {
					expect(condition, `${jobKey} must restrict schedule runs to refs/heads/main`).toContain(
						"github.ref == 'refs/heads/main'"
					);
				}

				if (
					hasPullRequestTrigger &&
					!(condition.includes("github.event_name == 'schedule'") && !condition.includes('pull_request'))
				) {
					expect(condition, `${jobKey} must block fork pull requests`).toContain(
						`github.event.pull_request.head.repo.full_name == '${repoFullName}'`
					);
				}
			}
		}

		expect([...seenDependabotJobs].sort()).toEqual([...dependabotPullRequestJobs].sort());
	});
});
