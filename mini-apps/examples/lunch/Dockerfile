# Linux CI exports this stage to use the same native pnpm as the image build.
FROM scratch AS pnpm
COPY --from=ghcr.io/pnpm/pnpm:12.8.1@sha256:44cfd11d75b901dc7a83a16812d9134e4bf9d82f6b0eb28af6d666ebbf0fb4fb /opt/pnpm/ /

FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS build
WORKDIR /app
COPY --from=pnpm / /opt/pnpm/
ENV PATH="/opt/pnpm:${PATH}"
COPY package.json pnpm-lock.yaml ./
COPY vendor/*.tgz ./vendor/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
COPY widget ./widget
COPY test ./test
RUN pnpm build:app && mkdir -p /data
COPY --chmod=0555 vendor/wand /wand
RUN /wand inspect --profile >/dev/null

FROM scratch AS runtime
COPY --from=build /wand /wand
COPY --from=build --chown=10001:10001 /app/.wand/app.wand /app.wand
COPY --from=build --chown=10001:10001 /data /data
USER 10001:10001
ENV WAND_DB=/data/lunch.sqlite
EXPOSE 3000
ENTRYPOINT ["/wand", "serve", "/app.wand", "--host", "0.0.0.0"]
