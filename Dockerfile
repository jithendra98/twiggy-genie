FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV HOST=0.0.0.0 PORT=3030
RUN mkdir -p /app/.local && chown node:node /app/.local
USER node
EXPOSE 3030
CMD ["npm","start"]
