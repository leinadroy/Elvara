import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  AlarmIncidentSchema,
  AlarmQuerySchema,
  CameraSchema,
  CameraUpdateSchema,
  CloseAlarmSchema,
  DeviceAlarmSchema,
  FootageCancelSchema,
  FootageDecisionSchema,
  FootageQuerySchema,
  FootageRequestSchema,
  FootageSecureSchema,
  RaiseAlarmSchema,
  UuidParamSchema,
  type AlarmSummary,
} from '@smart-school/contracts';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, Public, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import { AccessService } from './access.service.js';
import { AlarmsService } from './alarms.service.js';
import { CctvService } from './cctv.service.js';

/** R4c-2 Alarm, referensi CCTV, permintaan rekaman (PRD R4c E53–E55, ADR 0016). Cakupan gedung diperiksa di service. */
@ApiTags('Keamanan R4c')
@Controller()
export class R4c2Controller {
  constructor(
    private readonly alarms: AlarmsService,
    private readonly cctv: CctvService,
    private readonly access: AccessService,
  ) {}

  // ───────────── Alarm ─────────────

  @Get('security/alarms')
  list(@CurrentAuth() auth: AuthContext, @Query({ schema: AlarmQuerySchema }) q: z.infer<typeof AlarmQuerySchema>) {
    return this.alarms.list(auth, q);
  }

  @Get('security/alarms/:id')
  detail(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.alarms.detail(auth, id);
  }

  @Post('security/alarms')
  @RequirePermissions('security:operate')
  raise(@CurrentAuth() auth: AuthContext, @Body({ schema: RaiseAlarmSchema }) body: z.infer<typeof RaiseAlarmSchema>, @Req() req: Request) {
    return this.alarms.raise(auth, body, requestMeta(req));
  }

  @Post('security/alarms/:id/acknowledge')
  @RequirePermissions('security:operate')
  acknowledge(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.alarms.acknowledge(auth, id, requestMeta(req));
  }

  @Post('security/alarms/:id/close')
  @RequirePermissions('security:operate')
  close(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CloseAlarmSchema }) body: z.infer<typeof CloseAlarmSchema>, @Req() req: Request) {
    return this.alarms.close(auth, id, body, requestMeta(req));
  }

  @Post('security/alarms/:id/incident')
  @RequirePermissions('security:operate', 'security-incidents:report')
  incident(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: AlarmIncidentSchema }) body: z.infer<typeof AlarmIncidentSchema>, @Req() req: Request) {
    return this.alarms.toIncident(auth, id, body, requestMeta(req));
  }

  /** Alarm dari panel alarm atau perangkat lain. Idempoten per perangkat + externalEventId. */
  @Public()
  @Post('security/device-alarms')
  @ApiHeader({ name: 'X-Device-Id', required: true })
  @ApiHeader({ name: 'X-Device-Key', required: true })
  async deviceAlarm(@Headers('x-device-id') deviceId: string | undefined, @Headers('x-device-key') key: string | undefined, @Body({ schema: DeviceAlarmSchema }) body: z.infer<typeof DeviceAlarmSchema>) {
    const device = await this.access.deviceFromHeaders(deviceId, key);
    return this.alarms.fromDevice(device, body);
  }

  @Get('security/alarm-summary')
  async summary(@CurrentAuth() auth: AuthContext): Promise<AlarmSummary> {
    const [openAlarms, f] = await Promise.all([this.alarms.openCount(auth), this.cctv.pendingCounts(auth)]);
    return { openAlarms, ...f };
  }

  // ───────────── Kamera ─────────────

  @Get('security/cameras')
  cameras(@CurrentAuth() auth: AuthContext) {
    return this.cctv.cameras(auth);
  }

  @Post('security/cameras')
  @RequirePermissions('access:manage')
  createCamera(@CurrentAuth() auth: AuthContext, @Body({ schema: CameraSchema }) body: z.infer<typeof CameraSchema>, @Req() req: Request) {
    return this.cctv.createCamera(auth, body, requestMeta(req));
  }

  @Put('security/cameras/:id')
  @HttpCode(204)
  @RequirePermissions('access:manage')
  updateCamera(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CameraUpdateSchema }) body: z.infer<typeof CameraUpdateSchema>, @Req() req: Request) {
    return this.cctv.updateCamera(auth, id, body, requestMeta(req));
  }

  // ───────────── Permintaan rekaman ─────────────

  @Get('security/footage-requests')
  requests(@CurrentAuth() auth: AuthContext, @Query({ schema: FootageQuerySchema }) q: z.infer<typeof FootageQuerySchema>) {
    return this.cctv.requests(auth, q);
  }

  @Get('security/footage-requests/options')
  options(@CurrentAuth() auth: AuthContext) {
    return this.cctv.requestOptions(auth);
  }

  @Get('security/footage-requests/:id')
  request(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.cctv.detail(auth, id, requestMeta(req));
  }

  @Post('security/footage-requests')
  createRequest(@CurrentAuth() auth: AuthContext, @Body({ schema: FootageRequestSchema }) body: z.infer<typeof FootageRequestSchema>, @Req() req: Request) {
    return this.cctv.createRequest(auth, body, requestMeta(req));
  }

  @Post('security/footage-requests/:id/decision')
  @HttpCode(204)
  @RequirePermissions('footage:approve')
  decide(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: FootageDecisionSchema }) body: z.infer<typeof FootageDecisionSchema>, @Req() req: Request) {
    return this.cctv.decide(auth, id, body, requestMeta(req));
  }

  @Post('security/footage-requests/:id/secure')
  @HttpCode(204)
  @RequirePermissions('access:manage')
  secure(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: FootageSecureSchema }) body: z.infer<typeof FootageSecureSchema>, @Req() req: Request) {
    return this.cctv.secure(auth, id, body, requestMeta(req));
  }

  @Post('security/footage-requests/:id/cancel')
  @HttpCode(204)
  cancel(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: FootageCancelSchema }) body: z.infer<typeof FootageCancelSchema>, @Req() req: Request) {
    return this.cctv.cancel(auth, id, body, requestMeta(req));
  }
}
