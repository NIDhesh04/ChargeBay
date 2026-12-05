# ChargeBay backend · Milestone 2D

Run `docker compose up --build` from the project root for the local demo. The backend listens on localhost port 8080. PostgreSQL data persists in the Compose volume. The demo profile enables the V3 and V6 demo migrations and generates an ephemeral signing key unless JWT_SECRET is supplied.

Sign in with `POST /api/v1/auth/login` using JSON such as `{"email":"asha@example.in","password":"example-only"}`.

| Role | Demo email |
| --- | --- |
| CPO_ADMIN | admin@example.in |
| FLEET_MANAGER | manager@example.in or manager2@example.in |
| DRIVER | asha@example.in or driver2@example.in |

All demo accounts use the example password. Send the returned accessToken as a Bearer token. Authentication and billing routes include `POST /api/v1/auth/stream-token` (empty body) and `GET /api/v1/fleets/{fleetId}/invoices`.

## Charger gateway

Connect a local OCPP client to `ws://localhost:8080/ocpp/GGM-DC-01` with subprotocol `ocpp1.6`. Send BootNotification and report connector 1 Available before requesting a remote start. Asha's demo tag is `NCR-1042`. Use the charger and vehicle UUIDs in the contract fixtures for REST requests.

Under `/api/v1/chargers/{chargerId}/`, POST to `remote-start`, `remote-stop`, `commands/reset` or `commands/unlock`. SetChargingProfile is an internal command. Command acceptance alone never opens or closes a transaction. The charger reports StartTransaction and StopTransaction.

Run one backend instance. Tickets, pending replies and sockets live in memory. A new connection replaces the previous socket for that ID. Registration checks identify a known path but do not authenticate the device. Before exposing the gateway, terminate WSS and authenticate each device against its registered ID at a trusted proxy. Wire logs contain RFID tags and must stay admin-only.

## Domain engines

## Live events and Virtual Depot

The [API contracts](../docs/CONTRACTS.md) describe all 20 REST routes and the live stream. Request a single-use ticket via `POST /api/v1/auth/stream-token`, then connect to `GET /api/v1/stream?ticket={streamToken}`. Obtain a fresh ticket on reconnect.

Admins can queue `start-dc`, `drop-4g`, `fault`, `peak-load` and `recover-all` via `POST /api/v1/simulator/scenarios/{action}`. Virtual chargers use the same WebSocket gateway as external clients. Allow the 90-second watchdog threshold plus its scan interval for a dropped link to appear offline. Peak load uses five Gurugram bays and can reconnect the primary demo charger. Recovery closes active simulated sessions through OCPP and preserves receipts. Set `chargebay.simulator.enabled=false` to disable the demo controls.

- The load controller checks committed site changes every second, serializes profile dispatch per site and persists pending limits and pause holds. Set each AC connector's voltage, phases and minimum kW before use. Defaults assume 230 V and three phases. A confirmed pause requires both command acceptance and a fresh SuspendedEVSE report. A positive resume requires Charging or SuspendedEV.
- Admins and assigned managers can read `GET /api/v1/sites/{siteId}/load`. Uptime uses the last 24 hours of known charger time. A null percentage means there is no known history.
- Admins can close an orphan with an empty `POST /api/v1/sessions/{sessionId}/reconcile`. Enable `chargebay.auto-reconcile=true` to close orphans after 15 minutes continuously offline. Automatic closure is off by default. The cumulative energy column is `meter_readings.meter_wh`. Power-only samples cannot extend the billing boundary.
- Download statements from `GET /api/v1/fleets/{fleetId}/invoices/{cycle}/pdf` or `/csv`. The cycle is the receipt issue month in Asia/Kolkata. Fleet scope is checked before streaming.

## Verification

With Java 21, Maven and a running Docker engine, run `mvn verify` from this directory. Tests start a disposable PostgreSQL 16 instance and read the JSON fixtures from [CONTRACTS.md](../docs/CONTRACTS.md).

## Non-demo configuration

Use a separate database and leave the demo profile disabled. Configure SPRING_DATASOURCE_URL, SPRING_DATASOURCE_USERNAME, SPRING_DATASOURCE_PASSWORD and JWT_SECRET (Base64 encoding of at least 32 cryptographically random bytes). The default Flyway location contains the core schema migrations. Provision BCrypt account hashes and vehicle connector compatibility separately. V4 defaults existing vehicles to both TYPE2 and CCS2.
