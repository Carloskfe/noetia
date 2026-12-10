# NEM-027 E-1A-NI: decision register

## 1. Authority

| Item | Value |
|---|---|
| Mission | NEM-027 E-1A-NI "Web and Mobile Navigation Integration" |
| Authority | Product Owner, Option A approved 2026-12-05; execution confirmed 2026-12-09; issued by Product Architecture |
| Classification | Bounded application implementation and local qualification |
| Reference main | `8f2f294378a8cdc7472f2849ce533981605fcb01` (verified live 2026-12-09) |
| PA-reviewed head | `a891a615a2b2fb5647520523b832fe7f3131240a` (verified live 2026-12-09) |
| PR base | `nem027/e1a-navigation-base` at `8f2f294…` (isolated, unchanged; CI does not run) |

## 2. PA verdict on the predecessor

E-1A-N at `a891a61`: **APPROVED WITH REQUIRED FOLLOW-UP** (PA, 2026-12-09). This is a conditional acceptance, not an
unconditional qualification. The follow-up is this mission, including canonical-identity validation (PA-NI-01).

## 3. Newly recorded decision

| ID | Approved decision | Encoded as |
|---|---|---|
| Q-N1 | A structural phrase without any following narrated phrase produces no movement or seek, regardless of the requested direction | `no-seek` / `U-4:none-available` (selection); `no-movement` / `P-C:none-available` (both directions). Already the E-1A-N behaviour; now decided, no longer an interpretation |

## 4. Preserved decisions

D-1…D-6, U-1…U-4, UX-7, UX-8 and P-A…P-D are unchanged; definitions in
[`../nem027-e1a-n-20261205/requirements.md`](../nem027-e1a-n-20261205/requirements.md).

**P-E** remains a seek-controller dependency and is **not implemented** here.

## 5. Mission requirement: PA-NI-01

Canonical phrase identity is validated at the navigation boundary. Specification: [`identity-spec.md`](identity-spec.md).

## 6. Open questions raised by this mission

None of these is decided here. Each lists the conservative behaviour that was implemented.

| ID | Question | Implemented |
|---|---|---|
| Q-NI-1 | During playback, before the first narrated phrase begins, there is no current phrase. Should "forward" be available? | No. Both phrase controls are disabled, by analogy with P-A. Scrubbing and phrase selection still work. |
| Q-NI-2 | Mobile has no audio-only view: its player always shows the text. Under UX-8 its 15 s skip is therefore reachable only for books with no narrated phrase (P-D). Is an audio-only view wanted on mobile? | No view was added. The 15 s interval is kept and unchanged. |
| Q-NI-3 | If narrated phrases exist but their identities are unsafe, should the controls fall back to time skipping? | No. The affected direction is disabled. P-D covers only "no narrated phrase". |
