import { expect, test } from '@playwright/test';
import { HA_ORIGIN } from '../helpers/constants';
import { installCardProbe, observeBrowserErrors } from '../helpers/card-probe';
import {
	callHaService,
	captureEvidence,
	getHaEntityState,
	waitForAllBrowserPeersClosed,
	waitForDecodedFrames
} from '../helpers/ha';

test.describe('05. Real Home Assistant entity integration (badges, actions, trigger_entity, privacy_entity)', () => {
	test.afterEach(async ({ page }) => {
		// Always reset helper entities back to off so subsequent tests start clean
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`).catch(() => undefined);
		await callHaService(page, 'input_boolean', 'turn_off', {
			entity_id: 'input_boolean.front_door_ding'
		}).catch(() => undefined);
		await callHaService(page, 'input_boolean', 'turn_off', {
			entity_id: 'input_boolean.privacy_mode'
		}).catch(() => undefined);
		await callHaService(page, 'input_boolean', 'turn_off', {
			entity_id: 'input_boolean.porch_light_action'
		}).catch(() => undefined);
	});

	test('renders live entity badges and executes call-service and navigate card actions against Home Assistant', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/hero`);
		await waitForDecodedFrames(page, 3);

		// Confirm initial HA entity state is off and badge displays it
		await expect.poll(() => getHaEntityState(page, 'input_boolean.porch_light_action')).toBe('off');
		const badgeRow = page.locator('keeppeek-card .badge-row').first();
		await expect(badgeRow).toBeVisible();
		await expect(badgeRow).toContainText(/Porch Light/i);
		await expect(badgeRow).toContainText(/off/i);

		// Click the call-service action chip to toggle input_boolean.porch_light_action
		await page.locator('keeppeek-card button.action-chip[aria-label="Toggle Porch Light"]').click();
		await expect.poll(() => getHaEntityState(page, 'input_boolean.porch_light_action')).toBe('on');
		await expect(badgeRow).toContainText(/on/i);

		await captureEvidence(page, testInfo, 'ha-badges-and-actions.png');

		// Click the navigate action chip and verify Home Assistant navigates to /dashboard-keeppeek/away
		await page.locator('keeppeek-card button.action-chip[aria-label="Go Away"]').click();
		await expect(page).toHaveURL(/\/dashboard-keeppeek\/away/);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});

	test('trigger_entity auto-focuses Hikvision Lot on doorbell ding and allows dismissing back to normal', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/hero`);
		await waitForDecodedFrames(page, 3);

		// Primary hero camera starts on Dahua Street
		await expect(
			page.locator('keeppeek-card .hero-layout > .video-tile video[aria-label="Live video: Dahua Street"]')
		).toBeVisible();

		// Fire the real Home Assistant trigger entity
		await callHaService(page, 'input_boolean', 'turn_on', {
			entity_id: 'input_boolean.front_door_ding'
		});

		// Card should immediately switch focus to Hikvision Lot and show the dismiss button
		await expect(
			page.locator('keeppeek-card button[aria-label="Dismiss triggered camera"]')
		).toBeVisible();
		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Hikvision Lot"]')
		).toBeVisible();

		await captureEvidence(page, testInfo, 'ha-trigger-entity-active.png');

		// Dismiss triggered state and verify normal layout returns
		await page.locator('keeppeek-card button[aria-label="Dismiss triggered camera"]').click();
		await expect(
			page.locator('keeppeek-card button[aria-label="Dismiss triggered camera"]')
		).toHaveCount(0);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});

	test('privacy_entity hides private camera from card when on and restores live video when off', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/hero`);
		await waitForDecodedFrames(page, 3);
		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Dahua Street"]')
		).toBeVisible();

		// Enable privacy_mode in Home Assistant — Dahua Street must be hidden immediately
		await callHaService(page, 'input_boolean', 'turn_on', {
			entity_id: 'input_boolean.privacy_mode'
		});

		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Dahua Street"]')
		).toHaveCount(0);
		await waitForDecodedFrames(page, 2);
		await captureEvidence(page, testInfo, 'ha-privacy-mask-active.png');

		// Disable privacy_mode and verify Dahua Street live video resumes cleanly
		await callHaService(page, 'input_boolean', 'turn_off', {
			entity_id: 'input_boolean.privacy_mode'
		});

		await expect(
			page.locator('keeppeek-card video[aria-label="Live video: Dahua Street"]')
		).toBeVisible();
		await waitForDecodedFrames(page, 3);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		expect(diagnostics.errors).toEqual([]);
	});
});
