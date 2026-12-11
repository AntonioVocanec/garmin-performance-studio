# Dated activity review

Activated the QA artifact and restarted the scheduled dashboard. Both loopback and Tailscale browser checks passed using a real dated plan and Garmin ratings. All 108 resources were verified at each origin. Physical device check open.

SQLite migration 20 to 21 passed integrity and foreign key checks. See verification.json for concurrently updated source tables. The backup directory for this release contains the verified previous SQLite snapshot, source patch, frontend and restart.ps1. Run restart.ps1 -Rollback from that directory to restore previous application behavior with the current database, retaining additive schema compatibility.
