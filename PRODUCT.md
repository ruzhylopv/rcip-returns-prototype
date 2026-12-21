# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML, CSS and vanilla JavaScript. No framework, no build step, no CDN, no runtime dependencies. Fixed by the team.

## Users

- **Primary: returns-desk co-worker** (Marta, store 0412). Tablet at the desk plus a handheld scanner. Works under queue pressure, is interrupted, may wear gloves. Job: take an opened item back, refund the right amount once, and send the item to its best second life, in 5 minutes or less.
- **Customer** (Lucía T., Madrid region). Phone, at home, before travelling. Job: find out if the item can be returned and how the money comes back.
- **Audience of this prototype:** a university review panel that watches the flow on a projector and asks what is real and what is simulated.

## Product Purpose

RCIP (Omnichannel Returns & Circular Inventory Platform) handles a return from the online start to the item's next channel. The prototype shows one critical flow: an assisted in-store return of an opened armchair, its refund, and its second-life route. Success: the flow runs from C1 to W7 without a dead end, one payment failure is shown with recovery, and desk time ends under 5 minutes.

## Positioning

The co-worker grades once at the desk. The same answers decide the refund and the resale route, and every decision states the rule behind it.

## Operating Context

- Flow and rules come from the course documents A09, A10 and M3-00.
- Live demo on a projector (1280×720 and up), about 3 minutes, and an offline copy in case of no network.

## Capabilities and Constraints

- Screens C1–C3 (phone) and W1–W7 (tablet).
- Exception X5: refund provider timeout, refund queued, retry with the same idempotency key, one payout.
- M3 changes: C-02 (store B without WMS), C-03 (low-value rule D-11), C-04 (refund through the provider API, POS as manual fallback).
- Everything outside the browser is simulated: OMS/POS, PSP, WMS, label printer, photo station.
- The AI grade hint is Release 2. It must never look live.
- KPI K1: desk time, about 8 min today, target 5 min or less.

## Brand Commitments

- Course project. Not an official IKEA product. No IKEA logo, colours or fonts.
- UI copy in plain English.

## Evidence on Hand

- Sample order, case, grading and routing values from A10. All people and orders are fictional.
- No measured desk times. The clock in the prototype is a simulation and is labelled so.

## Product Principles

1. Scan first, one obvious next action per screen.
2. The system explains which rule applied and why.
3. A payment problem never becomes the co-worker's or the customer's problem.
4. Back-stage value and routing stay with co-workers. Customers see eligibility and refund.
5. Say what is simulated.

## Accessibility & Inclusion

WCAG 2.2 AA. Touch targets of 48 px or more on the tablet. Visible keyboard focus. Reduced motion respected. Status is never shown by colour alone.
