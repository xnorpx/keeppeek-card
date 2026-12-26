# KeepPeek Card for Home Assistant

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=xnorpx&repository=keeppeek-card&category=plugin)
[![Validate](https://github.com/xnorpx/keeppeek-card/actions/workflows/validate.yml/badge.svg)](https://github.com/xnorpx/keeppeek-card/actions/workflows/validate.yml)

`custom:keeppeek-card` is the official Lovelace camera card for [KeepPeek](https://github.com/xnorpx/keeppeek)—a local-first, self-hosted NVR and WebRTC media gateway written in Rust.

Home Assistant serves the self-contained ES module (`keeppeek-card.js`) and dashboard configuration, while the browser connects **directly** to KeepPeek over HTTPS and shared WebRTC. No Home Assistant media proxy, custom backend integration, or iframe is required.

![KeepPeek direct WebRTC Lovelace card and visual editor in Home Assistant](assets/keeppeek-card-preview.png)

## Features

- **Direct shared WebRTC video:** Cards in the same browser tab share one authenticated WebRTC session per `(endpoint, key)` and one subscription per `(source_id, quality)`, avoiding camera RTSP stream limits.
- **Flexible layouts & kiosk mode:** `grid`, `single`, and `hero` layouts with optional `hide_header`, `fit: cover`, auto-cycling (`cycle_seconds`), and adaptive `focus_quality`.
- **Rich live controls:** H.265 preference, single-camera fullscreen, Picture-in-Picture, instant snapshots, live audio (RTP and AAC), and two-way talkback.
- **Doorbell & PTZ support:** Doorbell quick replies and chimes, hardware PTZ controls and presets, plus local digital pan and zoom.
- **Events & playback scrubbing:** Collapsible live events strip and continuous stored-media timeline scrubbing (`0.5×`–`8×`).
- **Native Home Assistant awareness:** Auto-focus cameras on entity triggers (`trigger_entity`, `trigger_state`, `untrigger_seconds`), privacy masking (`privacy_entity`), live entity `badges`, and quick `actions` (`call-service`, `more-info`, `navigate`).
- **Sectioned visual editor:** Discover cameras directly from KeepPeek (**Load sources** / **Add all cameras**) without hand-writing YAML.
- **Self-contained bundle:** Zero third-party runtime fetches—Svelte, protobuf runtime, icons, and theme-aware CSS are bundled inside `keeppeek-card.js`.

> **Tip:** KeepPeek also includes built-in **Home Assistant MQTT Auto-Discovery** under `[event_forwarder.mqtt.home_assistant]` in `config.toml` for automatic `motion`, `person`, `vehicle`, `animal`, `package`, `doorbell_press`, and camera health binary sensors.

## Prerequisites on KeepPeek

1. Run [KeepPeek](https://github.com/xnorpx/keeppeek) with your cameras streaming over browser-trusted HTTPS (plain HTTP is allowed only on `localhost`, `127.0.0.1`, or `[::1]` for development).
2. Create a dedicated **User** access key in KeepPeek (**Settings → Access**) scoped to the cameras you want on the dashboard.
3. Add each exact Home Assistant browser origin (`scheme://host[:port]`, no path or trailing slash) to `[direct_card]` in KeepPeek's `config.toml` (hot-reloads automatically in ~1 second without restarting):

```toml
[direct_card]
allowed_origins = [
  "https://home.example.net",
  "https://homeassistant.local:8123",
]
```

## Installation

### Home Assistant Marketplace / HACS (Recommended)

1. Click the **Open in Home Assistant** badge above, or open **Settings → Marketplace** (Home Assistant 2026.11+) / **HACS** (Home Assistant 2026.10 and earlier).
2. If not yet listed in the default catalog, add `https://github.com/xnorpx/keeppeek-card` as a custom **Dashboard** repository.
3. Download the latest release of **KeepPeek Card**.
4. Reload your dashboard and choose **KeepPeek** in the card picker.

*(If your dashboard uses YAML resources, register `/local/community/keeppeek-card/keeppeek-card.js`—or `/hacsfiles/keeppeek-card/keeppeek-card.js` on HACS—as a **JavaScript module**.)*

### Manual Installation

1. Download `keeppeek-card.js` and `keeppeek-card.json` from the [latest release](https://github.com/xnorpx/keeppeek-card/releases/latest) and verify the SHA-256 checksum.
2. Copy `keeppeek-card.js` to `/config/www/keeppeek-card.js`.
3. Add `/local/keeppeek-card.js?v=0.1.0` as a **JavaScript module** under **Settings → Dashboards → Resources**.
4. Reload the dashboard and add the **KeepPeek** card.

## Configuration Example

Use the visual editor (**Load sources** / **Add all cameras**) or paste YAML directly:

```yaml
type: custom:keeppeek-card
endpoint: https://keeppeek.home.example
token: !secret keeppeek_lovelace_token
title: Entrances
layout: hero
columns: 2
aspect_ratio: "16:9"
fit: contain
controls_mode: auto
focus_quality: high
show_name: true
show_status: true
show_stats: false
view: live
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
  - source_id: "192.0.2.10"
    title: Front Door
    quality: low
    focus_quality: high
    trigger_entity: binary_sensor.front_door_ding
    trigger_state: "on"
    untrigger_seconds: 30
    badges:
      - entity: lock.front_door
        label: Lock
    actions:
      - label: Unlock
        icon: lock-open
        action: call-service
        service: lock.unlock
        entity_id: lock.front_door
  - source_id: "192.0.2.11"
    title: Driveway
    quality: low
```

### Core Options

| Option | Default | Description |
| --- | --- | --- |
| `endpoint` | Required | HTTPS base URL of your KeepPeek instance (no credentials, query, or fragment). |
| `token` | Required | Dedicated User-role KeepPeek access key (`!secret` supported in YAML dashboards). |
| `sources` | Required | 1–16 source entries using KeepPeek's stable `source_id`, plus optional `title`, `quality`, `focus_quality`, `trigger_entity`, `privacy_entity`, `badges`, and `actions`. |
| `title` | `KeepPeek` | Card heading (up to 160 characters). |
| `layout` | `grid` | `grid`, `single`, or `hero` (primary camera + clickable strip). |
| `columns` | `2` | `1`–`4` columns in grid mode (automatically stacks below `440px`). |
| `aspect_ratio` | `16:9` | `16:9`, `4:3`, `1:1`, or `auto`. |
| `fit` | `contain` | `contain` or `cover`. |
| `hide_header` | `false` | Hides the card heading for edge-to-edge kiosk walls. |
| `controls_mode` | `auto` | `auto` (hover/tap), `always`, or `never`. |
| `show_name` / `show_status` / `show_stats` | `true` / `true` / `false` | Toggle camera labels, live/offline state, and live codec/bitrate stats. |
| `focus_quality` | Source default | Optional `auto`, `low`, or `high` upgrade when a camera is focused. |
| `cycle_seconds` | `0` | `0` (off) or `5`–`300` seconds for kiosk camera rotation in `single`/`hero` layouts. |
| `view` | `live` | Initial view: `live`, `timeline`, or `events`. |
| `features` | All `true` | Independently toggle `audio`, `talkback`, `doorbell`, `ptz`, `digital_zoom`, `snapshot`, `fullscreen`, `events`, and `timeline`. |

## AI Agent Skill (Lovelace YAML Generator)

This repository includes an [Agent Skill](.agents/skills/keeppeek-card-yaml/SKILL.md) (`keeppeek-card-yaml`) that teaches AI coding assistants the exact `custom:keeppeek-card` schema, Home Assistant YAML 1.1 quoting rules, dashboard recipes, and ships a zero-dependency validator (`validate-card-yaml.mjs`).

Install it into your AI coding tool:

```bash
npx skills add xnorpx/keeppeek-card
```

Then ask your assistant to generate or validate card YAML (for example, *"Create a KeepPeek hero card for my front door doorbell with an unlock action and privacy toggle for indoor cameras"*).

## Security Boundary

- Use a dedicated **User** access key—never an **Administrator** key—for shared dashboards.
- Because the browser connects directly to KeepPeek, the resolved key reaches the browser runtime in memory (it is never written to URLs, `localStorage`, DOM, or console logs).
- Full documentation, transport bounds, and troubleshooting live in the [KeepPeek Home Assistant Guide](https://xnorpx.github.io/keeppeek/home-assistant.html).

## Source Code & Licensing

This repository distributes versioned releases for Home Assistant Marketplace / HACS. The canonical card source code, unit tests, and real Home Assistant container Playwright tests live in [xnorpx/keeppeek](https://github.com/xnorpx/keeppeek/tree/main/ui/src/lib/home-assistant).

Licensed under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`).
