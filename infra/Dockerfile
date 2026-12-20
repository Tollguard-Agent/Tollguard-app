FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /opt/tollguard
FROM base AS build
RUN npm install --global --ignore-scripts --no-audit --no-fund pnpm@10.14.0
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN --network=none pnpm build
RUN --network=none CI=true pnpm install --prod --offline --frozen-lockfile --ignore-scripts
FROM base
COPY --from=build /opt/tollguard/ ./
USER node
CMD ["node","apps/api/dist/index.js"]
