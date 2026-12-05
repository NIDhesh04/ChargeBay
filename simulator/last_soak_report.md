# ChargeBay soak report

```json
{
  "status": "PASS",
  "started_at": "2026-12-05T09:16:31.888561+00:00",
  "seed": 42,
  "chargers": 50,
  "duration_seconds": 45,
  "peak_sockets": 50,
  "completed_transactions": 50,
  "postgres_sessions": 50,
  "postgres_invoices": 50,
  "duplicate_sessions": 0,
  "duplicate_invoices": 0,
  "disconnects": 5,
  "stop_replays": 10,
  "faults": [
    {
      "point": "SOAK-002",
      "code": "GroundFailure"
    },
    {
      "point": "SOAK-006",
      "code": "OverCurrentFailure"
    },
    {
      "point": "SOAK-014",
      "code": "GroundFailure"
    }
  ],
  "simulator_kwh": "16.074",
  "postgres_billed_kwh": "16.074",
  "absolute_drift_kwh": "0.000",
  "leaked_sockets": [],
  "client_errors": [],
  "reconciliation_errors": [],
  "elapsed_seconds": 47.203
}
```
