# Linux CI exports this stage to use the same native pnpm as the image build.
FROM scratch AS pnpm
COPY --from=ghcr.io/pnpm/pnpm:12.8.1@sha256:44cfd11d75b901dc7a83a16812d9134e4bf9d82f6b0eb28af6d666ebbf0fb4fb /opt/pnpm/ /

FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS node-base
FROM node-base AS build
WORKDIR /app
COPY --from=pnpm / /opt/pnpm/
ENV PATH="/opt/pnpm:${PATH}"
COPY package.json pnpm-lock.yaml ./
COPY vendor ./vendor
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 WAND_STANDALONE=1
RUN pnpm build

FROM node-base AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 WAND_LUNCH_DB=/data/lunch.sqlite
ENV HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/.wand ./.wand
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "server.js"]
