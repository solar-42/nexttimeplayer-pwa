FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8789

COPY server.mjs ./
USER node

EXPOSE 8789

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8789/__health >/dev/null || exit 1

CMD ["node", "server.mjs"]
