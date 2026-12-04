/* ========== ELEMENTS ========== */
// Views
const viewBrowse = document.getElementById("viewBrowse");
const viewPlayer = document.getElementById("viewPlayer");
const viewFavorites = document.getElementById("viewFavorites");
const viewLyrics = document.getElementById("viewLyrics");
const viewEq = document.getElementById("viewEq");
const miniBar = document.getElementById("miniBar");
const audio = document.getElementById("audio");

// Browse & Search
const searchBtn = document.getElementById("searchBtn");
const searchInput = document.getElementById("searchInput");
const songsDiv = document.getElementById("songs");
const themeToggle = document.getElementById("themeToggle");

// Mini Player
const cover = document.getElementById("cover");
const titleEl = document.getElementById("title");
const artistEl = document.getElementById("artist");
const miniPlay = document.getElementById("miniPlay");
const miniNext = document.getElementById("miniNext");
const favBtnMini = document.getElementById("favBtnMini");

// Main Player
const coverLg = document.getElementById("coverLg");
const titleLg = document.getElementById("titleLg");
const artistLg = document.getElementById("artistLg");
const playBtnLg = document.getElementById("playBtnLg");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const shuffleBtn = document.getElementById("shuffleBtn");
const repeatBtn = document.getElementById("repeatBtn");
const muteBtn = document.getElementById("muteBtn");
const volumeSl = document.getElementById("volumeSlider");
const backBtn = document.getElementById("backBtn");
const coverWrap = document.querySelector(".cover-wrap");

// Progress
const progressCont = document.getElementById("progressContainer");
const progressBar = document.getElementById("progressBarLg");
const curTimeEl = document.getElementById("currentTimeLg");
const durEl = document.getElementById("durationLg");

// Up Next & Blur
const upnextList = document.getElementById("upnextList");
const bgBlur = document.getElementById("bgBlur");

// Favorit
const openFavBtn = document.getElementById("openFavBtn");
const backFromFavBtn = document.getElementById("backFromFavBtn");
const favList = document.getElementById("favList");
const favBtnLg = document.getElementById("favBtnLg");

// Lirik
const openLyricsBtn = document.getElementById("openLyricsBtn");
const backFromLyricsBtn = document.getElementById("backFromLyricsBtn");
const coverLyrics = document.getElementById("coverLyrics");
const titleLyrics = document.getElementById("titleLyrics");
const artistLyrics = document.getElementById("artistLyrics");
const lyricsText = document.getElementById("lyricsText");

// Fitur Baru (Share, Sleep, EQ)
const shareBtn = document.getElementById("shareBtn");
const sleepBtn = document.getElementById("sleepBtn");
const sleepModal = document.getElementById("sleepModal");
const openEqBtn = document.getElementById("openEqBtn");
const backFromEqBtn = document.getElementById("backFromEqBtn");
const bassSlider = document.getElementById("bassSlider");
const trebleSlider = document.getElementById("trebleSlider");

// Visualizer
const canvas = document.getElementById("visualizer");
const ctx = canvas.getContext("2d");

/* ========== STATE ========== */
let queue = [];
let currentIndex = -1;
let shuffle = false;
let repeatMode = 0;
let lastVolume = 1;
let searchAbort = null;
let isSeeking = false;
let lyricsCache = {};
let sleepTimeout = null;

// Audio API (Visualizer & EQ)
let audioCtx, analyser, sourceNode, dataArray, bassFilter, trebleFilter;

// Local Storage Data
let favorites = JSON.parse(localStorage.getItem("mymu_favs") || "[]");
let recentPlays = JSON.parse(localStorage.getItem("mymu_history") || "[]");

audio.volume = 1;

/* ========== HELPERS ========== */
const fmtTime = (s) => {
  if (!isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
};

const escapeHTML = (str = "") =>
  String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const safeUrl = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch { return ""; }
};

function toast(msg) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast"; t.className = "toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 2200);
}

/* ========== NAVIGATION ========== */
function showView(name) {
  viewBrowse.classList.toggle("active", name === "browse");
  viewPlayer.classList.toggle("active", name === "player");
  viewFavorites.classList.toggle("active", name === "favorites");
  viewLyrics.classList.toggle("active", name === "lyrics");
  viewEq.classList.toggle("active", name === "eq");

  if (name === "browse" || name === "favorites") window.scrollTo({ top: 0 });
  if (name === "favorites") renderFavorites();
  if (name === "eq") initVisualizer(); // Pancing agar AudioContext nyala pas buka EQ
  
  updateMiniBar();
}

function updateMiniBar() {
  const hasSong = queue.length > 0 && currentIndex >= 0;
  const onPlayerOrLyrics = viewPlayer.classList.contains("active") || viewLyrics.classList.contains("active") || viewEq.classList.contains("active");
  miniBar.classList.toggle("hidden", !hasSong || onPlayerOrLyrics);
}

backBtn.onclick = () => showView("browse");
backFromFavBtn.onclick = () => showView("browse");
backFromLyricsBtn.onclick = () => showView("player");
backFromEqBtn.onclick = () => showView("player");
openFavBtn.onclick = () => showView("favorites");
openLyricsBtn.onclick = () => {
  if (currentIndex === -1) return toast("Puter lagu dulu!");
  const song = queue[currentIndex];
  titleLyrics.textContent = song.title;
  artistLyrics.textContent = song.artist;
  coverLyrics.src = safeUrl(song.thumbnail) || "";
  loadLyrics(song.title, song.artist);
  showView("lyrics");
};

/* ========== SEARCH ========== */
searchBtn.onclick = doSearch;
searchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });

async function doSearch() {
  const q = searchInput.value.trim();
  if (!q) return;

  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();

  songsDiv.innerHTML = `<div class="empty"><span class="empty-emoji">🔍</span>Mencari "${escapeHTML(q)}"...</div>`;

  try {
    const res = await fetch(`/search?q=${encodeURIComponent(q)}`, { signal: searchAbort.signal });
    if (!res.ok) throw new Error(`Search gagal`);

    const songs = await res.json();
    songsDiv.innerHTML = "";

    if (!Array.isArray(songs) || songs.length === 0) {
      songsDiv.innerHTML = `<div class="empty"><span class="empty-emoji">👻</span>Nggak ada hasil buat "${escapeHTML(q)}"</div>`;
      return;
    }

    songs.forEach((song) => {
      const div = document.createElement("div");
      div.className = "song";
      div.innerHTML = `
        <img src="${escapeHTML(safeUrl(song.thumbnail) || "")}" alt="" loading="lazy">
        <div class="meta">
          <h3>${escapeHTML(song.title || "Unknown")}</h3>
          <p>${escapeHTML(song.artist || "Unknown")} • ${song.duration_string}</p>
        </div>
        <button class="add-btn" title="Tambah ke antrian">+</button>
      `;

      div.onclick = () => {
        const idx = queue.findIndex((s) => s.videoId === song.videoId);
        if (idx >= 0) { playSong(idx); showView("player"); return; }
        queue.push(song);
        updateQueue();
        playSong(queue.length - 1);
        showView("player");
      };

      div.querySelector(".add-btn").onclick = (e) => {
        e.stopPropagation();
        if (queue.some((s) => s.videoId === song.videoId)) return toast("Lagu udah ada di antrian");
        queue.push(song);
        updateQueue();
        toast(`+ ${song.title}`);
      };

      songsDiv.appendChild(div);
    });
  } catch (err) {
    if (err.name === "AbortError") return;
    songsDiv.innerHTML = `<div class="empty"><span class="empty-emoji">😵</span>Error: ${escapeHTML(err.message)}</div>`;
  }
}

/* ========== PLAYER CORE ========== */
async function playSong(index) {
  if (index < 0 || index >= queue.length) return;
  currentIndex = index;
  const song = queue[index];

  initVisualizer();
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();

  audio.src = `/stream/${song.videoId}`;
  const thumb = safeUrl(song.thumbnail) || "";

  cover.src = thumb;
  coverLg.src = thumb;
  titleEl.textContent = song.title || "Unknown";
  artistEl.textContent = song.artist || "---";
  titleLg.textContent = song.title || "Unknown";
  artistLg.textContent = song.artist || "---";
  bgBlur.style.backgroundImage = thumb ? `url(${thumb})` : "";

  updateQueue();
  updateFavUI(song);
  updateMediaSession(song);
  trackHistory(song);
  loadLyrics(song.title, song.artist);

  try {
    await audio.play();
    setPlayIcons(true);
  } catch {
    setPlayIcons(false);
    toast("Gagal memutar lagu, klik play manual.");
  }
}

function setPlayIcons(playing) {
  playBtnLg.innerText = playing ? "⏸" : "▶";
  miniPlay.innerText = playing ? "⏸" : "▶";
}

function updateQueue() {
  if (queue.length > 0 && currentIndex >= 0) {
    const song = queue[currentIndex];
    titleEl.textContent = song.title || "Unknown";
    artistEl.textContent = song.artist || "---";
    if (!cover.src || cover.src === window.location.href) cover.src = safeUrl(song.thumbnail) || "";
  }
  updateMiniBar();
  renderUpNext();
}

function renderUpNext() {
  upnextList.innerHTML = "";
  if (queue.length === 0) {
    upnextList.innerHTML = `<p class="upnext-empty">Antrian kosong. Tambah lagu pakai tombol + di daftar lagu.</p>`;
    return;
  }

  queue.forEach((song, i) => {
    const item = document.createElement("div");
    item.className = "upnext-item" + (i === currentIndex ? " active" : "");
    const removeBtn = i !== currentIndex ? `<button class="upnext-remove" title="Hapus">✕</button>` : "";

    item.innerHTML = `
      <img src="${escapeHTML(safeUrl(song.thumbnail) || "")}" alt="">
      <div style="flex:1;min-width:0">
        <h4>${escapeHTML(song.title)}</h4>
        <p>${escapeHTML(song.artist)}</p>
      </div>
      ${removeBtn}
    `;
    
    item.onclick = () => playSong(i);
    if (removeBtn) {
      item.querySelector(".upnext-remove").onclick = (e) => {
        e.stopPropagation();
        removeFromQueue(i);
      };
    }
    upnextList.appendChild(item);
  });
}

function removeFromQueue(index) {
  if (index === currentIndex) return toast("Nggak bisa hapus lagu yang lagi diputar");
  queue.splice(index, 1);
  if (index < currentIndex) currentIndex--;
  updateQueue();
  toast("Lagu dihapus dari antrian");
}

function nextTrack(auto = false) {
  if (queue.length === 0) return;
  if (repeatMode === 2 && auto) {
    audio.currentTime = 0; audio.play(); return;
  }
  if (shuffle && queue.length > 1) {
    let r;
    do { r = Math.floor(Math.random() * queue.length); } while (r === currentIndex);
    return playSong(r);
  }
  if (currentIndex < queue.length - 1) playSong(currentIndex + 1);
  else if (repeatMode === 1) playSong(0);
}

function prevTrack() {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  if (currentIndex > 0) playSong(currentIndex - 1);
  else if (repeatMode === 1 && queue.length > 0) playSong(queue.length - 1);
}

/* ========== CONTROLS ========== */
function togglePlay() {
  if (!audio.src) {
    if (queue.length > 0) return playSong(0);
    return toast("Belum ada lagu");
  }
  initVisualizer();
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();

  if (audio.paused) {
    audio.play().then(() => setPlayIcons(true)).catch(() => toast("Gagal play"));
  } else {
    audio.pause();
    setPlayIcons(false);
  }
}

playBtnLg.onclick = togglePlay;
miniPlay.onclick = (e) => { e.stopPropagation(); togglePlay(); };
miniNext.onclick = (e) => { e.stopPropagation(); nextTrack(); };
miniBar.addEventListener("click", () => showView("player"));

nextBtn.onclick = () => nextTrack();
prevBtn.onclick = () => prevTrack();

shuffleBtn.onclick = () => {
  shuffle = !shuffle;
  shuffleBtn.classList.toggle("active", shuffle);
  toast(shuffle ? "Shuffle ON 🔀" : "Shuffle OFF");
};

repeatBtn.onclick = () => {
  repeatMode = (repeatMode + 1) % 3;
  repeatBtn.classList.toggle("active", repeatMode > 0);
  repeatBtn.innerText = repeatMode === 2 ? "🔂" : "🔁";
  toast(repeatMode === 0 ? "Repeat OFF" : repeatMode === 1 ? "Repeat ALL" : "Repeat ONE");
};

audio.addEventListener("ended", () => {
  if (queue.length === 0) return;
  if (currentIndex < queue.length - 1) playSong(currentIndex + 1);
  else if (repeatMode === 1) playSong(0);
});

audio.addEventListener("play", () => { setPlayIcons(true); coverWrap.classList.add("playing"); });
audio.addEventListener("pause", () => { setPlayIcons(false); coverWrap.classList.remove("playing"); });
audio.addEventListener("error", () => { toast("Lagu gagal dimuat 😵"); setPlayIcons(false); coverWrap.classList.remove("playing"); });

/* ========== PROGRESS & SEEK ========== */
audio.addEventListener("timeupdate", () => {
  if (isSeeking) return;
  if (!audio.duration || !isFinite(audio.duration)) return;
  progressBar.style.width = (audio.currentTime / audio.duration) * 100 + "%";
  curTimeEl.textContent = fmtTime(audio.currentTime);
});

audio.addEventListener("loadedmetadata", () => { durEl.textContent = fmtTime(audio.duration); });

function seekFromEvent(e) {
  const rect = progressCont.getBoundingClientRect();
  const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
  const pct = Math.max(0, Math.min(1, x / rect.width));
  progressBar.style.width = pct * 100 + "%";
  if (audio.duration && isFinite(audio.duration)) {
    audio.currentTime = pct * audio.duration;
    curTimeEl.textContent = fmtTime(audio.currentTime);
  }
}

progressCont.addEventListener("pointerdown", (e) => { isSeeking = true; progressCont.setPointerCapture(e.pointerId); seekFromEvent(e); });
progressCont.addEventListener("pointermove", (e) => { if (isSeeking) seekFromEvent(e); });
progressCont.addEventListener("pointerup", (e) => { isSeeking = false; progressCont.releasePointerCapture(e.pointerId); });
progressCont.addEventListener("pointercancel", () => { isSeeking = false; });

/* ========== VOLUME ========== */
volumeSl.addEventListener("input", () => {
  const v = volumeSl.value / 100;
  audio.volume = v;
  audio.muted = v === 0;
  if (v > 0) lastVolume = v;
  muteBtn.innerText = v === 0 ? "🔇" : v < 0.5 ? "🔉" : "🔊";
});

muteBtn.onclick = () => {
  if (audio.muted || audio.volume === 0) {
    audio.muted = false;
    audio.volume = lastVolume || 1;
    volumeSl.value = audio.volume * 100;
    muteBtn.innerText = "🔊";
  } else {
    lastVolume = audio.volume;
    audio.muted = true;
    volumeSl.value = 0;
    muteBtn.innerText = "🔇";
  }
};

/* ========== FAVORITES ========== */
function isFav(song) { return favorites.some((s) => s.videoId === song.videoId); }

function toggleFavorite() {
  if (currentIndex < 0 || queue.length === 0) return;
  const song = queue[currentIndex];
  
  if (isFav(song)) {
    favorites = favorites.filter((s) => s.videoId !== song.videoId);
    toast("Dihapus dari Favorit");
  } else {
    favorites.push(song);
    toast("Ditambahkan ke Favorit ❤️");
  }
  
  localStorage.setItem("mymu_favs", JSON.stringify(favorites));
  updateFavUI(song);
  if (viewFavorites.classList.contains("active")) renderFavorites();
}

function updateFavUI(song) {
  const active = song && isFav(song);
  favBtnLg.innerText = active ? "❤️" : "🤍";
  favBtnMini.innerText = active ? "❤️" : "🤍";
  favBtnLg.classList.toggle("active", active);
  favBtnMini.classList.toggle("active", active);
}

favBtnLg.onclick = toggleFavorite;
favBtnMini.onclick = (e) => { e.stopPropagation(); toggleFavorite(); };

function renderFavorites() {
  favList.innerHTML = "";
  if (favorites.length === 0) {
    favList.innerHTML = `<div class="empty"><span class="empty-emoji">💔</span>Belum ada lagu favorit.</div>`;
    return;
  }

  favorites.forEach((song) => {
    const div = document.createElement("div");
    div.className = "song";
    div.innerHTML = `
      <img src="${escapeHTML(safeUrl(song.thumbnail) || "")}" alt="">
      <div class="meta">
        <h3>${escapeHTML(song.title)}</h3>
        <p>${escapeHTML(song.artist)}</p>
      </div>
      <button class="add-btn" style="background: linear-gradient(135deg, #ec4899, #f43f5e);">▶</button>
    `;
    
    div.onclick = () => {
      const idx = queue.findIndex((s) => s.videoId === song.videoId);
      if (idx >= 0) { playSong(idx); showView("player"); return; }
      queue.push(song);
      updateQueue();
      playSong(queue.length - 1);
      showView("player");
    };
    favList.appendChild(div);
  });
}

/* ========== HISTORY & RECENT ========== */
function trackHistory(song) {
  recentPlays = recentPlays.filter((s) => s.videoId !== song.videoId);
  recentPlays.unshift(song);
  if (recentPlays.length > 10) recentPlays.pop();
  localStorage.setItem("mymu_history", JSON.stringify(recentPlays));
  renderRecent();
}

function renderRecent() {
  const recentSec = document.getElementById("recentSection");
  const recentList = document.getElementById("recentList");
  
  if (recentPlays.length > 0) {
    recentSec.style.display = "block";
    recentList.innerHTML = recentPlays.map(song => `
      <div class="song" onclick="playFromHistory('${song.videoId}')" style="min-width: 140px; max-width: 140px; flex-direction: column; text-align: center; padding: 10px;">
        <img src="${escapeHTML(safeUrl(song.thumbnail) || "")}" style="width: 100px; height: 100px; border-radius: 12px; object-fit: cover; margin-bottom: 8px;">
        <h4 style="font-size: 13px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%;">${escapeHTML(song.title)}</h4>
        <p style="font-size: 11px; color: var(--text-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%;">${escapeHTML(song.artist)}</p>
      </div>
    `).join("");
  } else {
    recentSec.style.display = "none";
  }
}

window.playFromHistory = (videoId) => {
  const song = recentPlays.find(s => s.videoId === videoId);
  if (!song) return;
  const idx = queue.findIndex((s) => s.videoId === song.videoId);
  if (idx >= 0) { playSong(idx); showView("player"); return; }
  queue.push(song);
  updateQueue();
  playSong(queue.length - 1);
  showView("player");
};

/* ========== LIRIK ========== */
async function loadLyrics(title, artist) {
  lyricsText.innerHTML = `<div class="lyrics-loading">Mencari lirik... 🔍</div>`;
  if (currentIndex >= 0) coverLyrics.src = safeUrl(queue[currentIndex].thumbnail) || "";

  const query = encodeURIComponent(`${artist} ${title} lyrics`);
  const googleLink = `https://www.google.com/search?q=${query}`;

  try {
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(title)}`, {
      headers: { "User-Agent": "MymuApp v1.0" }
    });
    
    if (res.ok) {
      const data = await res.json();
      if (data && data.length > 0 && data[0].plainLyrics) {
        return (lyricsText.innerHTML = escapeHTML(data[0].plainLyrics).replace(/\n/g, "<br>"));
      }
    }
    throw new Error("Not found");
  } catch (err) {
    lyricsText.innerHTML = `
      <div class="lyrics-loading">
        Lirik tidak tersedia di API publik 👻<br>
        <a href="${googleLink}" target="_blank" style="display:inline-block; margin-top:15px; padding:10px 20px; background:var(--purple); color:white; border-radius:10px; text-decoration:none; font-weight:bold;">
          Cari Lirik di Google
        </a>
      </div>`;
  }
}

/* ========== VISUALIZER & EQUALIZER ========== */
function initVisualizer() {
  if (audioCtx) {
    if (audioCtx.state === "suspended") audioCtx.resume();
    return;
  }
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 128;
  dataArray = new Uint8Array(analyser.frequencyBinCount);

  // Setup Equalizer (Bass & Treble)
  bassFilter = audioCtx.createBiquadFilter();
  bassFilter.type = "lowshelf";
  bassFilter.frequency.value = 200;

  trebleFilter = audioCtx.createBiquadFilter();
  trebleFilter.type = "highshelf";
  trebleFilter.frequency.value = 3000;

  sourceNode = audioCtx.createMediaElementSource(audio);
  
  // Rantai Audio: Source -> Bass -> Treble -> Analyser -> Speaker
  sourceNode.connect(bassFilter);
  bassFilter.connect(trebleFilter);
  trebleFilter.connect(analyser);
  analyser.connect(audioCtx.destination);

  drawVisualizer();
}

function drawVisualizer() {
  requestAnimationFrame(drawVisualizer);
  if (!analyser) return;
  analyser.getByteFrequencyData(dataArray);

  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
  }

  ctx.clearRect(0, 0, rect.width, rect.height);
  const barWidth = (rect.width / dataArray.length) * 1.5;
  let x = 0;

  const gradient = ctx.createLinearGradient(0, rect.height, 0, 0);
  gradient.addColorStop(0, "#8b5cf6");
  gradient.addColorStop(1, "#ec4899");
  ctx.fillStyle = gradient;

  for (let i = 0; i < dataArray.length; i++) {
    let barHeight = (dataArray[i] / 255) * rect.height;
    if (barHeight < 3) barHeight = 3;
    const y = rect.height - barHeight;
    const radius = barWidth / 2;

    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + barWidth, y, x + barWidth, y + barHeight, radius);
    ctx.arcTo(x + barWidth, y + barHeight, x, y + barHeight, radius);
    ctx.arcTo(x, y + barHeight, x, y, radius);
    ctx.arcTo(x, y, x + barWidth, y, radius);
    ctx.fill();

    x += barWidth + 2;
    if (x > rect.width) break;
  }
}

openEqBtn.onclick = () => { showView("eq"); };

bassSlider.oninput = () => {
  if (bassFilter) bassFilter.gain.value = bassSlider.value;
  document.getElementById("bassVal").innerText = `${bassSlider.value} dB`;
};

trebleSlider.oninput = () => {
  if (trebleFilter) trebleFilter.gain.value = trebleSlider.value;
  document.getElementById("trebleVal").innerText = `${trebleSlider.value} dB`;
};

window.setEqPreset = (preset) => {
  let bass = 0, treble = 0;
  if (preset === 'pop') { bass = 2; treble = 4; }
  if (preset === 'jazz') { bass = 3; treble = 2; }
  if (preset === 'rock') { bass = 5; treble = 3; }
  if (preset === 'bass') { bass = 12; treble = 0; }
  
  bassSlider.value = bass;
  trebleSlider.value = treble;
  bassSlider.dispatchEvent(new Event('input'));
  trebleSlider.dispatchEvent(new Event('input'));
  
  document.querySelectorAll(".eq-presets button").forEach(btn => btn.classList.remove("active"));
  if(event && event.target) event.target.classList.add("active");
};

/* ========== FITUR BARU: DARK MODE ========== */
if (localStorage.getItem("theme") === "dark") {
  document.body.classList.add("dark-mode");
  themeToggle.innerText = "☀️";
}

themeToggle.onclick = () => {
  document.body.classList.toggle("dark-mode");
  const isDark = document.body.classList.contains("dark-mode");
  localStorage.setItem("theme", isDark ? "dark" : "light");
  themeToggle.innerText = isDark ? "☀️" : "🌙";
};

/* ========== FITUR BARU: SHARE ========== */
shareBtn.onclick = async () => {
  if (currentIndex === -1) return toast("Puter lagu dulu!");
  const song = queue[currentIndex];
  const shareData = {
    title: "Mymu Music",
    text: `Dengerin "${song.title}" sama ${song.artist} di Mymu. Gratis tanpa iklan!`,
    url: window.location.origin
  };
  
  try {
    if (navigator.share) {
      await navigator.share(shareData);
    } else {
      await navigator.clipboard.writeText(shareData.url);
      toast("Link berhasil dicopy!");
    }
  } catch (err) { console.log("Share gagal", err); }
};

/* ========== FITUR BARU: SLEEP TIMER ========== */
sleepBtn.onclick = () => sleepModal.classList.remove("hidden");
sleepModal.onclick = (e) => { if (e.target === sleepModal) sleepModal.classList.add("hidden"); };

window.setSleepTimer = (minutes) => {
  if (sleepTimeout) clearTimeout(sleepTimeout);
  const ms = minutes * 60 * 1000;
  sleepTimeout = setTimeout(() => {
    audio.pause();
    toast("⏱️ Sleep timer selesai.");
    sleepModal.classList.add("hidden");
  }, ms);
  toast(`Timer disetel: ${minutes} menit`);
  sleepModal.classList.add("hidden");
};

window.setCustomSleep = () => {
  const val = parseInt(document.getElementById("customSleepInput").value);
  if (val > 0) setSleepTimer(val);
  else toast("Masukin angka menit yang bener!");
};

window.cancelSleepTimer = () => {
  if (sleepTimeout) {
    clearTimeout(sleepTimeout);
    sleepTimeout = null;
    toast("Timer dibatalkan");
  }
  sleepModal.classList.add("hidden");
};

/* ========== MOOD SEARCH ========== */
function moodSearch(mood) {
  searchInput.value = mood;
  doSearch();
}
window.moodSearch = moodSearch;

/* ========== KEYBOARD & MEDIA SESSION ========== */
document.addEventListener("keydown", (e) => {
  if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
  if (e.key === "Escape") {
    if (viewLyrics.classList.contains("active")) return showView("player");
    if (viewEq.classList.contains("active")) return showView("player");
    if (viewPlayer.classList.contains("active")) return showView("browse");
  }
  switch (e.key) {
    case " ": e.preventDefault(); togglePlay(); break;
    case "ArrowRight": if (audio.duration) audio.currentTime = Math.min(audio.duration, audio.currentTime + 5); break;
    case "ArrowLeft": if (audio.duration) audio.currentTime = Math.max(0, audio.currentTime - 5); break;
  }
});

if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler("play", togglePlay);
  navigator.mediaSession.setActionHandler("pause", togglePlay);
  navigator.mediaSession.setActionHandler("nexttrack", () => nextTrack());
  navigator.mediaSession.setActionHandler("previoustrack", () => prevTrack());
}

function updateMediaSession(song) {
  if (!("mediaSession" in navigator) || !window.MediaMetadata) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title || "Unknown",
    artist: song.artist || "---",
    artwork: song.thumbnail ? [{ src: safeUrl(song.thumbnail), sizes: "512x512", type: "image/jpeg" }] : [],
  });
}

/* ========== INITIALIZE ========== */
document.addEventListener("DOMContentLoaded", () => {
  renderRecent();
  renderFavorites();
  updateQueue();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => console.log("PWA error:", err));
  });
}