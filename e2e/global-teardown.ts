import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { E2E_ROOT } from './helpers/constants';
import { collectSanitizedStackLogs, stopE2EStack } from './helpers/stack';

export default async function globalTeardown(): Promise<void> {
	try {
		const resultsDir = resolve(E2E_ROOT, 'test-results');
		await mkdir(resultsDir, { recursive: true });
		const logs = await collectSanitizedStackLogs();
		await writeFile(resolve(resultsDir, 'sanitized-docker-stack.log'), logs, 'utf8');
	} finally {
		if (process.env.KEEPPEEK_E2E_KEEP_CONTAINERS !== '1') {
			await stopE2EStack();
		}
	}
}
