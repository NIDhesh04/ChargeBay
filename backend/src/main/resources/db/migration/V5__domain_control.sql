alter table sites add column load_controlled boolean not null default false;
alter table chargers add column offline_since timestamptz;
update chargers set offline_since=now() where status='OFFLINE';
alter table connectors
    add column voltage integer not null default 230 check (voltage between 1 and 1000),
    add column phases integer not null default 3 check (phases in (1,3));
alter table charging_sessions
    add column applied_watts integer check (applied_watts >= 0),
    add column pending_watts integer check (pending_watts >= 0),
    add column profile_sent_at timestamptz,
    add column profile_accepted boolean not null default false,
    add column status_received_at timestamptz,
    add column last_status_at timestamptz;
create table finishing_intervals (
    session_id uuid not null references charging_sessions(id),
    began_at timestamptz not null,
    ended_at timestamptz not null check (ended_at >= began_at)
);
create index finishing_by_session on finishing_intervals(session_id);
create index latest_power on meter_readings(session_id,recorded_at desc,ingestion_order desc)
    where power_kw is not null;
alter table charger_uptime_events add column event_order bigint generated always as identity;
