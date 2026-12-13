# syntax=docker/dockerfile:1

# ==========================================
# Stage 1: Builder (依存関係インストール & 本番ビルド)
# ==========================================
FROM docker.io/library/node:26-slim AS builder

# Node 25 以降は Corepack が非同梱のため明示導入（.npmrc コピー前に実行）
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN npm install -g corepack && corepack enable

WORKDIR /app

# 依存マニフェストを先行コピー（pnpm-workspace.yaml の overrides を反映するため必須）
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./

# BuildKit キャッシュマウントで pnpm ストアを再利用
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY . .
RUN pnpm run build

# ==========================================
# Stage 2: Runner (非 root・vite preview 配信)
# ==========================================
FROM docker.io/library/node:26-slim AS runner

# PID 1 シグナル伝播（SIGTERM）およびゾンビプロセス回収用に tini を導入
RUN apt-get update \
    && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    VITE_CORS_ORIGIN=http://localhost:3000 \
    VITE_PROD_PORT=4173 \
    VITE_PROD_DOMAIN=""

WORKDIR /app
RUN chown node:node /app

# 実行に必要な最小限のみコピー
# ※ vite.config.ts が devDependencies (vite-plugin-pwa / vite-plugin-solid) を参照するため node_modules は prune しない
COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/vite.config.ts ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist

USER node

EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.VITE_PROD_PORT || 4173)).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "./node_modules/vite/bin/vite.js", "preview", "--host"]
