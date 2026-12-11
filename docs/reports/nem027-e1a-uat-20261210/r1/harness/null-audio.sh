#!/usr/bin/env bash
# Private, disposable audio server with a null output, for engines that refuse to play without a device.
# Uses the PipeWire already installed on this machine. Own runtime and config directories, hardware
# monitoring off, no D-Bus: it cannot see or affect the desktop session or any sound device.
# usage: null-audio.sh <empty private dir>   (prints the PIDs; kill them to stop)
set -euo pipefail
D="$1"; mkdir -p "$D/run" "$D/cfg/pipewire/pipewire.conf.d" "$D/cfg/wireplumber/wireplumber.conf.d" "$D/state"; chmod 700 "$D/run"
cat > "$D/cfg/pipewire/pipewire.conf.d/null.conf" <<'C'
context.objects = [ { factory = adapter args = { factory.name = support.null-audio-sink node.name = nullsink
  media.class = Audio/Sink object.linger = true audio.position = [ FL FR ] audio.rate = 48000 } } ]
C
cat > "$D/cfg/wireplumber/wireplumber.conf.d/no-hardware.conf" <<'C'
wireplumber.profiles = { main = { hardware.audio = disabled hardware.bluetooth = disabled hardware.video-capture = disabled
  monitor.alsa = disabled monitor.alsa-midi = disabled monitor.bluez = disabled monitor.bluez-midi = disabled monitor.v4l2 = disabled
  monitor.libcamera = disabled support.reserve-device = disabled support.portal-permissionstore = disabled } }
C
run() { env -i PATH="$PATH" HOME="$D" XDG_RUNTIME_DIR="$D/run" XDG_CONFIG_HOME="$D/cfg" XDG_STATE_HOME="$D/state" "$@" >>"$D/log" 2>&1 & echo $!; }
run pipewire; sleep 0.7; run wireplumber; sleep 0.7; run pipewire-pulse
for _ in $(seq 20); do [ -S "$D/run/pulse/native" ] && exit 0; sleep 0.2; done
echo "no pulse socket" >&2; exit 4
