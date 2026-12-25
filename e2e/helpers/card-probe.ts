import type { Page } from '@playwright/test';
import { sanitizeText } from './constants';

export type BrowserDiagnostics = {
	readonly errors: string[];
	readonly onboardingNotices: string[];
	phase: (name: string) => void;
};

export type PeerCodecStat = {
	readonly peerIndex: number;
	readonly connectionState: string;
	readonly trackId: string;
	readonly mimeType: string;
	readonly framesDecoded: number;
	readonly framesDropped: number;
	readonly frameWidth: number;
	readonly frameHeight: number;
};

export type CodecAuditReport = {
	readonly browserUserAgent: string;
	readonly receiverVideoCodecs: string[];
	readonly browserSupportsH265WebRTC: boolean;
	readonly mseSupportsH265: boolean;
	readonly streams: PeerCodecStat[];
	readonly h265DeliveredStreams: PeerCodecStat[];
	readonly h265UndecodableStreams: PeerCodecStat[];
};

export type CardProbeSummary = {
	readonly created: number;
	readonly closed: number;
	readonly active: number;
	readonly dataChannelMessages: number;
};

export async function installCardProbe(page: Page): Promise<void> {
	await page.addInitScript(() => {
		type ProbeState = {
			created: number;
			closed: number;
			dataChannelMessages: number;
			peers: RTCPeerConnection[];
		};
		const probe: ProbeState = { created: 0, closed: 0, dataChannelMessages: 0, peers: [] };
		(window as unknown as { __keeppeekE2EProbe: ProbeState }).__keeppeekE2EProbe = probe;

		const NativePeer = window.RTCPeerConnection;
		window.RTCPeerConnection = new Proxy(NativePeer, {
			construct(target, args, newTarget) {
				const peer = Reflect.construct(target, args, newTarget) as RTCPeerConnection;
				probe.created += 1;
				probe.peers.push(peer);
				return peer;
			}
		});

		const nativeClose = NativePeer.prototype.close;
		const closedPeers = new WeakSet<RTCPeerConnection>();
		NativePeer.prototype.close = function () {
			if (!closedPeers.has(this)) {
				closedPeers.add(this);
				probe.closed += 1;
			}
			return Reflect.apply(nativeClose, this, []);
		};

		const nativeSend = RTCDataChannel.prototype.send;
		RTCDataChannel.prototype.send = function (data: string | Blob | ArrayBuffer | ArrayBufferView) {
			if (this.label === 'control-channel') {
				probe.dataChannelMessages += 1;
			}
			return Reflect.apply(nativeSend, this, [data]);
		};
	});
}

export async function readCardProbe(page: Page): Promise<CardProbeSummary> {
	return page.evaluate(() => {
		const probe = (
			window as unknown as {
				__keeppeekE2EProbe?: { created: number; closed: number; dataChannelMessages: number };
			}
		).__keeppeekE2EProbe;
		if (!probe) return { created: 0, closed: 0, active: 0, dataChannelMessages: 0 };
		return {
			created: probe.created,
			closed: probe.closed,
			active: probe.created - probe.closed,
			dataChannelMessages: probe.dataChannelMessages
		};
	});
}

export async function interruptActivePeer(page: Page): Promise<void> {
	await page.evaluate(() => {
		const probe = (
			window as unknown as { __keeppeekE2EProbe?: { peers: RTCPeerConnection[] } }
		).__keeppeekE2EProbe;
		const livePeer = probe?.peers.find((peer) => peer.connectionState !== 'closed');
		if (!livePeer) {
			throw new Error('Expected at least one active RTCPeerConnection to interrupt.');
		}
		livePeer.close();
		livePeer.dispatchEvent(new Event('connectionstatechange'));
	});
}

export async function observeBrowserErrors(page: Page): Promise<BrowserDiagnostics> {
	const errors: string[] = [];
	const onboardingNotices: string[] = [];
	let currentPhase = 'setup';

	const record = ({ detail, onboardingClose }: { detail: string; onboardingClose: boolean }) => {
		const bucket = currentPhase === 'onboarding' && onboardingClose ? onboardingNotices : errors;
		if (bucket.length < 30) {
			bucket.push(`${currentPhase}: ${sanitizeText(detail)}`);
		}
	};

	await page.exposeFunction('__keeppeekReportError', record);
	await page.addInitScript(() => {
		const report = (detail: string, onboardingClose = false) =>
			(
				window as unknown as {
					__keeppeekReportError: (payload: {
						detail: string;
						onboardingClose: boolean;
					}) => Promise<void>;
				}
			).__keeppeekReportError({ detail, onboardingClose });

		window.addEventListener('error', (event) => {
			void report(event.message || 'Unknown window error');
		});
		window.addEventListener('unhandledrejection', (event) => {
			const reason = event.reason;
			const onboardingClose =
				location.pathname === '/onboarding.html' &&
				(reason === 3 ||
					(reason?.type === 'result' &&
						reason?.success === false &&
						reason?.error?.code === 3 &&
						reason?.error?.message === 'Connection lost'));
			const detail = JSON.stringify({
				kind: typeof reason,
				name: String(reason?.name ?? ''),
				code: String(
					typeof reason === 'number' ? reason : (reason?.code ?? reason?.error?.code ?? '')
				),
				message: String(reason?.message ?? reason?.error?.message ?? reason ?? '').slice(0, 512)
			});
			void report(detail, onboardingClose);
		});
	});

	return {
		errors,
		onboardingNotices,
		phase(name: string) {
			currentPhase = name;
		}
	};
}

export async function auditVideoCodecsAndCheckH265(page: Page): Promise<CodecAuditReport> {
	const report = await page.evaluate(async (): Promise<CodecAuditReport> => {
		const caps = RTCRtpReceiver.getCapabilities?.('video')?.codecs ?? [];
		const receiverVideoCodecs = [...new Set(caps.map((c) => c.mimeType))];
		const browserSupportsH265WebRTC = receiverVideoCodecs.some((mime) => /h265|hevc/i.test(mime));
		const mseSupportsH265 =
			typeof MediaSource !== 'undefined' &&
			(MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"') ||
				MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L93.B0"'));

		const probe = (
			window as unknown as { __keeppeekE2EProbe?: { peers: RTCPeerConnection[] } }
		).__keeppeekE2EProbe;
		const peers = probe?.peers ?? [];
		const streams: PeerCodecStat[] = [];

		for (let index = 0; index < peers.length; index += 1) {
			const peer = peers[index];
			if (peer.connectionState === 'closed') continue;
			const stats = await peer.getStats();
			const codecsById = new Map<string, string>();
			stats.forEach((entry) => {
				if (entry.type === 'codec' && typeof entry.mimeType === 'string') {
					codecsById.set(entry.id, entry.mimeType);
				}
			});
			stats.forEach((entry) => {
				if (entry.type === 'inbound-rtp' && entry.kind === 'video') {
					const mimeType =
						(typeof entry.codecId === 'string' ? codecsById.get(entry.codecId) : undefined) ??
						'unknown';
					streams.push({
						peerIndex: index,
						connectionState: peer.connectionState,
						trackId: String(entry.trackIdentifier ?? entry.ssrc ?? 'unknown'),
						mimeType,
						framesDecoded: Number(entry.framesDecoded ?? 0),
						framesDropped: Number(entry.framesDropped ?? 0),
						frameWidth: Number(entry.frameWidth ?? 0),
						frameHeight: Number(entry.frameHeight ?? 0)
					});
				}
			});
		}

		const h265DeliveredStreams = streams.filter((s) => /h265|hevc/i.test(s.mimeType));
		const h265UndecodableStreams = h265DeliveredStreams.filter(
			(s) => !browserSupportsH265WebRTC || s.framesDecoded < 1 || s.frameWidth === 0
		);

		return {
			browserUserAgent: navigator.userAgent,
			receiverVideoCodecs,
			browserSupportsH265WebRTC,
			mseSupportsH265,
			streams,
			h265DeliveredStreams,
			h265UndecodableStreams
		};
	});

	if (!report.browserSupportsH265WebRTC) {
		const banner = [
			'================================================================================',
			'⚠️  H.265 / HEVC NOTICE: Current browser DOES NOT advertise WebRTC H.265/HEVC decode!',
			`    User-Agent: ${report.browserUserAgent}`,
			`    WebRTC video codecs: ${report.receiverVideoCodecs.join(', ') || '(none)'}`,
			`    MSE H.265 supported: ${report.mseSupportsH265}`,
			'    If any camera delivers H.265, you MUST run Google Chrome (channel: "chrome")',
			'    on an OS/GPU environment with H.265/HEVC decoding enabled!',
			'================================================================================'
		].join('\n');
		console.warn(banner);
		if (process.env.GITHUB_ACTIONS === 'true') {
			console.log(
				'::warning title=Browser H.265/HEVC Decode Unavailable::This Playwright browser does not advertise WebRTC H.265/HEVC decode. Use Google Chrome (KEEPPEEK_E2E_BROWSER_CHANNEL=chrome) on an OS with H.265/HEVC enabled if testing H.265 cameras.'
			);
		}
	}

	if (report.h265UndecodableStreams.length > 0) {
		const details = JSON.stringify(report.h265UndecodableStreams, null, 2);
		const bigFuzz = [
			'!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
			'🚨🚨🚨 CRITICAL H.265 / HEVC DECODE FAILURE 🚨🚨🚨',
			'One or more cameras delivered an H.265 (HEVC) stream, but this browser CANNOT',
			'decode H.265! Open-source Chromium without proprietary codecs or an OS without',
			'HEVC decode support will NOT render H.265 WebRTC video frames.',
			'',
			'ACTION REQUIRED:',
			'  1. Run Playwright with Google Chrome: KEEPPEEK_E2E_BROWSER_CHANNEL=chrome',
			'  2. Ensure H.265/HEVC decoding is enabled on the OS (macOS VideoToolbox,',
			'     Windows HEVC Video Extensions, or Linux Chrome + VAAPI/FFmpeg HEVC).',
			'',
			`Browser WebRTC codecs: ${report.receiverVideoCodecs.join(', ')}`,
			`Undecodable H.265 streams:\n${details}`,
			'!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!'
		].join('\n');
		console.error(bigFuzz);
		if (process.env.GITHUB_ACTIONS === 'true') {
			console.log(
				'::error title=H.265/HEVC Camera Stream Cannot Be Decoded::A camera delivered H.265/HEVC video, but this browser cannot decode H.265. Use Google Chrome with H.265 enabled on the OS (KEEPPEEK_E2E_BROWSER_CHANNEL=chrome).'
			);
		}
		throw new Error(bigFuzz);
	}

	return report;
}
