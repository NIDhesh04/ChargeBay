create table tariff_rules (
    id uuid primary key default gen_random_uuid(),
    slab varchar(32) not null check (slab in ('OFF_PEAK','STANDARD','PEAK')) unique,
    start_local time not null,
    end_local time not null,
    rate_inr numeric(12,4) not null check (rate_inr >= 0)
);

create table invoices (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null unique,
    fleet_id uuid not null references fleets(id),
    cycle text not null check (cycle ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    issued_at timestamptz not null default now(),
    energy_kwh numeric(12,4) not null check (energy_kwh >= 0),
    energy_inr numeric(12,4) not null check (energy_inr >= 0),
    idle_minutes integer not null check (idle_minutes >= 0),
    idle_inr numeric(12,4) not null check (idle_inr >= 0),
    cgst_inr numeric(12,4) not null check (cgst_inr >= 0),
    sgst_inr numeric(12,4) not null check (sgst_inr >= 0),
    total_inr numeric(12,4) not null check (total_inr >= 0) check (total_inr = energy_inr + idle_inr + cgst_inr + sgst_inr),
    foreign key (session_id, fleet_id) references charging_sessions(id, fleet_id)
);

create table invoice_lines (
    id uuid primary key default gen_random_uuid(),
    invoice_id uuid not null references invoices(id),
    slab varchar(32) not null check (slab in ('OFF_PEAK','STANDARD','PEAK')),
    rate_inr numeric(12,4) not null check (rate_inr >= 0),
    energy_kwh numeric(12,4) not null check (energy_kwh >= 0),
    amount_inr numeric(12,4) not null check (amount_inr >= 0),
    unique (invoice_id, slab)
);

create index invoices_by_cycle on invoices (fleet_id, cycle desc);
insert into tariff_rules (slab,start_local,end_local,rate_inr) values
    ('OFF_PEAK','22:00','06:00',11),
    ('STANDARD','06:00','18:00',13.50),
    ('PEAK','18:00','22:00',16);

create function protect_receipt() returns trigger language plpgsql as $$
begin
    raise exception 'Finalized receipts are immutable';
end;
$$;
create trigger immutable_invoice before update or delete on invoices
    for each row execute function protect_receipt();
create trigger immutable_lines before update or delete on invoice_lines
    for each row execute function protect_receipt();
