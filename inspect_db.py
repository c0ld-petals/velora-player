import sqlite3

def check():
    conn = sqlite3.connect('velora.db')
    c = conn.cursor()
    users = c.execute("SELECT username, password FROM users").fetchall()
    for u, p in users:
        print(f"User: {u}, Pass length: {len(p)}, Pass start: {p[:5]}...")
    conn.close()

if __name__ == "__main__":
    check()
