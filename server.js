const express = require("express");
const { spawn } = require("child_process");

const app = express();
app.use(express.static("public"));

/* ====================== CACHE ====================== */
const searchCache = new Map();
const streamCache = new Map();

const SEARCH_TTL = 5 * 60 * 1000;      // 5 menit
const STREAM_TTL = 60 * 60 * 1000;     // 1 jam

function cacheSet(map, key, val, max = 200) {
  if (map.size >= max) map.delete(map.keys().next().value);
  map.set(key, val);
}

/* ====================== YT-DLP HELPERS ====================== */
function ytSearch(query, limit = 20) {
  return new Promise((resolve, reject) => {
    const proc = spawn("yt-dlp", [
      "--flat-playlist",
      "--dump-json",
      "--no-warnings",
      `ytsearch${limit}:${query}`,
    ]);

    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (err += d));

    const timeout = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("yt-dlp search timeout"));
    }, 20000);

    proc.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(err.trim() || "yt-dlp failed"));
      try {
        const results = out.trim().split("\n").filter(Boolean).map((line) => {
          const v = JSON.parse(line);
          return {
            title: v.title || "Unknown",
            artist: v.channel || v.uploader || "Unknown",
            thumbnail:
              v.thumbnails?.at(-1)?.url ||
              `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
            videoId: v.id,
            duration: v.duration_string || "",
          };
        });
        resolve(results);
      } catch (e) { reject(e); }
    });

    proc.on("error", reject);
  });
}

function ytStreamUrl(videoId) {
  return new Promise((resolve, reject) => {
    // Prioritaskan m4a (Safari friendly), fallback webm
    const proc = spawn("yt-dlp", [
      "-f", "bestaudio[ext=m4a]/bestaudio",
      "-g",
      "--no-warnings",
      `https://www.youtube.com/watch?v=${videoId}`,
    ]);

    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (err += d));

    const timeout = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("yt-dlp stream timeout"));
    }, 20000);

    proc.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(err.trim() || "yt-dlp failed"));
      const url = out.trim().split("\n")[0];
      if (!url) return reject(new Error("No stream URL"));
      resolve(url);
    });

    proc.on("error", reject);
  });
}

/* ====================== /search ====================== */
app.get("/search", async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.status(400).json({ error: "Missing query" });
  if (q.length > 200) return res.status(400).json({ error: "Query too long" });

  const cached = searchCache.get(q);
  if (cached && Date.now() - cached.ts < SEARCH_TTL) {
    return res.json(cached.data);
  }

  try {
    const data = await ytSearch(q, 20);
    cacheSet(searchCache, q, { data, ts: Date.now() });
    res.json(data);
  } catch (e) {
    console.error("[search]", e.message);
    res.status(500).json({ error: "Search failed" });
  }
});

/* ====================== /stream/:id ====================== */
app.get("/stream/:id", async (req, res) => {
  const { id } = req.params;
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
    return res.status(400).json({ error: "Invalid videoId" });
  }

  try {
    // Ambil URL langsung (cached)
    let url;
    const cached = streamCache.get(id);
    if (cached && Date.now() - cached.ts < STREAM_TTL) {
      url = cached.url;
    } else {
      url = await ytStreamUrl(id);
      cacheSet(streamCache, id, { url, ts: Date.now() });
    }

    // Proxy request dgn Range passthrough
    const headers = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    };
    if (req.headers.range) headers["Range"] = req.headers.range;

    const upstream = await fetch(url, { headers });

    // Kalau upstream balikin 403 (URL expired), clear cache & retry sekali
    if (upstream.status === 403) {
      streamCache.delete(id);
      const fresh = await ytStreamUrl(id);
      cacheSet(streamCache, id, { url: fresh, ts: Date.now() });
      const retry = await fetch(fresh, { headers });
      return pipeResponse(retry, res, req);
    }

    return pipeResponse(upstream, res, req);

  } catch (e) {
    console.error("[stream]", e.message);
    if (!res.headersSent) res.status(500).json({ error: "Audio error" });
  }
});

/* ====================== RESPONSE PIPE ====================== */
async function pipeResponse(upstream, res, req) {
  res.status(upstream.status);

  // CORS biar Web Audio API bisa akses
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Accept-Ranges", "bytes");

  ["content-type", "content-length", "content-range"].forEach((h) => {
    const v = upstream.headers.get(h);
    if (v) res.setHeader(h, v);
  });

  if (!upstream.body) return res.end();

  const reader = upstream.body.getReader();
  const pump = async () => {
    try {
      const { done, value } = await reader.read();
      if (done) return res.end();
      if (!res.write(Buffer.from(value))) res.once("drain", pump);
      else pump();
    } catch { res.end(); }
  };

  req.on("close", () => reader.cancel().catch(() => {}));
  pump();
}

/* ====================== START ====================== */
app.listen(3001, () => {
  console.log("🎵 Mymu server on http://localhost:3001");
});