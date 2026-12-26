import { expect, test } from '@playwright/test';
import { HA_ORIGIN } from '../helpers/constants';
import {
	installCardProbe,
	interruptActivePeer,
	observeBrowserErrors,
	readCardProbe
} from '../helpers/card-probe';
import {
	captureEvidence,
	waitForAllBrowserPeersClosed,
	waitForDecodedFrames
} from '../helpers/ha';
import { getActiveWebRtcSessions } from '../helpers/stack';

test.describe('06. Connection sharing, credential isolation, restricted access, reconnect, theme, and mobile layout', () => {
	test('shares 1 WebRTC session across 3 duplicate cards and recovers automatically after peer interruption', async ({
		page
	}) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/shared`);
		await expect(page.locator('keeppeek-card')).toHaveCount(3);
		await waitForDecodedFrames(page, 3);

		const beforeInterrupt = await readCardProbe(page);
		expect(beforeInterrupt.active).toBe(1);
		expect(await getActiveWebRtcSessions()).toBe(1);

		// Forcibly kill the active WebRTC peer and verify automatic bounded reconnect
		await interruptActivePeer(page);
		await expect
			.poll(async () => (await readCardProbe(page)).created, { timeout: 20_000 })
			.toBeGreaterThan(beforeInterrupt.created);
		await waitForDecodedFrames(page, 3);
		expect(await getActiveWebRtcSessions()).toBe(1);

		// Navigate away and verify zero leaked sessions on server and browser
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});

	test('isolates WebRTC sessions across different KeepPeek credentials (never shares media across keys)', async ({
		page
	}) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/isolated`);
		await expect(page.locator('keeppeek-card')).toHaveCount(2);
		await waitForDecodedFrames(page, 2);

		const probe = await readCardProbe(page);
		expect(probe.active).toBe(2);
		expect(await getActiveWebRtcSessions()).toBe(2);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});

	test('enforces server-side camera access grants: allowed camera streams while forbidden camera shows tile error without breaking sibling', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/restricted`);
		await expect(page.locator('keeppeek-card')).toHaveCount(1);

		// Allowed Dahua camera (127.0.0.11) decodes live video while forbidden Hikvision (127.0.0.12) shows an error state
		await expect
			.poll(async () =>
				page
					.locator('keeppeek-card video[aria-label="Live video: Allowed Dahua"]')
					.evaluate((el) => {
						const v = el as HTMLVideoElement;
						return v.readyState >= 2 && v.videoWidth > 0 && !v.paused;
					})
			)
			.toBe(true);

		await expect(page.locator('keeppeek-card .video-state')).toHaveCount(1);
		await captureEvidence(page, testInfo, 'restricted-camera-access.png');

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});

	test('adapts to dark/light themes without recreating peer and fits mobile viewport (390x844) with zero overflow', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.setViewportSize({ width: 1440, height: 1000 });
		await page.emulateMedia({ colorScheme: 'light' });
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/live`);
		await waitForDecodedFrames(page, 5);

		const initial = await readCardProbe(page);
		const surface = page.locator('keeppeek-card .keeppeek-card');
		const lightBg = await surface.evaluate((el) => getComputedStyle(el).backgroundColor);

		// Switch to dark mode — must update theme without recreating the WebRTC peer
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect
			.poll(() => surface.evaluate((el) => getComputedStyle(el).backgroundColor))
			.not.toBe(lightBg);
		expect((await readCardProbe(page)).created).toBe(initial.created);
		await captureEvidence(page, testInfo, 'five-protocol-desktop-dark.png');

		// Resize to mobile viewport and verify zero horizontal overflow & active video
		await page.setViewportSize({ width: 390, height: 844 });
		await waitForDecodedFrames(page, 5);
		const noHorizontalOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth
		);
		expect(noHorizontalOverflow).toBe(true);
		expect(await getActiveWebRtcSessions()).toBe(1);
		await captureEvidence(page, testInfo, 'five-protocol-mobile-dark.png');

		// Navigate away before restoring desktop viewport so Lovelace does not remount
		// the card and start an in-flight POST /create right as the page unloads.
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await page.setViewportSize({ width: 1440, height: 1000 });
		await page.emulateMedia({ colorScheme: 'light' });
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});
});
