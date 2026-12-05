alter table charging_sessions
    add column vehicle_registration text,
    add column driver_display_name text;

update charging_sessions s
set vehicle_registration=v.registration,
    driver_display_name=(select u.display_name from users u where u.id=s.driver_id)
from vehicles v where v.id=s.vehicle_id;
