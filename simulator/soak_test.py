"""Exercise ChargeBay over OCPP and reconcile the resulting PostgreSQL records."""

import argparse
import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
import os
from pathlib import Path
import random
import time
from uuid import uuid4

import httpx
import psycopg
from psycopg.rows import dict_row
from websockets.asyncio.client import connect


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def json_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def invalid_number(value):
    raise ValueError(f"Invalid JSON number: {value}")


def parse_frame(raw):
    require(isinstance(raw, str), "OCPP requires a text frame")
    frame = json.loads(raw, object_pairs_hook=json_object, parse_constant=invalid_number)
    require(isinstance(frame, list) and len(frame) >= 2 and type(frame[0]) is int
            and isinstance(frame[1], str) and 0 < len(frame[1]) <= 36, "Invalid OCPP frame")
    match frame:
        case [2, _, str(action), dict()] if action:
            return frame
        case [3, _, dict()]:
            return frame
        case [4, _, str(code), str(), dict()] if code:
            return frame
    raise RuntimeError(f"Invalid OCPP frame shape: {frame[0]}")


async def call(ws, action, payload):
    message_id = str(uuid4())
    await ws.send(json.dumps([2, message_id, action, payload], separators=(",", ":"), allow_nan=False))
    async with asyncio.timeout(15):
        while True:
            frame = parse_frame(await ws.recv())
            if frame[0] == 2:
                await ws.send(json.dumps([4, frame[1], "NotSupported",
                                          "Standalone billing soak does not accept commands", {}]))
                continue
            require(frame[1] == message_id, "Unexpected reply message ID")
            if frame[0] == 4:
                raise RuntimeError(f"{action}: {frame[2]} ({frame[3]})")
            return frame[2]


@dataclass
class Run:
    number: int
    drop: bool
    replay: bool
    fault: str | None
    transaction: int | None = None
    start_wh: int = 0
    stop_wh: int | None = None
    replays_accepted: int = 0
    did_drop: bool = False
    did_fault: bool = False

    @property
    def point(self):
        return f"SOAK-{self.number:03d}"

    @property
    def tag(self):
        return f"SOAK-TAG-{self.number:03d}"

    @property
    def kwh(self):
        return Decimal(self.stop_wh - self.start_wh).scaleb(-3)


def plan(args):
    randomizer = random.Random(args.seed)

    def choose(rate):
        count = int((rate * args.chargers).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        return set(randomizer.sample(range(1, args.chargers + 1), count))

    drops, replays, faults = (choose(rate) for rate in (args.disconnect_rate, args.replay_rate, args.fault_rate))
    fault_types = dict(zip(sorted(faults), (("GroundFailure", "OverCurrentFailure")[i % 2]
                                           for i in range(len(faults))), strict=True))
    return [Run(n, n in drops, n in replays, fault_types.get(n)) for n in range(1, args.chargers + 1)]


async def status(ws, state, error="NoError"):
    await call(ws, "StatusNotification", {"connectorId": 1, "status": state,
                                         "errorCode": error, "timestamp": utc()})


async def boot(ws):
    require(ws.subprotocol == "ocpp1.6", "Gateway did not negotiate ocpp1.6")
    response = await call(ws, "BootNotification", {"chargePointVendor": "ChargeBay",
                                                  "chargePointModel": "Python Soak"})
    interval = response.get("interval")
    require(response.get("status") == "Accepted" and type(interval) is int and interval > 0,
            "Boot not accepted")
    await call(ws, "Heartbeat", {})
    return interval


def socket(base, point):
    return connect(f"{base.rstrip('/')}/{point}", subprotocols=["ocpp1.6"],
                   open_timeout=10, close_timeout=3, proxy=None)


async def finish(ws, run, payload):
    for attempt in range(1 + int(run.replay)):
        reply = await call(ws, "StopTransaction", payload)
        require(reply.get("idTagInfo", {}).get("status") == "Accepted", "Stop not accepted")
        if attempt:
            run.replays_accepted += 1
        else:
            run.stop_wh = payload["meterStop"]
    await status(ws, "Available")


async def charge(run, args):
    rng = random.Random(args.seed * 1000 + run.number)
    await asyncio.sleep(rng.uniform(0, 1.5))
    run.start_wh = rng.randrange(10_000, 200_000)
    ac = run.number % 2 == 1
    max_watts = rng.randint(7_000, 22_000) if ac else rng.randint(30_000, 60_000)
    battery_wh = Decimal(rng.randint(42, 95) * 1000)
    initial_soc = Decimal(rng.randint(20, 88))
    energy_wh = Decimal(0)
    async with socket(args.ws_url, run.point) as ws:
        heartbeat = await boot(ws)
        await status(ws, "Available")
        auth = await call(ws, "Authorize", {"idTag": run.tag})
        require(auth.get("idTagInfo", {}).get("status") == "Accepted", "Tag not accepted")
        started = await call(ws, "StartTransaction", {"connectorId": 1, "idTag": run.tag,
                                                      "timestamp": utc(), "meterStart": run.start_wh})
        require(started.get("idTagInfo", {}).get("status") == "Accepted"
                and type(started.get("transactionId")) is int and started["transactionId"] > 0,
                f"Start not accepted: {started}")
        run.transaction = started["transactionId"]
        await status(ws, "Charging")
        began = previous = last_heartbeat = time.monotonic()
        end = began + args.duration
        drop_at = began + args.duration * rng.uniform(.43, .62)
        fault_at = began + args.duration * rng.uniform(.21, .35)
        clear_at = fault_at + min(4, args.duration * .12)
        faulted = False
        while previous < end:
            await asyncio.sleep(max(0, min(rng.uniform(1.6, 3.0), end - time.monotonic())))
            now = time.monotonic()
            soc = min(Decimal(100), initial_soc + energy_wh * 100 / battery_wh)
            ramp = min(1, (now - began) / 5)
            taper = max(Decimal("0.20"), (100 - soc) / 20) if soc >= 80 else Decimal(1)
            watts = 0 if faulted else int(max_watts * Decimal(str(ramp)) * taper)
            energy_wh = min((100 - initial_soc) * battery_wh / 100,
                            energy_wh + Decimal(str(min(now, end) - previous)) * watts / 3600)
            previous = min(now, end)
            await call(ws, "MeterValues", {"connectorId": 1, "transactionId": run.transaction,
                                          "meterValue": [{"timestamp": utc(), "sampledValue": [
                {"value": str(run.start_wh + int(energy_wh)), "unit": "Wh"},
                {"value": str(watts), "measurand": "Power.Active.Import", "unit": "W"},
                {"value": str(min(Decimal(100), initial_soc + energy_wh * 100 / battery_wh)
                              .quantize(Decimal("0.01"))), "measurand": "SoC", "unit": "Percent"}
            ]}]})
            if run.fault and not run.did_fault and now >= fault_at:
                await status(ws, "Faulted", run.fault)
                run.did_fault = faulted = True
            if faulted and now >= clear_at and now > fault_at:
                await status(ws, "Charging")
                faulted = False
            if now - last_heartbeat >= heartbeat:
                await call(ws, "Heartbeat", {})
                last_heartbeat = now
            if run.drop and now >= drop_at:
                # Abort TCP without an OCPP stop or a WebSocket close frame.
                ws.transport.abort()
                await ws.wait_closed()
                run.did_drop = True
                break

        stop = {"transactionId": run.transaction, "meterStop": run.start_wh + int(energy_wh),
                "timestamp": utc(), "reason": "Other" if run.drop else "Local"}
        if not run.did_drop:
            await finish(ws, run, stop)
            return
    await asyncio.sleep(rng.uniform(2, 4))
    async with socket(args.ws_url, run.point) as ws:
        await boot(ws)
        await finish(ws, run, stop)


async def registry(http, headers):
    response = await http.get("/api/v1/simulator/soak-registry", headers=headers)
    response.raise_for_status()
    return set(response.json())


async def watch(http, headers, points):
    peak = 0
    try:
        while True:
            peak = max(peak, len(points & await registry(http, headers)))
            await asyncio.sleep(.4)
    except asyncio.CancelledError:
        return peak


async def exercise(runs, args):
    points = {run.point for run in runs}
    async with httpx.AsyncClient(base_url=args.api_url, timeout=10, trust_env=False) as http:
        auth = await http.post("/api/v1/auth/login", json={
            "email": os.environ.get("SOAK_ADMIN_EMAIL", "admin@example.in"),
            "password": os.environ.get("SOAK_ADMIN_PASSWORD", "example-only"),
        })
        auth.raise_for_status()
        headers = {"Authorization": "Bearer " + auth.json()["accessToken"]}
        require(not (points & await registry(http, headers)), "Soak sockets already present")
        monitor = asyncio.create_task(watch(http, headers, points))
        try:
            results = await asyncio.gather(*(charge(run, args) for run in runs), return_exceptions=True)
        finally:
            monitor.cancel()
        peak = await monitor
        errors = [{"point": run.point, "error": str(error) or type(error).__name__}
                  for run, error in zip(runs, results, strict=True) if isinstance(error, BaseException)]
        # The server's close callback can follow the client close handshake.
        leaked = points & await registry(http, headers)
        deadline = time.monotonic() + 5
        while leaked and time.monotonic() < deadline:
            await asyncio.sleep(.15)
            leaked = points & await registry(http, headers)
        return peak, sorted(leaked), errors



def reconcile(db, runs, began):
    points = [run.point for run in runs]
    rows = db.execute("""
        select c.charge_point_id, s.ocpp_transaction_id, s.status, s.meter_start_wh, s.meter_stop_wh,
               s.kwh_delivered, count(i.id) invoice_count, coalesce(sum(i.energy_kwh),0) billed_kwh
        from charging_sessions s join chargers c on c.id=s.charger_id
        left join invoices i on i.session_id=s.id
        where c.charge_point_id=any(%s) and (s.started_at >= %s or s.ocpp_transaction_id=any(%s))
        group by c.charge_point_id,s.id
        """, (points, began, [run.transaction for run in runs if run.transaction is not None])).fetchall()
    by_point = {}
    for row in rows:
        by_point.setdefault(row["charge_point_id"], []).append(row)
    errors = []
    for run in runs:
        items = by_point.get(run.point, [])
        if len(items) != 1:
            errors.append(f"{run.point}: expected one session, got {len(items)}")
            continue
        row = items[0]
        if run.stop_wh is None or not (
            row["ocpp_transaction_id"] == run.transaction and row["status"] == "COMPLETED"
            and row["meter_start_wh"] == run.start_wh and row["meter_stop_wh"] == run.stop_wh
            and row["kwh_delivered"] == row["billed_kwh"] == run.kwh and row["invoice_count"] == 1
            and (not run.replay or run.replays_accepted == 1)
            and run.drop == run.did_drop and bool(run.fault) == run.did_fault
        ):
            errors.append(f"{run.point}: transaction, invoice, energy or chaos mismatch")
    truth = sum((run.kwh for run in runs if run.stop_wh is not None), Decimal("0.000"))
    billed = sum((row["billed_kwh"] for row in rows), Decimal("0.000"))
    return truth, billed, rows, by_point, errors


def parser():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--chargers", type=int, default=50, choices=range(1, 51), metavar="1–50")
    cli.add_argument("--duration", type=int, default=45, help="Charging seconds for undropped links")
    cli.add_argument("--seed", type=int, default=42)
    cli.add_argument("--disconnect-rate", type=Decimal, default=Decimal(".10"))
    cli.add_argument("--replay-rate", type=Decimal, default=Decimal(".20"))
    cli.add_argument("--fault-rate", type=Decimal, default=Decimal(".05"))
    cli.add_argument("--ws-url", default="ws://127.0.0.1:8080/ocpp")
    cli.add_argument("--api-url", default="http://localhost:8080")
    cli.add_argument("--report", type=Path, help="Save the structured JSON in a Markdown code block")
    return cli


def main():
    cli = parser()
    args = cli.parse_args()
    if args.duration < 10:
        cli.error("--duration must be at least 10 seconds")
    if not all(rate.is_finite() and 0 <= rate <= 1
               for rate in (args.disconnect_rate, args.replay_rate, args.fault_rate)):
        cli.error("Chaos rates must be between 0 and 1")
    runs = plan(args)
    began = datetime.now(timezone.utc)
    started = time.monotonic()
    report = {"status": "FAIL", "started_at": began.isoformat(), "seed": args.seed,
              "chargers": args.chargers, "duration_seconds": args.duration}
    try:
        dsn = os.environ.get("SOAK_DATABASE_URL",
                             "postgresql://chargebay:local-demo@127.0.0.1:55432/chargebay")
        with psycopg.connect(dsn, autocommit=True, row_factory=dict_row, connect_timeout=5,
                             options="-c default_transaction_read_only=on -c statement_timeout=10000") as db:
            require(db.execute("select pg_try_advisory_lock(1734587811) as locked").fetchone()["locked"],
                    "Another soak run is using this database")
            points = [run.point for run in runs]
            ready = db.execute("""
                select count(*) as count from chargers c join connectors b on b.charger_id=c.id
                join vehicles v on v.rfid_tag='SOAK-TAG-'||right(c.charge_point_id,3)
                where c.charge_point_id=any(%s) and c.site_id=md5('chargebay-soak-site')::uuid
                and b.connector_no=1 and v.fleet_id=md5('chargebay-soak-fleet')::uuid
                """, (points,)).fetchone()["count"]
            require(ready == len(runs), "Run simulator/seed_soak.sql after Flyway")
            require(not db.execute("""
                select exists(select 1 from charging_sessions s join chargers c on c.id=s.charger_id
                              where c.charge_point_id=any(%s) and s.status='ACTIVE') as busy
                """, (points,)).fetchone()["busy"], "Soak fixtures still have an active transaction")
            peak, leaked, errors = asyncio.run(exercise(runs, args))
            truth, billed, rows, sessions, mismatches = reconcile(db, runs, began)
            drift = abs(truth - billed)
            passed = peak == len(runs) and not (leaked or errors or mismatches) and drift == Decimal("0.000")
            report.update(status="PASS" if passed else "FAIL", peak_sockets=peak,
                          completed_transactions=sum(run.stop_wh is not None for run in runs),
                          postgres_sessions=len(rows), postgres_invoices=sum(r["invoice_count"] for r in rows),
                          duplicate_sessions=sum(max(0,len(items)-1) for items in sessions.values()),
                          duplicate_invoices=sum(max(0,r["invoice_count"]-1) for r in rows),
                          disconnects=sum(run.did_drop for run in runs),
                          stop_replays=sum(run.replays_accepted for run in runs),
                          faults=[{"point": run.point, "code": run.fault} for run in runs if run.did_fault],
                          simulator_kwh=f"{truth:.3f}", postgres_billed_kwh=f"{billed:.3f}",
                          absolute_drift_kwh=f"{drift:.3f}", leaked_sockets=leaked,
                          client_errors=errors, reconciliation_errors=mismatches)
    except (RuntimeError, OSError, ValueError, psycopg.Error, httpx.HTTPError) as failure:
        report["error"] = str(failure)
    report["elapsed_seconds"] = round(time.monotonic() - started, 3)
    output = json.dumps(report, indent=2)
    print(output)
    if args.report:
        args.report.write_text("# ChargeBay soak report\n\n```json\n" + output + "\n```\n", encoding="utf-8")
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
