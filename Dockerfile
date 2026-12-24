# The page and the game server in one container:
#   docker build -t euro-monopoly .
#   docker run -p 3001:3001 -v euro-monopoly-saves:/saves euro-monopoly
FROM node:26-slim
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production PORT=3001 SAVES_FOLDER=/saves
VOLUME /saves
EXPOSE 3001
CMD ["npm", "run", "serve"]
