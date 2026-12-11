# Runbook: local demonstration of the Noetia reader

**Today this is a PREVIEW.** PA has not recorded its acceptance yet: look around, but do not record acceptance.

| What it shows | |
|---|---|
| Source | `d39a0de05450264b4bf0a1ad6b3ad40243adf6af` (PR #104) |
| Web source tree | `0bd5f72d9cacab169b389301661a8a29fea7ed20` |
| Build · digest | `wctQVjtWuVZeStBYLFfTV` · `c97a97c74e45127c3aa6a160f858bce184c2d5f8125282626f601d29e6bd12c2` |
| Needs | 600 MB of free memory, plus Firefox, and 200 MB of disk. `check` looks at both |

`check` compares the files with the digest, and the page shows the source and build. They must be the ones above.

For this Ubuntu computer. Nothing needs to be installed or edited. Copy one line at a time into a terminal.

| | Command | You should see |
|---|---|---|
| 1. Check the computer | `~/noetia-uat/uat check` | lines with `OK`, then `Ready` |
| 2. Start | `~/noetia-uat/uat start` | `Started` |
| 3. Open | `~/noetia-uat/uat open` | a private Firefox window with the demonstration |
| 4. Check the isolation | `~/noetia-uat/uat isolation` | lines with `OK`, then `Isolated.` It takes 12 seconds |
| 5. Choose books and test | on the page | see below |
| 6. Collect the evidence | `~/noetia-uat/uat collect` | where your record and the single file are |
| 7. Stop | `~/noetia-uat/uat stop` | `nothing of the demonstration is running` |
| 8. Confirm | `~/noetia-uat/uat confirm` | the same line |

The address is <http://localhost:3900/demo>. It works only on this computer.

**A line with `STOP`** says what is wrong. Do not go on; send that line.
**A line `NOTE … NOT been accepted by PA yet`** means: look around, but do not record acceptance.

## On the page

1. Choose the person and the language of the app.
2. Press **Open** beside a test. The book opens in its own tab. Keep the first page open.
3. Press **Pass**, **Fail** or **Not applicable**, and write what you saw. For a failure, also choose how serious it is.
4. "Saved" at the top tells you that your entry is on this computer.

You can stop and go on another day. Your record stays; the saved reading positions do not.
A yellow box names a limit that is already known.

**Screenshots:** press the Print Screen key. Ubuntu puts them in `Pictures/Screenshots`. Write the file name in the form. `collect` does not include them.

## Good to know

- The window is private, so nothing mixes with your normal Firefox. Closing it loses no test results.
- The other Noetia programs on this computer (ports 3000 and 4000) are **not** the demonstration, and these commands never touch them.
- The evidence stays in `~/noetia-uat/evidence`. Nothing is sent anywhere.
- A record belongs to one version. When another version is shown, the earlier record moves, complete, to `~/noetia-uat/evidence/archive`, and you begin a new one.
- "Isolated" means that the demonstration's own programs and pages refuse to go elsewhere. It is not a wall built by the operating system.
- After a restart of the computer, begin again at step 1.

## Known limits

- The book that is only a text file (T) does not remember your place.
- The voice is a computer voice. Please do not judge the sound or the exactness of real audiobooks here.
- This is the web reader. It is not the mobile app.
