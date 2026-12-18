# Browser version: serves the UI and relays to the streamer.
# docker build -t streammagic-web . && docker run -d --network host -e SMD_DEVICE=10.0.20.12 streammagic-web
FROM node:22-alpine AS build
WORKDIR /src
COPY . .
RUN npm ci && npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /src/apps/ui/dist ./ui
COPY --from=build /src/apps/relay ./relay
RUN cd relay && rm -rf node_modules test && npm install --omit=dev --no-audit --no-fund
ENV SMD_STATIC=/app/ui HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node", "relay/server.js"]
