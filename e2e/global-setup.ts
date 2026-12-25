import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { HA_ORIGIN, STORAGE_STATE_PATH } from './helpers/constants';
import { onboardHomeAssistant } from './helpers/ha';
import { startE2EStack } from './helpers/stack';

export default async function globalSetup(): Promise<void> {
	await mkdir(dirname(STORAGE_STATE_PATH), { recursive: true });
	await startE2EStack();

	const browserChannel = process.env.KEEPPEEK_E2E_BROWSER_CHANNEL?.trim() || undefined;
	const browser = await chromium.launch({
		...(browserChannel ? { channel: browserChannel } : {}),
		args: [
			'--autoplay-policy=no-user-gesture-required',
			'--use-fake-ui-for-media-stream',
			'--use-fake-device-for-media-stream',
			'--disable-dev-shm-usage'
		]
	});

	try {
		const context = await browser.newContext({
			viewport: { width: 1440, height: 1000 },
			permissions: ['local-network-access', 'microphone']
		});
		const page = await context.newPage();
		await onboardHomeAssistant(page);
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await context.storageState({ path: STORAGE_STATE_PATH });
	} finally {
		await browser.close();
	}
}
