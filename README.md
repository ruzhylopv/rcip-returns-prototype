# RCIP returns prototype

A clickable prototype of one flow: a customer returns an opened armchair in a store, gets the refund, and the item gets a second life.

**Course project prototype, not an official IKEA product.** It was made for a university System Analysis course. The client engagement is fictional, all people and orders are sample data, and no IKEA logo, colours or fonts are used.

**Open it:** https://ruzhylopv.github.io/rcip-returns-prototype/

## What it shows

1. **Customer, phone (C1–C3):** start a return, see if it is eligible and why, get a QR code.
2. **Returns desk, tablet (W1–W7):** scan, grade the item, take photos, refund, choose the route, print the label.
3. **One exception (X5):** the payment provider does not answer. The refund is queued and sent again with the same idempotency key, so the customer is never refunded twice.
4. **Three design changes from Module 3:**
   - C-02: store B has no WMS yet, so tasks go to a task list in RCIP.
   - C-03: an item that loses EUR 5 or less keeps its circular route.
   - C-04: card refunds start from RCIP, and a refund at the till is only the fallback.

## How to run

- **Online:** the link above.
- **Offline:** open `offline/RCIP_prototype_offline.html` with a double click. It needs no network.
- **From the source:** open `index.html`. There is nothing to install or build.

After a change, rebuild the offline file with `python3 scripts/build-offline.py`.

### Presenter controls

| Control | What it does |
|---|---|
| `D` or **Demo** | Reset, arm the payment failure, switch store or item, jump to a screen |
| `L` or **Log** | Show every simulated integration call |
| `?screen=W5` | Start on a screen (C1–C3, W1–W7) |
| `?store=B` | Start in store B |

## What is real and what is simulated

**Real, runs in the browser:** the screens and navigation, the grading rules, the route and price calculation, the low-value rule, the retry logic and the one-refund-per-key check.

**Simulated:** order lookup (OMS/POS), the payment provider (PSP), the warehouse system (WMS), the label printer, the photo station and the scanner. Each one is a small function with a short delay in `data.js`.

**Also not real:**

- The desk-time clock adds up estimates for each step. It is not a measurement. The 5-minute target must be tested with co-workers in the pilot.
- The handling cost (EUR 4.15), the number of store B and the low-value item are our own sample values.

## Key limitation

The prototype proves the flow and the rules, not the integrations. The "never refunded twice" promise depends on the payment provider supporting idempotency keys (DEP-02). A real version also needs the OMS/POS lookup (DEP-01) and Made4net in store A (DEP-03).

## Files

| File | Content |
|---|---|
| `index.html` | Page shell, icons and drawings |
| `styles.css` | Styles, tokens described in `DESIGN.md` |
| `app.js` | State, navigation, screens, presenter controls |
| `data.js` | Sample data, business rules, simulated integrations |
| `scripts/build-offline.py` | Builds the single offline file |

Font: Atkinson Hyperlegible Next and Mono, SIL Open Font License (`assets/fonts/OFL.txt`).
