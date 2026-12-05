#!/bin/sh
for p in '{}' '{"media.cubeb.sandbox":false}'; do node /h/probe-audio.mjs /pwc firefox pulse-null "$p"; done
node /h/probe-audio.mjs /pwc chromium pulse-null; node /h/probe-audio.mjs /pwc webkit pulse-null
