import hashlib

passwords = ["12345678", "password", "123456", "admin", "velora", "c0ld_petals", "guest"]

for p in passwords:
    h = hashlib.sha256(p.encode()).hexdigest()
    print(f"{p}: {h}")

# Also check the hash itself
target = "82b997b33af169666770e1a12d157ee784f971e0cda871b440cb35daa9c8f241"
print(f"Target: {target}")
