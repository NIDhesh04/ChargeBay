update ocpp_message_logs set error_code=frame->3->>'errorCode'
where action='StatusNotification' and frame->>0='2' and error_code is null
  and jsonb_typeof(frame->3->'errorCode')='string' and frame->3->>'errorCode'<>'NoError';
