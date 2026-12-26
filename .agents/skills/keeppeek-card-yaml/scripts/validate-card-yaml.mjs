#!/usr/bin/env node
/**
 * Zero-dependency validator for Home Assistant `custom:keeppeek-card` YAML.
 *
 * Mirrors the exact runtime validation rules in `ui/src/lib/home-assistant/config.ts`
 * from `xnorpx/keeppeek`, plus checks for unknown keys and YAML 1.1 quoting traps.
 *
 * Usage:
 *   node validate-card-yaml.mjs path/to/card.yaml [...]
 *   node validate-card-yaml.mjs --markdown README.md references/recipes.md
 *   cat card.yaml | node validate-card-yaml.mjs -
 */

import fs from 'node:fs';

const MAX_SOURCES = 16;
const MAX_BADGES_PER_SOURCE = 4;
const MAX_ACTIONS_PER_SOURCE = 4;
const MAX_ACTION_DATA_KEYS = 16;
const ENTITY_ID_PATTERN = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const TOKEN_PATTERN = /^[\x21-\x7e]{1,512}$/;
const SECRET_TAG_PATTERN = /^!secret\s+[A-Za-z0-9_.-]+$/;

const VALID_LAYOUTS = new Set(['grid', 'single', 'hero']);
const VALID_QUALITIES = new Set(['auto', 'low', 'high']);
const VALID_ASPECT_RATIOS = new Set(['16:9', '4:3', '1:1', 'auto']);
const VALID_FITS = new Set(['contain', 'cover']);
const VALID_CONTROLS_MODES = new Set(['auto', 'always', 'never']);
const VALID_VIEWS = new Set(['live', 'timeline', 'events']);
const VALID_ACTIONS = new Set(['call-service', 'more-info', 'navigate']);
const VALID_ICONS = new Set([
	'power',
	'lock',
	'lock-open',
	'lightbulb',
	'bell',
	'shield',
	'play',
	'external-link'
]);
const VALID_FEATURE_KEYS = new Set([
	'audio',
	'talkback',
	'doorbell',
	'ptz',
	'digital_zoom',
	'snapshot',
	'fullscreen',
	'events',
	'timeline'
]);
const VALID_TOP_KEYS = new Set([
	'type',
	'endpoint',
	'token',
	'sources',
	'title',
	'layout',
	'columns',
	'aspect_ratio',
	'fit',
	'hide_header',
	'controls_mode',
	'show_name',
	'show_status',
	'show_stats',
	'focus_quality',
	'cycle_seconds',
	'keeppeek_link',
	'features',
	'view',
	'grid_options',
	'layout_options',
	'visibility'
]);
const VALID_SOURCE_KEYS = new Set([
	'source_id',
	'title',
	'quality',
	'focus_quality',
	'trigger_entity',
	'trigger_state',
	'untrigger_seconds',
	'privacy_entity',
	'privacy_state',
	'badges',
	'actions'
]);
const VALID_BADGE_KEYS = new Set(['entity', 'label']);
const VALID_ACTION_KEYS = new Set([
	'label',
	'icon',
	'action',
	'service',
	'entity_id',
	'data',
	'navigation_path'
]);

const YAML11_BOOL_STRINGS = new Set(['on', 'off', 'yes', 'no', 'y', 'n']);

function stripComment(line) {
	let inSingle = false;
	let inDouble = false;
	for (let i = 0; i < line.length; i += 1) {
		const ch = line[i];
		if (ch === "'" && !inDouble) {
			inSingle = !inSingle;
		} else if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
			inDouble = !inDouble;
		} else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
			return line.slice(0, i).trimEnd();
		}
	}
	return line.trimEnd();
}

function parseScalar(raw, lineNo, warnings) {
	const value = raw.trim();
	if (value === '') return '';
	if (SECRET_TAG_PATTERN.test(value)) {
		return { __secret: value };
	}
	if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
		try {
			return JSON.parse(value);
		} catch {
			return value.slice(1, -1);
		}
	}
	if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
		return value.slice(1, -1).replace(/''/g, "'");
	}
	if (value === 'true') return true;
	if (value === 'false') return false;
	if (value === 'null' || value === '~') return null;
	if (value === '[]') return [];
	if (value === '{}') return {};
	if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
	if (/^-?\d+\.\d+$/.test(value)) return Number.parseFloat(value);
	if (YAML11_BOOL_STRINGS.has(value.toLowerCase())) {
		warnings.push(
			`Line ${lineNo}: Unquoted "${value}" is parsed as a boolean by Home Assistant's YAML 1.1 parser. Quote it as "${value}".`
		);
		return value.toLowerCase() === 'on' || value.toLowerCase() === 'yes' || value.toLowerCase() === 'y';
	}
	if (/^\d+:\d+$/.test(value)) {
		warnings.push(
			`Line ${lineNo}: Unquoted ratio "${value}" can be parsed as a sexagesimal integer in YAML 1.1. Quote it as "${value}".`
		);
	}
	return value;
}

function splitKeyValue(text) {
	let inSingle = false;
	let inDouble = false;
	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i];
		if (ch === "'" && !inDouble) inSingle = !inSingle;
		else if (ch === '"' && !inSingle && text[i - 1] !== '\\') inDouble = !inDouble;
		else if (ch === ':' && !inSingle && !inDouble) {
			if (i === text.length - 1 || /\s/.test(text[i + 1])) {
				return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
			}
		}
	}
	return null;
}

function parseSimpleYaml(source) {
	const warnings = [];
	const lines = [];
	const rawLines = source.split(/\r?\n/);
	for (let idx = 0; idx < rawLines.length; idx += 1) {
		const cleaned = stripComment(rawLines[idx]);
		if (!cleaned.trim() || cleaned.trim() === '---' || cleaned.trim() === '...') continue;
		const indent = cleaned.length - cleaned.trimStart().length;
		if (cleaned.slice(0, indent).includes('\t')) {
			throw new Error(`Line ${idx + 1}: YAML indentation must use spaces, not tabs.`);
		}
		lines.push({ indent, text: cleaned.trim(), lineNo: idx + 1 });
	}
	if (lines.length === 0) return { data: null, warnings };

	let pos = 0;

	function parseBlock(expectedIndent) {
		if (pos >= lines.length) return null;
		const first = lines[pos];
		if (first.indent < expectedIndent) return null;
		if (first.text === '-' || first.text.startsWith('- ')) {
			return parseSequence(first.indent);
		}
		return parseMapping(first.indent);
	}

	function parseSequence(seqIndent) {
		const items = [];
		while (pos < lines.length) {
			const line = lines[pos];
			if (line.indent < seqIndent) break;
			if (line.indent > seqIndent) {
				throw new Error(`Line ${line.lineNo}: Unexpected indentation in sequence.`);
			}
			if (!(line.text === '-' || line.text.startsWith('- '))) break;
			const rest = line.text === '-' ? '' : line.text.slice(2).trim();
			pos += 1;
			if (rest === '') {
				items.push(parseBlock(seqIndent + 1));
				continue;
			}
			const kv = splitKeyValue(rest);
			if (kv) {
				const obj = {};
				const [key, val] = kv;
				const itemIndent = seqIndent + 2;
				if (val === '') {
					obj[key] = parseBlock(itemIndent + 1);
				} else {
					obj[key] = parseScalar(val, line.lineNo, warnings);
				}
				while (pos < lines.length && lines[pos].indent >= itemIndent) {
					if (lines[pos].indent > itemIndent) {
						throw new Error(`Line ${lines[pos].lineNo}: Unexpected indentation inside list item.`);
					}
					const nextKv = splitKeyValue(lines[pos].text);
					if (!nextKv) {
						throw new Error(`Line ${lines[pos].lineNo}: Expected "key: value" mapping entry.`);
					}
					const [k, v] = nextKv;
					const curLine = lines[pos].lineNo;
					pos += 1;
					obj[k] = v === '' ? parseBlock(itemIndent + 1) : parseScalar(v, curLine, warnings);
				}
				items.push(obj);
			} else {
				items.push(parseScalar(rest, line.lineNo, warnings));
			}
		}
		return items;
	}

	function parseMapping(mapIndent) {
		const obj = {};
		while (pos < lines.length) {
			const line = lines[pos];
			if (line.indent < mapIndent) break;
			if (line.indent > mapIndent) {
				throw new Error(`Line ${line.lineNo}: Unexpected indentation in mapping.`);
			}
			if (line.text === '-' || line.text.startsWith('- ')) break;
			const kv = splitKeyValue(line.text);
			if (!kv) {
				throw new Error(`Line ${line.lineNo}: Expected "key: value" mapping entry.`);
			}
			const [key, val] = kv;
			pos += 1;
			if (val === '') {
				if (pos < lines.length && lines[pos].indent >= mapIndent) {
					if (
						lines[pos].indent === mapIndent &&
						(lines[pos].text === '-' || lines[pos].text.startsWith('- '))
					) {
						obj[key] = parseSequence(mapIndent);
					} else if (lines[pos].indent > mapIndent) {
						obj[key] = parseBlock(lines[pos].indent);
					} else {
						obj[key] = null;
					}
				} else {
					obj[key] = null;
				}
			} else {
				obj[key] = parseScalar(val, line.lineNo, warnings);
			}
		}
		return obj;
	}

	const data = parseBlock(lines[0].indent);
	return { data, warnings };
}

function isPlainObject(value) {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !value.__secret;
}

function validateText(value, label, maxLength, errors) {
	if (typeof value !== 'string' || !value.trim() || value.length > maxLength || /[\r\n\0]/.test(value)) {
		errors.push(`${label} must be a non-empty single-line string of at most ${maxLength} characters.`);
	}
}

function validateEntityId(value, label, errors) {
	if (typeof value !== 'string' || value.length > 120 || !ENTITY_ID_PATTERN.test(value)) {
		errors.push(`${label} must be a valid Home Assistant entity ID (domain.object_id).`);
	}
}

function validateIntRange(value, min, max, label, errors) {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
		errors.push(`${label} must be an integer between ${min} and ${max}.`);
	}
}

function validateEndpoint(value, errors) {
	const msg = 'endpoint must be an HTTPS KeepPeek URL (HTTP allowed only on localhost/127.0.0.1/[::1]) with no credentials, query, or fragment.';
	if (typeof value !== 'string' || value.length > 2048) {
		errors.push(msg);
		return;
	}
	let url;
	try {
		url = new URL(value);
	} catch {
		errors.push(msg);
		return;
	}
	const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
	if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
		errors.push(msg);
	}
	if (url.username || url.password || url.search || url.hash) {
		errors.push(msg);
	}
}

function validateCard(card, location) {
	const errors = [];
	const warnings = [];
	if (!isPlainObject(card)) {
		return { errors: [`${location}: Card configuration must be an object.`], warnings };
	}

	for (const key of Object.keys(card)) {
		if (!VALID_TOP_KEYS.has(key)) {
			errors.push(`${location}: Unknown top-level key "${key}".`);
		}
	}

	if (card.type !== 'custom:keeppeek-card') {
		errors.push(`${location}: type must be "custom:keeppeek-card".`);
	}

	validateEndpoint(card.endpoint, errors);

	if (card.token && typeof card.token === 'object' && card.token.__secret) {
		// Valid YAML !secret reference.
	} else if (typeof card.token !== 'string' || !TOKEN_PATTERN.test(card.token)) {
		errors.push(
			`${location}: token must be 1-512 printable ASCII characters (no spaces) or a !secret reference.`
		);
	}

	if (card.title !== undefined) validateText(card.title, `${location}: title`, 160, errors);
	if (card.layout !== undefined && !VALID_LAYOUTS.has(card.layout)) {
		errors.push(`${location}: layout must be one of grid, single, hero.`);
	}
	if (card.columns !== undefined) validateIntRange(card.columns, 1, 4, `${location}: columns`, errors);
	if (card.aspect_ratio !== undefined && !VALID_ASPECT_RATIOS.has(card.aspect_ratio)) {
		errors.push(`${location}: aspect_ratio must be one of "16:9", "4:3", "1:1", auto.`);
	}
	if (card.fit !== undefined && !VALID_FITS.has(card.fit)) {
		errors.push(`${location}: fit must be contain or cover.`);
	}
	if (card.controls_mode !== undefined && !VALID_CONTROLS_MODES.has(card.controls_mode)) {
		errors.push(`${location}: controls_mode must be auto, always, or never.`);
	}
	if (card.focus_quality !== undefined && !VALID_QUALITIES.has(card.focus_quality)) {
		errors.push(`${location}: focus_quality must be auto, low, or high.`);
	}
	if (card.view !== undefined && !VALID_VIEWS.has(card.view)) {
		errors.push(`${location}: view must be live, timeline, or events.`);
	}
	for (const flag of ['hide_header', 'show_name', 'show_status', 'show_stats', 'keeppeek_link']) {
		if (card[flag] !== undefined && typeof card[flag] !== 'boolean') {
			errors.push(`${location}: ${flag} must be true or false.`);
		}
	}
	if (card.cycle_seconds !== undefined && card.cycle_seconds !== 0) {
		validateIntRange(card.cycle_seconds, 5, 300, `${location}: cycle_seconds`, errors);
	}

	if (card.features !== undefined) {
		if (!isPlainObject(card.features)) {
			errors.push(`${location}: features must be a mapping of feature flags.`);
		} else {
			for (const [k, v] of Object.entries(card.features)) {
				if (!VALID_FEATURE_KEYS.has(k)) {
					errors.push(`${location}: Unknown features key "${k}".`);
				} else if (typeof v !== 'boolean') {
					errors.push(`${location}: features.${k} must be true or false.`);
				}
			}
		}
	}

	if (!Array.isArray(card.sources) || card.sources.length < 1 || card.sources.length > MAX_SOURCES) {
		errors.push(`${location}: sources must contain between 1 and ${MAX_SOURCES} camera entries.`);
		return { errors, warnings };
	}

	const seenIds = new Set();
	card.sources.forEach((source, index) => {
		const prefix = `${location}: sources[${index}]`;
		if (!isPlainObject(source)) {
			errors.push(`${prefix} must be an object.`);
			return;
		}
		for (const key of Object.keys(source)) {
			if (!VALID_SOURCE_KEYS.has(key)) {
				errors.push(`${prefix}: Unknown source key "${key}".`);
			}
		}
		validateText(source.source_id, `${prefix}.source_id`, 160, errors);
		if (typeof source.source_id === 'string') {
			if (seenIds.has(source.source_id)) {
				errors.push(`${prefix}.source_id "${source.source_id}" is duplicated within the same card.`);
			}
			seenIds.add(source.source_id);
		}
		if (source.title !== undefined) validateText(source.title, `${prefix}.title`, 160, errors);
		if (source.quality !== undefined && !VALID_QUALITIES.has(source.quality)) {
			errors.push(`${prefix}.quality must be auto, low, or high.`);
		}
		if (source.focus_quality !== undefined && !VALID_QUALITIES.has(source.focus_quality)) {
			errors.push(`${prefix}.focus_quality must be auto, low, or high.`);
		}
		if (source.trigger_entity !== undefined) {
			validateEntityId(source.trigger_entity, `${prefix}.trigger_entity`, errors);
			if (source.trigger_state !== undefined) {
				validateText(source.trigger_state, `${prefix}.trigger_state`, 64, errors);
			}
			if (source.untrigger_seconds !== undefined) {
				validateIntRange(source.untrigger_seconds, 5, 300, `${prefix}.untrigger_seconds`, errors);
			}
		} else if (source.trigger_state !== undefined || source.untrigger_seconds !== undefined) {
			warnings.push(`${prefix}: trigger_state / untrigger_seconds have no effect without trigger_entity.`);
		}

		if (source.privacy_entity !== undefined) {
			validateEntityId(source.privacy_entity, `${prefix}.privacy_entity`, errors);
			if (source.privacy_state !== undefined) {
				validateText(source.privacy_state, `${prefix}.privacy_state`, 64, errors);
			}
		} else if (source.privacy_state !== undefined) {
			warnings.push(`${prefix}: privacy_state has no effect without privacy_entity.`);
		}

		if (source.badges !== undefined) {
			if (!Array.isArray(source.badges) || source.badges.length > MAX_BADGES_PER_SOURCE) {
				errors.push(`${prefix}.badges supports at most ${MAX_BADGES_PER_SOURCE} items.`);
			} else {
				source.badges.forEach((badge, bIdx) => {
					const bPrefix = `${prefix}.badges[${bIdx}]`;
					if (!isPlainObject(badge)) {
						errors.push(`${bPrefix} must be an object.`);
						return;
					}
					for (const key of Object.keys(badge)) {
						if (!VALID_BADGE_KEYS.has(key)) errors.push(`${bPrefix}: Unknown badge key "${key}".`);
					}
					validateEntityId(badge.entity, `${bPrefix}.entity`, errors);
					if (badge.label !== undefined) validateText(badge.label, `${bPrefix}.label`, 40, errors);
				});
			}
		}

		if (source.actions !== undefined) {
			if (!Array.isArray(source.actions) || source.actions.length > MAX_ACTIONS_PER_SOURCE) {
				errors.push(`${prefix}.actions supports at most ${MAX_ACTIONS_PER_SOURCE} items.`);
			} else {
				source.actions.forEach((action, aIdx) => {
					const aPrefix = `${prefix}.actions[${aIdx}]`;
					if (!isPlainObject(action)) {
						errors.push(`${aPrefix} must be an object.`);
						return;
					}
					for (const key of Object.keys(action)) {
						if (!VALID_ACTION_KEYS.has(key)) errors.push(`${aPrefix}: Unknown action key "${key}".`);
					}
					validateText(action.label, `${aPrefix}.label`, 40, errors);
					if (action.icon !== undefined && !VALID_ICONS.has(action.icon)) {
						errors.push(`${aPrefix}.icon must be one of: ${[...VALID_ICONS].join(', ')}.`);
					}
					const kind = action.action ?? 'call-service';
					if (!VALID_ACTIONS.has(kind)) {
						errors.push(`${aPrefix}.action must be call-service, more-info, or navigate.`);
						return;
					}
					if (kind === 'call-service') {
						if (
							typeof action.service !== 'string' ||
							action.service.length > 80 ||
							!ENTITY_ID_PATTERN.test(action.service)
						) {
							errors.push(`${aPrefix}.service must be a valid Home Assistant service (domain.service).`);
						}
						if (action.entity_id !== undefined) {
							validateEntityId(action.entity_id, `${aPrefix}.entity_id`, errors);
						}
						if (action.data !== undefined) {
							if (!isPlainObject(action.data)) {
								errors.push(`${aPrefix}.data must be a key/value mapping.`);
							} else {
								const entries = Object.entries(action.data);
								if (entries.length > MAX_ACTION_DATA_KEYS) {
									errors.push(`${aPrefix}.data supports at most ${MAX_ACTION_DATA_KEYS} keys.`);
								}
								for (const [dk, dv] of entries) {
									if (!dk || dk.length > 64 || /[\r\n\0]/.test(dk)) {
										errors.push(`${aPrefix}.data key "${dk}" is invalid.`);
									}
									if (
										typeof dv !== 'string' &&
										typeof dv !== 'boolean' &&
										!(typeof dv === 'number' && Number.isFinite(dv))
									) {
										errors.push(`${aPrefix}.data.${dk} must be a string, finite number, or boolean.`);
									}
								}
							}
						}
					} else if (kind === 'more-info') {
						validateEntityId(action.entity_id, `${aPrefix}.entity_id`, errors);
					} else if (kind === 'navigate') {
						validateText(action.navigation_path, `${aPrefix}.navigation_path`, 256, errors);
						if (
							typeof action.navigation_path === 'string' &&
							(!action.navigation_path.startsWith('/') || action.navigation_path.startsWith('//'))
						) {
							errors.push(`${aPrefix}.navigation_path must be a relative path starting with / (not //).`);
						}
					}
				});
			}
		}
	});

	return { errors, warnings };
}

function collectKeepPeekCards(node, path, found) {
	if (Array.isArray(node)) {
		node.forEach((item, idx) => collectKeepPeekCards(item, `${path}[${idx}]`, found));
		return;
	}
	if (!isPlainObject(node)) return;
	if (node.type === 'custom:keeppeek-card') {
		found.push({ card: node, path });
		return;
	}
	for (const [k, v] of Object.entries(node)) {
		collectKeepPeekCards(v, path ? `${path}.${k}` : k, found);
	}
}

function extractMarkdownYamlBlocks(markdown) {
	const blocks = [];
	const regex = /```yaml\s*\r?\n([\s\S]*?)```/g;
	let match;
	let index = 0;
	while ((match = regex.exec(markdown)) !== null) {
		index += 1;
		if (match[1].includes('custom:keeppeek-card')) {
			blocks.push({ index, content: match[1] });
		}
	}
	return blocks;
}

function validateYamlText(yamlText, label) {
	const { data, warnings } = parseSimpleYaml(yamlText);
	const found = [];
	collectKeepPeekCards(data, '', found);
	if (found.length === 0) {
		return {
			cardCount: 0,
			errors: [`${label}: No custom:keeppeek-card definition found.`],
			warnings
		};
	}
	const errors = [];
	for (const { card, path } of found) {
		const loc = path ? `${label} (${path})` : label;
		const res = validateCard(card, loc);
		errors.push(...res.errors);
		warnings.push(...res.warnings);
	}
	return { cardCount: found.length, errors, warnings };
}

function main() {
	const args = process.argv.slice(2);
	if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
		console.log('Usage: validate-card-yaml.mjs [--markdown] <file.yaml | - ...>');
		process.exit(0);
	}
	const markdownMode = args[0] === '--markdown';
	const targets = markdownMode ? args.slice(1) : args;
	if (targets.length === 0) {
		console.error('No input files provided.');
		process.exit(1);
	}

	let totalCards = 0;
	let totalErrors = 0;
	let totalWarnings = 0;

	for (const target of targets) {
		const raw = target === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(target, 'utf8');
		const entries = markdownMode
			? extractMarkdownYamlBlocks(raw).map((b) => ({
					label: `${target}#yaml-block-${b.index}`,
					content: b.content
				}))
			: [{ label: target, content: raw }];

		if (markdownMode && entries.length === 0) {
			console.error(`FAIL ${target}: No yaml code blocks containing custom:keeppeek-card found.`);
			totalErrors += 1;
			continue;
		}

		for (const entry of entries) {
			try {
				const res = validateYamlText(entry.content, entry.label);
				totalCards += res.cardCount;
				totalErrors += res.errors.length;
				totalWarnings += res.warnings.length;
				for (const w of res.warnings) console.warn(`WARN ${entry.label}: ${w}`);
				for (const e of res.errors) console.error(`FAIL ${e}`);
				if (res.errors.length === 0) {
					console.log(`OK   ${entry.label} (${res.cardCount} card${res.cardCount === 1 ? '' : 's'})`);
				}
			} catch (err) {
				totalErrors += 1;
				console.error(`FAIL ${entry.label}: ${err instanceof Error ? err.message : String(err)}`);
			}
		}
	}

	if (totalErrors > 0) {
		console.error(`\nValidation failed: ${totalErrors} error(s), ${totalWarnings} warning(s).`);
		process.exit(1);
	}
	console.log(`\nValidated ${totalCards} KeepPeek card config(s) with 0 errors and ${totalWarnings} warning(s).`);
}

main();
