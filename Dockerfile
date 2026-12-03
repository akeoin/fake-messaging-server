# Tingg — single image: SMPP + SMTP + HTTP API + inbox UI
# Node 24 LTS (20 is end-of-life and gets no security fixes).
FROM node:24-alpine AS ui-build
WORKDIR /build/ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui/ ./
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    SERVE_UI=true \
    HTTP_PORT=9090 \
    SMPP_PORT=2775 \
    SMTP_PORT=2525

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY app.js ./
COPY api ./api
COPY lib ./lib
COPY server ./server
COPY scripts ./scripts
COPY --from=ui-build /build/ui/dist ./ui/dist

# Unprivileged: files stay root-owned (read-only to the app); ports are all > 1024.
USER node

EXPOSE 9090 2525 2775

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.HTTP_PORT||9090)+'/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "app.js"]
