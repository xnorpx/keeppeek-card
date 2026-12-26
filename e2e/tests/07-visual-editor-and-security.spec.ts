import { expect, test, type Page } from '@playwright/test';
import {
	CARD_USER_KEY_ALL,
	FAKE_CAMERAS,
	HA_ORIGIN,
	KEEPPEEK_ORIGIN
} from '../helpers/constants';
import { installCardProbe, observeBrowserErrors } from '../helpers/card-probe';
import {
	assertNoCredentialLeak,
	captureEvidence,
	waitForAllBrowserPeersClosed,
	waitForDecodedFrames
} from '../helpers/ha';
import { getActiveWebRtcSessions, updateKeepPeekAllowedOriginsLive } from '../helpers/stack';

async function createStorageDashboard(page: Page, urlPath: string): Promise<void> {
	await page.waitForFunction(() => {
		const ha = document.querySelector('home-assistant') as
			| (HTMLElement & { hass?: { callWS?: unknown } })
			| null;
		return typeof ha?.hass?.callWS === 'function';
	});
	await page.evaluate(
		async ({ path, endpoint, token, sourceId }) => {
			const ha = document.querySelector('home-assistant') as HTMLElement & {
				hass: { callWS: (msg: Record<string, unknown>) => Promise<unknown> };
			};
			try {
				await ha.hass.callWS({
					type: 'lovelace/dashboards/create',
					title: 'KeepPeek Visual Editor E2E',
					url_path: path,
					show_in_sidebar: true
				});
			} catch {
				// Dashboard may already exist on retry
			}
			await ha.hass.callWS({
				type: 'lovelace/config/save',
				url_path: path,
				config: {
					views: [
						{
							title: 'Editor',
							path: 'edit',
							cards: [
								{
									type: 'custom:keeppeek-card',
									endpoint,
									token,
									title: 'Before Visual Edit',
									sources: [{ source_id: sourceId, title: 'Dahua Street' }]
								}
							]
						}
					]
				}
			});
		},
		{
			path: urlPath,
			endpoint: KEEPPEEK_ORIGIN,
			token: CARD_USER_KEY_ALL,
			sourceId: FAKE_CAMERAS[0].sourceId
		}
	);
}

test.describe('07. Real Home Assistant visual editor, auth errors, and live CORS origin hot-reload', () => {
	test('opens real Home Assistant visual editor, discovers all 5 fake cameras, edits title, redacts key, and persists changes', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await createStorageDashboard(page, 'dashboard-keeppeek-editor');

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek-editor/edit`);
		await waitForDecodedFrames(page, 1);

		// Open Home Assistant's real Edit Dashboard -> Edit Card UI
		await page.getByRole('button', { name: 'Open dashboard menu', exact: true }).click();
		await page.getByText('Edit dashboard', { exact: true }).click();
		await page.getByRole('button', { name: 'Edit', exact: true }).first().click();

		const editor = page.locator('keeppeek-card-editor');
		await expect(editor).toBeVisible();

		// Verify token input stays empty and never exposes the configured key in shadow DOM
		expect(await editor.locator('input[type="password"]').inputValue()).toBe('');
		await assertNoCredentialLeak(page);

		// Click Load sources and confirm all 5 emulated protocols are discovered from KeepPeek
		await editor.getByRole('button', { name: 'Load sources', exact: true }).click();
		await expect(editor.locator('datalist#source-choices option')).toHaveCount(FAKE_CAMERAS.length, {
			timeout: 20_000
		});

		// Update card title via visual editor
		await editor.getByLabel('Card title', { exact: true }).fill('Edited Via Visual Editor');

		await captureEvidence(page, testInfo, 'lovelace-visual-editor.png');

		// Save through Home Assistant's real Save button and reload to confirm persistence
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(editor).toBeHidden();
		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek-editor/edit`);
		await expect(
			page.locator('keeppeek-card').getByRole('heading', { name: 'Edited Via Visual Editor' })
		).toBeVisible();
		await waitForDecodedFrames(page, 1);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});

	test('invalid access key surfaces clear alert without leaking raw server error or looping retries', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/invalid-auth`);
		const alert = page.locator('keeppeek-card .connection-error[role="alert"]');
		await expect(alert).toBeVisible({ timeout: 20_000 });
		await expect(page.locator('keeppeek-card button[aria-label="Reconnect"]')).toBeVisible();

		await assertNoCredentialLeak(page);
		await captureEvidence(page, testInfo, 'invalid-auth-error.png');

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		expect(await getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});

	test('live [direct_card].allowed_origins hot-reload blocks disallowed origin and recovers without KeepPeek restart', async ({
		page
	}) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		try {
			// Remove HA_ORIGIN from KeepPeek's allowed_origins live (no restart)
			await updateKeepPeekAllowedOriginsLive(['https://other-dashboard.example.net']);
			// Wait ~2s for KeepPeek's ~1s live config watcher to reload
			await page.waitForTimeout(2_500);

			await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/single`);
			await expect(page.locator('keeppeek-card .connection-error[role="alert"]')).toBeVisible({
				timeout: 20_000
			});

			// Restore HA_ORIGIN live (still no KeepPeek restart) and click Reconnect
			await updateKeepPeekAllowedOriginsLive([HA_ORIGIN]);
			await page.waitForTimeout(2_500);

			const reconnectBtn = page.locator('keeppeek-card button[aria-label="Reconnect"]');
			if ((await reconnectBtn.count()) > 0 && (await reconnectBtn.isVisible())) {
				await reconnectBtn.click();
			} else {
				await page.reload();
			}
			await waitForDecodedFrames(page, 1);
		} finally {
			// Always restore HA_ORIGIN even if an assertion fails
			await updateKeepPeekAllowedOriginsLive([HA_ORIGIN]);
		}

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await waitForAllBrowserPeersClosed(page);
		await expect.poll(() => getActiveWebRtcSessions()).toBe(0);
		expect(diagnostics.errors).toEqual([]);
	});
});
