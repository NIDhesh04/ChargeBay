create sequence ocpp_tx_seq as integer start with 10000;

create table sites (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    city text not null,
    sanctioned_limit_kw numeric(12,4) not null check (sanctioned_limit_kw >= 0) check (sanctioned_limit_kw > 0)
);

create table fleets (
    id uuid primary key default gen_random_uuid(),
    name text not null
);

create table fleet_sites (
    id uuid primary key default gen_random_uuid(),
    fleet_id uuid not null references fleets(id),
    site_id uuid not null references sites(id),
    unique (fleet_id, site_id)
);

create table users (
    id uuid primary key default gen_random_uuid(),
    email text not null unique check (email = lower(email)),
    password_hash text not null,
    display_name text not null,
    role varchar(32) not null check (role in ('CPO_ADMIN','FLEET_MANAGER','DRIVER')),
    fleet_id uuid references fleets(id),
    check ((role = 'CPO_ADMIN') = (fleet_id is null)),
    unique (id, fleet_id)
);

create table vehicles (
    id uuid primary key default gen_random_uuid(),
    fleet_id uuid not null references fleets(id),
    driver_id uuid,
    registration text not null unique,
    rfid_tag varchar(20) not null unique,
    foreign key (driver_id, fleet_id) references users(id, fleet_id),
    unique (id, fleet_id)
);

create table chargers (
    id uuid primary key default gen_random_uuid(),
    site_id uuid not null references sites(id),
    charge_point_id text not null unique,
    charger_type varchar(32) not null check (charger_type in ('AC','DC')),
    max_kw numeric(12,4) not null check (max_kw >= 0) check (max_kw > 0),
    status varchar(32) not null check (status in ('AVAILABLE','PREPARING','CHARGING','SUSPENDED_EV','SUSPENDED_EVSE','FINISHING','RESERVED','UNAVAILABLE','FAULTED','OFFLINE')),
    last_heartbeat_at timestamptz,
    error_code text,
    updated_at timestamptz not null default now()
);

create table connectors (
    id uuid primary key default gen_random_uuid(),
    charger_id uuid not null references chargers(id),
    connector_no integer not null check (connector_no > 0),
    connector_type varchar(32) not null check (connector_type in ('TYPE2','CCS2')),
    min_kw numeric(12,4) not null check (min_kw >= 0) check (min_kw > 0),
    status varchar(32) not null check (status in ('AVAILABLE','PREPARING','CHARGING','SUSPENDED_EV','SUSPENDED_EVSE','FINISHING','RESERVED','UNAVAILABLE','FAULTED','OFFLINE','RESERVING')),
    version bigint not null default 0,
    claim_id uuid unique,
    claim_vehicle_id uuid references vehicles(id) unique,
    claim_driver_id uuid references users(id) unique,
    expected_tag varchar(20),
    claim_expires_at timestamptz,
    unique (charger_id, connector_no),
    unique (id, charger_id)
);

create table charging_sessions (
    id uuid primary key default gen_random_uuid(),
    charger_id uuid not null references chargers(id),
    connector_id uuid not null,
    fleet_id uuid not null references fleets(id),
    vehicle_id uuid not null,
    driver_id uuid,
    ocpp_transaction_id integer not null default nextval('ocpp_tx_seq'),
    idempotency_key text not null unique,
    status varchar(32) not null check (status in ('ACTIVE','ORPHANED','COMPLETED','RECONCILED')),
    started_at timestamptz not null,
    ended_at timestamptz,
    updated_at timestamptz not null default now(),
    paused_at timestamptz,
    paused_by_load_manager boolean not null default false,
    start_soc_pct numeric(5,2) check (start_soc_pct between 0 and 100),
    end_soc_pct numeric(5,2) check (end_soc_pct between 0 and 100),
    meter_start_wh bigint not null check (meter_start_wh >= 0),
    meter_stop_wh bigint check (meter_stop_wh >= meter_start_wh),
    kwh_delivered numeric(12,4) not null check (kwh_delivered >= 0) default 0,
    total_amount_inr numeric(12,4) not null check (total_amount_inr >= 0) default 0,
    unique (charger_id, ocpp_transaction_id),
    unique (id, fleet_id),
    foreign key (connector_id, charger_id) references connectors(id, charger_id),
    foreign key (vehicle_id, fleet_id) references vehicles(id, fleet_id),
    foreign key (driver_id, fleet_id) references users(id, fleet_id)
);

create table meter_readings (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references charging_sessions(id),
    recorded_at timestamptz not null,
    ingestion_order bigint not null generated always as identity,
    kind varchar(32) not null check (kind in ('START','SAMPLE','STOP')),
    meter_wh bigint not null check (meter_wh >= 0),
    power_kw numeric(12,4) check (power_kw >= 0),
    soc_pct numeric(5,2) check (soc_pct between 0 and 100)
);

create table ocpp_message_logs (
    id uuid primary key default gen_random_uuid(),
    charger_id uuid not null references chargers(id),
    direction varchar(32) not null check (direction in ('INBOUND','OUTBOUND')),
    action text,
    frame jsonb not null check (jsonb_typeof(frame) = 'array'),
    error_code text,
    latency_ms bigint,
    created_at timestamptz not null default now()
);

create table charger_uptime_events (
    id uuid primary key default gen_random_uuid(),
    charger_id uuid not null references chargers(id),
    previous_status varchar(32) check (previous_status in ('AVAILABLE','PREPARING','CHARGING','SUSPENDED_EV','SUSPENDED_EVSE','FINISHING','RESERVED','UNAVAILABLE','FAULTED','OFFLINE')),
    new_status varchar(32) not null check (new_status in ('AVAILABLE','PREPARING','CHARGING','SUSPENDED_EV','SUSPENDED_EVSE','FINISHING','RESERVED','UNAVAILABLE','FAULTED','OFFLINE')),
    changed_at timestamptz not null default now()
);

create index readings_by_session on meter_readings (session_id, recorded_at asc);
create index logs_by_charger on ocpp_message_logs (charger_id, created_at desc);
create index logs_by_action on ocpp_message_logs (action, created_at desc);
create index uptime_by_charger on charger_uptime_events (charger_id, changed_at desc);
create unique index reading_boundaries on meter_readings (session_id, kind) where kind in ('START','STOP');
create unique index active_connector on charging_sessions (connector_id) where status = 'ACTIVE';
create unique index active_vehicle on charging_sessions (vehicle_id) where status = 'ACTIVE';
create unique index active_driver on charging_sessions (driver_id) where status = 'ACTIVE';
