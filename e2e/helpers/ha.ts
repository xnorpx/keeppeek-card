import { expect, type Page, type TestInfo } from '@playwright/test';
import {
	ALL_SECRETS,
	HA_ORIGIN,
	HA_TEST_PASSWORD
} from './constants';
import { auditVideoCodecsAndCheckH265, readCardProbe } from './card-probe';

export async function onboardHomeAssistant(page: Page): Promise<void> {
	await page.context().grantPermissions(['local-network-access', 'microphone'], {
		origin: HA_ORIGIN
	});
	await page.goto(HA_ORIGIN);
	await page.getByRole('button', { name: 'Create my smart home' }).click();
	await page.getByRole('textbox', { name: /^Name\*?$/ }).fill('KeepPeek Tester');
	await page.getByRole('textbox', { name: /^Username\*?$/ }).fill('keeppeek-tester');
	await page.getByRole('textbox', { name: /^Password\*?$/ }).fill(HA_TEST_PASSWORD);
	await page.getByRole('textbox', { name: /^Confirm password\*?$/ }).fill(HA_TEST_PASSWORD);
	await page.getByRole('button', { name: 'Create account', exact: true }).click();
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(
		page.getByText(
			'We would like to know the country your home is in, so we can use the correct units.'
		)
	).toBeVisible();
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Help us help you' })).toBeVisible();
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(page.locator('home-assistant')).toBeVisible();
}

export async function waitForDecodedFrames(
	page: Page,
	expectedCount: number,
	options: { timeoutMs?: number; allowVideoState?: boolean } = {}
): Promise<void> {
	const { timeoutMs = 45_000, allowVideoState = false } = options;
	await expect(page.locator('keeppeek-card video')).toHaveCount(expectedCount, {
		timeout: timeoutMs
	});

	let lastDecodeFailure: string | null = null;
	try {
		await expect
			.poll(
				async () => {
					const statuses = await page.locator('keeppeek-card video').evaluateAll((elements) =>
						Promise.all(
							elements.map((el) => {
								const video = el as HTMLVideoElement;
								const stream = video.srcObject;
								if (!(stream instanceof MediaStream) || video.paused || video.readyState < 2) {
									return {
										ok: false,
										readyState: video.readyState,
										paused: video.paused,
										width: video.videoWidth,
										height: video.videoHeight,
										frames: video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0
									};
								}
								return new Promise<{
									ok: boolean;
									readyState: number;
									paused: boolean;
									width: number;
									height: number;
									frames: number;
								}>((resolveFrame) => {
									const timer = setTimeout(() => {
										video.cancelVideoFrameCallback?.(cb);
										resolveFrame({
											ok: false,
											readyState: video.readyState,
											paused: video.paused,
											width: video.videoWidth,
											height: video.videoHeight,
											frames: video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0
										});
									}, 2500);
									const cb = video.requestVideoFrameCallback(() => {
										clearTimeout(timer);
										const frames = video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
										const liveTrack = stream
											.getVideoTracks()
											.some((track) => track.readyState === 'live');
										resolveFrame({
											ok:
												video.isConnected &&
												video.srcObject === stream &&
												!video.paused &&
												video.videoWidth > 0 &&
												video.videoHeight > 0 &&
												frames >= 2 &&
												liveTrack,
											readyState: video.readyState,
											paused: video.paused,
											width: video.videoWidth,
											height: video.videoHeight,
											frames
										});
									});
								});
							})
						)
					);
					lastDecodeFailure = JSON.stringify(statuses);
					return statuses.length === expectedCount && statuses.every((s) => s.ok);
				},
				{ timeout: timeoutMs }
			)
			.toBe(true);
	} catch (error) {
		// Before failing a video decode timeout, immediately check whether H.265 caused it!
		await auditVideoCodecsAndCheckH265(page);
		throw new Error(
			`Timed out waiting for ${expectedCount} decoded video streams. Last status: ${lastDecodeFailure}. Original error: ${String(error)}`
		);
	}

	if (!allowVideoState) {
		await expect(page.locator('keeppeek-card .video-state')).toHaveCount(0);
	}
}

export async function waitForAllBrowserPeersClosed(page: Page, timeoutMs = 20_000): Promise<void> {
	await expect
		.poll(async () => (await readCardProbe(page)).active, { timeout: timeoutMs })
		.toBe(0);
}

export async function callHaService(
	page: Page,
	domain: string,
	service: string,
	serviceData: Record<string, unknown>
): Promise<void> {
	await page.evaluate(
		async ({ d, s, data }) => {
			const ha = document.querySelector('home-assistant') as HTMLElement & {
				hass: { callService: (d: string, s: string, data?: Record<string, unknown>) => Promise<void> };
			};
			if (!ha?.hass) throw new Error('home-assistant hass object unavailable');
			await ha.hass.callService(d, s, data);
		},
		{ d: domain, s: service, data: serviceData }
	);
}

export async function getHaEntityState(page: Page, entityId: string): Promise<string | undefined> {
	return page.evaluate((id) => {
		const ha = document.querySelector('home-assistant') as HTMLElement & {
			hass?: { states?: Record<string, { state?: string }> };
		};
		return ha?.hass?.states?.[id]?.state;
	}, entityId);
}

export async function assertNoCredentialLeak(page: Page): Promise<void> {
	const leaked = await page.evaluate((secrets) => {
		const findings: string[] = [];
		const check = (label: string, text: string | null | undefined) => {
			if (!text) return;
			for (const secret of secrets) {
				if (text.includes(secret)) findings.push(`${label} leaked a secret`);
			}
		};

		check('URL', location.href);
		check('document.title', document.title);

		for (let i = 0; i < localStorage.length; i += 1) {
			const key = localStorage.key(i);
			if (key) {
				check(`localStorage[${key}]`, localStorage.getItem(key));
			}
		}
		for (let i = 0; i < sessionStorage.length; i += 1) {
			const key = sessionStorage.key(i);
			if (key) {
				check(`sessionStorage[${key}]`, sessionStorage.getItem(key));
			}
		}

		const walk = (root: Document | ShadowRoot) => {
			for (const card of root.querySelectorAll('keeppeek-card, keeppeek-card-editor')) {
				if (card.shadowRoot) {
					check(`${card.tagName}.shadowRoot`, card.shadowRoot.innerHTML);
				}
			}
			for (const el of root.querySelectorAll('*')) {
				if (el.shadowRoot) walk(el.shadowRoot);
			}
		};
		walk(document);
		return findings;
	}, [...ALL_SECRETS]);

	expect(leaked).toEqual([]);
}

export async function captureEvidence(
	page: Page,
	testInfo: TestInfo,
	filename: string
): Promise<void> {
	const path = testInfo.outputPath(filename);
	await page.screenshot({ path, fullPage: true, animations: 'disabled' });
	await testInfo.attach(filename, { path, contentType: 'image/png' });
}
