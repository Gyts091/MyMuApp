FROM node:20-bookworm-slim

# 1. Install Python, FFmpeg, curl, unzip
RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    ffmpeg \
    curl \
    unzip \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# 2. Install Deno (JavaScript Runtime untuk yt-dlp)
RUN curl -fsSL https://deno.land/install.sh | sh \
    && mv /root/.deno/bin/deno /usr/local/bin/deno \
    && chmod +x /usr/local/bin/deno

# 3. Download yt-dlp versi paling baru
RUN curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp

WORKDIR /app

# Copy package.json dan install dependensi Node
COPY package*.json ./
RUN npm install --production

# Copy sisa file aplikasi
COPY . .

EXPOSE 3001
CMD ["node", "server.js"]