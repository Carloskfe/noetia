# PRIV-01: messages

| Key | Español | English |
|---|---|---|
| `saving` | Guardando… | Saving… |
| `saved` (existing) | Guardado | Saved |
| `notSaved` | No se guardó. Sigue activado. Inténtalo de nuevo. *(o: desactivado)* | Not saved. It's still on. Try again. *(or: off)* |
| `unconfirmed` | No pudimos confirmar el cambio. Lo último que sabemos es que está activado. Revísalo o inténtalo de nuevo. | We couldn't confirm the change. The last we know is that it's on. Check it or try again. |
| `loadFailed` | No pudimos cargar tus preferencias de privacidad. | We couldn't load your privacy preferences. |
| `retry` | Intentar de nuevo | Try again |
| `sessionEnded` | Tu sesión terminó o cambió. Si tenías un cambio sin confirmar, revísalo cuando vuelvas a entrar. | Your session ended or changed. If you had an unconfirmed change, check it when you sign in again. |
| `signIn` | Iniciar sesión | Sign in |

Both languages are checked for every key by the existing parity test, and the switch's state words by `PrivacyTab.spec.tsx`. Wording needs the PO.
Also worth a look by PA: the insights description promises an opt-out "de todos los análisis", which nothing does today (§1, E-1, E-3).
