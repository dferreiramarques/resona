# RESONA — static site for Railway (or any Docker host).
# Caddy serves the files; Railway provides HTTPS at its edge (needed for the microphone).
FROM caddy:2.8-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY index.html resona.html capture-worklet.js schillinger.js resposta.js offline.js privacy.html manifest.json sw.js icon-192.png icon-512.png icon-maskable.png handheld-synth.png handheld-tv.jpg /srv/
