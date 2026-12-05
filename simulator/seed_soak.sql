-- Run once as a database operator on a local demo database after Flyway.
begin;
insert into sites (id,name,city,sanctioned_limit_kw)
values (md5('chargebay-soak-site')::uuid,'Standalone Soak Depot','Gurugram',3000)
on conflict (id) do nothing;
insert into fleets (id,name)
values (md5('chargebay-soak-fleet')::uuid,'Standalone Soak Fleet')
on conflict (id) do nothing;
insert into vehicles (id,fleet_id,registration,rfid_tag,supports_type2,supports_ccs2)
select md5('chargebay-soak-car:'||n)::uuid,md5('chargebay-soak-fleet')::uuid,
       'SOAK-VEH-'||lpad(n::text,3,'0'),'SOAK-TAG-'||lpad(n::text,3,'0'),
       n%2=1,n%2=0
from generate_series(1,50) n on conflict (id) do nothing;
insert into chargers (id,site_id,charge_point_id,charger_type,max_kw,status)
select md5('chargebay-soak-charger:'||n)::uuid,md5('chargebay-soak-site')::uuid,
       'SOAK-'||lpad(n::text,3,'0'),case when n%2=1 then 'AC' else 'DC' end,
       case when n%2=1 then 22 else 60 end,'OFFLINE'
from generate_series(1,50) n on conflict (id) do nothing;
insert into connectors (id,charger_id,connector_no,connector_type,min_kw,status)
select md5('chargebay-soak-connector:'||n)::uuid,md5('chargebay-soak-charger:'||n)::uuid,1,
       case when n%2=1 then 'TYPE2' else 'CCS2' end,case when n%2=1 then 4.14 else 10 end,'OFFLINE'
from generate_series(1,50) n on conflict (id) do nothing;
commit;
