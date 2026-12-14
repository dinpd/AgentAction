# syntax=docker/dockerfile:1
# Self-hosted AgentAction MCP server over stdio. The build reuses the public checker's code in ../console/src,
# so build from the repository root:
#
#   docker build -f mcp-server/Dockerfile -t agentaction-mcp .
#   docker run -i --rm -e AGENTACTION_GATEWAY_URL=https://your-gateway.example.com agentaction-mcp
#
# stdio needs an open stdin (-i). Do not add -t.
FROM node:22-alpine AS build
WORKDIR /repo
COPY mcp-server/package.json mcp-server/package-lock.json mcp-server/
RUN cd mcp-server && npm ci
COPY console/src console/src
COPY mcp-server mcp-server
RUN cd mcp-server && npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY mcp-server/package.json mcp-server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /repo/mcp-server/dist ./dist
USER node
ENTRYPOINT ["node", "dist/stdio.js"]
