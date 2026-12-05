export type UUID = string
export type UTC = string
export type Cycle = string
export type Decimal = string
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type Role = 'CPO_ADMIN' | 'FLEET_MANAGER' | 'DRIVER'
export type ChargerType = 'AC' | 'DC'
export type ConnectorType = 'TYPE2' | 'CCS2'
export type ChargerStatus = 'AVAILABLE' | 'PREPARING' | 'CHARGING' | 'SUSPENDED_EV' |
  'SUSPENDED_EVSE' | 'FINISHING' | 'RESERVED' | 'UNAVAILABLE' | 'FAULTED' | 'OFFLINE'
export type ConnectorStatus = ChargerStatus | 'RESERVING'
export type SessionStatus = 'ACTIVE' | 'ORPHANED' | 'COMPLETED' | 'RECONCILED'
export type OcppDirection = 'INBOUND' | 'OUTBOUND'
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL'
export type AlertType = 'OFFLINE' | 'ORPHAN_SESSION' | 'FAULT'
export type TariffSlab = 'OFF_PEAK' | 'STANDARD' | 'PEAK'
export type SimulatorScenario = 'start-dc' | 'drop-4g' | 'fault' | 'peak-load' | 'recover-all'
export type ErrorCode = 'INVALID_REQUEST' | 'UNAUTHENTICATED' | 'INVALID_TICKET' |
  'FORBIDDEN' | 'CROSS_TENANT_FORBIDDEN' | 'NOT_FOUND' | 'CONNECTOR_BUSY' |
  'SESSION_CONFLICT' | 'CHARGER_OFFLINE' | 'COMMAND_REJECTED' | 'COMMAND_FAILED' |
  'COMMAND_TIMEOUT' | 'INTERNAL_ERROR' | 'METHOD_NOT_ALLOWED' | 'UNSUPPORTED_MEDIA_TYPE' | 'NOT_ACCEPTABLE'
export interface ProblemDetail {
  type:'about:blank'; title:string; status:number; detail:string; instance:string; errorCode:ErrorCode
}
export interface PageQuery { page?:number; size?:number }
export interface PageResponse<T> { content:T[]; page:number; size:number; totalElements:number; totalPages:number }
export interface LoginRequest { email:string; password:string }
export interface LoginResponse {
  accessToken:string; expiresAt:UTC; userId:UUID; role:Role; fleetId:UUID|null; displayName:string
}
export interface StreamTokenResponse { streamToken:string; expiresAt:UTC }
export interface StreamQuery { ticket:string }
export interface Site { siteId:UUID; name:string; city:string }
export interface GridPause {
  chargerId:UUID; connectorNo:number; status:'SUSPENDED_EVSE'
  pausedByLoadManager:true; pausedAt:UTC
}
export interface Load {
  pausedConnectors:GridPause[]
  siteId:UUID; currentKw:Decimal; sanctionedKw:Decimal; throttledChargerIds:UUID[]
  uptimePct:number|null; updatedAt:UTC
}
export interface ChargersQuery extends PageQuery { siteId?:UUID; status?:ChargerStatus }
export interface Connector { connectorNo:number; connectorType:ConnectorType; status:ConnectorStatus }
export interface Charger {
  chargerId:UUID; siteId:UUID; chargePointId:string; chargerType:ChargerType
  maxKw:Decimal; status:ChargerStatus; connectors:Connector[]
  errorCode:string|null; uptimePct:number|null; updatedAt:UTC
}
export interface LogsQuery extends PageQuery { action?:string; errorCode?:string; direction?:OcppDirection; errorsOnly?:boolean }
export interface OcppFrame {
  logId:UUID; chargerId:UUID; chargePointId:string; direction:OcppDirection
  action:string|null; frame:Json[]; errorCode:string|null; latencyMs:number|null; createdAt:UTC
}
export interface RemoteStartRequest { connectorNo:number; vehicleId:UUID }
export interface RemoteStopRequest { sessionId:UUID }
export interface ResetRequest { type:'Soft'|'Hard' }
export interface UnlockRequest { connectorNo:number }
export interface CommandResponse { commandId:UUID; result:'Accepted' }
export interface Vehicle { vehicleId:UUID; registration:string; fleetId:UUID; driverId:UUID|null; driverName:string|null }
export interface SessionsQuery extends PageQuery {
  status?:SessionStatus; fleetId?:UUID; siteId?:UUID; vehicleId?:UUID; chargerId?:UUID
}
export interface MeterUpdate {
  sessionId:UUID; powerKw:Decimal|null; energyKwh:Decimal; socPct:number|null
  runningCostInr:Decimal; updatedAt:UTC
}
export interface Session extends MeterUpdate {
  siteId:UUID; siteName:string; chargerId:UUID; connectorNo:number; vehicle:Vehicle
  status:SessionStatus; startedAt:UTC; endedAt:UTC|null; durationSeconds:number
  startSocPct:number|null; averageKw:Decimal|null
}
export interface MeterReading {
  recordedAt:UTC; kind:'START'|'SAMPLE'|'STOP'; meterWh:number; powerKw:Decimal|null; socPct:number|null
}
export interface TariffLine { slab:TariffSlab; rateInr:Decimal; energyKwh:Decimal; amountInr:Decimal }
export interface Receipt {
  invoiceId:UUID; cycle:Cycle; issuedAt:UTC; lines:TariffLine[]; energyInr:Decimal
  idleMinutes:number; idleInr:Decimal; cgstInr:Decimal; sgstInr:Decimal; totalInr:Decimal
}
export interface SessionDetail extends Session { meterReadings:MeterReading[]; receipt:Receipt|null }
export interface MatrixRow { vehicle:Vehicle; latestSession:Session|null }
export interface FleetInvoice { fleetId:UUID; cycle:Cycle; sessionCount:number; energyKwh:Decimal; totalInr:Decimal }
export interface ScenarioResponse { action:SimulatorScenario; accepted:true }
export interface ActiveSessionResponse { session:SessionDetail|null; pausedByLoadManager:boolean }
export type SitesResponse = PageResponse<Site>
export type ChargersResponse = PageResponse<Charger>
export type LogsResponse = PageResponse<OcppFrame>
export type SessionsResponse = PageResponse<Session>
export type MatrixResponse = PageResponse<MatrixRow>
export type InvoicesResponse = PageResponse<FleetInvoice>
export type VehiclesResponse = PageResponse<Vehicle>
export type StatementResponse = Uint8Array
export interface OpsAlert {
  alertId:UUID; siteId:UUID; chargerId:UUID; sessionId:UUID|null
  severity:AlertSeverity; type:AlertType; message:string; createdAt:UTC
}
export type DepotEvent =
  | { event:'CHARGER_STATUS'; data:Charger }
  | { event:'METER_UPDATE'; data:MeterUpdate }
  | { event:'LOAD_UPDATE'; data:Load }
  | { event:'OCPP_FRAME'; data:OcppFrame }
  | { event:'OPS_ALERT'; data:OpsAlert }
export interface FleetName { fleetId:UUID; name:string }
export interface Statement extends FleetInvoice {
  energySubtotalInr:Decimal; idleInr:Decimal; cgstInr:Decimal; sgstInr:Decimal
}
export interface Rate { slab:TariffSlab; start:string; end:string; rateInr:Decimal }
export interface Portal {
  day:string
  sites:{siteId:UUID; sanctionedKw:Decimal; billedKwh:Decimal; billedInr:Decimal}[]
  eligible:{vehicleId:UUID; type2:boolean; ccs2:boolean}[]
  rates:Rate[]; graceMinutes:number; idleRateInr:Decimal; gstComponentPct:number
  simulator:boolean; virtualPoints:string[]
}
