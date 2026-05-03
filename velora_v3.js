/**
 * Velora Music - Unified Engine v5.75
 * STABLE LAYOUT & DYNAMIC BACKGROUNDS
 */

(function() {
    const el = (id) => document.getElementById(id);
    const fmt = (s) => { 
        if (!s || s <= 0) return '0:00';
        const m = Math.floor(s/60); const sec = Math.floor(s%60); 
        return `${m}:${sec<10?'0':''}${sec}`; 
    };

    // --- APP STATE ---
    let tracks = [];
    let currentTrackIndex = -1;
    let isLooping = false;
    let isDraggingProgress = false;
    let streamOffset = 0;
    let trackDuration = 0;

    let customBgImg = localStorage.getItem('v-bg-img') || '';
    let customBgType = localStorage.getItem('v-bg-type') || 'image';
    let likedSongs = JSON.parse(localStorage.getItem('v-liked')) || [];
    let playlists = JSON.parse(localStorage.getItem('v-playlists')) || {};
    let currentUser = localStorage.getItem('v-username') || null;
    let userAvatar = localStorage.getItem('v-avatar') || null;
    let userEmail = localStorage.getItem('v-email') || '';

    const audioEl = new Audio();
    audioEl.crossOrigin = "anonymous";

    const ui = {
        bgImg: el('bg-image'),
        home: el('home-view'),
        searchView: el('search-view'),
        detailsView: el('details-view'),
        searchGrid: el('search-grid'),
        play: el('play-pause-btn'),
        prev: el('prev-btn'),
        next: el('next-btn'),
        loop: el('loop-btn'),
        progress: el('progress-bar'),
        current: el('current-time'),
        total: el('total-time'),
        volume: el('volume-bar'),
        cover: el('current-cover'),
        title: el('current-track-name'),
        artist: el('current-artist-name'),
        search: el('search-input'),
        more: el('more-actions-btn'),
        like: el('like-btn'),
        modal: el('modal-overlay'),
        modalTitle: el('modal-title'),
        modalBody: el('modal-body'),
        modalClose: el('close-modal'),
        loginBtn: el('login-btn'),
        userProfile: el('user-profile'),
        userName: el('user-name'),
        userInitials: el('user-initials'),
        userAvatarContainer: el('user-avatar-container'),
        
        // Details UI
        dCover: el('details-cover'),
        dTitle: el('details-title'),
        dArtist: el('details-artist'),
        dBg: el('details-bg'),
        dProgress: el('details-progress-bar'),
        dCurrent: el('details-current-time'),
        dTotal: el('details-total-time'),
        dPlay: el('details-play-btn'),
        dPrev: el('details-prev-btn'),
        dNext: el('details-next-btn'),
        dLoop: el('details-loop-btn'),
        dLike: el('details-like-btn'),
        dClose: el('close-details'),
        dQueue: el('details-queue-btn')
    };

    function hexToRgb(hex) {
        var result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) } : null;
    }

    function applyBg() { 
        const primary = localStorage.getItem('v-bg-color') || '#ff0055';
        document.documentElement.style.setProperty('--primary', primary);
        const rgb = hexToRgb(primary);
        if (rgb) document.documentElement.style.setProperty('--primary-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
        
        const scale = localStorage.getItem('v-details-scale') || '1';
        document.documentElement.style.setProperty('--details-scale', scale);

        const bgImg = localStorage.getItem('v-bg-img');
        
        if (ui.bgImg) ui.bgImg.classList.add('hidden');

        if (bgImg) {
            if (ui.bgImg) {
                ui.bgImg.src = bgImg;
                ui.bgImg.classList.remove('hidden');
            }
        }
    }
    applyBg();

    async function apiFetch(url, options = {}) {
        const baseUrl = localStorage.getItem('v-api-base') || '';
        const finalUrl = (url.startsWith('http') || !baseUrl) ? url : baseUrl + url;
        try {
            if (options.method === 'POST' && !options.headers) options.headers = { 'Content-Type': 'application/json' };
            const res = await fetch(finalUrl, options);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) { throw new Error(data.error || `HTTP ${res.status}`); }
            return data;
        } catch (e) { 
            console.error(`[API] Error fetching ${finalUrl}:`, e);
            throw e; 
        }
    }

    function notify(msg, type = 'info') {
        const t = document.createElement('div');
        t.style.cssText = `position:fixed; bottom:100px; left:50%; transform:translateX(-50%); background:rgba(0,0,0,0.8); color:white; padding:12px 24px; border-radius:30px; font-size:14px; z-index:10000; backdrop-filter:blur(10px); border:1px solid rgba(255,255,255,0.1); animation: slideUp 0.3s ease;`;
        t.innerHTML = `<i class="fa-solid fa-${type==='error'?'circle-exclamation':'circle-check'}" style="color:${type==='error'?'#ff4444':'var(--primary)'}; margin-right:8px;"></i> ${msg}`;
        document.body.appendChild(t);
        setTimeout(() => { t.style.opacity = '0'; t.style.transition = '0.5s'; setTimeout(() => t.remove(), 500); }, 3000);
    }

    // --- PLAYER ENGINE ---
    setInterval(() => {
        if (isDraggingProgress || audioEl.paused) return;
        const ct = audioEl.currentTime + streamOffset;
        if (audioEl.duration && isFinite(audioEl.duration)) {
            const possibleTotal = audioEl.duration + streamOffset;
            if (possibleTotal > trackDuration) trackDuration = possibleTotal;
        }
        if (ui.current) ui.current.textContent = fmt(ct);
        if (ui.dCurrent) ui.dCurrent.textContent = fmt(ct);
        const safeMax = trackDuration > 0 ? trackDuration : (ct > 100 ? ct * 1.5 : 100);
        [ui.progress, ui.dProgress].forEach(bar => {
            if (bar) { bar.max = safeMax; bar.value = ct; updateBar(bar, ct, safeMax); }
        });
        const totalStr = trackDuration > 0 ? (ui.total?.classList.contains('remaining') ? `-${fmt(Math.abs(trackDuration - ct))}` : fmt(trackDuration)) : '--:--';
        if (ui.total) ui.total.textContent = totalStr;
        if (ui.dTotal) ui.dTotal.textContent = totalStr;
    }, 250);

    function updateBar(bar, val, max) {
        if (!bar) return;
        const safeMax = max > 0 ? max : 100;
        const pct = Math.min((val / safeMax) * 100, 100);
        bar.style.background = `linear-gradient(to right, var(--primary) 0%, var(--primary) ${pct}%, rgba(255,255,255,0.08) ${pct}%, rgba(255,255,255,0.08) 100%)`;
    }

    audioEl.onended = () => { 
        if (isLooping) { audioEl.currentTime = 0; audioEl.play(); } 
        else if (localStorage.getItem('v-autoplay') !== 'false') { nextTrack(); } 
    };

    const wireBar = (bar) => {
        if (!bar) return;
        const startDrag = () => { isDraggingProgress = true; };
        const endDrag = (e) => {
            const time = parseFloat(e.target.value);
            const t = tracks[currentTrackIndex];
            if (t) {
                streamOffset = time;
                audioEl.src = `/api/stream?id=${t.id}&start=${Math.floor(time)}`;
                audioEl.play().catch(() => {});
                updateUI();
            }
            isDraggingProgress = false;
        };
        bar.addEventListener('mousedown', startDrag);
        bar.addEventListener('touchstart', startDrag);
        bar.addEventListener('change', endDrag);
        bar.addEventListener('input', (e) => {
            const v = parseFloat(e.target.value);
            if (ui.current) ui.current.textContent = fmt(v);
            if (ui.dCurrent) ui.dCurrent.textContent = fmt(v);
            updateBar(bar, v, bar.max);
        });
    };
    wireBar(ui.progress); wireBar(ui.dProgress);

    const toggleRemaining = () => { [ui.total, ui.dTotal].forEach(el => el?.classList.toggle('remaining')); };
    if (ui.total) ui.total.onclick = toggleRemaining;
    if (ui.dTotal) ui.dTotal.onclick = toggleRemaining;
    window.addEventListener('mouseup', () => { isDraggingProgress = false; });
    window.addEventListener('touchend', () => { isDraggingProgress = false; });

    if (ui.volume) { ui.volume.oninput = (e) => { audioEl.volume = e.target.value; updateBar(ui.volume, e.target.value, 1); }; updateBar(ui.volume, ui.volume.value, 1); }

    async function loadTrack(index, list) {
        if (!list || !list[index]) return;
        tracks = list; currentTrackIndex = index; const t = tracks[index];
        streamOffset = 0; trackDuration = (t.duration && isFinite(t.duration)) ? t.duration : 0;
        audioEl.src = `/api/stream?id=${t.id}`;
        audioEl.play().catch(() => {});
        updateUI();
        if (currentUser) apiFetch('/api/track_play', { method: 'POST', body: JSON.stringify({ username: currentUser, song: t }) });
    }

    function nextTrack() { if (tracks.length > 0) loadTrack((currentTrackIndex + 1) % tracks.length, tracks); }
    function prevTrack() { if (tracks.length === 0) return; if (audioEl.currentTime + streamOffset > 3) { audioEl.currentTime = 0; audioEl.play(); } else { loadTrack((currentTrackIndex - 1 + tracks.length) % tracks.length, tracks); } }

    function updateUI() {
        const t = tracks[currentTrackIndex]; if (!t) return;
        const icon = !audioEl.paused ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
        if (ui.cover) { ui.cover.src = t.cover; ui.cover.classList.remove('hidden'); }
        if (ui.title) ui.title.textContent = t.title;
        if (ui.artist) ui.artist.textContent = t.artist;
        if (ui.play) ui.play.innerHTML = icon;
        if (ui.loop) ui.loop.classList.toggle('active', isLooping);
        if (ui.dCover) ui.dCover.src = t.cover;
        if (ui.dTitle) ui.dTitle.textContent = t.title;
        if (ui.dArtist) ui.dArtist.textContent = t.artist;
        if (ui.dBg) ui.dBg.style.backgroundImage = `url(${t.cover})`;
        if (ui.dPlay) ui.dPlay.innerHTML = icon;
        if (ui.dLoop) ui.dLoop.classList.toggle('active', isLooping);
        updateLikeBtn();
    }

    function updateLikeBtn() {
        const t = tracks[currentTrackIndex]; if (!t) return;
        const is = likedSongs.some(s => s.id === t.id);
        const html = is ? '<i class="fa-solid fa-heart" style="color:var(--primary);"></i>' : '<i class="fa-regular fa-heart"></i>';
        if (ui.like) ui.like.innerHTML = html; if (ui.dLike) ui.dLike.innerHTML = html;
    }

    async function renderHomeView() {
        if (!ui.home) return;
        ui.home.innerHTML = '';
        const welcome = document.createElement('h1'); welcome.className = 'section-title'; welcome.textContent = currentUser ? `Good Day, ${currentUser}` : "Welcome to Velora"; ui.home.appendChild(welcome);
        const loader = document.createElement('div'); loader.innerHTML = '<div style="padding:40px; text-align:center; color:#555;"><i class="fa-solid fa-circle-notch fa-spin"></i> Finding your vibe...</div>'; ui.home.appendChild(loader);
        try {
            const data = await apiFetch(`/api/get_home?username=${currentUser || ''}`);
            if (data.recent && data.recent.length > 0) createHomeSection("Jump Back In", data.recent, data.recent);
            await Promise.all([
                apiFetch(`/api/search?q=${encodeURIComponent(data.seed)}`).then(t => createHomeSection(`Made for You: ${data.seed}`, t, t)),
                apiFetch(`/api/search?q=${encodeURIComponent(data.trend_q)}`).then(t => createHomeSection(`Trending: ${data.trend_q}`, t, t))
            ]);
            if (loader.parentNode) ui.home.removeChild(loader);
        } catch (e) { loader.innerHTML = '<p style="color:#ff0055; text-align:center;">Sync interrupted. Tap Home to retry.</p>'; }
    }

    function createHomeSection(title, list, fullList) {
        if (!list || !Array.isArray(list)) return;
        const h = document.createElement('h2'); h.textContent = title; h.style.margin = "30px 0 20px"; ui.home.appendChild(h);
        const grid = document.createElement('div'); grid.className = 'track-grid';
        list.slice(0, 6).forEach((t, i) => {
            const card = document.createElement('div'); card.className = 'track-card'; card.innerHTML = `<img src="${t.cover || 'assets/velora-logo.png'}"><h4>${t.title}</h4><p>${t.artist}</p>`;
            card.onclick = () => loadTrack(i, fullList); grid.appendChild(card);
        });
        ui.home.appendChild(grid);
    }

    function syncNav(active) {
        document.querySelectorAll('.nav-links a, .mobile-nav .nav-item').forEach(el => el.classList.remove('active'));
        const map = { 'home':0, 'search':1, 'library':2, 'settings':3 };
        const dLinks = document.querySelectorAll('.nav-links a'); if (dLinks[map[active]]) dLinks[map[active]].classList.add('active');
        const mEl = el(`m-${active}`); if (mEl) mEl.classList.add('active');
    }

    function showHome() { syncNav('home'); ui.home.style.display = 'block'; ui.searchView.style.display = 'none'; renderHomeView(); }
    function showSearch(results, title = "Search Results") { syncNav('search'); ui.home.style.display = 'none'; ui.searchView.style.display = 'block'; const st = el('search-title'); if(st) st.textContent = title; renderTracks(ui.searchGrid, results); }
    function showLibrary() { syncNav('library'); ui.home.style.display = 'none'; ui.searchView.style.display = 'block'; const st = el('search-title'); if(st) st.textContent = "Your Library"; renderTracks(ui.searchGrid, likedSongs); }

    window.showHome = showHome;
    function showMixify() { 
        syncNav('mixify'); ui.home.style.display = 'none'; ui.searchView.style.display = 'block'; 
        const st = el('search-title'); if(st) st.textContent = "Mixify Hub"; 
        ui.searchGrid.innerHTML = `
            <div style="width:100%; color:white; padding:20px; text-align:center;">
                <h3><i class="fa-solid fa-users"></i> Sync with Friends</h3>
                <div style="display:flex; justify-content:center; gap:10px; margin:20px 0;">
                    <input type="text" id="mixify-invite-user" placeholder="Friend's Username" class="pref-input" style="width:200px;">
                    <button onclick="sendMixifyInvite()" class="s-action-btn primary"><i class="fa-solid fa-paper-plane"></i> Send Invite</button>
                </div>
                <div id="mixify-dashboard" style="display:flex; flex-direction:column; gap:20px; align-items:center;"></div>
            </div>`;
        loadMixifyHub();
    }
    window.showMixify = showMixify;

    window.sendMixifyInvite = async () => {
        const u = el('mixify-invite-user').value.trim();
        if (!u) return notify("Enter a username", "error");
        try {
            await apiFetch('/api/mixify/invite', { method: 'POST', body: JSON.stringify({ username: currentUser, to_user: u }) });
            notify(`Invite sent to ${u}`);
            el('mixify-invite-user').value = '';
        } catch(e) { notify(e.message, "error"); }
    };

    window.acceptMixifyInvite = async (from_user) => {
        try {
            await apiFetch('/api/mixify/accept', { method: 'POST', body: JSON.stringify({ username: currentUser, from_user }) });
            notify(`Accepted invite from ${from_user}`);
            loadMixifyHub();
        } catch(e) { notify(e.message, "error"); }
    };

    window.removeMixifyFriend = async (target_user) => {
        if (!confirm(`Stop sharing with ${target_user}?`)) return;
        try {
            await apiFetch('/api/mixify/remove', { method: 'POST', body: JSON.stringify({ username: currentUser, target_user: target_user }) });
            notify(`No longer sharing with ${target_user}`);
            loadMixifyHub();
        } catch(e) { notify(e.message, "error"); }
    };

    window.listenAlong = (songId, title, artist, cover, startTime) => {
        const t = { id: songId, title: title, artist: artist, cover: cover };
        tracks = [t]; currentTrackIndex = 0; streamOffset = startTime;
        audioEl.src = `/api/stream?id=${songId}&start=${Math.floor(startTime)}`;
        audioEl.play().catch(()=>{}); updateUI(); notify("Synced with friend!");
    };

    async function loadMixifyHub() {
        if (!currentUser) return el('mixify-dashboard').innerHTML = '<p>Sign in to use Mixify Hub</p>';
        try {
            const d = await apiFetch(`/api/mixify/hub?username=${currentUser}`);
            let h = '';
            let invitesH = '';
            if (d.invites.length > 0) {
                invitesH += `<h4 style="margin-top:0;">Pending Invites</h4><div style="display:flex; flex-direction:column; gap:10px;">`;
                d.invites.forEach(inv => {
                    invitesH += `<div style="background:rgba(255,255,255,0.1); padding:15px; border-radius:14px; display:flex; gap:10px; align-items:center; box-shadow:0 4px 15px rgba(0,0,0,0.1);">
                        <span style="flex:1; font-weight:600;">${inv.from_user}</span>
                        <button onclick="acceptMixifyInvite('${inv.from_user}')" class="s-action-btn primary" style="padding:8px 15px; font-size:13px;">Accept</button>
                    </div>`;
                });
                invitesH += `</div>`;
            }

            let friendsH = '';
            if (d.friends.length > 0) {
                friendsH += `<h4 style="margin-top:${invitesH ? '30px' : '0'};">Sharing With</h4><div style="display:flex; flex-direction:column; gap:10px;">`;
                d.friends.forEach(friend => {
                    friendsH += `<div style="background:rgba(255,255,255,0.05); padding:15px 20px; border-radius:14px; display:flex; justify-content:space-between; align-items:center;">
                        <span style="font-weight:600;">${friend}</span>
                        <button onclick="removeMixifyFriend('${friend}')" class="s-action-btn" style="color:#ff4444; border-color:#ff4444; padding:5px 12px; font-size:12px;">Remove</button>
                    </div>`;
                });
                friendsH += `</div>`;
            }

            let sessionsH = '';
            if (d.sessions.length > 0) {
                sessionsH += `<h4 style="margin-top:0;">Friends Listening Now</h4><div class="track-grid" style="grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); width:100%; gap:20px;">`;
                d.sessions.forEach(s => {
                    const elapsed = (Date.now()/1000 - parseFloat(s.updated_ts)) + s.start_time;
                    sessionsH += `<div class="track-card" style="text-align:left; padding:15px; background:rgba(255,255,255,0.03);">
                        <img src="${s.cover || 'assets/velora-logo.png'}" style="width:100%; aspect-ratio:1; border-radius:12px; margin-bottom:12px;">
                        <h4 style="margin:0 0 5px 0; font-size:16px;">${s.title}</h4>
                        <p style="margin:0; color:var(--primary); font-weight:600; font-size:14px; padding-left:5px;">@${s.username}</p>
                        <button onclick="listenAlong('${s.song_id}', '${s.title.replace(/'/g,"\\'")}', '${s.artist.replace(/'/g,"\\'")}', '${s.cover}', ${elapsed})" class="s-action-btn primary" style="width:100%; margin-top:15px; height:45px;"><i class="fa-solid fa-headphones"></i> Listen Along</button>
                    </div>`;
                });
                sessionsH += `</div>`;
            } else {
                sessionsH += `<div style="height:200px; display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--muted); background:rgba(255,255,255,0.02); border-radius:20px; border:2px dashed rgba(255,255,255,0.05);">
                    <i class="fa-solid fa-headphones-simple" style="font-size:40px; margin-bottom:15px;"></i>
                    <p>No friends are active right now.</p>
                </div>`;
            }

            // Main Layout Assembly
            let mainH = `
            <div class="mixify-grid-layout" style="display:flex; gap:30px; width:100%; align-items:flex-start;">
                <div class="mixify-main-col" style="flex:2.5;">
                    ${sessionsH}
                </div>
                <div class="mixify-side-col" style="flex:1; background:rgba(0,0,0,0.2); padding:25px; border-radius:20px; border:1px solid rgba(255,255,255,0.05); min-width:300px;">
                    ${invitesH || '<p style="color:var(--muted); font-size:13px;">No pending invites</p>'}
                    ${friendsH}
                </div>
            </div>`;
            
            el('mixify-dashboard').innerHTML = mainH;
            
            // Update Notification Badge
            const badgeCount = d.invites.length;
            const mixifyIcons = [el('m-mixify'), el('sidebar-mixify')];
            mixifyIcons.forEach(icon => {
                if (!icon) return;
                let badge = icon.querySelector('.nav-badge');
                if (badgeCount > 0) {
                    if (!badge) {
                        badge = document.createElement('div');
                        badge.className = 'nav-badge';
                        badge.style = "position:absolute; top:5px; right:15px; width:8px; height:8px; background:var(--primary); border-radius:50%; box-shadow:0 0 10px var(--primary);";
                        icon.style.position = 'relative';
                        icon.appendChild(badge);
                    }
                } else if (badge) {
                    badge.remove();
                }
            });
        } catch(e) { }
    }

    async function syncMixifyStatus() {
        if (!currentUser || !tracks[currentTrackIndex] || audioEl.paused) return;
        const t = tracks[currentTrackIndex];
        const time = audioEl.currentTime + streamOffset;
        try { await apiFetch('/api/mixify/status', { method: 'POST', body: JSON.stringify({ username: currentUser, song: t, time: time }) }); } catch(e) {}
    }
    audioEl.addEventListener('play', syncMixifyStatus);
    window.showSearch = showSearch;
    window.showLibrary = showLibrary;
    function renderTracks(container, list) {
        container.innerHTML = ''; if (!list || list.length === 0) { container.innerHTML = '<p style="color:#555; padding:20px;">No results found.</p>'; return; }
        list.forEach((t, i) => {
            const card = document.createElement('div'); card.className = 'track-card'; card.innerHTML = `<img src="${t.cover || 'assets/velora-logo.png'}"><h4>${t.title}</h4><p>${t.artist}</p>`;
            card.onclick = () => loadTrack(i, list); container.appendChild(card);
        });
    }

    const togglePlay = () => { if (!audioEl.paused) audioEl.pause(); else audioEl.play().catch(() => {}); setTimeout(updateUI, 100); };
    [ui.play, ui.dPlay].forEach(b => { if(b) b.onclick = togglePlay; });
    [ui.next, ui.dNext].forEach(b => { if(b) b.onclick = nextTrack; });
    [ui.prev, ui.dPrev].forEach(b => { if(b) b.onclick = prevTrack; });
    [ui.loop, ui.dLoop].forEach(b => { if(b) b.onclick = () => { isLooping = !isLooping; updateUI(); }; });
    [ui.like, ui.dLike].forEach(b => { if(b) b.onclick = () => {
        const t = tracks[currentTrackIndex]; if(!t) return;
        const idx = likedSongs.findIndex(s => s.id === t.id); if (idx > -1) likedSongs.splice(idx, 1); else likedSongs.push(t);
        localStorage.setItem('v-liked', JSON.stringify(likedSongs)); updateLikeBtn(); syncToCloud();
    }; });

    if (ui.search) ui.search.onkeypress = (e) => { if (e.key === 'Enter') performSearch(e.target.value.trim()); };
    async function performSearch(q) { 
        if (!q) return; 
        syncNav('search'); ui.home.style.display = 'none'; ui.searchView.style.display = 'block'; 
        const st = el('search-title'); if(st) st.textContent = `Searching for "${q}"...`; 
        ui.searchGrid.innerHTML = `<div style="width:100%;text-align:center;padding:60px 20px;color:var(--primary);font-size:24px;font-weight:700;display:flex;flex-direction:column;gap:15px;"><i class="fa-solid fa-magnifying-glass fa-bounce" style="font-size:48px;"></i> Searching...</div>`;
        try { 
            const d = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`); 
            showSearch(d, `Results for "${q}"`); 
            tracks = d; 
        } catch(e) {
            ui.searchGrid.innerHTML = `<p style="color:#ff4444; padding:20px;">Error searching.</p>`;
        } 
    }

    const openDetails = () => { if (currentTrackIndex > -1) ui.detailsView.classList.remove('hidden'); };
    [ui.cover, ui.title].forEach(b => { if(b) b.onclick = openDetails; });
    if (ui.dClose) ui.dClose.onclick = () => ui.detailsView.classList.add('hidden');
    if (ui.dQueue) ui.dQueue.onclick = () => {
        let h = tracks.map((t,i) => `<div onclick="loadTrack(${i}, tracks); document.getElementById('close-modal').click();" style="display:flex;align-items:center;gap:12px;padding:12px;border-radius:12px;background:${i===currentTrackIndex?'rgba(255,0,85,0.1)':'transparent'};cursor:pointer;"><img src="${t.cover}" style="width:40px;height:40px;border-radius:6px;"><div><div style="font-size:14px;font-weight:700;">${t.title}</div><div style="font-size:12px;color:#555;">${t.artist}</div></div></div>`).join('');
        h += `<button onclick="document.getElementById('close-modal').click();" class="s-action-btn danger" style="width:100%; margin-top:20px;"><i class="fa-solid fa-xmark"></i> Close Play Next</button>`;
        showModal('Up Next', h);
    };

    async function performAuth(endpoint) {
        const u = el('auth-user').value.trim(); const p = el('auth-pass').value; if (!u || !p) return alert("Fields required");
        try { 
            const d = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify({ username: u, password: p }) }); 
            if (d.status === 'success') { ui.modal.style.display='none'; currentUser=u; localStorage.setItem('v-username', u); location.reload(); }
            else alert(d.error);
        } catch(e) { alert(e.message); }
    }
    if (ui.loginBtn) ui.loginBtn.onclick = () => { 
        const h = `
        <div style="display:flex; flex-direction:column; gap:20px; padding:10px;">
            <div style="text-align:center; margin-bottom:10px;">
                <img src="assets/velora-logo.png" style="width:60px; border-radius:15px; margin-bottom:15px; box-shadow:0 10px 30px rgba(0,0,0,0.5);">
                <h3 style="margin:0; font-size:20px;">Welcome to Velora</h3>
                <p style="color:var(--muted); font-size:13px; margin:5px 0 0 0;">Sign in to sync your music and preferences</p>
            </div>
            <div style="display:flex; flex-direction:column; gap:12px;">
                <input type="text" id="auth-user" placeholder="Username" style="width:100%; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:white; padding:14px; border-radius:14px; font-size:14px; outline:none; transition:0.3s;" onfocus="this.style.borderColor='var(--primary)'" onblur="this.style.borderColor='rgba(255,255,255,0.1)'">
                <input type="password" id="auth-pass" placeholder="Password" style="width:100%; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:white; padding:14px; border-radius:14px; font-size:14px; outline:none; transition:0.3s;" onfocus="this.style.borderColor='var(--primary)'" onblur="this.style.borderColor='rgba(255,255,255,0.1)'">
            </div>
            <div style="display:flex; gap:12px; margin-top:5px;">
                <button id="auth-login-btn" style="flex:1; background:linear-gradient(135deg, var(--primary), #cc0044); color:#fff; border:none; padding:14px; border-radius:14px; font-weight:700; cursor:pointer; box-shadow:0 4px 15px rgba(var(--primary-rgb),0.3); transition:0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='translateY(0)'">Sign In</button>
                <button id="auth-reg-btn" style="flex:1; background:rgba(255,255,255,0.05); color:white; border:1px solid rgba(255,255,255,0.1); padding:14px; border-radius:14px; font-weight:700; cursor:pointer; transition:0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">Register</button>
            </div>
        </div>`;
        showModal('Velora Access', h); 
        setTimeout(() => { el('auth-login-btn').onclick = () => performAuth('/api/login'); el('auth-reg-btn').onclick = () => performAuth('/api/register'); }, 100); 
    };

    function updateUserUI() { 
        if (currentUser) { 
            if (ui.loginBtn) ui.loginBtn.style.display = 'none'; 
            if (ui.userProfile) { 
                ui.userProfile.style.display = 'flex'; 
                ui.userName.textContent = currentUser; 
                if (ui.userInitials) {
                    if (userAvatar) {
                        ui.userInitials.innerHTML = `<img src="${userAvatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">`;
                    } else {
                        ui.userInitials.textContent = currentUser[0].toUpperCase();
                    }
                }
            } 
        } 
    }
    async function syncToCloud() { if (!currentUser) return; apiFetch('/api/sync/liked', { method: 'POST', body: JSON.stringify({ username: currentUser, songs: likedSongs }) }); apiFetch('/api/sync/playlists', { method: 'POST', body: JSON.stringify({ username: currentUser, playlists: playlists }) }); apiFetch('/api/sync/profile', { method: 'POST', body: JSON.stringify({ username: currentUser, avatar: userAvatar, custom_bg: customBgImg }) }); }
    async function syncFromCloud() { if (!currentUser) return; try { const d = await apiFetch(`/api/get_data?username=${currentUser}`); if (d.liked) likedSongs = d.liked; if (d.playlists) playlists = d.playlists; if (d.avatar) userAvatar = d.avatar; if (d.email) { userEmail = d.email; localStorage.setItem('v-email', d.email); } if (d.custom_bg) { customBgImg = d.custom_bg; applyBg(); } updateUserUI(); showHome(); } catch (e) { } }

    window.logout = () => { localStorage.clear(); location.reload(); };
    window.downloadCurrent = () => { const t = tracks[currentTrackIndex]; if(!t) return; location.href = `/api/stream?id=${t.id}&download=1&title=${encodeURIComponent(t.title)}`; };
    window.addToPlaylistModal = () => { let ph = '<div style="display:flex; flex-direction:column; gap:8px;">'; Object.keys(playlists).forEach(n => ph += `<button onclick="window.addToPlaylist('${n}')" style="background:#111; color:white; border:none; padding:12px; border-radius:10px; text-align:left;">${n}</button>`); ph += '</div>'; showModal('Add to Playlist', ph); };
    window.addToPlaylist = (n) => { const t = tracks[currentTrackIndex]; if(t && !playlists[n].songs.some(s=>s.id===t.id)) { playlists[n].songs.push(t); localStorage.setItem('v-playlists', JSON.stringify(playlists)); syncToCloud(); alert('Added!'); } ui.modal.style.display='none'; };
    function showModal(title, body) { if (ui.modal) { ui.modalTitle.textContent = title; ui.modalBody.innerHTML = body; ui.modal.style.display = 'flex'; } }
    if (ui.modalClose) ui.modalClose.onclick = () => ui.modal.style.display = 'none';
    updateUserUI(); 
    showHome(); 
    if (currentUser) {
        syncFromCloud();
    } else {
        setTimeout(() => { if (ui.loginBtn) ui.loginBtn.click(); }, 1000);
    }

    window.openSettings = () => {
        const h = `
        <div class="settings-container">
            <div class="settings-tabs">
                <button class="s-tab active" onclick="window.switchSTab('account', this)"><i class="fa-solid fa-user"></i> Account</button>
                <button class="s-tab" onclick="window.switchSTab('pref', this)"><i class="fa-solid fa-sliders"></i> Preferences</button>
                <button class="s-tab" onclick="window.switchSTab('about', this)"><i class="fa-solid fa-circle-info"></i> About</button>
            </div>
            
            <div class="settings-content-wrap">
                <div id="stab-account" class="stab-content active">
                    <div class="account-header">
                        <div class="user-avatar-huge">${userAvatar ? `<img src="${userAvatar}">` : (currentUser ? currentUser[0].toUpperCase() : 'V')}</div>
                        <div class="account-info-main">
                            <div class="account-name-large">${currentUser||'Guest'}</div>
                            <div class="account-badge">${currentUser ? 'Premium Enthusiast' : 'Guest Member'}</div>
                        </div>
                    </div>
                    <div class="account-actions">
                        ${currentUser ? 
                            `<button onclick="logout()" class="s-action-btn danger" style="width:100%;"><i class="fa-solid fa-right-from-bracket"></i> Sign Out</button>`
                            :
                            `<button onclick="document.getElementById('login-btn').click(); document.getElementById('close-modal').click();" class="s-action-btn primary" style="width:100%;"><i class="fa-solid fa-user-plus"></i> Sign In</button>`
                        }
                    </div>

                    ${currentUser ? `
                    <div class="pref-card">
                        <h3><i class="fa-solid fa-lock"></i> Security</h3>
                        <button onclick="window.openSecurity()" class="s-action-btn" style="width:100%;"><i class="fa-solid fa-key"></i> Change Password</button>
                    </div>` : ''}
                </div>

                <div id="stab-pref" class="stab-content">
                    <div class="pref-card">
                        <h3><i class="fa-solid fa-palette"></i> Visual Experience</h3>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>Accent Color</label>
                                <span>Primary theme color for buttons and highlights.</span>
                            </div>
                            <input type="color" id="set-bg-color" value="${localStorage.getItem('v-bg-color') || '#ff0055'}" class="pref-input" style="width:50px; height:40px; padding:2px;">
                        </div>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>Background Media</label>
                                <span>Upload a custom background image.</span>
                            </div>
                            <input type="file" id="set-bg-media" accept="image/*" style="display:none;">
                            <button onclick="document.getElementById('set-bg-media').click()" class="s-action-btn"><i class="fa-solid fa-cloud-arrow-up"></i> Upload</button>
                        </div>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>RGB Aesthetic</label>
                                <span>Toggle dynamic color cycling on key elements.</span>
                            </div>
                            <div class="s-toggle ${localStorage.getItem('v-rgb') === 'true' ? 'active' : ''}" onclick="toggleRGB(this)"></div>
                        </div>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>Song Info Scale</label>
                                <span>Adjust the size of the player details view.</span>
                            </div>
                            <div style="display:flex; align-items:center; gap:10px;">
                                <input type="range" id="set-details-scale" min="0.5" max="1.5" step="0.1" value="${localStorage.getItem('v-details-scale') || '1'}" class="volume-slider" style="width:100px;">
                                <span id="scale-val-display" style="font-size:12px; color:var(--muted); min-width:30px;">${Number(localStorage.getItem('v-details-scale') || 1).toFixed(1)}x</span>
                            </div>
                        </div>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>API Endpoint</label>
                                <span>URL of your Velora Python server.</span>
                            </div>
                            <input type="text" id="set-api-base" placeholder="http://127.0.0.1:8002" value="${localStorage.getItem('v-api-base') || ''}" class="pref-input" style="width:180px;">
                        </div>
                    </div>

                    <div class="pref-card">
                        <h3><i class="fa-solid fa-volume-high"></i> Audio Quality</h3>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>High Fidelity Streaming</label>
                                <span>Enable 320kbps audio where available.</span>
                            </div>
                            <div class="s-toggle active"></div>
                        </div>
                        <div class="pref-row">
                            <div class="pref-info">
                                <label>Autoplay</label>
                                <span>Play next track automatically.</span>
                            </div>
                            <div class="s-toggle ${localStorage.getItem('v-autoplay') !== 'false' ? 'active' : ''}" onclick="toggleAutoplay(this)"></div>
                        </div>
                        <button onclick="localStorage.clear(); location.reload();" class="s-action-btn danger" style="width:100%; margin-top:20px;"><i class="fa-solid fa-triangle-exclamation"></i> Factory Reset All Settings</button>
                    </div>
                </div>

                <div id="stab-about" class="stab-content">
                    <div class="about-card" style="text-align:center; padding:40px 20px;">
                        <img src="assets/velora-logo.png" style="width:80px; border-radius:20px; margin-bottom:20px; box-shadow:0 10px 30px rgba(0,0,0,0.5);">
                        <h2 style="margin:0;">Velora Music Engine</h2>
                        <p style="color:var(--muted);">Version 5.92 Stable (Cinematic)</p>
                        <div style="display:flex; justify-content:center; gap:20px; margin:30px 0;">
                            <a href="https://www.instagram.com/tg.__.ashenly17?igsh=MW8wczlzMTlmNjYwOQ==" target="_blank" style="color:var(--primary); text-decoration:none; font-weight:700; display:flex; align-items:center; gap:8px;">
                                <i class="fa-brands fa-instagram" style="font-size:20px;"></i> Instagram
                            </a>
                        </div>
                        <p style="font-size:12px; color:var(--muted); opacity:0.6;">&copy; 2026 Velora Team. All rights reserved.</p>
                    </div>
                </div>
            </div>
        </div>`;
        showModal('Settings', h);
        
        window.switchSTab = (tabId, btn) => {
            document.querySelectorAll('.s-tab').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.stab-content').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            el('stab-' + tabId).classList.add('active');
        };

        window.toggleRGB = (btn) => {
            const active = btn.classList.toggle('active');
            localStorage.setItem('v-rgb', active);
            notify(`RGB Theme ${active ? 'Enabled' : 'Disabled'}`);
        };

        window.toggleAutoplay = (btn) => {
            const active = btn.classList.toggle('active');
            localStorage.setItem('v-autoplay', active);
            notify(`Autoplay ${active ? 'Enabled' : 'Disabled'}`);
        };


        setTimeout(() => {
            const sds = el('set-details-scale');
            if (sds) sds.oninput = (e) => {
                const val = e.target.value;
                el('scale-val-display').textContent = Number(val).toFixed(1) + 'x';
                localStorage.setItem('v-details-scale', val);
                document.documentElement.style.setProperty('--details-scale', val);
            };
            const sbc = el('set-bg-color'); 
            if(sbc) sbc.onchange = (e) => { 
                localStorage.setItem('v-bg-color', e.target.value); 
                applyBg();
                notify("Color theme updated");
            };
            const sab = el('set-api-base');
            if(sab) sab.onchange = (e) => {
                let val = e.target.value.trim();
                if (val && !val.startsWith('http')) val = 'http://' + val;
                if (val && val.endsWith('/')) val = val.slice(0, -1);
                localStorage.setItem('v-api-base', val);
                notify("API Endpoint updated. Reloading...");
                setTimeout(() => location.reload(), 1000);
            };
            const sbm = el('set-bg-media'); 
            if(sbm) sbm.onchange = (e) => { 
                const file = e.target.files[0]; 
                if (file) { 
                    const reader = new FileReader(); 
                    reader.onload = (ev) => { 
                        localStorage.setItem('v-bg-img', ev.target.result); 
                        applyBg();
                        notify("Background updated");
                    }; 
                    reader.readAsDataURL(file); 
                } 
            };
        }, 100);
    };
    window.performPassChange = async () => {
        const old = el('old-pass').value;
        const newP = el('new-pass').value;
        if (!old || !newP) return notify("Both fields required", "error");
        try {
            await apiFetch('/api/auth/change_password', { 
                method: 'POST', 
                body: JSON.stringify({ username: currentUser, old_password: old, new_password: newP }) 
            });
            notify("Password updated successfully!");
            ui.modal.style.display = 'none';
        } catch(e) { notify(e.message, "error"); }
    };

    window.openSecurity = () => {
        showModal('Security', `
            <div style="padding:20px;">
                <p style="margin-bottom:20px; color:#888; font-size:14px;">Update your account password to keep your music profile safe.</p>
                <div style="display:flex; flex-direction:column; gap:12px;">
                    <input type="password" id="old-pass" placeholder="Current Password" style="width:100%; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:white; padding:14px; border-radius:14px; font-size:14px; outline:none;">
                    <input type="password" id="new-pass" placeholder="New Password" style="width:100%; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:white; padding:14px; border-radius:14px; font-size:14px; outline:none;">
                </div>
                <button onclick="window.performPassChange()" style="width:100%; background:var(--primary); color:white; border:none; padding:16px; border-radius:14px; font-weight:700; cursor:pointer; margin-top:20px; transition:0.3s;" onmouseover="this.style.transform='scale(1.02)'" onmouseout="this.style.transform='scale(1)'">Update Password</button>
            </div>
        `);
    };

    if (ui.modal) {
        ui.modal.addEventListener('keypress', (e) => {
            if (e.target.tagName === 'INPUT') e.stopPropagation();
        });
    }

    if (el('sidebar-settings')) el('sidebar-settings').onclick = window.openSettings;
    if (el('m-settings')) el('m-settings').onclick = window.openSettings;

})();
