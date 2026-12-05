# NEM-027 C/D-4 — TEST-ONLY disposable image: Playwright 1.59.1 + PulseAudio server (null sink only).
# Authorized exception (C/D-4 §1, C4-1). No credentials, no app code, no audio content. Removed after the mission.
FROM mcr.microsoft.com/playwright:v1.59.1-noble
RUN apt-get update -o Acquire::Retries=2 \
 && apt-get install -y --no-install-recommends pulseaudio pulseaudio-utils 2>&1 | tee /pkg-install.log \
 && dpkg-query -W -f='${Package} ${Version} ${Installed-Size}\n' pulseaudio pulseaudio-utils libpulse0 > /pkg-versions.txt \
 && rm -rf /var/lib/apt/lists/*
COPY start-sink.sh /usr/local/bin/start-sink.sh
