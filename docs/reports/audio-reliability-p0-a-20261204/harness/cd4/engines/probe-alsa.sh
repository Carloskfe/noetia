#!/bin/sh
# runs INSIDE the disposable container: ALSA default -> built-in null PCM (no package, no host audio)
printf 'pcm.!default { type null }\nctl.!default { type hw card 0 }\n' > /tmp/.asoundrc
for p in '{}' '{"media.cubeb.backend":"alsa"}' '{"media.cubeb.backend":"alsa","media.cubeb.sandbox":false}'; do node /h/probe-audio.mjs /pwc firefox alsa-null "$p"; done
node /h/probe-audio.mjs /pwc chromium alsa-null; node /h/probe-audio.mjs /pwc webkit alsa-null
