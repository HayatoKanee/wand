# Run pnpm verify first. Deploy the same bundle that passed the checks.
FROM scratch AS storage
WORKDIR /data

FROM scratch
COPY --from=storage --chown=10001:10001 /data /data
COPY --chmod=0555 vendor/wand /wand
COPY --chown=10001:10001 .wand/app.wand /app.wand
USER 10001:10001
ENV WAND_DB=/data/app.sqlite
EXPOSE 3000
ENTRYPOINT ["/wand", "serve", "/app.wand", "--host", "0.0.0.0"]
