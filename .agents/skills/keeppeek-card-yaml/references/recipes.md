# KeepPeek Card YAML Recipes

Copy and adapt these validated templates for common Home Assistant setups. Replace `endpoint`, `token`, `source_id`, and Home Assistant `entity_id` values with your own.

## 1. Hero Entrances (Doorbell Auto-Focus + Lock Badge & Unlock Action)

Best for a main dashboard tab: large primary camera on top, clickable thumbnails underneath, automatic focus when the doorbell rings, and quick controls right on the tile.

```yaml
type: custom:keeppeek-card
endpoint: https://keeppeek.home.example
token: !secret keeppeek_lovelace_token
title: Entrances
layout: hero
aspect_ratio: "16:9"
fit: contain
controls_mode: auto
focus_quality: high
show_name: true
show_status: true
show_stats: false
view: live
sources:
  - source_id: "front_door"
    title: Front Door
    quality: low
    focus_quality: high
    trigger_entity: binary_sensor.front_door_ding
    trigger_state: "on"
    untrigger_seconds: 30
    badges:
      - entity: lock.front_door
        label: Lock
      - entity: binary_sensor.front_door_contact
        label: Door
    actions:
      - label: Unlock
        icon: lock-open
        action: call-service
        service: lock.unlock
        entity_id: lock.front_door
      - label: Porch Light
        icon: lightbulb
        action: call-service
        service: light.toggle
        entity_id: light.front_porch
  - source_id: "driveway"
    title: Driveway
    quality: low
    focus_quality: high
    trigger_entity: binary_sensor.driveway_vehicle
    trigger_state: "on"
    untrigger_seconds: 20
    actions:
      - label: Floodlight
        icon: lightbulb
        action: call-service
        service: light.toggle
        entity_id: light.driveway_floodlight
  - source_id: "backyard"
    title: Backyard
    quality: low
    focus_quality: high
```

## 2. Multi-Camera Security Grid (4 Cameras, Substream Grid + High-Res Focus)

Streams low-bitrate substreams in the 2×2 grid and automatically upgrades to high quality when a camera is focused.

```yaml
type: custom:keeppeek-card
endpoint: https://keeppeek.home.example
token: !secret keeppeek_lovelace_token
title: Security Cameras
layout: grid
columns: 2
aspect_ratio: "16:9"
fit: contain
controls_mode: auto
focus_quality: high
show_name: true
show_status: true
show_stats: true
keeppeek_link: true
sources:
  - source_id: "192.0.2.10"
    title: Front Yard
    quality: low
  - source_id: "192.0.2.11"
    title: Driveway
    quality: low
  - source_id: "192.0.2.12"
    title: Side Gate
    quality: low
  - source_id: "192.0.2.13"
    title: Patio
    quality: low
```

## 3. Wall-Tablet Kiosk Mode (Edge-to-Edge Auto-Cycling Display)

Clean wall-mounted display with hidden header, `cover` crop, no hover clutter, read-only features, and 15-second rotation.

```yaml
type: custom:keeppeek-card
endpoint: https://keeppeek.home.example
token: !secret keeppeek_kiosk_token
layout: single
aspect_ratio: "16:9"
fit: cover
hide_header: true
controls_mode: never
show_name: true
show_status: true
show_stats: false
cycle_seconds: 15
features:
  audio: false
  talkback: false
  doorbell: false
  ptz: false
  digital_zoom: false
  snapshot: false
  fullscreen: true
  events: false
  timeline: false
sources:
  - source_id: "front_door"
    title: Front Door
    quality: high
    trigger_entity: binary_sensor.front_door_ding
    trigger_state: "on"
    untrigger_seconds: 45
  - source_id: "driveway"
    title: Driveway
    quality: high
  - source_id: "backyard"
    title: Backyard
    quality: high
```

## 4. Privacy-Aware Indoor Cameras

Automatically hides indoor cameras from the dashboard while someone is home (or while a privacy toggle is `"on"`), keeping outdoor cameras visible.

```yaml
type: custom:keeppeek-card
endpoint: https://keeppeek.home.example
token: !secret keeppeek_lovelace_token
title: Indoor & Entry
layout: grid
columns: 2
aspect_ratio: "16:9"
sources:
  - source_id: "living_room"
    title: Living Room
    quality: low
    focus_quality: high
    privacy_entity: input_boolean.indoor_camera_privacy
    privacy_state: "on"
  - source_id: "hallway"
    title: Hallway
    quality: low
    focus_quality: high
    privacy_entity: input_boolean.indoor_camera_privacy
    privacy_state: "on"
  - source_id: "front_door"
    title: Front Door
    quality: low
    focus_quality: high
```

## 5. Single PTZ / Garage Camera with Actions & Navigation

Compact single-camera card that opens detailed entity history or jumps to a dedicated security view.

```yaml
type: custom:keeppeek-card
endpoint: https://keeppeek.home.example
token: !secret keeppeek_lovelace_token
title: Garage
layout: single
aspect_ratio: "16:9"
controls_mode: always
show_name: false
show_status: true
sources:
  - source_id: "garage_ptz"
    title: Garage PTZ
    quality: auto
    focus_quality: high
    badges:
      - entity: cover.garage_door
        label: Door
    actions:
      - label: Toggle Door
        icon: power
        action: call-service
        service: cover.toggle
        entity_id: cover.garage_door
      - label: Details
        icon: shield
        action: more-info
        entity_id: cover.garage_door
      - label: All Cameras
        icon: external-link
        action: navigate
        navigation_path: /lovelace/cameras
```

## 6. Full YAML Dashboard View + Resource Registration

For Home Assistant installations using YAML-mode dashboards (`configuration.yaml` + `ui-lovelace.yaml`):

```yaml
# configuration.yaml (only if not installed via Marketplace / HACS UI resources)
lovelace:
  mode: yaml
  resources:
    - url: /local/community/keeppeek-card/keeppeek-card.js
      type: module
```

```yaml
# ui-lovelace.yaml
title: Home
views:
  - title: Cameras
    path: cameras
    panel: true
    cards:
      - type: custom:keeppeek-card
        endpoint: https://keeppeek.home.example
        token: !secret keeppeek_lovelace_token
        title: Live Cameras
        layout: grid
        columns: 2
        aspect_ratio: "16:9"
        focus_quality: high
        sources:
          - source_id: "front_door"
            title: Front Door
            quality: low
          - source_id: "driveway"
            title: Driveway
            quality: low
```
