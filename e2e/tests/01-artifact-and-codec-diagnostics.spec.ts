import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import {
	CARD_BUNDLE_PATH,
	CARD_MANIFEST_PATH,
	HA_ORIGIN,
	KEEPPEEK_ORIGIN,
	REPO_ROOT
} from '../helpers/constants';
import {
	auditVideoCodecsAndCheckH265,
	installCardProbe,
	observeBrowserErrors
} from '../helpers/card-probe';
import { waitForDecodedFrames } from '../helpers/ha';

test.describe('01. Artifact integrity, HACS compliance, and H.265 codec diagnostics', () => {
	test('card bundle matches manifest SHA-256, stays under 500 KiB gzip, and hacs.json matches filename', async () => {
		const [bundleBytes, manifestRaw, hacsRaw] = await Promise.all([
			readFile(CARD_BUNDLE_PATH),
			readFile(CARD_MANIFEST_PATH, 'utf8'),
			readFile(`${REPO_ROOT}/hacs.json`, 'utf8')
		]);

		const manifest = JSON.parse(manifestRaw) as {
			version: string;
			file: string;
			bytes: number;
			gzip_bytes: number;
			sha256: string;
		};
		const hacs = JSON.parse(hacsRaw) as {
			name: string;
			filename: string;
			hide_default_branch?: boolean;
		};

		const actualSha256 = createHash('sha256').update(bundleBytes).digest('hex');
		const actualGzip = gzipSync(bundleBytes).byteLength;

		expect(manifest.file).toBe('keeppeek-card.js');
		expect(hacs.filename).toBe('keeppeek-card.js');
		expect(hacs.name).toBeTruthy();
		expect(manifest.bytes).toBe(bundleBytes.byteLength);
		expect(manifest.sha256).toBe(actualSha256);
		expect(actualGzip).toBeLessThan(500 * 1024);
	});

	test('Home Assistant serves keeppeek-card.js from /local/community/ and registers custom elements with zero third-party fetches', async ({
		page
	}) => {
		const diagnostics = await observeBrowserErrors(page);
		const thirdPartyRequests: string[] = [];

		page.on('request', (request) => {
			const url = new URL(request.url());
			if (
				(url.protocol === 'http:' || url.protocol === 'https:') &&
				url.origin !== HA_ORIGIN &&
				url.origin !== KEEPPEEK_ORIGIN
			) {
				thirdPartyRequests.push(request.url());
			}
		});

		const resourceResponse = await page.request.get(
			`${HA_ORIGIN}/local/community/keeppeek-card/keeppeek-card.js?v=e2e`
		);
		expect(resourceResponse.status()).toBe(200);
		expect(await resourceResponse.text()).toContain('keeppeek-card');

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		await expect
			.poll(() =>
				page.evaluate(() => ({
					card: Boolean(customElements.get('keeppeek-card')),
					editor: Boolean(customElements.get('keeppeek-card-editor')),
					registered: Array.isArray((window as unknown as { customCards?: unknown[] }).customCards)
						? (
								window as unknown as { customCards: Array<{ type?: string; name?: string }> }
							).customCards.some((card) => card.type === 'keeppeek-card')
						: false
				}))
			)
			.toEqual({ card: true, editor: true, registered: true });

		expect(thirdPartyRequests).toEqual([]);
		expect(diagnostics.errors).toEqual([]);
	});

	test('audits negotiated WebRTC codecs across live streams and enforces loud H.265/HEVC decode alert if undecodeable', async ({
		page
	}, testInfo) => {
		const diagnostics = await observeBrowserErrors(page);
		await installCardProbe(page);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/live`);
		await waitForDecodedFrames(page, 5);

		const audit = await auditVideoCodecsAndCheckH265(page);
		await testInfo.attach('codec-audit-report.json', {
			body: JSON.stringify(audit, null, 2),
			contentType: 'application/json'
		});

		expect(audit.streams.length).toBeGreaterThanOrEqual(5);
		for (const stream of audit.streams) {
			expect(stream.framesDecoded).toBeGreaterThanOrEqual(2);
			expect(stream.frameWidth).toBeGreaterThan(0);
			expect(stream.frameHeight).toBeGreaterThan(0);
		}
		expect(audit.h265UndecodableStreams).toEqual([]);

		await page.goto(`${HA_ORIGIN}/dashboard-keeppeek/away`);
		expect(diagnostics.errors).toEqual([]);
	});
});
