import { expect, test } from '@playwright/test';
import { FAKE_CAMERAS, HA_ORIGIN, KEEPPEEK_ORIGIN } from '../helpers/constants';
import {
	auditVideoCodecsAndCheckH265,
	installCardProbe,
	observeBrowserErrors,
	readCardProbe
} from '../helpers/card-probe';
import {
	assertNoCredentialLeak,
	captureEvidence,
	waitForAllBrowserPeersClosed,
	waitForDecodedFrames
} from '../helpers/ha';
import { getActiveWebRtcSessions } from '../helpers/stack';

test.describe('02. Five-protocol emulated camera fleet live WebRTC streaming', () => {
	test('streams live decoded video simultaneously from Dahua, Hikvision, Reolink, RTSP, and Tapo over one shared WebRTC session', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		const directRequests: string[] = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (request.method() === 'POST' && /\/(create|delete)$/.test(url.pathname)) {
				directRequests.push(request.url());
			}
		});

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/live`);
		await expect(page.locator('keeppeek-card')).toHaveCount(1);
		await expect(
			page.locator('keeppeek-card').getByRole('heading', { name: 'Five Protocol Fleet' })
		).toBeVisible();

		// All 5 emulated protocols must decode real video frames simultaneously
		await waitForDecodedFrames(page, FAKE_CAMERAS.length, { timeoutMs: 60_000 });
		await auditVideoCodecsAndCheckH265(page);

		// Verify every camera title and live video aria-label is rendered
		for (const camera of FAKE_CAMERAS) {
			await expect(
				page.locator(`keeppeek-card video[aria-label="Live video: ${camera.title}"]`)
			).toBeVisible();
		}

		// Verify live stream telemetry pills appear and populate asynchronously (show_stats: true)
		await expect(page.locator('keeppeek-card .stats-pill')).toHaveCount(FAKE_CAMERAS.length);
		await expect
			.poll(async () => {
				const statsTexts = await page.locator('keeppeek-card .stats-pill').allTextContents();
				return statsTexts.length === FAKE_CAMERAS.length && statsTexts.every((s) => s.trim().length > 3);
			})
			.toBe(true);

		// Verify Open KeepPeek header link renders without leaking credentials
		const keeppeekLink = page.locator('keeppeek-card a[aria-label="Open KeepPeek"]');
		await expect(keeppeekLink).toBeVisible();
		expect(await keeppeekLink.getAttribute('href')).toBe(KEEPPEEK_ORIGIN);

		// Single shared WebRTC session for all 5 cameras
		expect(await getActiveWebRtcSessions()).toBe(1);
		const probe = await readCardProbe(page);
		expect(probe.active).toBe(1);
		expect(directRequests.length).toBeGreaterThanOrEqual(1);
		expect(directRequests.every((url) => new URL(url).origin === KEEPPEEK_ORIGIN)).toBe(true);

		await assertNoCredentialLeak(page);
		await captureEvidence(page, testInfo, 'five-protocol-fleet-desktop.png');

		// Leave the dashboard and verify clean session release
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});
});
