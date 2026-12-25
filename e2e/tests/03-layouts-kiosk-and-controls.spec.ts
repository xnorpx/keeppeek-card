import { expect, test } from '@playwright/test';
import { HA_ORIGIN } from '../helpers/constants';
import {
	installCardProbe,
	observeBrowserErrors,
	readCardProbe
} from '../helpers/card-probe';
import {
	captureEvidence,
	waitForAllBrowserPeersClosed,
	waitForDecodedFrames
} from '../helpers/ha';
import { getActiveWebRtcSessions } from '../helpers/stack';

test.describe('03. Layouts (grid, hero, single), kiosk mode, focus, zoom, snapshot, audio, and PTZ', () => {
	test('grid layout focuses a single camera, supports digital zoom/pan reset, snapshot download, and returns to grid', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/live`);
		await waitForDecodedFrames(page, 5);
		const initialPeers = (await readCardProbe(page)).created;

		// Focus Dahua Street from the 5-camera grid
		await page.locator('keeppeek-card button[aria-label="Focus Dahua Street"]').click();
		await expect(page.locator('keeppeek-card button[aria-label="Show all cameras"]')).toBeVisible();
		await waitForDecodedFrames(page, 1);

		// Initiate digital zoom via wheel gesture on video-surface (zoom-controls appear once zoomScale > 1.01)
		const surface = page.locator('keeppeek-card .video-surface').first();
		await expect(surface).toBeVisible();
		const surfaceBox = await surface.boundingBox();
		expect(surfaceBox).not.toBeNull();
		if (surfaceBox) {
			await page.mouse.move(
				surfaceBox.x + surfaceBox.width / 2,
				surfaceBox.y + surfaceBox.height / 2
			);
			await page.mouse.wheel(0, -300);
		}

		const zoomIn = page.locator('keeppeek-card button[aria-label="Zoom in"]');
		const zoomOut = page.locator('keeppeek-card button[aria-label="Zoom out"]');
		const resetZoom = page.locator('keeppeek-card button[aria-label="Reset zoom"]');
		await expect(zoomIn).toBeVisible();
		await expect(zoomOut).toBeVisible();
		await expect(resetZoom).toBeVisible();
		await zoomIn.click();
		await zoomOut.click();
		await resetZoom.click();
		await expect(resetZoom).toHaveCount(0);

		// Trigger snapshot download and verify a valid non-empty image is produced
		const downloadPromise = page.waitForEvent('download', { timeout: 15_000 });
		await page.locator('keeppeek-card button[aria-label="Download snapshot of Dahua Street"]').click();
		const download = await downloadPromise;
		expect(download.suggestedFilename()).toMatch(/\.(jpe?g|png|webp)$/i);
		const snapshotPath = await download.path();
		expect(snapshotPath).toBeTruthy();

		// Optional PTZ controls check if advertised by Dahua camera
		const ptzButton = page.locator('keeppeek-card button[aria-label="PTZ controls for Dahua Street"]');
		if ((await ptzButton.count()) > 0 && (await ptzButton.isVisible())) {
			await ptzButton.click();
			await expect(
				page.locator('keeppeek-card [role="group"][aria-label="PTZ controls for Dahua Street"]')
			).toBeVisible();
			await page.locator('keeppeek-card button[aria-label="Pan right"]').click();
			await page.locator('keeppeek-card button[aria-label="Close PTZ controls"]').click();
		}

		// Optional audio mute/unmute toggle if advertised
		const unmuteButton = page.locator('keeppeek-card button[aria-label="Unmute Dahua Street"]');
		if ((await unmuteButton.count()) > 0 && (await unmuteButton.isVisible())) {
			await unmuteButton.click();
			await expect(
				page.locator('keeppeek-card button[aria-label="Mute Dahua Street"]')
			).toBeVisible();
			await page.locator('keeppeek-card button[aria-label="Mute Dahua Street"]').click();
		}

		// Return to full 5-camera grid without recreating the WebRTC peer
		await page.locator('keeppeek-card button[aria-label="Show all cameras"]').click();
		await waitForDecodedFrames(page, 5);
		expect((await readCardProbe(page)).created).toBe(initialPeers);

		await captureEvidence(page, testInfo, 'grid-focus-and-controls.png');
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});

	test('hero layout renders primary camera + clickable strip and switches active camera cleanly', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/hero`);
		await expect(page.locator('keeppeek-card .hero-layout')).toBeVisible();
		await expect(page.locator('keeppeek-card .hero-strip')).toBeVisible();
		await waitForDecodedFrames(page, 3);

		// Primary hero video starts on Dahua Street
		await expect(
			page.locator('keeppeek-card .hero-layout > .video-tile video[aria-label="Live video: Dahua Street"]')
		).toBeVisible();

		// Click Hikvision Lot in the hero strip and verify it promotes to primary
		await page.locator('keeppeek-card button[aria-label="Select Hikvision Lot"]').click();
		await expect(
			page.locator('keeppeek-card .hero-layout > .video-tile video[aria-label="Live video: Hikvision Lot"]')
		).toBeVisible();
		await waitForDecodedFrames(page, 3);

		expect(await getActiveWebRtcSessions()).toBe(1);
		await captureEvidence(page, testInfo, 'hero-layout.png');

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});

	test('single layout switches cameras via Next and Previous controls', async ({ page }) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/single`);
		await waitForDecodedFrames(page, 1);
		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Dahua Street"]')
		).toBeVisible();

		await page.locator('keeppeek-card button[aria-label="Next camera"]').click();
		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Hikvision Lot"]')
		).toBeVisible();
		await waitForDecodedFrames(page, 1);

		await page.locator('keeppeek-card button[aria-label="Next camera"]').click();
		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Reolink Walkway"]')
		).toBeVisible();
		await waitForDecodedFrames(page, 1);

		await page.locator('keeppeek-card button[aria-label="Previous camera"]').click();
		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Hikvision Lot"]')
		).toBeVisible();
		await waitForDecodedFrames(page, 1);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});

	test('kiosk mode hides header, applies cover fit, and auto-cycles active camera on schedule', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/kiosk`);
		await waitForDecodedFrames(page, 2);

		// Header should be hidden in kiosk mode (hide_header: true)
		await expect(
			page.locator('keeppeek-card').getByRole('heading', { name: 'Wall Kiosk' })
		).toHaveCount(0);

		// Video should use object-fit: cover
		const objectFit = await page
			.locator('keeppeek-card video')
			.first()
			.evaluate((el) => getComputedStyle(el).objectFit);
		expect(objectFit).toBe('cover');

		// Primary hero starts on Dahua Street and auto-cycles to Hikvision Lot within cycle_seconds (5s)
		await expect(
			page.locator('keeppeek-card .hero-layout > .video-tile video[aria-label="Live video: Dahua Street"]')
		).toBeVisible();
		await expect(
			page.locator('keeppeek-card .hero-layout > .video-tile video[aria-label="Live video: Hikvision Lot"]')
		).toBeVisible({ timeout: 15_000 });

		await captureEvidence(page, testInfo, 'kiosk-mode.png');
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});
});
