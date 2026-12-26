# `custom:keeppeek-card` YAML Schema Reference

Exact schema rules matching `ui/src/lib/home-assistant/config.ts` in `xnorpx/keeppeek`.

## Top-Level Fields

| Key | Type | Required | Default | Rules / Allowed Values |
| --- | --- | --- | --- | --- |
| `type` | string | Yes | — | Must be `custom:keeppeek-card`. |
| `endpoint` | string | Yes | — | Valid URL, ≤ 2048 chars. Must use `https://` unless host is `localhost`, `127.0.0.1`, or `[::1]`. No username, password, `?query`, or `#fragment`. |
| `token` | string | Yes | — | 1–512 printable ASCII chars (`\x21-\x7e`, no spaces). YAML dashboards may use `!secret <key_name>`. |
| `sources` | list | Yes | — | 1–16 source objects. Every `source_id` must be unique within a card. |
| `title` | string | No | `KeepPeek` | Non-empty, ≤ 160 chars, single-line. |
| `layout` | enum | No | `grid` | `grid`, `single`, or `hero`. |
| `columns` | integer | No | `2` | `1`–`4` (grid layout; stacks automatically below `440px`). |
| `aspect_ratio` | enum | No | `"16:9"` | `"16:9"`, `"4:3"`, `"1:1"`, or `auto`. **Always quote ratios containing `:` in YAML.** |
| `fit` | enum | No | `contain` | `contain` or `cover`. |
| `hide_header` | boolean | No | `false` | Hides the card title bar (useful for wall-tablet kiosks). |
| `controls_mode` | enum | No | `auto` | `auto` (hover/tap), `always`, or `never`. |
| `show_name` | boolean | No | `true` | Show camera title below/on tile. |
| `show_status` | boolean | No | `true` | Show Live / Offline / Waiting / Recorded pill. |
| `show_stats` | boolean | No | `false` | Show live resolution, fps, codec, and bitrate pill. |
| `focus_quality` | enum | No | *(unset)* | Card-wide quality override when focused: `auto`, `low`, or `high`. |
| `cycle_seconds` | integer | No | `0` | `0` (disabled) or `5`–`300` seconds. Auto-rotates active camera in `single` / `hero` layouts (pauses during talkback or digital zoom). |
| `keeppeek_link` | boolean | No | `false` | Shows an external link icon in the header opening KeepPeek. |
| `view` | enum | No | `live` | Initial view: `live`, `timeline`, or `events`. |
| `features` | map | No | All `true` | Optional boolean toggles (see below). |

## `features` Map

Every key is optional and defaults to `true`:

```yaml
features:
  audio: true         # Live audio mute/unmute + volume
  talkback: true      # Two-way audio (requires Admin key & camera support)
  doorbell: true      # Quick replies & chimes popover
  ptz: true           # Hardware pan/tilt/zoom & presets
  digital_zoom: true  # Local zoom/pan when focused
  snapshot: true      # Instant JPEG snapshot download
  fullscreen: true    # Fullscreen + Picture-in-Picture
  events: true        # Live detection events strip
  timeline: true      # Stored MP4 timeline scrubber
```

## `sources` Item Fields (1–16 per card)

| Key | Type | Required | Default | Rules / Allowed Values |
| --- | --- | --- | --- | --- |
| `source_id` | string | Yes | — | KeepPeek's stable camera ID (unique in card, ≤ 160 chars, single-line). Quote IP/numeric IDs. |
| `title` | string | No | *(server name)* | Display label override (≤ 160 chars, single-line). |
| `quality` | enum | No | `auto` | Default stream quality: `auto`, `low`, or `high`. Use `low` in multi-camera grids for lower CPU/bandwidth. |
| `focus_quality` | enum | No | *(card default)* | Per-camera focused quality override: `auto`, `low`, or `high`. |
| `trigger_entity` | entity_id | No | — | HA entity matching `^[a-z0-9_]+\.[a-z0-9_]+$` (≤ 120 chars). Auto-focuses camera when state matches `trigger_state`. |
| `trigger_state` | string | No | `"on"` | Used only when `trigger_entity` is set (≤ 64 chars). **Quote `"on"`/`"off"` in YAML.** |
| `untrigger_seconds` | integer | No | `30` | Used only when `trigger_entity` is set. `5`–`300` seconds before returning from auto-focus. |
| `privacy_entity` | entity_id | No | — | HA entity (`domain.object_id`, ≤ 120 chars). Hides camera while state matches `privacy_state`. |
| `privacy_state` | string | No | `"on"` | Used only when `privacy_entity` is set (≤ 64 chars). **Quote `"on"`/`"off"` in YAML.** |
| `badges` | list | No | `[]` | 0–4 badge objects per source. |
| `actions` | list | No | `[]` | 0–4 action objects per source. |

### `badges` Item (0–4 per source)

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `entity` | entity_id | Yes | Valid HA `domain.object_id` (≤ 120 chars). |
| `label` | string | No | Short display label (≤ 40 chars, single-line). |

### `actions` Item (0–4 per source)

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `label` | string | Yes | Button label (≤ 40 chars, single-line). |
| `icon` | enum | No | One of: `power`, `lock`, `lock-open`, `lightbulb`, `bell`, `shield`, `play`, `external-link`. |
| `action` | enum | No | Default `call-service`. One of: `call-service`, `more-info`, `navigate`. |
| `service` | string | If `call-service` | Valid `domain.service` matching `^[a-z0-9_]+\.[a-z0-9_]+$` (≤ 80 chars). |
| `entity_id` | entity_id | If `more-info` (optional for `call-service`) | Valid HA `domain.object_id` (≤ 120 chars). |
| `data` | map | Optional for `call-service` | ≤ 16 keys (≤ 64 chars each); values must be string, finite number, or boolean. |
| `navigation_path` | string | If `navigate` | Relative HA path starting with `/` (not `//`), ≤ 256 chars. |

## Runtime Bounds & Sharing Behavior

- Multiple `custom:keeppeek-card` cards in the same browser tab automatically share **one** WebRTC session per `(endpoint, token)` and **one** stream subscription per `(source_id, quality)`.
- At most `4` simultaneous audio streams per tab (`maxAudioStreams = 4`).
- Using different access keys on two cards intentionally isolates them into separate WebRTC sessions.
