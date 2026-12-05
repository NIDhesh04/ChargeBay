# ChargeBay client contracts · v1

This is the normative wire specification for Spring Boot and React. [Architecture](ARCHITECTURE.md) describes the implementation boundaries. The route tables reference the exact object types and JSON fixtures below. Repeated names mean identical shapes.

## Transport and identity

- Prefix every route with `/api/v1`. Use HTTPS. Send `Authorization: Bearer <accessToken>` except on login and ticket-based SSE. JWT lifetime is one hour. Sign in again on expiry. Never put a JWT in a URL.
- Send `Content-Type: application/json` only with a JSON body. Accept the success media type and `application/problem+json`. Default success is HTTP 200 with UTF-8 `application/json`. Use `Cache-Control: no-store`. A dash in a route table means no parameters or zero body bytes, including on POST.
- A = CPO_ADMIN, M = FLEET_MANAGER, D = DRIVER. A has global access. M has infrastructure access at assigned sites and session/vehicle/invoice access for their own fleet. D sees public sites and charger availability, currently assigned vehicles and sessions attributed to their user ID at start. Only A has a null login fleetId. Apply scope before counting, paging or exporting. Resolve identity from the authenticated principal and recheck assignments server-side.
- JSON keys use camelCase. All properties are required unless marked `?` in the TypeScript block. Emit explicit nulls and empty arrays. Reject unknown, duplicate, missing or mistyped inputs, empty query values and unlisted enum literals. Raw OCPP arrays preserve protocol spelling.
- IDs are lowercase hyphenated UUID strings except the registered OCPP `chargePointId`. Connector numbers are positive integers local to a charger. UTC strings use `YYYY-MM-DDTHH:mm:ss[.ffffff]Z` with zero or 1–6 fractional digits. Cycles use `YYYY-MM` in Asia/Kolkata, month 01–12.
- All `*Inr` fields are nonnegative fixed decimal **strings with two fractional digits**. All `*Kwh` and `*Kw` use **three**. No grouping, exponent, plus sign, leading zero padding or currency symbol. Round HALF_UP. Render ₹ in the UI. Convert to numbers only for charts. Percentages are JSON numbers 0–100 with at most two decimal places. Counts, Wh, milliseconds and seconds are nonnegative safe integers. Missing measurements are null.
- PageQuery accepts decimal integers `page` (zero-based, default 0, maximum 2147483647) and `size` (1–100, default 20). Total elements count all matching rows. Total pages is the ceiling of count/size, zero for no matches. Out-of-range pages return empty content with unchanged totals and requested page/size. Combine filters with AND and exact case-sensitive matching. No client sort parameter.

## REST routes

`GET /api/v1/health` is unauthenticated and returns HTTP 200 with `{"status":"UP"}` once the application is accepting requests.

Braced path parameters ending in Id are UUIDs. Query type properties are the literal query parameter names. All query types extending PageQuery inherit both pagination parameters.

| Method and relative path | Roles | Query | JSON body | Success body |
| --- | --- | --- | --- | --- |
| POST /auth/login | Public | — | LoginRequest | LoginResponse |
| POST /auth/stream-token | A M D | — | — | StreamTokenResponse |
| GET /sites | A M D | PageQuery | — | SitesResponse |
| GET /sites/{siteId}/load | A M | — | — | Load |
| GET /chargers | A M D | ChargersQuery | — | ChargersResponse |
| GET /chargers/{chargerId}/logs | A | LogsQuery | — | LogsResponse |
| POST /chargers/{chargerId}/remote-start | A M D | — | RemoteStartRequest | CommandResponse |
| POST /chargers/{chargerId}/remote-stop | A M D | — | RemoteStopRequest | CommandResponse |
| POST /chargers/{chargerId}/commands/reset | A | — | ResetRequest | CommandResponse |
| POST /chargers/{chargerId}/commands/unlock | A | — | UnlockRequest | CommandResponse |
| GET /sessions | A M D | SessionsQuery | — | SessionsResponse |
| GET /sessions/{sessionId} | A M D | — | — | SessionDetail |
| POST /sessions/{sessionId}/reconcile | A | — | — | SessionDetail |
| GET /fleets/{fleetId}/matrix | A M | PageQuery | — | MatrixResponse |
| GET /fleets/{fleetId}/invoices | A M | PageQuery | — | InvoicesResponse |
| GET /fleets/{fleetId}/invoices/{cycle}/pdf | A M | — | — | StatementResponse, application/pdf |
| GET /fleets/{fleetId}/invoices/{cycle}/csv | A M | — | — | StatementResponse, text/csv, UTF-8 |
| POST /simulator/scenarios/{action} | A | — | — | 202 ScenarioResponse |
| GET /driver/active-session | D | — | — | ActiveSessionResponse |
| GET /driver/vehicles | D | PageQuery | — | VehiclesResponse |

### Portal extensions

These authenticated GET routes accept no query or body and return HTTP 200 JSON. Only admins and fleet managers have access.

| Relative path | Body | Scope |
| --- | --- | --- |
| /fleets | FleetName[] | All fleets for admins, own fleet for managers |
| /fleets/{fleetId}/statements | Statement[] | Same authorization as invoices, newest cycle first |
| /portal | Portal | Assigned sites and own fleet for managers, global for admins |

Portal day is YYYY-MM-DD in Asia/Kolkata. Site totals count finalized receipts issued that day. Eligible lists registered vehicles without active or pending vehicle/driver conflicts and their supported plugs. Commands recheck eligibility. Rate windows use local HH:mm with inclusive start and exclusive end. Only admins receive simulator availability and connected virtual charge point IDs.

### Standalone soak diagnostics

`GET /api/v1/simulator/soak-registry` is a demo-profile route for CPO_ADMIN. It accepts no query or body and returns HTTP 200 with a sorted JSON array of entries from the socket registry whose charge point IDs match `SOAK-[0-9]{3}`. It includes stale entries so the standalone test can detect leaks. An empty registry returns `[]`.

### Reads and projections

- Login requires a nonempty email and password. Never trim the password. Invalid credentials return 401. The stream-token endpoint issues an opaque single-use ticket bound to the principal, expiring in 60 seconds or at JWT expiry, whichever comes first.
- Order sites by name, chargers by chargePointId and vehicles/matrix by registration, ascending. Order logs by createdAt, sessions by startedAt and invoice summaries by cycle, descending. Break ties by entity UUID ascending. Matrix includes every vehicle, with its latest session or null. Session vehicle and driver fields capture assignment at start.
- ChargersQuery filters by siteId and aggregate status. LogsQuery filters by OCPP action, direction, decoded errorCode and errorsOnly (true/false, including StatusNotification faults). SessionsQuery filters by status, fleetId, siteId, vehicleId and chargerId. A filter cannot broaden authorization. Explicit foreign fleet or unauthorized resource IDs return 403.
- Sort connectors by connectorNo. Offline and charger-wide fault/unavailability override connector availability. Otherwise aggregate using the first present state in the following priority order — CHARGING, AVAILABLE, PREPARING, SUSPENDED_EV, SUSPENDED_EVSE, FINISHING, RESERVED, FAULTED, UNAVAILABLE, OFFLINE. Map RESERVING to PREPARING for aggregation only. No connectors means UNAVAILABLE. Choose a connector by its own status.
- Driver charger snapshots expose public identity, ratings and availability only. Set errorCode and uptimePct to null. For other roles, uptimePct uses the trailing 24 hours of known history, weighted by charger time for sites. RESERVED counts as operational. Unknown history yields null. Load sums latest known active kW and lists throttled charger UUIDs.
- Session power is the latest live measurement or null when unknown or inactive. socPct is the latest known value, including at closure. Duration is elapsed whole seconds to updatedAt or endedAt. Average kW is delivered kWh divided by elapsed hours, null for zero duration. Running cost includes accrued fees and taxes and equals receipt.totalInr at closure. Only terminal sessions have endedAt and a receipt. Meter series are complete, ascending by recordedAt, then START, SAMPLE, STOP and ingestion order.
- Active-session returns the driver's ACTIVE detail or `{"session":null}`. Enforce at most one pending or active charge per vehicle and assigned driver. Find orphaned sessions through the sessions list. After a start or stop, refresh session snapshots every 3 seconds until confirmation or 30 seconds, then show the observed state and allow refresh. Never infer completion from a command reply.

### Commands and lifecycle

Remote start resolves the RFID tag from vehicleId. Require a compatible available connector, a registered vehicle with a valid tag and, for M, an assigned depot. D must currently be assigned the vehicle. Remote stop requires an ACTIVE session on the path charger and the same role checks, including session ownership for D.

Commit AVAILABLE → RESERVING and the connector version increment before dispatch. Losers receive 409 CONNECTOR_BUSY. A competing driver/vehicle claim on another connector returns 409 SESSION_CONFLICT. Rejection or 15-second reply timeout releases only the matching unconsumed claim, preserving fault/offline state. Accepted starts expire 30 seconds after claim creation unless StartTransaction consumes the claim. A 200 reports command acceptance only. Map OCPP Unlocked to Accepted for unlock. Do not automatically retry commands after transient failures.

Stop closes ACTIVE or ORPHANED as COMPLETED. Heartbeat loss changes ACTIVE to ORPHANED. Reconcile locks and closes ORPHANED as RECONCILED using the last valid reading. The optional automatic policy runs after 15 minutes continuously offline. Repeated reconciliation returns the same RECONCILED detail. Other states return 409 SESSION_CONFLICT. Serialize competing closures. Duplicate or late stops for either terminal state return Accepted to the charger without another invoice.

Simulator actions operate only on seeded virtual chargers. `start-dc` starts the Gurugram DC demo session, `drop-4g` interrupts its connection, `fault` injects GroundFailure, `peak-load` raises Gurugram load past the throttle threshold and `recover-all` restores simulated links and clears injected faults and loads. Recovery preserves billing history. Echo the action on queue acceptance. Disabled simulator routes return 404.

### Receipts and statements

Persist meterStart and meterStop as START and STOP rows even without SAMPLE rows. For reconciliation append STOP at the last valid reading's time and Wh, including a zero-energy session with only START. Use monotonic validated Wh deltas. Split each interval at tariff boundaries proportionally to elapsed time, assigning any positive zero-duration delta to the ending timestamp's slab. Group by slab in the order below, omitting zero-energy slabs.

| Slab | Asia/Kolkata, inclusive start and exclusive end | INR/kWh |
| --- | --- | ---: |
| OFF_PEAK | 22:00–06:00 | 11.00 |
| STANDARD | 06:00–18:00 | 13.50 |
| PEAK | 18:00–22:00 | 16.00 |

Allocate fractional Wh across slab totals by largest remainder to preserve session Wh, breaking ties in table order. Multiply each slab's kWh by its rate and round each line to paise. Sum lines for energyInr. Charge ₹2 per complete minute of recorded Finishing time beyond 15 minutes per session, clipped at endedAt. idleMinutes counts billable minutes. Post-closure idle time is excluded. Apply CGST and SGST separately at 9% of energy plus idle, rounding each to paise. Sum the four amounts for totalInr. These are demo billing assumptions.

Cycle is the local month of issuedAt. Fleet summaries and statements aggregate immutable receipts by fleet and cycle. Missing cycles return 404. Send raw bytes with `Content-Disposition: attachment; filename="chargebay-{cycle}.{ext}"`, ext pdf or csv. PDF includes session receipts and cycle totals. CSV uses RFC 4180 quoting, CRLF and one row per receipt ordered by issuedAt then invoiceId ascending. Use the following header.

```csv
invoiceId,sessionId,registration,issuedAt,energyKwh,energyInr,idleInr,cgstInr,sgstInr,totalInr
```

## Errors

Return Spring ProblemDetail as `application/problem+json` for all failures before response streaming, including security filters and downloads. Use `about:blank`, the HTTP reason phrase as title, matching numeric status, safe human-readable detail and request path without query as instance. Branch on errorCode.

| HTTP | errorCode and condition |
| --- | --- |
| 400 | INVALID_REQUEST for malformed input, invalid filters or incompatible vehicle |
| 401 | UNAUTHENTICATED for credentials/JWT, INVALID_TICKET for missing, expired or reused ticket |
| 403 | FORBIDDEN for role or driver assignment, CROSS_TENANT_FORBIDDEN for foreign fleet or unassigned depot |
| 404 | NOT_FOUND for missing resource, command route or disabled simulator |
| 405 / 406 / 415 | METHOD_NOT_ALLOWED / NOT_ACCEPTABLE / UNSUPPORTED_MEDIA_TYPE respectively |
| 409 | CONNECTOR_BUSY or SESSION_CONFLICT for state or ownership conflicts within authorized scope |
| 422 | COMMAND_REJECTED for negative charger result |
| 500 | INTERNAL_ERROR for unexpected server failure |
| 502 | COMMAND_FAILED for CALLERROR, malformed reply or transport failure during dispatch |
| 503 | CHARGER_OFFLINE for no live connection |
| 504 | COMMAND_TIMEOUT for no reply in 15 seconds |

## Live stream

`GET /api/v1/stream?ticket={streamToken}` accepts StreamQuery only and no body. URL-encode the ticket and redact it from logs. Atomically redeem once. Return 200 `text/event-stream` in UTF-8 with buffering disabled. Bind each emitter to userId, role and fleetId. Check current scope before every send and disconnect on revocation or JWT expiry.

Each frame has an event line, a single compact JSON data line and a blank line. The TypeScript union wraps the parsed event name and data locally. Send `: keepalive` followed by a blank line every 15 seconds.

| event | data type | A | M | D |
| --- | --- | --- | --- | --- |
| CHARGER_STATUS | Charger | All | Assigned sites | Public projection as in GET /chargers |
| METER_UPDATE | MeterUpdate | All | Own fleet only | Own ACTIVE session only |
| LOAD_UPDATE | Load | All | Assigned sites | None |
| OCPP_FRAME | OcppFrame | All | None | None |
| OPS_ALERT | OpsAlert | All | None | None |

```text
event: METER_UPDATE
data: {"sessionId":"10000000-0000-4000-8000-000000000006","powerKw":"60.000","energyKwh":"10.000","socPct":55,"runningCostInr":"159.30","updatedAt":"2026-12-05T06:10:00Z"}

```

The SSE response sets `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.

Emit committed snapshots. CHARGER_STATUS includes the full connector list on availability or session transitions. Invalidate scoped session reads on these transitions. LOAD_UPDATE includes applied throttling changes. OCPP_FRAME is the same object as a log row. No replay or Last-Event-ID support. Close the failed EventSource, obtain a fresh ticket and reconnect after 1, 2, 4, 8, 16 then at most 30 seconds. Reset backoff on open. Refetch authorized snapshots on open, deduplicate logs/alerts by ID and ignore older updates by updatedAt. Driver mode polls authorized snapshots every 3 seconds while disconnected. Stop reconnecting on authentication expiry.

### Grid pauses

GET /sites/{siteId}/load and LOAD_UPDATE use the same full Load snapshot. Replace the previous pausedConnectors list on each update. Include only confirmed grid pauses, sorted by chargerId then connectorNo ascending. Each pair is unique. Include paused chargers in throttledChargerIds once each. An empty list clears all grid badges for the site.

Show **Paused (Grid Cap)** on the matching connector only while listed. OCPP SuspendedEVSE maps to SUSPENDED_EVSE. The status alone does not identify the cause. A pause leaves the session ACTIVE without idle fees. Emit fresh load and charger snapshots on confirmed pause, resume or closure. Remove stale badges from offline or faulted connectors and revalidate after reconnect. Drivers receive public connector status in charger snapshots. The own-driver active-session response includes `pausedByLoadManager` for its session, or `false` when no session is active. Label the pause as a grid cap only when this flag is true and the connector reports `SUSPENDED_EVSE`. Load snapshots contain no session, vehicle or fleet identifiers.

## JSON fixtures

Each heading names the exact request or success body used in the route table. Examples show different moments in one demo session. Credentials and tokens are placeholders. Charger and OcppFrame event examples are the first content items of ChargersResponse and LogsResponse. Reconciliation uses the SessionDetail shape with status RECONCILED and the recovered closing boundary.

### LoginRequest

```json
{
  "email": "asha@example.in",
  "password": "example-only"
}
```

### LoginResponse

```json
{
  "accessToken": "example.jwt.signature",
  "expiresAt": "2026-12-05T07:00:00Z",
  "userId": "10000000-0000-4000-8000-000000000005",
  "role": "DRIVER",
  "fleetId": "10000000-0000-4000-8000-000000000004",
  "displayName": "Asha Singh"
}
```

### StreamTokenResponse

```json
{
  "streamToken": "example-ticket",
  "expiresAt": "2026-12-05T06:01:00Z"
}
```

### SitesResponse

```json
{
  "content": [
    {
      "siteId": "10000000-0000-4000-8000-000000000001",
      "name": "Gurugram Depot 1",
      "city": "Gurugram"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### Load

```json
{
  "siteId": "10000000-0000-4000-8000-000000000001",
  "currentKw": "60.000",
  "sanctionedKw": "200.000",
  "throttledChargerIds": ["10000000-0000-4000-8000-000000000011"],
  "pausedConnectors": [
    {
      "chargerId": "10000000-0000-4000-8000-000000000011",
      "connectorNo": 1,
      "status": "SUSPENDED_EVSE",
      "pausedByLoadManager": true,
      "pausedAt": "2026-12-05T06:09:45Z"
    }
  ],
  "uptimePct": 99.8,
  "updatedAt": "2026-12-05T06:10:00Z"
}
```

### ChargersResponse

```json
{
  "content": [
    {
      "chargerId": "10000000-0000-4000-8000-000000000002",
      "siteId": "10000000-0000-4000-8000-000000000001",
      "chargePointId": "GGM-DC-01",
      "chargerType": "DC",
      "maxKw": "60.000",
      "status": "CHARGING",
      "connectors": [
        {
          "connectorNo": 1,
          "connectorType": "CCS2",
          "status": "CHARGING"
        }
      ],
      "errorCode": null,
      "uptimePct": 99.8,
      "updatedAt": "2026-12-05T06:10:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### LogsResponse

```json
{
  "content": [
    {
      "logId": "10000000-0000-4000-8000-000000000008",
      "chargerId": "10000000-0000-4000-8000-000000000002",
      "chargePointId": "GGM-DC-01",
      "direction": "INBOUND",
      "action": "Heartbeat",
      "frame": [
        2,
        "hb-17",
        "Heartbeat",
        {}
      ],
      "errorCode": null,
      "latencyMs": null,
      "createdAt": "2026-12-05T06:10:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### RemoteStartRequest

```json
{
  "connectorNo": 1,
  "vehicleId": "10000000-0000-4000-8000-000000000003"
}
```

### RemoteStopRequest

```json
{
  "sessionId": "10000000-0000-4000-8000-000000000006"
}
```

### ResetRequest

```json
{
  "type": "Soft"
}
```

### UnlockRequest

```json
{
  "connectorNo": 1
}
```

### CommandResponse

```json
{
  "commandId": "10000000-0000-4000-8000-000000000009",
  "result": "Accepted"
}
```

### SessionsResponse

```json
{
  "content": [
    {
      "sessionId": "10000000-0000-4000-8000-000000000006",
      "powerKw": "60.000",
      "energyKwh": "10.000",
      "socPct": 55,
      "runningCostInr": "159.30",
      "updatedAt": "2026-12-05T06:10:00Z",
      "siteId": "10000000-0000-4000-8000-000000000001",
      "siteName": "Gurugram Depot 1",
      "chargerId": "10000000-0000-4000-8000-000000000002",
      "connectorNo": 1,
      "vehicle": {
        "vehicleId": "10000000-0000-4000-8000-000000000003",
        "registration": "HR-55-EV-1042",
        "fleetId": "10000000-0000-4000-8000-000000000004",
        "driverId": "10000000-0000-4000-8000-000000000005",
        "driverName": "Asha Singh"
      },
      "status": "ACTIVE",
      "startedAt": "2026-12-05T06:00:00Z",
      "endedAt": null,
      "durationSeconds": 600,
      "startSocPct": 35,
      "averageKw": "60.000"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### SessionDetail

```json
{
  "sessionId": "10000000-0000-4000-8000-000000000006",
  "powerKw": null,
  "energyKwh": "10.000",
  "socPct": 55,
  "runningCostInr": "159.30",
  "updatedAt": "2026-12-05T06:10:00Z",
  "siteId": "10000000-0000-4000-8000-000000000001",
  "siteName": "Gurugram Depot 1",
  "chargerId": "10000000-0000-4000-8000-000000000002",
  "connectorNo": 1,
  "vehicle": {
    "vehicleId": "10000000-0000-4000-8000-000000000003",
    "registration": "HR-55-EV-1042",
    "fleetId": "10000000-0000-4000-8000-000000000004",
    "driverId": "10000000-0000-4000-8000-000000000005",
    "driverName": "Asha Singh"
  },
  "status": "COMPLETED",
  "startedAt": "2026-12-05T06:00:00Z",
  "endedAt": "2026-12-05T06:10:00Z",
  "durationSeconds": 600,
  "startSocPct": 35,
  "averageKw": "60.000",
  "meterReadings": [
    {
      "recordedAt": "2026-12-05T06:00:00Z",
      "kind": "START",
      "meterWh": 52000,
      "powerKw": null,
      "socPct": 35
    },
    {
      "recordedAt": "2026-12-05T06:10:00Z",
      "kind": "STOP",
      "meterWh": 62000,
      "powerKw": null,
      "socPct": 55
    }
  ],
  "receipt": {
    "invoiceId": "10000000-0000-4000-8000-000000000007",
    "cycle": "2026-12",
    "issuedAt": "2026-12-05T06:10:00Z",
    "lines": [
      {
        "slab": "STANDARD",
        "rateInr": "13.50",
        "energyKwh": "10.000",
        "amountInr": "135.00"
      }
    ],
    "energyInr": "135.00",
    "idleMinutes": 0,
    "idleInr": "0.00",
    "cgstInr": "12.15",
    "sgstInr": "12.15",
    "totalInr": "159.30"
  }
}
```

### MatrixResponse

```json
{
  "content": [
    {
      "vehicle": {
        "vehicleId": "10000000-0000-4000-8000-000000000003",
        "registration": "HR-55-EV-1042",
        "fleetId": "10000000-0000-4000-8000-000000000004",
        "driverId": "10000000-0000-4000-8000-000000000005",
        "driverName": "Asha Singh"
      },
      "latestSession": {
        "sessionId": "10000000-0000-4000-8000-000000000006",
        "powerKw": "60.000",
        "energyKwh": "10.000",
        "socPct": 55,
        "runningCostInr": "159.30",
        "updatedAt": "2026-12-05T06:10:00Z",
        "siteId": "10000000-0000-4000-8000-000000000001",
        "siteName": "Gurugram Depot 1",
        "chargerId": "10000000-0000-4000-8000-000000000002",
        "connectorNo": 1,
        "vehicle": {
          "vehicleId": "10000000-0000-4000-8000-000000000003",
          "registration": "HR-55-EV-1042",
          "fleetId": "10000000-0000-4000-8000-000000000004",
          "driverId": "10000000-0000-4000-8000-000000000005",
          "driverName": "Asha Singh"
        },
        "status": "ACTIVE",
        "startedAt": "2026-12-05T06:00:00Z",
        "endedAt": null,
        "durationSeconds": 600,
        "startSocPct": 35,
        "averageKw": "60.000"
      }
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### InvoicesResponse

```json
{
  "content": [
    {
      "fleetId": "10000000-0000-4000-8000-000000000004",
      "cycle": "2026-12",
      "sessionCount": 1,
      "energyKwh": "10.000",
      "totalInr": "159.30"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### ScenarioResponse

```json
{
  "action": "recover-all",
  "accepted": true
}
```

### ActiveSessionResponse

```json
{
  "session": null,
  "pausedByLoadManager": false
}
```

### VehiclesResponse

```json
{
  "content": [
    {
      "vehicleId": "10000000-0000-4000-8000-000000000003",
      "registration": "HR-55-EV-1042",
      "fleetId": "10000000-0000-4000-8000-000000000004",
      "driverId": "10000000-0000-4000-8000-000000000005",
      "driverName": "Asha Singh"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### MeterUpdate

```json
{
  "sessionId": "10000000-0000-4000-8000-000000000006",
  "powerKw": "60.000",
  "energyKwh": "10.000",
  "socPct": 55,
  "runningCostInr": "159.30",
  "updatedAt": "2026-12-05T06:10:00Z"
}
```

### OpsAlert

```json
{
  "alertId": "10000000-0000-4000-8000-000000000010",
  "siteId": "10000000-0000-4000-8000-000000000001",
  "chargerId": "10000000-0000-4000-8000-000000000002",
  "sessionId": "10000000-0000-4000-8000-000000000006",
  "severity": "WARNING",
  "type": "ORPHAN_SESSION",
  "message": "Heartbeat lost at Gurugram Depot 1",
  "createdAt": "2026-12-05T06:10:00Z"
}
```

### ProblemDetail

```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "detail": "Connector 1 is reserved.",
  "instance": "/api/v1/chargers/10000000-0000-4000-8000-000000000002/remote-start",
  "errorCode": "CONNECTOR_BUSY"
}
```

## TypeScript contracts

Copy the entire block into `web/src/shared/api/contracts.ts`. String aliases follow the runtime formats above.

```ts
export type UUID = string
export type UTC = string
export type Cycle = string
export type Decimal = string
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type Role = 'CPO_ADMIN' | 'FLEET_MANAGER' | 'DRIVER'
export type ChargerType = 'AC' | 'DC'
export type ConnectorType = 'TYPE2' | 'CCS2'
export type ChargerStatus = 'AVAILABLE' | 'PREPARING' | 'CHARGING' | 'SUSPENDED_EV' |
  'SUSPENDED_EVSE' | 'FINISHING' | 'RESERVED' | 'UNAVAILABLE' | 'FAULTED' | 'OFFLINE'
export type ConnectorStatus = ChargerStatus | 'RESERVING'
export type SessionStatus = 'ACTIVE' | 'ORPHANED' | 'COMPLETED' | 'RECONCILED'
export type OcppDirection = 'INBOUND' | 'OUTBOUND'
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL'
export type AlertType = 'OFFLINE' | 'ORPHAN_SESSION' | 'FAULT'
export type TariffSlab = 'OFF_PEAK' | 'STANDARD' | 'PEAK'
export type SimulatorScenario = 'start-dc' | 'drop-4g' | 'fault' | 'peak-load' | 'recover-all'
export type ErrorCode = 'INVALID_REQUEST' | 'UNAUTHENTICATED' | 'INVALID_TICKET' |
  'FORBIDDEN' | 'CROSS_TENANT_FORBIDDEN' | 'NOT_FOUND' | 'CONNECTOR_BUSY' |
  'SESSION_CONFLICT' | 'CHARGER_OFFLINE' | 'COMMAND_REJECTED' | 'COMMAND_FAILED' |
  'COMMAND_TIMEOUT' | 'INTERNAL_ERROR' | 'METHOD_NOT_ALLOWED' | 'UNSUPPORTED_MEDIA_TYPE' | 'NOT_ACCEPTABLE'
export interface ProblemDetail {
  type:'about:blank'; title:string; status:number; detail:string; instance:string; errorCode:ErrorCode
}
export interface PageQuery { page?:number; size?:number }
export interface PageResponse<T> { content:T[]; page:number; size:number; totalElements:number; totalPages:number }
export interface LoginRequest { email:string; password:string }
export interface LoginResponse {
  accessToken:string; expiresAt:UTC; userId:UUID; role:Role; fleetId:UUID|null; displayName:string
}
export interface StreamTokenResponse { streamToken:string; expiresAt:UTC }
export interface StreamQuery { ticket:string }
export interface Site { siteId:UUID; name:string; city:string }
export interface GridPause {
  chargerId:UUID; connectorNo:number; status:'SUSPENDED_EVSE'
  pausedByLoadManager:true; pausedAt:UTC
}
export interface Load {
  pausedConnectors:GridPause[]
  siteId:UUID; currentKw:Decimal; sanctionedKw:Decimal; throttledChargerIds:UUID[]
  uptimePct:number|null; updatedAt:UTC
}
export interface ChargersQuery extends PageQuery { siteId?:UUID; status?:ChargerStatus }
export interface Connector { connectorNo:number; connectorType:ConnectorType; status:ConnectorStatus }
export interface Charger {
  chargerId:UUID; siteId:UUID; chargePointId:string; chargerType:ChargerType
  maxKw:Decimal; status:ChargerStatus; connectors:Connector[]
  errorCode:string|null; uptimePct:number|null; updatedAt:UTC
}
export interface LogsQuery extends PageQuery { action?:string; errorCode?:string; direction?:OcppDirection; errorsOnly?:boolean }
export interface OcppFrame {
  logId:UUID; chargerId:UUID; chargePointId:string; direction:OcppDirection
  action:string|null; frame:Json[]; errorCode:string|null; latencyMs:number|null; createdAt:UTC
}
export interface RemoteStartRequest { connectorNo:number; vehicleId:UUID }
export interface RemoteStopRequest { sessionId:UUID }
export interface ResetRequest { type:'Soft'|'Hard' }
export interface UnlockRequest { connectorNo:number }
export interface CommandResponse { commandId:UUID; result:'Accepted' }
export interface Vehicle { vehicleId:UUID; registration:string; fleetId:UUID; driverId:UUID|null; driverName:string|null }
export interface SessionsQuery extends PageQuery {
  status?:SessionStatus; fleetId?:UUID; siteId?:UUID; vehicleId?:UUID; chargerId?:UUID
}
export interface MeterUpdate {
  sessionId:UUID; powerKw:Decimal|null; energyKwh:Decimal; socPct:number|null
  runningCostInr:Decimal; updatedAt:UTC
}
export interface Session extends MeterUpdate {
  siteId:UUID; siteName:string; chargerId:UUID; connectorNo:number; vehicle:Vehicle
  status:SessionStatus; startedAt:UTC; endedAt:UTC|null; durationSeconds:number
  startSocPct:number|null; averageKw:Decimal|null
}
export interface MeterReading {
  recordedAt:UTC; kind:'START'|'SAMPLE'|'STOP'; meterWh:number; powerKw:Decimal|null; socPct:number|null
}
export interface TariffLine { slab:TariffSlab; rateInr:Decimal; energyKwh:Decimal; amountInr:Decimal }
export interface Receipt {
  invoiceId:UUID; cycle:Cycle; issuedAt:UTC; lines:TariffLine[]; energyInr:Decimal
  idleMinutes:number; idleInr:Decimal; cgstInr:Decimal; sgstInr:Decimal; totalInr:Decimal
}
export interface SessionDetail extends Session { meterReadings:MeterReading[]; receipt:Receipt|null }
export interface MatrixRow { vehicle:Vehicle; latestSession:Session|null }
export interface FleetInvoice { fleetId:UUID; cycle:Cycle; sessionCount:number; energyKwh:Decimal; totalInr:Decimal }
export interface ScenarioResponse { action:SimulatorScenario; accepted:true }
export interface ActiveSessionResponse { session:SessionDetail|null; pausedByLoadManager:boolean }
export type SitesResponse = PageResponse<Site>
export type ChargersResponse = PageResponse<Charger>
export type LogsResponse = PageResponse<OcppFrame>
export type SessionsResponse = PageResponse<Session>
export type MatrixResponse = PageResponse<MatrixRow>
export type InvoicesResponse = PageResponse<FleetInvoice>
export type VehiclesResponse = PageResponse<Vehicle>
export type StatementResponse = Uint8Array
export interface OpsAlert {
  alertId:UUID; siteId:UUID; chargerId:UUID; sessionId:UUID|null
  severity:AlertSeverity; type:AlertType; message:string; createdAt:UTC
}
export type DepotEvent =
  | { event:'CHARGER_STATUS'; data:Charger }
  | { event:'METER_UPDATE'; data:MeterUpdate }
  | { event:'LOAD_UPDATE'; data:Load }
  | { event:'OCPP_FRAME'; data:OcppFrame }
  | { event:'OPS_ALERT'; data:OpsAlert }
export interface FleetName { fleetId:UUID; name:string }
export interface Statement extends FleetInvoice {
  energySubtotalInr:Decimal; idleInr:Decimal; cgstInr:Decimal; sgstInr:Decimal
}
export interface Rate { slab:TariffSlab; start:string; end:string; rateInr:Decimal }
export interface Portal {
  day:string
  sites:{siteId:UUID; sanctionedKw:Decimal; billedKwh:Decimal; billedInr:Decimal}[]
  eligible:{vehicleId:UUID; type2:boolean; ccs2:boolean}[]
  rates:Rate[]; graceMinutes:number; idleRateInr:Decimal; gstComponentPct:number
  simulator:boolean; virtualPoints:string[]
}
```
