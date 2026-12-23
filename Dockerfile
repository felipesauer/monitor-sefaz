# Imagem única que builda o monorepo e serve a API (com o dashboard embutido).
FROM node:22-alpine AS build
WORKDIR /app

# Fixa a versão do pnpm definida no package.json.
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate

# Manifests primeiro para aproveitar cache de instalação.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/catalog/package.json packages/catalog/
COPY packages/core/package.json packages/core/
COPY packages/contracts/package.json packages/contracts/
# Inclui as dependências do notifier usadas pela API.
COPY packages/notifier/package.json packages/notifier/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

# Código e build do front (apps/web/dist é servido pela API).
COPY . .
# Usa a API local como fonte de dados ao vivo.
ARG VITE_API_BASE_URL=/
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN pnpm --filter @monitor-sefaz/web build

# ---- Runtime ----
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Copia o monorepo (com apps/web/dist). A API roda via tsx, resolvendo os
# pacotes de workspace direto do TypeScript, sem bundle, o que preserva o
# monkey-patch do axios-cookiejar-support usado no scraping da SEFAZ.
COPY --from=build /app ./

EXPOSE 3333
WORKDIR /app/apps/api

# Sem root: a API só lê os próprios arquivos, que continuam do root.
USER node

# Para o Docker e os painéis verem quando a API para de responder ou perde o Redis,
# sem o qual ela não tem o que servir.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-3333}/api/v1/ready" || exit 1

# Direto no node, sem o pnpm no meio: o SIGTERM do `docker stop` chega à API, que
# encerra na hora, e nada precisa ser baixado para subir (#300).
CMD ["node", "--import", "tsx", "src/server.ts"]
