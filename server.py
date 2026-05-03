import os, sys, json, time, sqlite3, subprocess, threading, requests, urllib.parse, hashlib, random
from flask import Flask, request, jsonify, Response, send_file, send_from_directory
from flask_cors import CORS
from contextlib import contextmanager
try:
    import psycopg2
    from psycopg2 import extras as psycopg2_extras
except ImportError:
    psycopg2 = None

app = Flask(__name__)
CORS(app)
PORT = int(os.environ.get('PORT', 8002))
DB_FILE = "velora.db"
CACHE_DIR = "cache"
if not os.path.exists(CACHE_DIR): os.makedirs(CACHE_DIR)

url_cache = {}
cache_lock = threading.Lock()
active_otps = {} # {email: {"code": "123456", "expires": timestamp}}

def hash_pass(p): return hashlib.sha256(p.encode()).hexdigest()

# ── DATABASE ──────────────────────────────────────────────────────────────────
DATABASE_URL = os.environ.get('DATABASE_URL')

def q(query):
    if DATABASE_URL:
        return query.replace('?', '%s').replace('INSERT OR REPLACE', 'INSERT').replace("strftime('%s',", "EXTRACT(EPOCH FROM")
    return query

class DBCursor:
    def __init__(self, cursor_or_conn):
        self.obj = cursor_or_conn
    def execute(self, query, params=None):
        final_query = q(query)
        # Handle "INSERT ... ON CONFLICT" for Postgres mixify sessions
        if DATABASE_URL and "INSERT INTO mixify_sessions" in final_query:
             if "ON CONFLICT" not in final_query:
                 final_query += " ON CONFLICT (username) DO UPDATE SET song_id=EXCLUDED.song_id, title=EXCLUDED.title, artist=EXCLUDED.artist, cover=EXCLUDED.cover, start_time=EXCLUDED.start_time, updated_at=CURRENT_TIMESTAMP"
        
        if DATABASE_URL:
            self.obj.execute(final_query, params)
            return self
        else:
            return self.obj.execute(final_query, params or ())
    def fetchone(self): return self.obj.fetchone()
    def fetchall(self): return self.obj.fetchall()
    def __iter__(self): return iter(self.obj)

@contextmanager
def db():
    if DATABASE_URL:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor(cursor_factory=psycopg2_extras.RealDictCursor)
        try:
            yield DBCursor(cur)
            conn.commit()
        finally:
            cur.close()
            conn.close()
    else:
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        try:
            yield DBCursor(conn)
            conn.commit()
        finally:
            conn.close()

def init_db():
    with db() as c:
        c.execute("CREATE TABLE IF NOT EXISTS users (username VARCHAR PRIMARY KEY, password TEXT, avatar TEXT, custom_bg TEXT)")
        c.execute("CREATE TABLE IF NOT EXISTS liked_songs (username TEXT, song_id TEXT, title TEXT, artist TEXT, cover TEXT, timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
        c.execute("CREATE TABLE IF NOT EXISTS recently_played (username TEXT, song_id TEXT, title TEXT, artist TEXT, cover TEXT, timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
        c.execute("CREATE TABLE IF NOT EXISTS playlists (username TEXT, playlist_name TEXT, song_id TEXT, title TEXT, artist TEXT, cover TEXT)")
        c.execute("CREATE TABLE IF NOT EXISTS mixify_invites (from_user TEXT, to_user TEXT, status TEXT DEFAULT 'pending')")
        c.execute("CREATE TABLE IF NOT EXISTS mixify_sessions (username VARCHAR UNIQUE, song_id TEXT, title TEXT, artist TEXT, cover TEXT, start_time DOUBLE PRECISION, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")

init_db()

def ok(d): return jsonify(d), 200
def err(m, c=400): return jsonify({"error": m}), c

# ── STATIC FILES ──────────────────────────────────────────────────────────────
@app.route('/')
def index(): return send_file('index.html')

@app.route('/<path:path>')
def static_proxy(path):
    if os.path.exists(path): return send_from_directory('.', path)
    return err("Not found", 404)

# ── AUTH ──────────────────────────────────────────────────────────────────────
@app.route('/api/login', methods=['POST', 'OPTIONS'])
def login():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); p = d.get('password')
    if not u or not p: return err("Missing fields")
    hp = hash_pass(p)
    print(f"[AUTH] Login attempt: {u}")
    with db() as c:
        user = c.execute("SELECT * FROM users WHERE username=? AND password=?", (u, hp)).fetchone()
        if user: return ok({"status": "success", "username": user['username']})
    return err("Invalid credentials", 401)

@app.route('/api/register', methods=['POST', 'OPTIONS'])
def register():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); p = d.get('password')
    if not u or not p: return err("Fields required", 400)
    hp = hash_pass(p)
    print(f"[AUTH] Register attempt: {u}")
    with db() as c:
        try:
            c.execute("INSERT INTO users (username, password) VALUES (?,?)", (u, hp))
            return ok({"status": "success"})
        except Exception as e: 
            print(f"[AUTH] Register error: {e}")
            return err("Username taken", 400)

@app.route('/api/auth/change_password', methods=['POST', 'OPTIONS'])
def change_password():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); old = d.get('old_password'); new = d.get('new_password')
    if not all([u, old, new]): return err("Missing fields")
    hold = hash_pass(old); hnew = hash_pass(new)
    with db() as c:
        user = c.execute("SELECT * FROM users WHERE username=? AND password=?", (u, hold)).fetchone()
        if not user: return err("Old password incorrect", 401)
        c.execute("UPDATE users SET password=? WHERE username=?", (hnew, u))
        print(f"[AUTH] Password changed for: {u}")
        return ok({"status": "success"})

# ── USER DATA ─────────────────────────────────────────────────────────────────
@app.route('/api/sync/liked', methods=['POST', 'OPTIONS'])
def sync_liked():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); songs = d.get('songs', [])
    print(f"[SYNC] Liked songs for: {u}")
    with db() as c:
        c.execute("DELETE FROM liked_songs WHERE username=?", (u,))
        for s in songs:
            c.execute("INSERT INTO liked_songs (username, song_id, title, artist, cover) VALUES (?,?,?,?,?)", 
                      (u, s.get('id'), s.get('title'), s.get('artist'), s.get('cover')))
    return ok({"status": "synced"})

@app.route('/api/sync/profile', methods=['POST', 'OPTIONS'])
def sync_profile():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); a = d.get('avatar'); bg = d.get('custom_bg')
    print(f"[SYNC] Profile for: {u}")
    with db() as c:
        c.execute("UPDATE users SET avatar=?, custom_bg=? WHERE username=?", (a, bg, u))
    return ok({"status": "synced"})

@app.route('/api/sync/playlists', methods=['POST', 'OPTIONS'])
def sync_playlists():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); pl = d.get('playlists', {})
    print(f"[SYNC] Playlists for: {u}")
    with db() as c:
        c.execute("DELETE FROM playlists WHERE username=?", (u,))
        for name, data in pl.items():
            for s in data.get('songs', []):
                c.execute("INSERT INTO playlists (username, playlist_name, song_id, title, artist, cover) VALUES (?,?,?,?,?,?)",
                          (u, name, s.get('id'), s.get('title'), s.get('artist'), s.get('cover')))
    return ok({"status": "synced"})

@app.route('/api/track_play', methods=['POST', 'OPTIONS'])
def track_play():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); s = d.get('song')
    with db() as c:
        c.execute("INSERT INTO recently_played (username, song_id, title, artist, cover) VALUES (?,?,?,?,?)", 
                  (u, s.get('id'), s.get('title'), s.get('artist'), s.get('cover')))
    return ok({"status": "recorded"})

@app.route('/api/get_data')
def get_data():
    u = request.args.get('username', '')
    res = {"liked": [], "playlists": {}, "avatar": None, "custom_bg": None}
    with db() as c:
        res['liked'] = [dict(r) for r in c.execute("SELECT song_id as id, title, artist, cover FROM liked_songs WHERE username=?", (u,)).fetchall()]
        plist = c.execute("SELECT playlist_name, song_id, title, artist, cover FROM playlists WHERE username=?", (u,)).fetchall()
        for p in plist:
            name = p['playlist_name']
            if name not in res['playlists']: res['playlists'][name] = {"songs": [], "cover": p['cover']}
            res['playlists'][name]['songs'].append({"id": p['song_id'], "title": p['title'], "artist": p['artist'], "cover": p['cover']})
        
        user = c.execute("SELECT avatar, custom_bg FROM users WHERE username=?", (u,)).fetchone()
        if user: 
            res['avatar'] = user['avatar']
            res['custom_bg'] = user['custom_bg']
    return ok(res)

@app.route('/api/get_home')
def get_home():
    u = request.args.get('username', '')
    seeds = ["Lofi Hip Hop", "Modern Bollywood", "Indie Pop", "Synthwave", "Global Top Hits"]
    trend = ["Coke Studio", "The Weeknd", "Arijit Singh", "Lofi Beats", "Phonk"]
    res = {"seed": seeds[int(time.time()) % 5], "trend_q": trend[int(time.time()) % 5], "recent": []}
    if u:
        with db() as c:
            res['recent'] = [{"id": x['song_id'], "title": x['title'], "artist": x['artist'], "cover": x['cover']} 
                             for x in c.execute("SELECT song_id, title, artist, cover, MAX(timestamp) as max_ts FROM recently_played WHERE username=? GROUP BY song_id ORDER BY max_ts DESC LIMIT 10", (u,)).fetchall()]
    return ok(res)

# ── SEARCH ────────────────────────────────────────────────────────────────────
@app.route('/api/search')
def search():
    q = request.args.get('q', '')
    if not q: return ok([])
    try:
        # Try live search with a timeout to avoid hanging on rate limits
        out = subprocess.check_output(["yt-dlp", "ytsearch15:" + q, "--dump-json", "--no-playlist", "--flat-playlist"], timeout=15).decode()
        tracks = []
        for line in out.split('\n'):
            if not line.strip(): continue
            j = json.loads(line)
            tracks.append({"id": j.get('id'), "title": j.get('title'), "artist": j.get('uploader'), "cover": f"https://i.ytimg.com/vi/{j.get('id')}/hqdefault.jpg", "duration": j.get('duration')})
        if tracks: return ok(tracks)
        raise Exception("No tracks found")
    except Exception as e: 
        print(f"Search fallback triggered for '{q}': {str(e)}")
        # Tier 1 Fallback: Database Community Hits
        with db() as c:
            fallback = [{"id": x['song_id'], "title": x['title'], "artist": x['artist'], "cover": x['cover']} 
                         for x in c.execute("""
                            SELECT song_id, title, artist, cover 
                            FROM (
                                SELECT song_id, title, artist, cover FROM recently_played
                                UNION
                                SELECT song_id, title, artist, cover FROM liked_songs
                            ) 
                            GROUP BY song_id 
                            LIMIT 15
                         """).fetchall()]
        
        # Tier 2 Fallback: Global Essentials (Hardcoded high-quality cached IDs)
        if not fallback:
            fallback = [
                {"id": "4NRXx6U8ABQ", "title": "Velora Chill Beats", "artist": "Velora Music", "cover": "https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg"},
                {"id": "8JW6qzPCkE8", "title": "Night Drive", "artist": "Community Mix", "cover": "https://i.ytimg.com/vi/8JW6qzPCkE8/hqdefault.jpg"},
                {"id": "OcGe6Hy8qOE", "title": "Late Night Lo-Fi", "artist": "Velora Originals", "cover": "https://i.ytimg.com/vi/OcGe6Hy8qOE/hqdefault.jpg"}
            ]
            
        return ok(fallback)

# ── STREAM ────────────────────────────────────────────────────────────────────
@app.route('/api/stream')
def stream():
    vid = request.args.get('id', '')
    start = request.args.get('start', '0')
    is_dl = request.args.get('download', '0') == '1'
    title = request.args.get('title', 'song')

    def generate():
        cache_file = os.path.join(CACHE_DIR, f"{vid}.mp3")
        proc = None
        if os.path.exists(cache_file):
            cmd = ["ffmpeg", "-ss", start, "-i", cache_file, "-f", "mp3", "pipe:1"]
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        else:
            now = time.time(); direct_url = None
            with cache_lock:
                cached = url_cache.get(vid, (None, 0))
                if not cached[0] or now > cached[1]:
                    try:
                        direct_url = subprocess.check_output(["yt-dlp", "-f", "bestaudio", "-g", f"https://www.youtube.com/watch?v={vid}"]).decode().strip()
                        url_cache[vid] = (direct_url, now + 3600)
                    except: pass
                else: direct_url = cached[0]
            if direct_url:
                cmd = ["ffmpeg", "-ss", start, "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5", "-i", direct_url, "-f", "mp3", "pipe:1"]
                proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                if start == '0': threading.Thread(target=bg_cache, args=(vid, direct_url), daemon=True).start()
        if proc:
            try:
                while True:
                    chunk = proc.stdout.read(8192)
                    if not chunk: break
                    yield chunk
            finally: proc.terminate()
    headers = {'Access-Control-Allow-Origin': '*'}
    if is_dl: headers['Content-Disposition'] = f'attachment; filename="{title}.mp3"'
    return Response(generate(), mimetype='audio/mpeg', headers=headers)

def bg_cache(vid, url):
    target = os.path.join(CACHE_DIR, f"{vid}.mp3")
    if os.path.exists(target): return
    subprocess.run(["yt-dlp", "-f", "bestaudio", "-o", target, f"https://www.youtube.com/watch?v={vid}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

# ── MIXIFY HUB ────────────────────────────────────────────────────────────────
@app.route('/api/mixify/invite', methods=['POST', 'OPTIONS'])
def mixify_invite():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); to = d.get('to_user')
    if not u or not to: return err("Missing users")
    with db() as c:
        c.execute("INSERT INTO mixify_invites (from_user, to_user) VALUES (?,?)", (u, to))
    return ok({"status": "sent"})

@app.route('/api/mixify/accept', methods=['POST', 'OPTIONS'])
def mixify_accept():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); from_user = d.get('from_user')
    with db() as c:
        c.execute("UPDATE mixify_invites SET status='accepted' WHERE from_user=? AND to_user=?", (from_user, u))
    return ok({"status": "accepted"})

@app.route('/api/mixify/remove', methods=['POST', 'OPTIONS'])
def mixify_remove():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); target = d.get('target_user')
    with db() as c:
        c.execute("DELETE FROM mixify_invites WHERE (from_user=? AND to_user=?) OR (from_user=? AND to_user=?)", (u, target, target, u))
    return ok({"status": "removed"})

@app.route('/api/mixify/status', methods=['POST', 'OPTIONS'])
def mixify_status():
    if request.method == 'OPTIONS': return ok({})
    d = request.json or {}; u = d.get('username'); s = d.get('song'); t = d.get('time', 0)
    if not u: return err("Missing username")
    with db() as c:
        if s:
            c.execute("INSERT OR REPLACE INTO mixify_sessions (username, song_id, title, artist, cover, start_time, updated_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)", 
                      (u, s.get('id'), s.get('title'), s.get('artist'), s.get('cover'), t))
        else:
            c.execute("DELETE FROM mixify_sessions WHERE username=?", (u,))
    return ok({"status": "updated"})

@app.route('/api/mixify/hub')
def mixify_hub():
    u = request.args.get('username')
    if not u: return err("Missing user")
    with db() as c:
        invites = [dict(r) for r in c.execute("SELECT from_user FROM mixify_invites WHERE to_user=? AND status='pending'", (u,)).fetchall()]
        friends_rows = c.execute("SELECT from_user, to_user FROM mixify_invites WHERE status='accepted' AND (from_user=? OR to_user=?)", (u, u)).fetchall()
        friends = [r['from_user'] if r['to_user'] == u else r['to_user'] for r in friends_rows]
        sessions = []
        if friends:
            placeholders = ','.join('?' * len(friends))
            sessions = [dict(r) for r in c.execute(f"SELECT username, song_id, title, artist, cover, start_time, strftime('%s', updated_at) as updated_ts FROM mixify_sessions WHERE username IN ({placeholders})", friends).fetchall()]
    return ok({"invites": invites, "friends": friends, "sessions": sessions})

# ── CORS everywhere ───────────────────────────────────────────────────────────
@app.after_request
def cors(r):
    r.headers['Access-Control-Allow-Origin'] = '*'
    r.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    r.headers['Access-Control-Allow-Headers'] = 'Content-Type'
    return r

if __name__ == '__main__':
    print(f"Velora Flask v5.65 on port {PORT}")
    app.run(host='0.0.0.0', port=PORT, threaded=True)
