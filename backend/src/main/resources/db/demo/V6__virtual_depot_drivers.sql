insert into users (id,email,password_hash,display_name,role,fleet_id)
select gen_random_uuid(),lower('virtual-'||v.rfid_tag||'@example.invalid'),
       crypt(gen_random_uuid()::text,gen_salt('bf',10)),
       'Virtual '||v.registration,'DRIVER',v.fleet_id
from vehicles v where v.rfid_tag in ('NCR-1043','NCR-1044','NCR-1047');

update vehicles v set driver_id=u.id
from users u where u.email=lower('virtual-'||v.rfid_tag||'@example.invalid');
