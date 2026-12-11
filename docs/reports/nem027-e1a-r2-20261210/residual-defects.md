# NEM-027 E-1A-R2: residual defects

| ID | Defect | Class | On `main` | Proposed owner |
|---|---|---|---|---|
| RD-1 | **Offline fragments on mobile have no account.** On reconnection, whatever is stored is sent with the token of whoever is signed in. After a change of account on one phone, one person's highlights, text included, land in another person's library. They also stay readable on the device | **SECURITY: cross-account data exposure.** Needs a shared or handed-over phone with unsent fragments | yes | **a separate bounded security correction.** `account.ts` and the per-account queue of this mission can be reused |
| RD-2 | Club live sessions play the raw storage key instead of a signed address | functional, and worth a look from the storage side | yes | clubs |
| RD-3 | On web a larger font keeps the page number, so the text shown moves back | usability | yes | reader |
| RD-4 | **Web code in four places reads the session from `noetia_token`, a key that nothing writes** (the session is under `access_token`): the reading heartbeat, the statistics tab, the **privacy switches** and the language synchronization. From the code, none of them can work. The privacy switches are the worst: they send `Bearer null`, do not check the answer, and **show the change as saved although the server refuses it**. That includes opting out of insights (`allowInsights`). **Read in the code, not measured** | **PRIVACY** for the switches; functional for the rest | yes | a separate correction. Found in this mission |
| RD-5 | Sign-out within milliseconds of a renewal on mobile can still be undone | security, very small window | yes, with a far larger window | with RD-1 |
| RD-6 | Positions without an account are kept on the phone for ever; nothing shows or removes them | housekeeping | new | E-1B |

**Production qualification still open, unchanged:** the removed 250 ms offset; where decoded audio really lands; Safari; every iOS and Android device.
