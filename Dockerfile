# picks-studio — zero-dependency Node.js app, FFmpeg for the render step.
# Node 20 on Alpine; ffmpeg is installed in the image so
# POST /api/drafts/:id/render works inside the container exactly as
# it does on the host. Runs as the non-root `node` user.
FROM node:20-alpine

# FFmpeg (system binary — the app shells out to it; there are no npm
# dependencies to install, so no `npm install` step is needed).
RUN apk add --no-cache ffmpeg

WORKDIR /app

# Only the app: package.json (scripts + metadata), source, UI, and
# the example seed data the collectors read. Runtime state
# (data/state.json, data/brains.json, renders) lives in the /app/data
# volume, never in the image. .dockerignore keeps git history,
# node_modules and runtime state out of the build context.
COPY package.json ./
COPY src/ ./src/
COPY public/ ./public/
COPY data/seed-reels.json data/seed-youtube.json data/seed-news.json data/seed-reddit.json ./data/

# The data dir must be writable by the non-root user (state, brains,
# connections and renders are written there at runtime; a named
# volume mounted on /app/data inherits this ownership on first use).
RUN mkdir -p /app/data && chown -R node:node /app

USER node

ENV PORT=3000
EXPOSE 3000

# No dependencies: `npm start` just runs `node src/server.js`.
CMD ["npm", "start"]
