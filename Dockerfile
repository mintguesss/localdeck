# LocalDeck in a container (Linux hosts).
#
#   docker run -d --name localdeck --network host --pid host -e LOCALDECK_HOST=127.0.0.1 \
#     --gpus all -v localdeck:/data -v /var/run/docker.sock:/var/run/docker.sock:ro \
#     ghcr.io/mintguesss/localdeck
#
# --network host and --pid host let it see the host's ports and processes;
# --gpus all (NVIDIA Container Toolkit) gives it nvidia-smi. The first start
# writes /data/config.json with a fresh login token: `docker logs localdeck`.
# Try it without any of that: docker run --rm -p 8899:8899 ghcr.io/mintguesss/localdeck demo
FROM node:24-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends iproute2 procps git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY web ./web
COPY clients ./clients
COPY scripts ./scripts
COPY config.example.json README.md LICENSE ./

ENV LOCALDECK_CONFIG=/data/config.json \
    LOCALDECK_HOST=0.0.0.0 \
    LOCALDECK_PORT=8800 \
    NODE_ENV=production
VOLUME /data
EXPOSE 8800
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fsS "http://127.0.0.1:${LOCALDECK_PORT}/api/health" || exit 1

ENTRYPOINT ["node", "bin/localdeck.js"]
CMD ["serve"]
