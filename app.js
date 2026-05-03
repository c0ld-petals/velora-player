// Modal System
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');
const closeModal = document.getElementById('close-modal');

function openModal(title, content) {
    console.log("Attempting to open modal:", title);
    if (!modalOverlay || !modalTitle || !modalBody) {
        console.error("Modal elements not found in DOM!");
        return;
    }
    modalTitle.textContent = title;
    modalBody.innerHTML = content;
    modalOverlay.classList.add('active');
    console.log("Modal class 'active' added.");
}

if (closeModal) {
    closeModal.addEventListener('click', () => modalOverlay.classList.remove('active'));
}

if (modalOverlay) {
    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) modalOverlay.classList.remove('active');
    });
}

// Global functions for modal clicks
window.playQueueTrack = (index) => {
    currentTrackIndex = index;
    loadTrack(index);
    playTrack();
    modalOverlay.classList.remove('active');
};

window.setAppQuality = (val) => {
    quality = val;
    console.log("Quality set to:", val);
};

let tracks = [];
let currentTrackIndex = 0;
let isPlaying = false;
let quality = 'normal';
let isLooping = false;

// DOM Elements
const trackGrid = document.getElementById('track-grid');
const audioEl = new Audio();
audioEl.crossOrigin = "anonymous";

// Player Elements
const playPauseBtn = document.getElementById('play-pause-btn');
const prevBtn = document.getElementById('prev-btn');
const nextBtn = document.getElementById('next-btn');
const loopBtn = document.getElementById('loop-btn');
const progressBar = document.getElementById('progress-bar');
const currentTimeEl = document.getElementById('current-time');
const totalTimeEl = document.getElementById('total-time');
const volumeBar = document.getElementById('volume-bar');
const currentCover = document.getElementById('current-cover');
const currentTrackName = document.getElementById('current-track-name');
const currentArtistName = document.getElementById('current-artist-name');
const queueBtn = document.getElementById('queue-btn');
const settingsBtn = document.getElementById('settings-btn');
const nowPlayingArea = document.querySelector('.now-playing');
const downloadBtn = document.getElementById('download-btn');
const searchInput = document.getElementById('search-input');

// Format Time Helper
function formatTime(secs) {
    if (isNaN(secs)) return "0:00";
    const mins = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${mins}:${s < 10 ? '0' : ''}${s}`;
}

// Render Tracks
function renderTracks() {
    if (!trackGrid) return;
    trackGrid.innerHTML = '';
    tracks.forEach((track, index) => {
        const card = document.createElement('div');
        card.className = 'track-card';
        card.innerHTML = `
            <img src="${track.cover}" alt="${track.title}">
            <div class="play-button-overlay">
                <i class="fa-solid fa-play"></i>
            </div>
            <h4>${track.title}</h4>
            <p>${track.artist}</p>
        `;
        card.addEventListener('click', () => {
            currentTrackIndex = index;
            loadTrack(currentTrackIndex);
            playTrack();
        });
        trackGrid.appendChild(card);
    });
}

// Load Track
async function loadTrack(index) {
    const track = tracks[index];
    if (!track) return;

    currentCover.src = track.cover;
    currentCover.classList.remove('hidden');
    currentTrackName.textContent = "Loading...";
    currentArtistName.textContent = track.artist;
    
    progressBar.value = 0;
    currentTimeEl.textContent = "0:00";
    
    try {
        const response = await fetch(`/api/stream?id=${track.id}`);
        const data = await response.json();
        
        if (data.url) {
            audioEl.src = data.url;
            currentTrackName.textContent = track.title;
            if (isPlaying) playTrack();
        } else {
            currentTrackName.textContent = "Error loading.";
        }
    } catch (err) {
        currentTrackName.textContent = "Network Error.";
    }
}

// Play/Pause
function playTrack() {
    audioEl.play().then(() => {
        isPlaying = true;
        playPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
        progressBar.disabled = false;
    }).catch(e => console.error("Play failed", e));
}

function pauseTrack() {
    audioEl.pause();
    isPlaying = false;
    playPauseBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
}

if (playPauseBtn) {
    playPauseBtn.addEventListener('click', () => {
        if (audioEl.src) {
            if (isPlaying) pauseTrack();
            else playTrack();
        }
    });
}

if (nextBtn) {
    nextBtn.addEventListener('click', () => {
        if (tracks.length === 0) return;
        currentTrackIndex = (currentTrackIndex + 1) % tracks.length;
        loadTrack(currentTrackIndex);
        playTrack();
    });
}

if (prevBtn) {
    prevBtn.addEventListener('click', () => {
        if (tracks.length === 0) return;
        currentTrackIndex = (currentTrackIndex - 1 + tracks.length) % tracks.length;
        loadTrack(currentTrackIndex);
        playTrack();
    });
}

// Loop Toggle
if (loopBtn) {
    loopBtn.addEventListener('click', () => {
        isLooping = !isLooping;
        audioEl.loop = isLooping;
        if (isLooping) {
            loopBtn.classList.add('active');
            console.log("Looping enabled");
        } else {
            loopBtn.classList.remove('active');
            console.log("Looping disabled");
        }
    });
}

// Progress and Volume
audioEl.addEventListener('timeupdate', () => {
    if (!isNaN(audioEl.duration)) {
        const progress = (audioEl.currentTime / audioEl.duration) * 100;
        progressBar.value = progress;
        currentTimeEl.textContent = formatTime(audioEl.currentTime);
        totalTimeEl.textContent = formatTime(audioEl.duration);
    }
});

if (progressBar) {
    progressBar.addEventListener('input', (e) => {
        if (audioEl.duration) {
            audioEl.currentTime = (e.target.value / 100) * audioEl.duration;
        }
    });
}

if (volumeBar) {
    volumeBar.addEventListener('input', (e) => {
        audioEl.volume = e.target.value;
    });
}

// Auto Next (only if NOT looping)
audioEl.addEventListener('ended', () => {
    if (!isLooping && nextBtn) {
        nextBtn.click();
    }
});

// Search
if (searchInput) {
    searchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            const query = e.target.value.trim();
            if (query) fetchTracks(query);
        }
    });
}

async function fetchTracks(query = "pop hits") {
    if (!trackGrid) return;
    trackGrid.innerHTML = '<p style="color:white; padding: 20px;">Searching Velora Music...</p>';
    try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const data = await response.json();
        tracks = data;
        renderTracks();
    } catch (err) {
        trackGrid.innerHTML = '<p style="color:white; padding: 20px;">Search failed.</p>';
    }
}

fetchTracks();

// --- SIDEBAR & BUTTONS ---

const homeLink = document.querySelector('.nav-links a:nth-child(1)');
const searchLink = document.querySelector('.nav-links a:nth-child(2)');
const libraryLink = document.querySelector('.nav-links a:nth-child(3)');

if (homeLink) {
    homeLink.addEventListener('click', (e) => {
        e.preventDefault();
        fetchTracks("trending music");
    });
}

if (searchLink) {
    searchLink.addEventListener('click', (e) => {
        e.preventDefault();
        if (searchInput) searchInput.focus();
    });
}

if (libraryLink) {
    libraryLink.addEventListener('click', (e) => {
        e.preventDefault();
        openModal('Your Library', '<p style="color:#888; text-align:center; padding:20px;">Your collection will appear here soon!</p>');
    });
}

if (queueBtn) {
    queueBtn.addEventListener('click', () => {
        console.log("Queue button clicked");
        let queueHtml = '';
        if (tracks.length === 0) {
            queueHtml = '<p style="color: #888; text-align: center; padding: 20px;">Queue is empty.</p>';
        } else {
            tracks.forEach((t, i) => {
                queueHtml += `
                    <div class="queue-item ${i === currentTrackIndex ? 'active' : ''}" onclick="window.playQueueTrack(${i})">
                        <img src="${t.cover}">
                        <div class="queue-item-info">
                            <h4>${t.title}</h4>
                            <p>${t.artist}</p>
                        </div>
                    </div>
                `;
            });
        }
        openModal('Up Next', queueHtml);
    });
}

if (settingsBtn) {
    settingsBtn.addEventListener('click', (e) => {
        console.log("Settings button clicked");
        if (e.target.tagName === 'SELECT') return;
        const settingsHtml = `
            <div class="settings-list" style="display: flex; flex-direction: column; gap: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <h4 style="margin-bottom: 2px;">Audio Quality</h4>
                        <p style="font-size: 11px; color: #888;">Higher uses more data</p>
                    </div>
                    <select onchange="window.setAppQuality(this.value)" style="background:#1a1a1a; color:white; border:none; border-radius:4px; padding:8px;">
                        <option value="low" ${quality === 'low' ? 'selected' : ''}>Low</option>
                        <option value="normal" ${quality === 'normal' ? 'selected' : ''}>Normal</option>
                        <option value="high" ${quality === 'high' ? 'selected' : ''}>High</option>
                    </select>
                </div>
            </div>
        `;
        openModal('Settings', settingsHtml);
    });
}

if (nowPlayingArea) {
    nowPlayingArea.addEventListener('click', (e) => {
        console.log("Now playing area clicked");
        if (e.target.tagName === 'BUTTON' || e.target.closest('button') || e.target.closest('.quality-selector')) return;
        
        const track = tracks[currentTrackIndex];
        if (!track) return;
        
        const infoHtml = `
            <div style="display: flex; flex-direction: column; align-items: center; text-align: center; padding: 10px;">
                <img src="${track.cover}" style="width: 100%; max-width: 320px; border-radius: 16px; box-shadow: 0 20px 50px rgba(0,0,0,0.7); margin-bottom: 24px;">
                <h1 style="margin-bottom: 8px; font-size: 28px;">${track.title}</h1>
                <p style="color: #ff0055; font-size: 20px; font-weight: 500;">${track.artist}</p>
            </div>
        `;
        openModal('Song Details', infoHtml);
    });
}
