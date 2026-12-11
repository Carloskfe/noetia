# Decisions

## 1. Verdicts recorded (2026-12-11)

E-1A-R2 and the M1 successor baseline: **conditionally accepted**. E-1A-UAT: accepted **as a preview environment**. Formal acceptance testing is blocked until K-1 and K-2
are corrected, qualified and reviewed by PA.

## 2. Approved interpretations

| ID | Rule | State |
|---|---|---|
| I-1 | Account = the token's `sub`. It sorts local data and replaces no server check | unchanged |
| I-2 | A tap while reading sets the reading place and moves no audio | unchanged, tested again |
| I-3 | Showing the beginning must not suggest a verified place | unchanged. No text claims it |
| I-4 | The same rule on both platforms for what is on its way | **corrected on web** |
| I-5 | Media keys cannot skip the question where to start | unchanged, tested again |

All earlier Product Owner decisions stand.

## 3. Choices PA may want to check

| ID | Choice |
|---|---|
| J-1 | A tap on a heading saves the text after it. Before, it saved the heading. Scrolling to one on mobile likewise |
| J-2 | A request that was confirmed while paused counts as earned, although nothing was heard there. The user asked for it, and it was saved before too |
| J-3 | If the source breaks after the first jump failed, the player reopens at that place silently. If it arrives, that place may be saved |
| J-4 | After playback has given up, a tapped phrase goes there. Before, the tap was ignored, and play went elsewhere |
| J-5 | The new notice is worded for both listening modes. Mobile keeps its earlier text for a jump that fails later |
