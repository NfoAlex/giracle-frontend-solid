# Giracle Solid

Execute `pnpm i` then `pnpm dev` to launch dev-mode.

## Docker / Podman での実行

`Dockerfile` および `compose.yaml` を利用して、`vite preview --host` ベースのコンテナを起動できます。

### Compose で起動（推奨）

必要に応じて `.env.sample` を `.env` にコピーして環境変数を編集した上で起動します。

`compose.yaml` は frontend と nginx を起動します。nginx が公開ポート（既定 80）を受け、`/` を frontend、`/api/`・`/api/ws`・`/api/ext/ws` を `giracle-network` 上の `backend:3000` へ転送します。先にバックエンド（別リポジトリ giracle-backend）の compose で backend を起動し、external ネットワーク `giracle-network` を作成しておいてください。

```sh
# Docker
docker compose up -d --build
docker compose down

# Podman
podman compose up -d --build
podman compose down
```

### 単体でビルド・起動

```sh
# Docker
docker build -t giracle-frontend .
docker run -d --name giracle-frontend -p 4173:4173 \
  -e VITE_CORS_ORIGIN=http://host.docker.internal:3000 \
  -e VITE_PROD_DOMAIN=localhost \
  giracle-frontend

# Podman（--format docker 指定で HEALTHCHECK を保持）
podman build --format docker -t giracle-frontend .
podman run -d --name giracle-frontend -p 4173:4173 \
  -e VITE_CORS_ORIGIN=http://host.docker.internal:3000 \
  -e VITE_PROD_DOMAIN=localhost \
  giracle-frontend
```

### 環境変数

- `VITE_CORS_ORIGIN`: バックエンドの URL（`compose.yaml` のデフォルトは `http://host.docker.internal:3000`。別コンテナ連携時は例: `http://backend:3000`）
- `VITE_PROD_PORT`: 配信ポート（デフォルト: `4173`。非 root 実行のため `1024` 以上のポートを指定）
- `VITE_PROD_DOMAIN`: アクセスを許可するドメイン（独自ドメインやリバースプロキシ経由で利用する場合に指定。`compose.yaml` のデフォルトは `localhost`）
- `NGINX_PORT`: nginx が公開するポート（デフォルト: `80`）

### コンテナ仕様メモ

- `node:26-slim` のマルチステージビルドを採用し、実行時は非 root ユーザー（`node`, UID 1000）および `tini` 経由で起動します。
- `compose.yaml` では `security_opt: [no-new-privileges:true]` と `cap_drop: [ALL]` を有効にしています。

## ToDo
マイルストーン 👇
https://github.com/NfoAlex/giracle-frontend-solid/milestone/1
