alter table chargers add column station_status varchar(32);
alter table meter_readings add column measured_energy boolean not null default true;
alter table vehicles
    add column supports_ccs2 boolean not null default true,
    add column supports_type2 boolean not null default true;
alter table charging_sessions
    add column finishing_since timestamptz,
    add column finishing_millis bigint not null default 0 check (finishing_millis >= 0);
