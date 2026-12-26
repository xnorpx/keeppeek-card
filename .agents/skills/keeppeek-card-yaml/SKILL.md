---
name: keeppeek-card-yaml
description: "Generate, validate, and troubleshoot Home Assistant Lovelace YAML for custom:keeppeek-card (KeepPeek's direct WebRTC camera card). Use when creating or editing Home Assistant camera dashboards, multi-camera grids, hero layouts, wall-tablet kiosks, doorbell auto-focus triggers, privacy-masked indoor camera views, entity badges/actions, or KeepPeek [direct_card].allowed_origins setup."
argument-hint: "[grid|hero|single|kiosk|doorbell|privacy|validate] [cameras or dashboard description]"
---

# KeepPeek Card YAML Generator

Generate valid, production-ready Home Assistant Lovelace YAML for `custom:keeppeek-card` (`xnorpx/keeppeek-card`) and verify it against the exact runtime schema rules before handing it to the user.

## Safety Rules

1. **Never ask for, print, log, or embed real KeepPeek access keys or passwords.**
   - For YAML-mode Home Assistant dashboards, emit `token: !secret keeppeek_lovelace_token`.
   - For UI-managed (storage-mode) dashboards where `!secret` is unavailable, emit `token: REPLACE_WITH_KEEPPEEK_USER_KEY` and tell the user to paste a dedicated **User**-role access key directly in Home Assistant.
   - Never recommend an **Administrator** key for a shared dashboard (only use Admin if the user explicitly needs two-way talkback on a private dashboard).
2. **Never invent or guess `source_id` or Home Assistant `entity_id` values silently.**
   - If the user already has Home Assistant files, KeepPeek config (read only redacted section/camera IDs, never secrets), or MCP tools available, read real `source_id` and `entity_id` values from them.
   - Otherwise, use clear placeholders (`front_door`, `binary_sensor.front_door_ding`) and list every placeholder the user needs to replace.
3. **Never emit non-HTTPS remote endpoints.** `endpoint` MUST use `https://` unless the host is `localhost`, `127.0.0.1`, or `[::1]`, with no credentials, query string, or `#fragment`.

## Workflow

### 1. Gather Requirements (Ask Only What's Missing)
Determine the user's goal and fill sensible defaults without over-questioning:
- **Layout & use case:** `grid` (multi-camera overview), `hero` (large primary camera + clickable strip), `single` (one camera or prev/next pager), or kiosk wall tablet (`hide_header: true`, `fit: cover`, `controls_mode: never`, optional `cycle_seconds`).
- **Dashboard mode:** YAML dashboard (`!secret` supported) vs. UI card YAML editor (needs placeholder token).
- **Cameras:** `source_id`s, friendly titles, desired default `quality` (`low` for grids, `auto`/`high` for primary) and `focus_quality: high`.
- **Home Assistant integrations:**
  - Auto-focus triggers (`trigger_entity`, `trigger_state`, `untrigger_seconds`) — e.g., doorbell press or motion sensor.
  - Privacy masking (`privacy_entity`, `privacy_state`) — e.g., `input_boolean.home_mode` or `person.alex` (`"home"`).
  - Live `badges` (up to 4 per camera) — e.g., lock state, garage door, temperature.
  - Quick `actions` (up to 4 per camera) — `call-service`, `more-info`, or `navigate`.
- **Feature restrictions:** Toggle individual items under `features:` (for example disabling `talkback`, `ptz`, `timeline`, or `events` on guest/kiosk tablets).

### 2. Consult Bundled References
- Read [references/schema.md](references/schema.md) for exact allowed values, numeric bounds, character limits, and Home Assistant YAML 1.1 quoting traps.
- Read [references/recipes.md](references/recipes.md) for proven templates (Hero Entrances, 4-Camera Grid, Wall-Tablet Kiosk, Privacy-Aware Indoor, Single Doorbell/PTZ, and full Lovelace Dashboard + `lovelace.resources` YAML).

### 3. Avoid Home Assistant YAML 1.1 Traps
Always quote these values in YAML so Home Assistant's YAML 1.1 parser preserves strings:
- `aspect_ratio: "16:9"` (and `"4:3"`, `"1:1"`) — unquoted `16:9` can parse as a sexagesimal integer.
- `trigger_state: "on"` and `privacy_state: "on"` (or `"off"`, `"yes"`, `"no"`) — unquoted `on`/`off` parse as booleans and fail validation.
- Numeric or IP-like `source_id` values such as `"192.0.2.10"` or `"001"`.

### 4. Validate Before Returning
Whenever shell execution is available, validate generated YAML with the bundled zero-dependency validator:

```bash
node scripts/validate-card-yaml.mjs <path-to-card.yaml>
```

(Or pipe stdin with `node scripts/validate-card-yaml.mjs -`.) Fix every reported error before presenting the YAML.

### 5. Include Required Companion Notes
When generating a new setup (first-time card or new HA host), also include:
1. **KeepPeek CORS origin snippet** (`config.toml`, hot-reloads in ~1s without restart):
   ```toml
   [direct_card]
   allowed_origins = [
     "https://homeassistant.local:8123",
   ]
   ```
   *(Exact browser origin `scheme://host[:port]`—no trailing slash or path.)*
2. **H.265 / HEVC note (when cameras stream H.265):** Remind the user that browser WebRTC H.265 decode requires Google Chrome / Chromium / Safari on an OS/GPU with HEVC decoding enabled (otherwise set `quality: low` for an H.264 substream or enable OS HEVC support).
3. **YAML-mode resource registration (only if user uses YAML dashboards):**
   ```yaml
   lovelace:
     resources:
       - url: /local/community/keeppeek-card/keeppeek-card.js
         type: module
   ```
