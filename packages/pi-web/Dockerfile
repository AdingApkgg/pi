# syntax=docker/dockerfile:1.7
###############################################################################
# pi-web image — builds the web UI, then runs it on top of the omp base image.
#
# The base carries Bun, the compiled pi_natives addon and the installed omp
# workspace. Build it from this repository first:
#
#   docker build -t oh-my-pi/pi:dev .
#   docker build -f packages/pi-web/Dockerfile -t pi-web .
#
# Run:
#   docker run --rm -p 8192:8192 \
#     -e PI_WEB_PASSWORD=change-me -e PI_WEB_HOSTNAME=pi.example.com \
#     -v omp-agent:/work/home/.omp/agent -v "$PWD":/workspace pi-web
###############################################################################

ARG BUN_VERSION=1.4.5
ARG PI_BASE=oh-my-pi/pi:dev

############################
# 1) web-builder — install the workspace and build pi-web
############################
FROM oven/bun:${BUN_VERSION}-slim AS web-builder
WORKDIR /pi
ENV BUN_INSTALL_CACHE_DIR=/tmp/bun-cache

# Layer 0 — manifests only, so source edits never re-resolve the lockfile.
COPY package.json bun.lock bunfig.toml tsconfig.base.json tsconfig.json ./
COPY patches/*.patch ./patches/
COPY packages/*/package.json ./
COPY python/robomp/web/package.json ./python/robomp/web/package.json
RUN bun install --frozen-lockfile --ignore-scripts

# node-pty ships prebuilt N-API binaries; the post-install script only builds
# from source when no prebuild matches.
RUN cd node_modules/node-pty && ls prebuilds || bun scripts/post-install.js

COPY . /pi/
RUN bun --cwd=packages/pi-web run build && \
    rm -rf packages/pi-web/.react-router packages/pi-web/node_modules/.cache

############################
# 2) runtime — omp base + the built pi-web package
############################
FROM ${PI_BASE} AS runtime
ARG PI_BASE
WORKDIR /work/pi/packages/pi-web
COPY --from=web-builder /pi/packages/pi-web/package.json ./
COPY --from=web-builder /pi/packages/pi-web/bin ./bin
COPY --from=web-builder /pi/packages/pi-web/build ./build
COPY --from=web-builder /pi/packages/pi-web/src ./src
COPY --from=web-builder /pi/packages/pi-web/node_modules/node-pty /work/pi/node_modules/node-pty
RUN ln -sf /work/pi/packages/pi-web/bin/pi-web.js /usr/local/bin/pi-web

ENV PI_WEB_HOST=0.0.0.0 \
    PORT=8192 \
    HOME=/work/home
RUN mkdir -p /work/home/.omp/agent /workspace
VOLUME ["/work/home/.omp/agent", "/workspace"]
EXPOSE 8192
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT ?? 8192) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["bun", "build/server/index.js"]
