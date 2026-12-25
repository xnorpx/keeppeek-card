import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';

const browserChannel = process.env.KEEPPEEK_E2E_BROWSER_CHANNEL?.trim() || undefined;
const storageStatePath = resolve(import.meta.dirname, '.runtime/ha-auth-state.json');

export default defineConfig({
	testDir: './tests',
	fullyParallel: false,
	workers: 1,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	timeout: 120_000,
	expect: {
		timeout: 25_000
	},
	globalSetup: './global-setup.ts',
	globalTeardown: './global-teardown.ts',
	outputDir: './test-results',
	reporter: [
		['list'],
		['html', { outputFolder: './playwright-report', open: 'never' }],
		['junit', { outputFile: './test-results/junit.xml' }]
	],
	use: {
		browserName: 'chromium',
		...(browserChannel ? { channel: browserChannel } : {}),
		storageState: storageStatePath,
		viewport: { width: 1440, height: 1000 },
		acceptDownloads: true,
		permissions: ['local-network-access', 'microphone'],
		screenshot: 'only-on-failure',
		trace: 'retain-on-failure',
		video: 'retain-on-failure',
		launchOptions: {
			args: [
				'--autoplay-policy=no-user-gesture-required',
				'--use-fake-ui-for-media-stream',
				'--use-fake-device-for-media-stream',
				'--disable-dev-shm-usage'
			]
		}
	}
});
