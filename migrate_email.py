import sqlite3
conn = sqlite3.connect('velora.db')
c = conn.cursor()
try:
    c.execute('ALTER TABLE users ADD COLUMN email TEXT;')
    conn.commit()
    print('Column added successfully')
except Exception as e:
    print(f'Error or column already exists: {e}')
finally:
    conn.close()
