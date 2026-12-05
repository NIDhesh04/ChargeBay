# ChargeBay standalone soak test

The runner connects up to 50 asyncio clients to the ChargeBay OCPP 1.6J gateway. Fixture setup is a separate database operation. The runner opens a read-only PostgreSQL connection for preflight and reconciliation. All transaction, meter and billing changes go through the gateway.

## Local setup

Use the demo Compose stack with Flyway migrations applied. Run these commands from the repository root in PowerShell.

```powershell
docker compose up -d --build
Get-Content -Raw simulator/seed_soak.sql | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U chargebay -d chargebay
python -m venv simulator/.venv
. .\simulator\.venv\Scripts\Activate.ps1
python -m pip install -r simulator/requirements.txt
```

The SQL creates a separate 3 MW soak depot, fleet and 50 AC/DC charger, connector and RFID pairs. Repeating setup preserves fixture history. Run on a local test database. The demo admin endpoint `GET /api/v1/simulator/soak-registry` reports registry entries for soak IDs, including any stale entries. Other chargers remain outside that check.

For host-side database access, add the following to a local Compose override and start with both Compose files. If PostgreSQL is already running, changing its port mapping recreates the container while preserving the volume. You can also supply an existing local PostgreSQL tunnel.

```yaml
services:
  postgres:
    ports:
      - "127.0.0.1:55432:5432"
```

The runner defaults to the local Compose database at port 55432 with the demo credentials. Set `SOAK_DATABASE_URL` for a different endpoint or credentials. `SOAK_ADMIN_EMAIL` and `SOAK_ADMIN_PASSWORD` override the demo login used for registry checks. The database account needs read access to the fixture, session and invoice tables.

## Run

```powershell
python simulator/soak_test.py --chargers 50 --duration 45
python simulator/soak_test.py --chargers 50 --duration 45 --report simulator/last_soak_report.md
```

The gateway defaults to `ws://127.0.0.1:8080/ocpp` to match the Compose IPv4 binding. Override it with `--ws-url` if needed.

Defaults are `--disconnect-rate 0.10`, `--replay-rate 0.20`, `--fault-rate 0.05` and `--seed 42`. The seed selects randomized groups with sizes rounded half-up, so 50 chargers produce 5 drops, 10 stop replays and 3 faults. Groups can overlap. A dropped charger ends its simulated draw, waits 2–4 seconds, reconnects and sends the delayed stop. That recovery path fits the 45-second gate. The backend watchdog has separate integration coverage.

The report requires all requested sockets to be observed concurrently, exactly one completed session and invoice per charger, exact Wh boundaries, equal per-transaction kWh and zero absolute aggregate drift. It also checks each planned chaos action and waits for the selected socket IDs to disappear from the gateway registry. Exit code 1 indicates a failed check. A failed run can leave a session active if the gateway becomes unavailable. The next run checks for active soak sessions before transmitting.
