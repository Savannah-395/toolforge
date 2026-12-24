FROM node:22-bookworm-slim AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY scripts ./scripts
COPY web ./web
COPY tsconfig.json LICENSE ./
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /opt/toolforge
COPY --from=build /build/dist ./dist
COPY examples ./examples
COPY LICENSE ./
ENV NODE_ENV=production TOOLFORGE_CONTAINER=1
USER node
EXPOSE 4173
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4173/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["node", "dist/toolforge.cjs"]
CMD ["studio", "--no-open"]
