import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
	CARD_ADMIN_KEY,
	CARD_BUNDLE_PATH,
	CARD_INVALID_KEY,
	CARD_USER_KEY_ALL,
	CARD_USER_KEY_RESTRICTED,
	CARD_USER_KEY_SECOND,
	E2E_ROOT,
	FAKE_CAMERAS,
	HA_ORIGIN,
	HA_PORT,
	KEEPPEEK_ORIGIN,
	KEEPPEEK_PORT,
	RUNTIME_DIR,
	keyVerifierBytes,
	sanitizeText
} from './constants';

const execFileAsync = promisify(execFile);
const COMPOSE_FILE = resolve(E2E_ROOT, 'docker/docker-compose.yml');

function composeEnv(): NodeJS.ProcessEnv {
	return {
		...process.env,
		E2E_RUNTIME_DIR: RUNTIME_DIR,
		HA_PORT: String(HA_PORT),
		KEEPPEEK_PORT: String(KEEPPEEK_PORT)
	};
}

export async function dockerCompose(args: string[], timeoutMs = 180_000): Promise<string> {
	const { stdout, stderr } = await execFileAsync('docker', ['compose', '-f', COMPOSE_FILE, ...args], {
		env: composeEnv(),
		timeout: timeoutMs,
		maxBuffer: 8 * 1024 * 1024
	});
	return `${stdout}\n${stderr}`.trim();
}

function credentialToml(options: {
	id: string;
	name: string;
	role: 'administrator' | 'user';
	cameraIds?: readonly string[];
}): string {
	const verifier = keyVerifierBytes(options.id);
	const base = `[[access_credentials.credentials]]
id = ${JSON.stringify(options.id)}
name = ${JSON.stringify(options.name)}
role = ${JSON.stringify(options.role)}
verifier = [${verifier.join(', ')}]
created_at_ms = 0
disabled = false
revision = 1
legacy = false
initial_secret_pending = false`;

	if (!options.cameraIds) return `${base}\n`;
	return `${base}
[access_credentials.credentials.camera_access]
all_cameras = false
camera_ids = [${options.cameraIds.map((id) => JSON.stringify(id)).join(', ')}]
`;
}

export function buildKeepPeekConfigToml(allowedOrigins: readonly string[]): string {
	const credentials = [
		credentialToml({ id: CARD_USER_KEY_ALL, name: 'E2E Card User All', role: 'user' }),
		credentialToml({ id: CARD_USER_KEY_SECOND, name: 'E2E Card User Second', role: 'user' }),
		credentialToml({
			id: CARD_USER_KEY_RESTRICTED,
			name: 'E2E Card User Restricted',
			role: 'user',
			cameraIds: [FAKE_CAMERAS[0].sourceId]
		}),
		credentialToml({ id: CARD_ADMIN_KEY, name: 'E2E Card Admin', role: 'administrator' })
	].join('\n');

	return `host = "127.0.0.1"
port = ${KEEPPEEK_PORT}

[access]
local_networks = []
require_secure_remote = false

[direct_card]
allowed_origins = [${allowedOrigins.map((origin) => JSON.stringify(origin)).join(', ')}]

[camera_defaults]
username = "admin"
password = "{secret:DEMO_CAMERA_PASSWORD}"
recording_mode = "sub"
event_pre_recording_duration_secs = 3
event_recording_duration_secs = 15
event_recording_stream = "sub"
record_generic_motion_events = true

[storage]
short_term_secs = 5
medium_term_secs = 20
long_term_max_gb = 2
flush_interval_secs = 2
event_thumbnail_max_mb = 128
minimum_free_gb = 1
warning_free_gb = 2
critical_free_gb = 1
cleanup_hysteresis_gb = 1
maximum_used_percent = 95

[access_credentials]
version = 1

${credentials}

[cameras.dahua_street]
display_name = "Dahua Street"
manufacturer = "Dahua"
ip = "127.0.0.11"
onvif_port = 8000
http_port = 8080
main_rtsp_url = "rtsp://127.0.0.11:8554/main"
sub_rtsp_url = "rtsp://127.0.0.11:8554/sub"
backend = "retina"
transport = "tcp"

[cameras.dahua_street.events]
mode = "vendor"

[cameras.hikvision_lot]
display_name = "Hikvision Lot"
manufacturer = "Hikvision"
ip = "127.0.0.12"
onvif_port = 8000
http_port = 8080
main_rtsp_url = "rtsp://127.0.0.12:8554/Streaming/Channels/101"
sub_rtsp_url = "rtsp://127.0.0.12:8554/Streaming/Channels/102"
backend = "retina"
transport = "tcp"

[cameras.hikvision_lot.events]
mode = "vendor"

[cameras.reolink_walkway]
display_name = "Reolink Walkway"
manufacturer = "Reolink"
ip = "127.0.0.13"
onvif_port = 8000
http_port = 8080
uid = "KEEPPEEKFAKE00012"
backend = "reo-proto"
transport = "tcp"

[cameras.reolink_walkway.events]
mode = "vendor"

[cameras.rtsp_corridor]
display_name = "RTSP Corridor"
ip = "127.0.0.14"
onvif_port = 8000
http_port = 8080
main_rtsp_url = "rtsp://127.0.0.14:8554/main"
sub_rtsp_url = "rtsp://127.0.0.14:8554/sub"
backend = "retina"
transport = "tcp"

[cameras.rtsp_corridor.events]
mode = "onvif-pullpoint"
metadata_stream = "enabled"
event_service_url = "http://127.0.0.14:8000/onvif/events_service"
source_tokens = ["source-1"]

[cameras.tapo_entryway]
display_name = "Tapo Entryway"
manufacturer = "TP-Link"
ip = "127.0.0.15"
onvif_port = 8000
main_rtsp_url = "rtsp://127.0.0.15:8554/stream1"
sub_rtsp_url = "rtsp://127.0.0.15:8554/stream2"
backend = "retina"
transport = "tcp"

[cameras.tapo_entryway.events]
mode = "onvif-pullpoint"
event_service_url = "http://127.0.0.15:8000/onvif/events_service"
source_tokens = ["source-1"]

[cameras.tapo_entryway.tapo]
protocol = "klap_auto"
control_port = 8080
media_port = 8800
cloud_email = "admin"
cloud_password = "{secret:DEMO_CAMERA_PASSWORD}"
event_poll_interval_secs = 5
`;
}

function buildHaDashboardYaml(): string {
	return `title: KeepPeek E2E
views:
  - title: Live
    path: live
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Five Protocol Fleet
        layout: grid
        columns: 3
        aspect_ratio: "16:9"
        fit: contain
        controls_mode: always
        show_name: true
        show_status: true
        show_stats: true
        keeppeek_link: true
        features:
          audio: true
          talkback: true
          doorbell: true
          ptz: true
          digital_zoom: true
          snapshot: true
          fullscreen: true
          events: true
          timeline: true
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto
          - source_id: "127.0.0.12"
            title: Hikvision Lot
            quality: auto
          - source_id: "127.0.0.13"
            title: Reolink Walkway
            quality: auto
          - source_id: "127.0.0.14"
            title: RTSP Corridor
            quality: auto
          - source_id: "127.0.0.15"
            title: Tapo Entryway
            quality: auto

  - title: Hero
    path: hero
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Hero Smart Entrances
        layout: hero
        aspect_ratio: "16:9"
        controls_mode: always
        focus_quality: high
        show_name: true
        show_status: true
        show_stats: true
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: low
            focus_quality: high
            privacy_entity: input_boolean.privacy_mode
            privacy_state: "on"
            badges:
              - entity: input_boolean.porch_light_action
                label: Porch Light
            actions:
              - label: Toggle Porch Light
                icon: lightbulb
                action: call-service
                service: input_boolean.toggle
                entity_id: input_boolean.porch_light_action
              - label: Go Away
                icon: external-link
                action: navigate
                navigation_path: /dashboard-keeppeek/away
          - source_id: "127.0.0.12"
            title: Hikvision Lot
            quality: low
            focus_quality: high
            trigger_entity: input_boolean.front_door_ding
            trigger_state: "on"
            untrigger_seconds: 20
          - source_id: "127.0.0.13"
            title: Reolink Walkway
            quality: low

  - title: Single
    path: single
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Single Camera Switcher
        layout: single
        controls_mode: always
        show_name: true
        show_status: true
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto
          - source_id: "127.0.0.12"
            title: Hikvision Lot
            quality: auto
          - source_id: "127.0.0.13"
            title: Reolink Walkway
            quality: auto

  - title: Kiosk
    path: kiosk
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Wall Kiosk
        layout: hero
        hide_header: true
        fit: cover
        controls_mode: always
        cycle_seconds: 5
        show_name: true
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: low
          - source_id: "127.0.0.12"
            title: Hikvision Lot
            quality: low

  - title: Shared
    path: shared
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Shared Card 1
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Shared Card 2
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: Shared Card 3
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto

  - title: Isolated
    path: isolated
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_all
        title: User A Card
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_second
        title: User B Card
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto

  - title: Restricted
    path: restricted
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_restricted
        title: Restricted User View
        layout: grid
        columns: 2
        sources:
          - source_id: "127.0.0.11"
            title: Allowed Dahua
            quality: auto
          - source_id: "127.0.0.12"
            title: Forbidden Hikvision
            quality: auto

  - title: InvalidAuth
    path: invalid-auth
    cards:
      - type: custom:keeppeek-card
        endpoint: !secret keeppeek_endpoint
        token: !secret keeppeek_user_invalid
        title: Invalid Credentials Card
        sources:
          - source_id: "127.0.0.11"
            title: Dahua Street
            quality: auto

  - title: Away
    path: away
    cards: []
`;
}

export async function prepareSeedFiles(): Promise<void> {
	await access(CARD_BUNDLE_PATH);

	const keeppeekSeedDir = resolve(RUNTIME_DIR, 'keeppeek-seed');
	const haSeedDir = resolve(RUNTIME_DIR, 'ha-seed');
	const haCardDir = resolve(haSeedDir, 'www/community/keeppeek-card');

	await rm(keeppeekSeedDir, { recursive: true, force: true });
	await rm(haSeedDir, { recursive: true, force: true });
	await mkdir(keeppeekSeedDir, { recursive: true });
	await mkdir(haCardDir, { recursive: true });

	await writeFile(resolve(keeppeekSeedDir, 'config.toml'), buildKeepPeekConfigToml([HA_ORIGIN]), {
		mode: 0o644
	});
	await writeFile(
		resolve(keeppeekSeedDir, 'secrets.toml'),
		'DEMO_CAMERA_PASSWORD = "keeppeek-demo"\n',
		{ mode: 0o600 }
	);

	await copyFile(CARD_BUNDLE_PATH, resolve(haCardDir, 'keeppeek-card.js'));

	await writeFile(
		resolve(haSeedDir, 'configuration.yaml'),
		JSON.stringify(
			{
				homeassistant: {
					name: 'KeepPeek E2E',
					latitude: 0,
					longitude: 0,
					elevation: 0,
					unit_system: 'metric',
					time_zone: 'UTC',
					country: 'SE'
				},
				frontend: {},
				http: {},
				api: {},
				websocket_api: {},
				config: {},
				onboarding: {},
				person: {},
				recorder: {},
				analytics: {},
				input_boolean: {
					front_door_ding: {
						name: 'Front Door Ding',
						initial: false
					},
					privacy_mode: {
						name: 'Privacy Mode',
						initial: false
					},
					porch_light_action: {
						name: 'Porch Light Action',
						initial: false
					}
				},
				logger: { default: 'warning' },
				lovelace: {
					resource_mode: 'yaml',
					resources: [
						{
							url: '/local/community/keeppeek-card/keeppeek-card.js?v=e2e',
							type: 'module'
						}
					],
					dashboards: {
						'dashboard-keeppeek': {
							mode: 'yaml',
							title: 'KeepPeek E2E',
							icon: 'mdi:cctv',
							show_in_sidebar: true,
							filename: 'keeppeek-dashboard.yaml'
						}
					}
				}
			},
			null,
			2
		) + '\n',
		{ mode: 0o644 }
	);

	await writeFile(
		resolve(haSeedDir, 'secrets.yaml'),
		JSON.stringify(
			{
				keeppeek_endpoint: KEEPPEEK_ORIGIN,
				keeppeek_user_all: CARD_USER_KEY_ALL,
				keeppeek_user_second: CARD_USER_KEY_SECOND,
				keeppeek_user_restricted: CARD_USER_KEY_RESTRICTED,
				keeppeek_user_invalid: CARD_INVALID_KEY
			},
			null,
			2
		) + '\n',
		{ mode: 0o600 }
	);

	await writeFile(resolve(haSeedDir, 'keeppeek-dashboard.yaml'), buildHaDashboardYaml(), {
		mode: 0o644
	});
}

export async function startE2EStack(): Promise<void> {
	await prepareSeedFiles();
	await dockerCompose(['down', '-v', '--remove-orphans']).catch(() => undefined);
	await dockerCompose(['up', '-d', '--force-recreate']);
	await waitForKeepPeekReady();
	await waitForHomeAssistantReady();
}

export async function stopE2EStack(): Promise<void> {
	await dockerCompose(['down', '-v', '--remove-orphans']).catch(() => undefined);
}

export async function waitForKeepPeekReady(timeoutMs = 60_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let lastError = 'no response';
	while (Date.now() < deadline) {
		try {
			const response = await fetch(`${KEEPPEEK_ORIGIN}/metrics`, {
				headers: { Authorization: `Bearer ${CARD_ADMIN_KEY}` },
				signal: AbortSignal.timeout(2_000)
			});
			const body = await response.text();
			if (response.ok && /^keeppeek_webrtc_active_sessions \d+$/m.test(body)) {
				return;
			}
			lastError = `HTTP ${response.status}`;
		} catch (error) {
			lastError = error instanceof Error ? error.message : String(error);
		}
		await delay(500);
	}
	throw new Error(`KeepPeek did not become ready within ${timeoutMs}ms (${lastError}).`);
}

export async function waitForHomeAssistantReady(timeoutMs = 90_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let lastError = 'no response';
	while (Date.now() < deadline) {
		try {
			const response = await fetch(`${HA_ORIGIN}/api/onboarding`, {
				signal: AbortSignal.timeout(2_000)
			});
			await response.body?.cancel();
			if (response.ok) return;
			lastError = `HTTP ${response.status}`;
		} catch (error) {
			lastError = error instanceof Error ? error.message : String(error);
		}
		await delay(500);
	}
	throw new Error(`Home Assistant did not become ready within ${timeoutMs}ms (${lastError}).`);
}

export async function getActiveWebRtcSessions(): Promise<number> {
	const response = await fetch(`${KEEPPEEK_ORIGIN}/metrics`, {
		headers: { Authorization: `Bearer ${CARD_ADMIN_KEY}` },
		signal: AbortSignal.timeout(5_000)
	});
	if (!response.ok) {
		throw new Error(`KeepPeek /metrics returned HTTP ${response.status}`);
	}
	const text = await response.text();
	const match = /^keeppeek_webrtc_active_sessions (\d+)$/m.exec(text);
	if (!match) {
		throw new Error('keeppeek_webrtc_active_sessions metric missing from /metrics.');
	}
	return Number(match[1]);
}

export async function updateKeepPeekAllowedOriginsLive(
	allowedOrigins: readonly string[]
): Promise<void> {
	const updatedConfig = buildKeepPeekConfigToml(allowedOrigins);
	const tmpConfig = resolve(RUNTIME_DIR, 'keeppeek-seed/config.toml');
	await writeFile(tmpConfig, updatedConfig, { mode: 0o644 });
	await execFileAsync('docker', [
		'run',
		'--rm',
		'-v',
		'keeppeek-card-e2e_keeppeek-data:/config',
		'-v',
		`${resolve(RUNTIME_DIR, 'keeppeek-seed')}:/seed:ro`,
		'busybox:1.37',
		'sh',
		'-eu',
		'-c',
		'cp /seed/config.toml /config/keeppeek/config.toml.tmp && chown 65532:65532 /config/keeppeek/config.toml.tmp && mv /config/keeppeek/config.toml.tmp /config/keeppeek/config.toml'
	]);
}

export async function collectSanitizedStackLogs(): Promise<string> {
	const raw = await dockerCompose(['logs', '--no-color', '--tail', '200']).catch(
		(error) => `Failed to collect logs: ${String(error)}`
	);
	return sanitizeText(raw);
}
