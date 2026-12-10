# Notice for unavailable synchronization (UX-2)

Show it while `snapshot().synchronization === 'unavailable'`. Do not show it for `uncertain`, which is temporary.

| Platform | Key | ES | EN |
|---|---|---|---|
| Web | `reader.audio.noSyncWarning` (**exists**) | Este libro aún no tiene sincronización texto-audio. El audio se reproduce pero las frases no se resaltarán. | This book doesn't have text-audio sync yet. The audio plays but phrases won't be highlighted. |
| Mobile | `reader.noSyncWarning` (**to add**) | same text | same text |

- Web already shows this copy when a book has no map. An **incompatible** map is also `unavailable`; "aún no tiene" is
  slightly inaccurate there. Proposed neutral copy, for PO approval: *"La sincronización no está disponible en esta
  edición. Puedes seguir escuchando el audio."* / *"Sync isn't available for this edition. You can keep listening to the audio."*
- No i18n file was changed: PR #101 edits the same files, and no reader shows the notice yet. Add both languages on both
  platforms in the integration change, as `CLAUDE.md` requires.
