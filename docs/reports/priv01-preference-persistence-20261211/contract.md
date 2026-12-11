# PRIV-01: preference state and persistence

| # | Rule |
|---|---|
| P-1 | Values come from `GET /users/me` through the app's shared client, for the account signed in when the tab opened. A value the server did not send is not replaced by a default: the tab says it could not load |
| P-2 | Each preference has a confirmed value and, while a change is open, a wished one. Only the confirmed one is ever called saved |
| P-3 | "Saved" requires the server's own answer: for this account (`id`), holding exactly the wished value. A completed request alone is not enough |
| P-4 | Refused (4xx except 408): not saved, and the switch shows the value before |
| P-5 | Error of the server, 408, no connection, an unreadable answer, or no answer within 15 s: the server is asked what it holds. If it holds the wish: saved. If it holds the old value: refused when the server had answered, **unconfirmed** when it had not (that request may still arrive) |
| P-6 | One request at a time per preference. Of several wishes only the newest is sent next; an answer to an older one never ends a newer one. Back at a value the server surely holds, nothing more is sent |
| P-7 | Expired session: renewed once, for the same account only. If that fails, or another account is signed in (also in another tab), nothing of the first person stays on screen and nothing is called saved. The page is not left by itself |
| P-8 | A change is sent with `keepalive`, so that it still arrives if the page is closed |

**Limit.** The server keeps the last change it processes and does not order them. A request without an answer may still arrive after a newer one: the tab then says
"unconfirmed", and reopening shows the truth.
