# ChargeBay architecture

ChargeBay manages EV charging at commercial fleet depots in India. Operators monitor chargers and transformer load, fleet managers track vehicles and invoices, and drivers start and stop sessions from a companion app.

**Status — proposed design.** This document describes the target system. The deployment and verification sections describe planned environments and acceptance criteria.

[CONTRACTS.md](CONTRACTS.md) defines the public API, event visibility and serialization rules.

## System boundaries

ChargeBay uses a Java 21 and Spring Boot 3.4 modular monolith backed by PostgreSQL 16. Charger connections and user traffic enter through separate interfaces. Session, connector and billing updates share a database transaction boundary.

```mermaid
flowchart LR
    CP["AC/DC chargers and external simulators"]
    Web["Operations and fleet portal"]
    App["Driver app"]
    subgraph Backend["ChargeBay backend"]
        Sim["Virtual Depot"]
        GW["OCPP gateway"]
        API["REST API"]
        Core["Domain services"]
        SSE["Event stream"]
        Sim <-->|Loopback WebSocket| GW
        GW <--> Core
        API <--> Core
        Core -->|Spring events| SSE
    end
    CP <-->|OCPP 1.6J over WSS| GW
    Web <-->|HTTPS| API
    App <-->|HTTPS| API
    SSE --> Web
    SSE --> App
    Core <-->|Spring Data JPA| DB[(PostgreSQL)]
```

REST carries commands and queries. Server-sent events (SSE) deliver live updates to clients. Only the Open Charge Point Protocol (OCPP) gateway needs bidirectional WebSockets.

## Backend modules

The proposed package root is `backend/src/main/java/com/chargebay/`. Each domain module owns its services, data transfer objects and repositories. Modules call service interfaces for synchronous work and use Spring's `ApplicationEventPublisher` for notifications.

| Package | Responsibility |
| --- | --- |
| `config`, `security` | WebSocket, JSON and async configuration, JWT authentication, role and fleet checks |
| `ocpp/gateway`, `ocpp/protocol` | Connection registry, frame parsing, action routing, request correlation and errors |
| `ocpp/handlers`, `ocpp/commands` | Charger-initiated messages and outbound commands |
| `infrastructure` | Sites, chargers, connectors, transformer limits and uptime history |
| `fleet` | Fleets, drivers, vehicle assignments and RFID tags |
| `session` | Transaction lifecycle, meter readings and duplicate handling |
| `billing` | Tariffs, idle fees, tax, invoices and exports |
| `resilience` | Heartbeat watchdog, orphan reconciliation and load management |
| `api`, `stream` | Versioned REST controllers, exception mapping and SSE subscriptions |
| `simulator` | In-process Virtual Depot clients |

## Charger communication

Chargers connect to `/ocpp/{chargePointId}` using the `ocpp1.6` WebSocket subprotocol. Reject unregistered IDs with HTTP 403 and invalid handshakes with HTTP 400. The gateway keeps a concurrent registry keyed by charge point ID. A Spring `ConcurrentWebSocketSessionDecorator` serializes writes to each socket with a 5-second send limit and a 512 KB buffer.

| OCPP frame | JSON array shape |
| --- | --- |
| CALL | `[2, msgId, action, payload]` |
| CALLRESULT | `[3, msgId, payload]` |
| CALLERROR | `[4, msgId, errorCode, errorDescription, details]` |

Inbound handlers cover `BootNotification`, `Heartbeat`, `StatusNotification`, `Authorize`, `StartTransaction`, `MeterValues` and `StopTransaction`. Outbound commands include `RemoteStartTransaction`, `RemoteStopTransaction`, `Reset`, `UnlockConnector` and `SetChargingProfile`.

Before sending a command, register a pending result by message ID with a 15-second timeout. Match the reply or error to the waiting caller. Asynchronously record both directions in `ocpp_message_logs`, including action, raw JSON, error code and round-trip time where available. Publish frames to authorized operator streams.

### Remote start

**An accepted command does not establish a charging session.** The charger confirms the transaction separately.

```mermaid
sequenceDiagram
    participant UI as Portal or app
    participant API as ChargeBay
    participant DB as PostgreSQL
    participant CP as Charger
    UI->>API: POST /api/v1/chargers/{id}/remote-start
    API->>DB: Commit AVAILABLE → RESERVING with version check
    API->>CP: RemoteStartTransaction
    CP-->>API: Accepted
    API-->>UI: Command accepted
    CP->>API: StartTransaction with connector, tag and start reading
    API->>DB: Create active session and mark connector in use
    API-->>CP: Integer transaction ID and authorization result
    API-->>UI: Live status update
```

Authorize the vehicle and connector first. In a short transaction, change AVAILABLE to RESERVING, record the command ID, expected tag and 30-second expiry, then flush and commit the JPA @Version increment before sending. Busy connectors and stale versions return 409. With an accepting charger, 20 competing requests yield one 200 and nineteen 409s.

On rejection, send failure or the 15-second reply timeout, compensate in a new transaction. Restore AVAILABLE only for the same pending claim on a healthy connector. Preserve offline/fault states and any transaction already started. Acceptance retains the claim until a matching StartTransaction or expiry. Recover expired claims after restart. StatusNotification cannot clear a pending claim. Serialize expiry and start on the connector row. Revalidate late starts as fresh tag-based requests and never displace a different claim. OCPP 1.6 cannot distinguish successive starts with the same tag and connector.

## Session recovery and uptime

Allowed transitions are ACTIVE → COMPLETED on stop, ACTIVE → ORPHANED on heartbeat loss, ORPHANED → COMPLETED on a delayed stop, and ORPHANED → RECONCILED on manual or automatic closure. Reconnect alone leaves the session orphaned. Lock the session row before either closure and recheck its state. Stops after COMPLETED or RECONCILED return Accepted without modifying readings or billing.

- **Normal stop.** Finalize the session and its billing record atomically. A repeated `StopTransaction` for a completed session receives an accepted reply without creating another invoice.
- **Lost connection.** Boot negotiation sets a 30-second heartbeat interval. Every 15 seconds, the watchdog checks for chargers whose last heartbeat is more than 90 seconds old. On the first transition to `OFFLINE`, record an uptime event, raise an alert and mark active sessions `ORPHANED`.
- **Reconciliation.** An operator can close an orphan using the last valid cumulative Wh reading. An optional automatic policy does this after 15 minutes offline. Bill only the recorded energy and release the connector. Keep it offline until the charger reconnects and reports availability.

For uptime reporting, record the previous state, new state and timestamp in `charger_uptime_events`. Use PostgreSQL `LEAD(changed_at)` per charger to calculate state durations. Include the state in effect at the start of the reporting window and clip intervals to its boundaries.

| Classification | States |
| --- | --- |
| Operational | Reserved, Available, Preparing, Charging, SuspendedEV, SuspendedEVSE, Finishing |
| Downtime | Faulted, Unavailable, Offline |

`Uptime (%) = 100 × operational duration / known duration in the reporting window`

## 2.4 Transformer load management

Recompute per site on meter, session, capacity and charger status changes and at pause-hold expiry. Serialize decisions per site. Use integer watts, rounding the budget down and hardware minimums up. The budget is `available_kw = sanctioned_limit_kw × 0.90`. Derive each AC minimum from 6 A and the bay's voltage and phase count. Use the configured DC operating floor.

Enter load control at 85% measured load **or whenever the unpaused minimums exceed the budget**. Retain control between 75% and 85%. Below 75%, restore maximums only after the pause queue is empty and no profile change is pending. A drop in demand caused by a pause cannot bypass the resume rules.

### Deterministic Priority Curtailment Queue

While the sum of minimums for unpaused ACTIVE sessions exceeds the budget, pause one session at a time in the following order. Stop as soon as the remaining minimums fit, including equality.

1. **AC before DC.** Protect fast chargers serving short commercial turnarounds.
2. **Highest SoC first within each charger type.** Use the latest known percentage. Rank missing SoC as zero in both directions without changing the stored measurement.
3. **Newest start first within each SoC tie.** Sort by startedAt descending, then canonical sessionId ascending in lexical order.
4. **Pause without closing the transaction.** Send connector-specific `SetChargingProfile` with the transaction ID, `chargingProfilePurpose: TxProfile`, `chargingProfileKind: Relative`, `chargingRateUnit: W` and a period starting at 0 with limit 0. Never send `RemoteStopTransaction` for curtailment. Confirm the accepted profile and reported `SuspendedEVSE` before counting released capacity. Persist the pause timestamp and cause. The session stays ACTIVE and accrues no Finishing idle fee.
5. **Resume with a hold and margin.** Among eligible paused sessions, rank DC before AC, then lowest SoC, then earliest confirmed pause timestamp (longest wait), then sessionId ascending. Require at least 60 seconds since confirmation and spare headroom of at least 115% of that session's minimum. Replace the zero profile at the same stack level with a positive TxProfile. Reserve capacity before dispatch and recalculate after each admission.

Headroom is the budget minus committed minimums for unpaused sessions and pending resumes. Reclaim discretionary allocations before increasing any limit. Split the budget evenly subject to each running connector's minimum and maximum, redistributing unused shares and assigning leftover watts by sessionId ascending. Confirm reductions before increases. Suppress unchanged limits and wait at least 10 seconds between profile attempts per session. A rejected or timed-out pause frees no capacity. Alert operators and re-evaluate other candidates. Preserve the pause on failed resume and verify uncertain charger state before reallocating.

Publish confirmed changes in `LOAD_UPDATE` and `CHARGER_STATUS`. Clear the pause on confirmed resume or session closure. The public connector status is `SUSPENDED_EVSE` during a confirmed grid pause. Only scoped load snapshots identify its cause.

## Billing

Persist StartTransaction.meterStart and StopTransaction.meterStop as START and STOP boundary rows in meter_readings, even with no periodic samples. Reconciliation uses the last valid sample as the closing boundary. Split intervals crossing tariff changes in proportion to elapsed time. Freeze idle fees at closure under the rules in CONTRACTS.md.

Use cumulative meter readings in chronological order. For each interval, calculate `kWh = (end_Wh − start_Wh) / 1000` and apply the time-of-day rate in India Standard Time. Sum the interval charges across the session.

The proposed tariff and tax settings below are project assumptions.

| Band | Local time, start inclusive and end exclusive | Rate per kWh |
| --- | --- | ---: |
| Off-peak | 22:00–06:00 | ₹11.00 |
| Standard | 06:00–18:00 | ₹13.50 |
| Peak | 18:00–22:00 | ₹16.00 |

While the connector is in `Finishing`, allow 15 minutes of grace, then accrue ₹2.00 per minute. Add idle fees to the energy subtotal and apply 9% CGST plus 9% SGST. Use Java `BigDecimal` and PostgreSQL `NUMERIC(12,4)` for decimal quantities. Round displayed invoice amounts to two decimal places with `HALF_UP`.

Keep finalized invoices immutable. Export fleet statements by billing cycle as OpenPDF documents or streamed CSV.

## Persistence

| Relationship | Key data and constraints |
| --- | --- |
| Site → chargers → connectors | Site capacity, unique charge point ID, charger rating and heartbeat, connector number, type, status and JPA `@Version` |
| Fleet → users and vehicles | Driver assignment and vehicle RFID tag |
| Session → charger, connector, vehicle and driver | Status, start/end state of charge (SoC), cumulative Wh, delivered kWh, amount in INR and unique idempotency key |
| Session → meter readings and invoice | Timestamped samples and at most one finalized billing record per session |
| Charger → message logs and uptime events | Protocol audit trail and state transitions |

Use UUIDs for internal identities. Generate integer OCPP transaction IDs from `ocpp_tx_seq`, starting at 10000. Enforce uniqueness on `(charger_id, ocpp_transaction_id)`. Guard finalization with session state and invoice uniqueness so concurrent retries cannot bill twice.

| Table | Composite indexes |
| --- | --- |
| `meter_readings` | `(session_id, recorded_at ASC)` |
| `ocpp_message_logs` | `(charger_id, created_at DESC)`, `(action, created_at DESC)` |
| `charger_uptime_events` | `(charger_id, changed_at DESC)` |

Flyway migrations establish the core schema in V1 and tariffs and invoice lines in V2. V3 supplies demo data for Gurugram Depot 1 (200 kW), Manesar Logistics Hub (300 kW), two fleets, eight vehicles and all three roles. Keep demo accounts and fixtures out of production.

## Access and API contracts

Login issues a stateless JWT with user ID (`sub`), role and fleet ID. Derive fleet scope from the authenticated security context. Check resource ownership on every scoped query and command, including requests with a fleet ID in the URL. SseEmitterRegistry binds (SseEmitter, userId, role, fleetId) from the redeemed ticket. Filter before sending. Only CPO_ADMIN receives OCPP_FRAME and OPS_ALERT. Managers receive own-fleet session events and assigned-site infrastructure events. Drivers receive only their own active meter updates and public connector availability. Recheck assignments and close revoked subscriptions. Return HTTP 403 for cross-fleet access.

| Role | Scope |
| --- | --- |
| `CPO_ADMIN` | All depots and fleets, charger commands, raw logs, reconciliation and simulator controls |
| `FLEET_MANAGER` | Assigned depots, own fleet's vehicles, starts/stops, history and statements |
| `DRIVER` | Charger availability, starts/stops for the assigned vehicle, own sessions and receipts |

### REST

The table summarizes core routes. See CONTRACTS.md for the complete route list. All paths below are relative to `/api/v1`. Access follows the role scopes above.

| Method and path | Access | Result |
| --- | --- | --- |
| `POST /auth/login` | Public | Access token and role/fleet metadata |
| `POST /auth/stream-token` | Authenticated | Single-use SSE ticket valid for 60 seconds |
| `GET /sites`, `GET /sites/{id}/load` | All roles | Public site list for drivers, scoped load and uptime for admins and managers only |
| `GET /chargers/{id}/logs` | Admin | Paginated frames filtered by action or error |
| `POST /chargers/{id}/remote-start`, `POST /chargers/{id}/remote-stop` | All roles | Charger command result |
| `POST /chargers/{id}/commands/reset`, `POST /chargers/{id}/commands/unlock` | Admin | Reset or connector unlock result |
| `POST /sessions/{id}/reconcile` | Admin | Finalized orphaned session |
| `GET /fleets/{id}/matrix` | Admin, fleet manager | Vehicle, driver, depot, SoC, energy and cost |
| `GET /fleets/{id}/invoices/{cycle}/pdf`, `GET /fleets/{id}/invoices/{cycle}/csv` | Admin, fleet manager | Fleet statement |
| `POST /simulator/scenarios/{action}` | Admin | Run `start-dc`, `drop-4g`, `fault`, `peak-load` or `recover-all` |

### Live events

Open `GET /api/v1/stream` with a stream ticket. Obtain a fresh ticket on reconnect and keep the access JWT out of URLs.

| Event | Payload | Consumer |
| --- | --- | --- |
| `CHARGER_STATUS` | Charger snapshot with connectors, status and role-filtered diagnostics | Depot grid and driver selector |
| `METER_UPDATE` | Session, kW, kWh, SoC, running cost | Session cards and charts |
| `LOAD_UPDATE` | Site, current and sanctioned kW, throttled chargers and grid-paused connectors | Load gauge and “Paused (Grid Cap)” badge |
| `OCPP_FRAME` | Direction, charge point, action, payload, latency | Admin log viewer |
| `OPS_ALERT` | Severity, type and message | Operator alerts |

## Client applications

### Operations and fleet portal

Use React 19, strict TypeScript, Vite, Tailwind CSS, React Router 7, TanStack Query 5 and Recharts. Organize `web/src` into app providers and guards, shared API and stream clients, feature modules and role-specific pages.

- Operators see depot load against the sanctioned limit, an 85% threshold marker, throttled chargers, uptime and alerts. The log drawer shows frame details, latency and decoded faults. Virtual Depot controls run demo scenarios.
- Fleet managers see a vehicle matrix with driver, depot, duration, SoC change, delivered energy, average power and cost. Expand a row for power and SoC curves or download a billing statement.

TanStack Query owns snapshots, pagination and mutations. One `useDepotStream` connection patches affected cache entries with `setQueryData`. Bound the live log buffer to 500 frames. Keep filters and drawer state in URL parameters or local React state.

### Driver companion

A DRIVER login opens the mobile-first `/driver` route in the Vite SPA. The driver selects an assigned vehicle and available connector, requests a start, monitors SoC, power, energy and cost, then confirms the stop and reviews the receipt.

The web client keeps JWTs in memory and falls back to polling every 3 seconds during SSE interruptions. The session identifier used to recover a pending receipt is scoped to the signed-in driver.

## Deployment and verification

**Local target.** `docker compose up --build` starts PostgreSQL 16 with a persistent volume and health check, `chargebay-backend` (Java 21, `com.chargebay`) with Flyway, and `chargebay-web` with Nginx serving the Vite build. Proxy `/api` and `/ocpp` to the backend with SSE streaming and WebSocket upgrades enabled.

**Cloud target.** Use Neon PostgreSQL 16 with TLS, a single Render Docker Web Service and a Vercel Vite project rooted at `web/`. On Render set the pooled JDBC URL in `SPRING_DATASOURCE_URL`, the direct JDBC URL in `SPRING_FLYWAY_URL`, and the database credentials in `SPRING_DATASOURCE_USERNAME` and `SPRING_DATASOURCE_PASSWORD`. Flyway falls back to the application JDBC URL and database credentials. Override the migration credentials with `SPRING_FLYWAY_USER` and `SPRING_FLYWAY_PASSWORD` if needed. Use `sslmode=require` in both Neon URLs. Set a base64-encoded random secret of at least 32 bytes in `JWT_SECRET`, configure `CORS_ALLOWED_ORIGINS` with the Vercel HTTPS origin, and point the health check at `/api/v1/health`. Render supplies `PORT`. On Vercel set `VITE_API_BASE_URL` to the Render HTTPS origin.

The demo profile provisions known credentials and is intended for isolated demos. Disable it for real data and provision users separately. Set `VITE_DEMO_MODE=true` in the Vercel build and `SPRING_PROFILES_ACTIVE=demo` on Render for an isolated public portfolio. All three demo roles open immediately in a labeled, browser-local simulation. The landing page requests backend health to start a sleeping service. Once health and demo authentication succeed, untouched previews switch to live data. If the visitor has used a simulated control, the demo offers an explicit switch and preserves the simulation until then. On startup the demo simulator boots the seven seeded Gurugram and Manesar chargers over loopback OCPP. Idle bays report Available. Recent simulator sessions resume, and stale simulator sessions close over OCPP at their last recorded meter boundary. Authenticate chargers at the ingress before exposing a real depot gateway. Use HTTPS/WSS. The in-memory connection registry and pending commands assume one backend instance until cross-instance routing is defined.

Both simulators exercise the gateway with real OCPP frames. The built-in Java clients use loopback WebSockets. The external Python simulator uses `asyncio` and `websockets` and compares its energy totals with PostgreSQL after the run.

| Verification | Acceptance criterion |
| --- | --- |
| JUnit 5 and PostgreSQL 16 Testcontainers | Five stop replays yield one invoice. Twenty simultaneous starts on one connector yield one success and nineteen HTTP 409 responses. Cross-fleet requests return HTTP 403. |
| Virtual Depot | Interrupt heartbeats, inject a fault and saturate a depot to exercise recovery, alerts and throttling. |
| Python soak test | Run 50 concurrent AC/DC chargers with disconnects, duplicate stops and faults. Require zero billed-energy drift and no leaked connections. |
| Independent OCPP client | Exercise the gateway with MicroOcpp or `ocpp-virtual-charger`. |
| GitHub Actions | Run Maven verification and the Vite type check and build in parallel on pushes and pull requests targeting main. |

Queue acceptance tests must cover mixed AC/DC, missing and equal SoC, start and pause timestamp ties, exact budget equality, 59 versus 60 seconds, and one watt below versus exactly 115% headroom. Verify failed commands, ACTIVE status, zero idle fees and badge removal on resume.
