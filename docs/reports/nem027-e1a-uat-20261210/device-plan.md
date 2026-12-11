# Minimum plan for real phones

Nothing here is authorized yet. It needs an installable test build (EAS, or a local development build), which is a separate decision.

**Devices:** one iPhone and one Android phone in normal use; if possible also an older Android, for the load test. Headphones with and without cable.
**Version:** the commit accepted by PA. **Interface:** a test interface without production data, reachable from the phone. The local
demonstration answers on this computer only, so it cannot serve a phone as it is.

| # | Test | Both systems | Stops a release |
|---|---|---|---|
| P-1 | Reading, Active Listening and Audio only: open, play, change, close | ✔ | yes |
| P-2 | Every return from reading asks where to start; each answer starts there | ✔ | yes |
| P-3 | Two phrases back and forward, across a chapter, pressed quickly; ten seconds in Audio only | ✔ | yes |
| P-4 | Five speeds, 5 minutes each: highlight and voice stay together | ✔ | yes |
| P-5 | Locked screen and background, 15 minutes; buttons on the locked screen and on headphones | ✔ | yes |
| P-6 | A call, another app's audio, headphones removed | ✔ | yes |
| P-7 | Network lost and regained while playing; flight mode with a downloaded book; resume on a slow network (**K-2**) | ✔ | yes |
| P-8 | The saved place after closing the app, after a restart, and after changing account on the same phone | ✔ | yes |
| P-9 | A long book on the older phone: scrolling while the audio follows, no jump back | Android | yes |
| P-10 | VoiceOver and TalkBack: modes, the question, position bar | ✔ | PO decides |
| P-11 | Large text, narrow screen | ✔ | PO decides |
| P-12 | **Measured:** where the audio lands after a jump, against the highlight, without the old 250 ms offset, for the real MP3 files | ✔ | yes |

P-1 to P-11 take about two hours per phone. P-12 is a measurement with its own method, not an impression. Safari on a Mac and on an iPhone also needs P-1 to P-4 and P-12 for the web reader.
