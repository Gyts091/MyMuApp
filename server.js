const express = require("express");
const { spawn } = require("child_process");
const fs = require("fs");

const app = express();
app.use(express.static("public"));

// --- TRIK COOKIES OTOMATIS DARI ENV VAR ---
const cookiePath = '/tmp/cookies.txt';
if (process.env.YT_COOKIES) {
  fs.writeFileSync(cookiePath, process.env.YT_COOKIES);
  console.log("✅ Cookies berhasil dibuat dari Environment Variable");
}

/* ====================== CACHE ====================== */
const searchCache = new Map();
const streamCache = new Map();
const SEARCH_TTL = 5 * 60 * 1000;
const STREAM_TTL = 30 * 60 * 1000;

function cacheSet(map, key, val, max = 200) {
  if (map.size >= max) map.delete(map.keys().next().value);
  map.set(key, val);
}

/* ====================== YT-DLP HELPERS ====================== */
function ytSearch(query, limit = 20) {
  return new Promise((resolve, reject) => {
    // 1. Cek apakah user ngetik kata kunci album/playlist
    const isAlbumSearch = /album|playlist|full|mix|compilation|nonstop|kumpulan/i.test(query);
    
    // Kalau nyari album, ambil lebih banyak data (30) buat cadangan. Kalau lagu biasa, ambil 20 aja.
    const fetchLimit = isAlbumSearch ? 30 : 20; 

    const args = [
      "--flat-playlist", 
      "--dump-json", 
      "--no-warnings",
      "--remote-components", "ejs:github"
    ];
    if (fs.existsSync(cookiePath)) args.push("--cookies", cookiePath);
    args.push(`ytsearch${fetchLimit}:${query}`);

    const proc = spawn("/usr/local/bin/yt-dlp", args);

    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (err += d));

    const timeout = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("yt-dlp search timeout"));
    }, 30000);

    proc.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(err.trim() || "yt-dlp failed"));
      
      try {
        let results = out.trim().split("\n").filter(Boolean).map((line) => {
          const v = JSON.parse(line);
          return {
            title: v.title || "Unknown",
            artist: v.channel || v.uploader || "Unknown",
            thumbnail: v.thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
            videoId: v.id,
            duration: v.duration || 0, // Ambil durasi dalam detik (angka)
            duration_string: v.duration_string || "",
          };
        });

        // 2. FILTER DURASI
        if (!isAlbumSearch) {
          // Kalau nyari lagu biasa, buang video yang durasinya > 10 menit (600 detik)
          results = results.filter(v => v.duration > 0 && v.duration < 600);
        }

        // 3. Batasi hasil akhir maksimal 20 item
        resolve(results.slice(0, 20));
        
      } catch (e) { reject(e); }
    });
    proc.on("error", reject);
  });
}

function ytStreamUrl(videoId) {
  return new Promise((resolve, reject) => {
    const args = [
      "-f", "ba[abr<=128]/ba/b", // <-- Ambil Best Audio, atau Best (video+audio) kalau audio murni ga ada
      "-g",
      "--no-warnings",
      "--js-runtimes", "deno",             
      "--remote-components", "ejs:github" 
      // <-- BARIS web_safari KITA HAPUS
    ];
    if (fs.existsSync(cookiePath)) args.push("--cookies", cookiePath);
    args.push(`https://www.youtube.com/watch?v=${videoId}`);

    const proc = spawn("/usr/local/bin/yt-dlp", args);

    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (err += d));

    const timeout = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("yt-dlp stream timeout"));
    }, 30000); // 30 detik

    proc.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(err.trim() || "yt-dlp failed"));
      
      // Ambil baris pertama (URL)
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

  const cached = searchCache.get(q);
  if (cached && Date.now() - cached.ts < SEARCH_TTL) return res.json(cached.data);

  try {
    const data = await ytSearch(q, 20);
    cacheSet(searchCache, q, { data, ts: Date.now() });
    res.json(data);
  } catch (e) {
    console.error("[search]", e.message);
    res.status(500).json({ error: "Search failed: " + e.message });
  }
});

/* ====================== /stream/:id ====================== */
app.get("/stream/:id", async (req, res) => {
  const { id } = req.params;
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return res.status(400).json({ error: "Invalid videoId" });

  try {
    let url;
    const cached = streamCache.get(id);
    if (cached && Date.now() - cached.ts < STREAM_TTL) {
      url = cached.url;
    } else {
      url = await ytStreamUrl(id);
      cacheSet(streamCache, id, { url, ts: Date.now() });
    }

    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    };
    if (req.headers.range) headers["Range"] = req.headers.range;

    const upstream = await fetch(url, { headers });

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
    if (!res.headersSent) res.status(500).json({ error: "Audio error: " + e.message });
  }
});

async function pipeResponse(upstream, res, req) {
  res.status(upstream.status);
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
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🎵 Mymu server on port ${PORT}`);
});