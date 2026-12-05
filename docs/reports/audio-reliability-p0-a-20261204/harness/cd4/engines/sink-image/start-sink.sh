#!/bin/sh
# Start a per-container, unprivileged PulseAudio with ONLY a null sink, then exec the given command.
export XDG_RUNTIME_DIR=/tmp/xdg; mkdir -p "$XDG_RUNTIME_DIR"; chmod 700 "$XDG_RUNTIME_DIR"
pulseaudio --daemonize=yes --exit-idle-time=-1 --disallow-exit -n \
  --load="module-native-protocol-unix" --load="module-null-sink sink_name=nullsink rate=44100" --load="module-always-sink" \
  --log-target=file:/tmp/pulse.log || { echo "pulseaudio failed"; cat /tmp/pulse.log; exit 4; }
for i in 1 2 3 4 5 6 7 8 9 10; do pactl info >/dev/null 2>&1 && break; sleep 0.3; done
pactl set-default-sink nullsink
exec "$@"
