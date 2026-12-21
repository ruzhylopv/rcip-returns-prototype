# Design: "Swing tag"

One direction: **a calm desk tool that hangs a cardboard tag on every returned item.** The tag stays on the right of the tablet and fills in as the co-worker works: ID, grade, refund, route. On the last screen it becomes the printed label. It is the only expressive element. Everything around it is quiet.

Use scene: a bright store, a tablet at arm's length, a queue. And a projector. So: light theme, large type, high contrast.

## Colour

| Token | Value | Use |
|---|---|---|
| `--stage` | `#D5DBDA` | Neutral stage behind the devices |
| `--paper` | `#FBFCFC` | Device screen |
| `--sunk` | `#EEF2F1` | Quiet fill: selected rows, footers |
| `--line` | `#CBD4D2` | Dividers |
| `--edge` | `#75837F` | Borders of controls (3:1 on paper) |
| `--ink` | `#13262B` | Text |
| `--ink-2` | `#495C60` | Secondary text (AA on paper and sunk) |
| `--accent` | `#0D5563` | Primary action, selection |
| `--shell` | `#0B3640` | Tablet header |
| `--kraft` | `#DCC9AB` | The tag. Nothing else |
| `--ok` / `--ok-bg` | `#2B6428` / `#E2EFDD` | Status: done, eligible |
| `--wait` / `--wait-bg` | `#96430A` / `#FBE6D4` | Status: queued |
| `--bad` / `--bad-bg` | `#A3271F` / `#FAE3E0` | Status: blocked, input error |

One accent. Status colours always come with a word or an icon.

## Type

Atkinson Hyperlegible Next (400, 600, 700), embedded, SIL OFL. Chosen because its 0/O and 1/l/I are easy to tell apart, which matters when people read IDs from a label. Atkinson Hyperlegible Mono only for IDs, keys and log lines.

Sizes on the tablet: 16 / 18 / 22 / 30 / 44. On the phone: 14 / 16 / 20 / 28. Money, timers and IDs use tabular figures. Sentence case everywhere.

## Spacing, radius, elevation

- Spacing: 4, 8, 12, 16, 24, 32, 48.
- Radius: 6 controls, 10 panels. Pills only for status.
- Structure comes from alignment and hairlines, not from cards.
- Shadow only under physical things: the device, the tag, the printed label.

## Controls

- Tablet: 56 px minimum height, 64 px for the primary action. Phone: 48 px.
- One filled button per screen. Everything else is outlined or text.
- Focus: 3 px ring with a 2 px gap, always visible for keyboard users.

## Motion

- 180 ms for state changes, 240 ms for screen changes, `cubic-bezier(.2,.8,.2,1)`.
- One authored moment: a new value is stamped on the tag, and on W7 the label comes out of the printer.
- With reduced motion, movement is removed and the state change stays visible.

## Layout

- Stage strip (scene, course note, two presenter buttons) above one device, scaled to fit.
- Tablet: header, steps, work area on the left, tag on the right.
- The presenter dock opens beside the device and never covers it.

## Review record (21 Dec 2026)

Critique and audit followed the Impeccable playbooks, in one pass by one reviewer.

| Finding | Level | Result |
|---|---|---|
| W7: the label printed a second time when a queued refund finished | P1 | Fixed. Animations run only when a screen opens |
| C1: the reasons grid broke in Safari | P1 | Fixed |
| W3, W4, W6: content was cut at 1024×768 | P1 | Fixed with a compact layout |
| 15 px text was hard to read on a 1280×720 projector | P1 | Fixed, 16 px minimum on the tablet |
| W3: the new grade was not announced to screen readers | P1 | Fixed |
| W1: frame inside a frame around the scanner | P2 | Fixed, outer frame removed |
| W5: "Refund" repeated as step, title and tag (`repeated-container-text`) | P2 | Fixed, the title is now the amount |
| Coloured shadow under the device (`dark-glow`) | P2 | Fixed, neutral shadow |

**Detector.** `npx impeccable detect .` reports nothing. On rendered pages one warning is left and accepted: `nested-cards` on the "Order number / Card" switch on W1. It is a standard segmented control with a selected option, not a card.

**Checked.** axe-core (WCAG 2.2 A and AA) has no violations on 15 screen states. All touch targets inside the devices are 48 px or more. The flow was driven by keyboard from C1 to W4. Tested in Chromium and WebKit, at 1280×720, 1440×900 and 1920×1080, with the tablet also at 1024×768.
