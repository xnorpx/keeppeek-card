import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

export const HA_PORT = Number(process.env.HA_PORT ?? '18123');
export const KEEPPEEK_PORT = Number(process.env.KEEPPEEK_PORT ?? '18081');

export const HA_ORIGIN = `http://127.0.0.1:${HA_PORT}`;
export const KEEPPEEK_ORIGIN = `http://127.0.0.1:${KEEPPEEK_PORT}`;

export const HA_TEST_PASSWORD = 'local-ha-e2e-password';

export const CARD_USER_KEY_ALL = '550e8400-e29b-41d4-a716-446655440001';
export const CARD_USER_KEY_SECOND = '550e8400-e29b-41d4-a716-446655440002';
export const CARD_USER_KEY_RESTRICTED = '550e8400-e29b-41d4-a716-446655440003';
export const CARD_ADMIN_KEY = '550e8400-e29b-41d4-a716-446655440004';
export const CARD_INVALID_KEY = '550e8400-e29b-41d4-a716-446655440099';

export const ALL_SECRETS = [
	CARD_USER_KEY_ALL,
	CARD_USER_KEY_SECOND,
	CARD_USER_KEY_RESTRICTED,
	CARD_ADMIN_KEY,
	CARD_INVALID_KEY,
	HA_TEST_PASSWORD,
	'keeppeek-demo'
] as const;

export type FakeCameraDef = {
	readonly configKey: string;
	readonly sourceId: string;
	readonly title: string;
	readonly protocol: 'dahua' | 'hikvision' | 'reo-proto' | 'rtsp' | 'tapo';
};

export const FAKE_CAMERAS: readonly FakeCameraDef[] = [
	{
		configKey: 'dahua_street',
		sourceId: '127.0.0.11',
		title: 'Dahua Street',
		protocol: 'dahua'
	},
	{
		configKey: 'hikvision_lot',
		sourceId: '127.0.0.12',
		title: 'Hikvision Lot',
		protocol: 'hikvision'
	},
	{
		configKey: 'reolink_walkway',
		sourceId: '127.0.0.13',
		title: 'Reolink Walkway',
		protocol: 'reo-proto'
	},
	{
		configKey: 'rtsp_corridor',
		sourceId: '127.0.0.14',
		title: 'RTSP Corridor',
		protocol: 'rtsp'
	},
	{
		configKey: 'tapo_entryway',
		sourceId: '127.0.0.15',
		title: 'Tapo Entryway',
		protocol: 'tapo'
	}
] as const;

export const REPO_ROOT = resolve(import.meta.dirname, '../..');
export const E2E_ROOT = resolve(import.meta.dirname, '..');
export const RUNTIME_DIR = resolve(E2E_ROOT, '.runtime');
export const STORAGE_STATE_PATH = resolve(RUNTIME_DIR, 'ha-auth-state.json');
export const CARD_BUNDLE_PATH =
	process.env.KEEPPEEK_CARD_BUNDLE ?? resolve(REPO_ROOT, 'release-assets/keeppeek-card.js');
export const CARD_MANIFEST_PATH =
	process.env.KEEPPEEK_CARD_MANIFEST ?? resolve(REPO_ROOT, 'release-assets/keeppeek-card.json');

export function keyVerifierBytes(key: string): number[] {
	return [...createHash('sha256').update(Buffer.from(key.replaceAll('-', ''), 'hex')).digest()];
}

export function sanitizeText(input: string): string {
	let output = input.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
	for (const secret of ALL_SECRETS) {
		output = output.replaceAll(secret, '[redacted]');
	}
	return output.replace(
		/((?:Bearer\s+)|(?:(?:access_token|refresh_token|password|token)["']?\s*[:=]\s*["']?))[^\s,"'}]+/gi,
		'$1[redacted]'
	);
}
