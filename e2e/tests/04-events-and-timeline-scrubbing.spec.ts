import { expect, test } from '@playwright/test';
import { HA_ORIGIN } from '../helpers/constants';
import { installCardProbe, observeBrowserErrors } from '../helpers/card-probe';
import {
	captureEvidence,
	waitForAllBrowserPeersClosed,
	waitForDecodedFrames
} from '../helpers/ha';

test.describe('04. Native fake-camera events strip and recorded MP4 timeline scrubbing', () => {
	test('displays live precomputed person/vehicle events in EventsStrip and plays selected event', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/live`);
		await waitForDecodedFrames(page, 5);

		// Open the collapsible events strip
		await page.locator('keeppeek-card button[aria-label="Toggle events"]').click();
		await expect(page.locator('keeppeek-card button[aria-label="Close events"]')).toBeVisible();

		// Wait for at least one precomputed native event from the 4x-accelerated fake camera fleet
		const eventButtons = page.locator('keeppeek-card .events-list button');
		await expect
			.poll(async () => eventButtons.count(), { timeout: 45_000 })
			.toBeGreaterThanOrEqual(1);

		await captureEvidence(page, testInfo, 'events-strip-populated.png');

		// Verify manual Close events button works
		await page.locator('keeppeek-card button[aria-label="Close events"]').click();
		await expect(page.locator('keeppeek-card button[aria-label="Close events"]')).toHaveCount(0);

		// Re-open events strip, click an event, and verify it closes EventsStrip and opens timeline playback
		await page.locator('keeppeek-card button[aria-label="Toggle events"]').click();
		await expect(eventButtons.first()).toBeVisible();
		await eventButtons.first().click();
		await expect(page.locator('keeppeek-card button[aria-label="Close events"]')).toHaveCount(0);
		await expect(
			page.locator('keeppeek-card section[aria-label="Recorded timeline playback"]')
		).toBeVisible();

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});

	test('opens recorded timeline playback, verifies coverage segments, scrubs, changes speed/range, and returns to LIVE', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/single`);
		await waitForDecodedFrames(page, 1);

		// Open timeline playback bar
		await page.locator('keeppeek-card button[aria-label="Toggle timeline playback"]').click();
		const timeline = page.locator('keeppeek-card section[aria-label="Recorded timeline playback"]');
		await expect(timeline).toBeVisible();

		// KeepPeek continuously records sub-stream MP4 segments; wait for coverage segment to appear
		await expect
			.poll(async () => page.locator('keeppeek-card .coverage-segment').count(), {
				timeout: 35_000
			})
			.toBeGreaterThanOrEqual(1);

		// Exercise timeline speed selector (0.5x - 8x) and range selector
		const speedSelect = page.locator('keeppeek-card select[aria-label="Playback speed"]');
		await expect(speedSelect).toBeVisible();
		await speedSelect.selectOption('2');
		expect(await speedSelect.inputValue()).toBe('2');

		const rangeSelect = page.locator('keeppeek-card select[aria-label="Timeline range"]');
		await expect(rangeSelect).toBeVisible();
		const rangeValues = await rangeSelect
			.locator('option')
			.evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
		expect(rangeValues.length).toBeGreaterThanOrEqual(2);
		await rangeSelect.selectOption(rangeValues[0]);

		// Scrub along the timeline slider track
		const slider = page.locator('keeppeek-card [role="slider"][aria-label="Scrub recorded timeline"]');
		await expect(slider).toBeVisible();
		const box = await slider.boundingBox();
		expect(box).not.toBeNull();
		if (box) {
			await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2);
		}

		// Skip back / forward 10 seconds
		await page.locator('keeppeek-card button[aria-label="Skip back 10 seconds"]').click();
		await page.locator('keeppeek-card button[aria-label="Skip forward 10 seconds"]').click();

		await captureEvidence(page, testInfo, 'timeline-scrubbing.png');

		// Click LIVE pill to return seamlessly to live WebRTC
		await page.locator('keeppeek-card button.live-pill').click();
		await waitForDecodedFrames(page, 1);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});
});
