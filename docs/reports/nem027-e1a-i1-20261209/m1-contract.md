# NEM-027: interface contract for E-1A-M1 (mobile reading modes)

E-1A-M1 was not found on GitHub and its brief has not been received, so nothing could be coordinated. This mission kept
the mobile layout: same bar, same buttons. The only visible addition is one line for messages.

**What M1 can rely on**

| Need | Use |
|---|---|
| Switch modes | pass `'text-only'`, `'hybrid'` or `'audio-only'` as `mode` to `useReaderPlayback`. All three work; only the screen lacks the third |
| Where the mode is decided today | `readingModeFor(audioMode)` in `src/lib/reader-mode.ts`, from one boolean. M1 replaces it |
| Start and release the player | `url`: an address starts it, `null` releases it. Switching between hybrid and audio-only must keep the address |
| Keep audio running in text-only | keep the address. The audio then never moves the reading place |
| Buttons | `controlsFor(navigator, mode, snapshot)`: phrase or time, and which directions are enabled. Call `step(±1)` for both |
| Play state | `snapshot.wantsPlay`. `playBlocked`: another app holds the audio |
| Time and length | `pendingTarget ?? enginePosition`, `durationSeconds` |
| Highlight | `snapshot.highlight?.position`: an array position |
| Messages | `noticeFor(snapshot)`. Texts exist in both languages |

**Rules**
1. Never call `expo-av` from the reader screen, apart from the audio session setup.
2. Never save progress from a button or a tap while listening; use `onEligiblePosition`.
3. Keep the player in one place when the layout changes. Remounting it starts a new source.

**Files M1 will share with this mission:** `ReaderScreen.tsx`, `AudioPlayerBar.tsx`, `reader-mode.ts`, `i18n/{en,es}.ts`. Build M1
on this branch, not on `main`.
