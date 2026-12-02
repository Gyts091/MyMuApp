FROM node:20-bookworm-slim

# Install Python, FFmpeg, dan download yt-dlp langsung
RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    ffmpeg \
    curl \
    && curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package.json dan install dependensi Node
COPY package*.json ./
RUN npm install --production

# Copy sisa file aplikasi
COPY . .

EXPOSE 3001
CMD ["node", "server.js"]
