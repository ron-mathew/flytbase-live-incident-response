import sqlite3

c = sqlite3.connect(":memory:")
print("sqlite", sqlite3.sqlite_version)
print("fk default", c.execute("PRAGMA foreign_keys").fetchone())
c.execute("PRAGMA foreign_keys=ON")
print("fk on", c.execute("PRAGMA foreign_keys").fetchone())
c.executescript(
    """
    CREATE TABLE incidents (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL,
      FOREIGN KEY (creator_id) REFERENCES participants(id)
    );
    CREATE TABLE participants (
      id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL,
      FOREIGN KEY (incident_id) REFERENCES incidents(id)
    );
    """
)
print("circular create ok")
try:
    c.execute("INSERT INTO incidents (id, creator_id) VALUES ('i1','p1')")
    print("immediate insert unexpectedly ok")
except sqlite3.IntegrityError as e:
    print("immediate insert rejected:", e)
    c.rollback()

c.execute("BEGIN")
c.execute("PRAGMA defer_foreign_keys=ON")
print(
    "inside txn defer",
    c.execute("PRAGMA defer_foreign_keys").fetchone(),
    "fk",
    c.execute("PRAGMA foreign_keys").fetchone(),
)
c.execute("INSERT INTO incidents (id, creator_id) VALUES ('i1','p1')")
c.execute("INSERT INTO participants (id, incident_id) VALUES ('p1','i1')")
c.execute("COMMIT")
print("deferred commit", c.execute("SELECT id, creator_id FROM incidents").fetchall())

c.execute("BEGIN")
c.execute("PRAGMA defer_foreign_keys=ON")
c.execute("INSERT INTO incidents (id, creator_id) VALUES ('i2','')")
try:
    c.execute("COMMIT")
    print("empty creator unexpectedly committed")
except sqlite3.IntegrityError as e:
    print("empty creator rejected:", e)
    c.rollback()
print("incident count", c.execute("SELECT COUNT(*) FROM incidents").fetchone())

# foreign_keys pragma inside a transaction is a no-op
c2 = sqlite3.connect(":memory:")
c2.execute("BEGIN")
c2.execute("PRAGMA foreign_keys=ON")
print("fk set inside txn", c2.execute("PRAGMA foreign_keys").fetchone())
c2.execute("COMMIT")
print("fk after commit still", c2.execute("PRAGMA foreign_keys").fetchone())
