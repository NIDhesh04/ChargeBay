import {toast} from 'sonner';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient, type AuthContext } from './client';
import type { ActiveSessionResponse, Charger, Load, MatrixRow, OcppFrame, OpsAlert, Session } from './contracts';

// Normalize the optional fractional part before comparing UTC microseconds.
const stamp = (s: string) => s.slice(0,19) + s.slice(20,-1).padEnd(6,'0');
export function useDepotStream(auth: AuthContext, enabled: boolean) {
  const cache = useQueryClient();
  const [status,setStatus] = useState<'LIVE'|'RECONNECTING'>('RECONNECTING');
  useEffect(() => {
    if (!enabled) return;
    const key = (name:string) => [auth.userId,name];
    let refresh: ReturnType<typeof setTimeout> | undefined;
    const stop = apiClient.subscribeStream(auth,{
      onStateChange(state) {
        setStatus(state);
        if (state==='LIVE') void cache.invalidateQueries({queryKey:[auth.userId]});
      },
      onEvent(event) {
        switch(event.event) {
          case 'LOAD_UPDATE': {
            const load=event.data;
            cache.setQueryData<Load>([...key('load'),load.siteId], old =>
              old && stamp(old.updatedAt)>stamp(load.updatedAt) ? old : load);
            break;
          }
          case 'CHARGER_STATUS': {
            const c=event.data;
            const previous=cache.getQueryData<Charger[]>(key('chargers'))?.find(v=>v.chargerId===c.chargerId);
            if(previous && stamp(previous.updatedAt)>stamp(c.updatedAt)) return;
            cache.setQueryData<Charger[]>(key('chargers'), rows=>rows?.map(v=>v.chargerId===c.chargerId?c:v));
            if(!previous) void cache.invalidateQueries({queryKey:key('chargers')});
            if(previous?.updatedAt===c.updatedAt || refresh) return;
            refresh=setTimeout(()=>{
              refresh=undefined;
              for(const name of ['sessions','matrix','invoices','portal','active-session','driver-receipt'])
                void cache.invalidateQueries({queryKey:key(name)});
            },300);
            break;
          }
          case 'METER_UPDATE': {
            const update=event.data;
            function patch(s:Session):Session {
              if(s.sessionId!==update.sessionId || s.status!=='ACTIVE' || stamp(s.updatedAt)>stamp(update.updatedAt)) return s;
              const elapsed=Math.max(0,Date.parse(update.updatedAt)-Date.parse(s.startedAt));
              return {...s,...update,durationSeconds:Math.floor(elapsed/1000),
                averageKw:elapsed?(Number(update.energyKwh)*3600000/elapsed).toFixed(3):null};
            }
            cache.setQueryData<ActiveSessionResponse>(key('active-session'), old => {
              if (!old?.session || old.session.sessionId !== update.sessionId) return old;
              return {...old, session: {...old.session, ...patch(old.session)}};
            });
            cache.setQueryData<Session[]>(key('sessions'),rows=>rows?.map(patch));
            cache.setQueryData<MatrixRow[]>(key('matrix'),rows=>rows?.map(row=>
              row.latestSession ? {...row,latestSession:patch(row.latestSession)} : row));
            break;
          }
          case 'OCPP_FRAME':
            if(auth.role==='CPO_ADMIN') cache.setQueryData<OcppFrame[]>(key('frames'),(rows=[])=>
              [event.data,...rows.filter(v=>v.logId!==event.data.logId)].slice(0,500));
            break;
          case 'OPS_ALERT':
            if(auth.role==='CPO_ADMIN') toast.warning(event.data.message,{id:event.data.alertId});
            if(auth.role==='CPO_ADMIN') cache.setQueryData<OpsAlert[]>(key('alerts'),(rows=[])=>
              [event.data,...rows.filter(v=>v.alertId!==event.data.alertId)].slice(0,500));
        }
      }
    });
    return ()=>{ stop(); clearTimeout(refresh); };
  },[cache,auth,enabled]);
  return status;
}
