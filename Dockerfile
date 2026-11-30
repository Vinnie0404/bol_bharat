FROM node:22-alpine

WORKDIR /srv
COPY server/ ./server/
COPY app/ ./app/

ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "server/server.js"]
