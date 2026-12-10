import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  ACCESS_SUBJECT_KINDS,
  AccessDecisionSchema,
  AccessDeviceSchema,
  AccessLogQuerySchema,
  AccessPointSchema,
  AccessPointUpdateSchema,
  AnomalyQuerySchema,
  CardQuerySchema,
  DeviceEventSchema,
  DeviceHeartbeatSchema,
  IssueCardsSchema,
  ManualAccessSchema,
  PersonPickQuerySchema,
  ResolveAnomalySchema,
  RevokeCardSchema,
  ScanSchema,
  UuidParamSchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, Public, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import { AccessService } from './access.service.js';

const PrintQuery = z.object({ classGroupId: z.uuid().optional(), kind: z.enum(ACCESS_SUBJECT_KINDS).optional(), personId: z.uuid().optional() });
const ActiveSchema = z.object({ isActive: z.boolean() });

/** R4c-1 Gerbang dan kartu akses (PRD R4c, ADR 0015). Cakupan pos/titik diperiksa di service. */
@ApiTags('Keamanan R4c')
@Controller()
export class AccessController {
  constructor(private readonly access: AccessService) {}

  // ───────────── Titik akses dan perangkat ─────────────

  /** Koordinator dan pembaca log: semua titik; petugas: titik pos tempat ia bertugas hari ini. */
  @Get('security/access-points')
  points(@CurrentAuth() auth: AuthContext) {
    return this.access.points(auth);
  }

  @Post('security/access-points')
  @RequirePermissions('access:manage')
  createPoint(@CurrentAuth() auth: AuthContext, @Body({ schema: AccessPointSchema }) body: z.infer<typeof AccessPointSchema>, @Req() req: Request) {
    return this.access.createPoint(auth, body, requestMeta(req));
  }

  @Put('security/access-points/:id')
  @HttpCode(204)
  @RequirePermissions('access:manage')
  updatePoint(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: AccessPointUpdateSchema }) body: z.infer<typeof AccessPointUpdateSchema>, @Req() req: Request) {
    return this.access.updatePoint(auth, id, body, requestMeta(req));
  }

  /** Kunci perangkat hanya dikembalikan sekali. */
  @Post('security/access-devices')
  @RequirePermissions('access:manage')
  createDevice(@CurrentAuth() auth: AuthContext, @Body({ schema: AccessDeviceSchema }) body: z.infer<typeof AccessDeviceSchema>, @Req() req: Request) {
    return this.access.createDevice(auth, body, requestMeta(req));
  }

  @Post('security/access-devices/:id/rotate-key')
  @RequirePermissions('access:manage')
  rotateKey(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.access.rotateDeviceKey(auth, id, requestMeta(req));
  }

  @Put('security/access-devices/:id/status')
  @HttpCode(204)
  @RequirePermissions('access:manage')
  deviceStatus(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ActiveSchema }) body: z.infer<typeof ActiveSchema>, @Req() req: Request) {
    return this.access.setDeviceActive(auth, id, body.isActive, requestMeta(req));
  }

  // ───────────── API perangkat (tanpa sesi; kunci perangkat) ─────────────

  /** Event dari pembaca kartu atau palang pintu. Idempoten per perangkat + externalEventId. */
  @Public()
  @Post('security/device-events')
  @ApiHeader({ name: 'X-Device-Id', required: true })
  @ApiHeader({ name: 'X-Device-Key', required: true })
  async deviceEvent(@Headers('x-device-id') deviceId: string | undefined, @Headers('x-device-key') key: string | undefined, @Body({ schema: DeviceEventSchema }) body: z.infer<typeof DeviceEventSchema>) {
    const device = await this.access.deviceFromHeaders(deviceId, key);
    return this.access.deviceEvent(device, body);
  }

  /** Sinyal "masih hidup" dan jam perangkat. Tanpa sinyal 5 menit → offline. */
  @Public()
  @Post('security/device-heartbeat')
  @ApiHeader({ name: 'X-Device-Id', required: true })
  @ApiHeader({ name: 'X-Device-Key', required: true })
  async heartbeat(@Headers('x-device-id') deviceId: string | undefined, @Headers('x-device-key') key: string | undefined, @Body({ schema: DeviceHeartbeatSchema }) body: z.infer<typeof DeviceHeartbeatSchema>) {
    const device = await this.access.deviceFromHeaders(deviceId, key);
    return this.access.deviceHeartbeat(device, body);
  }

  // ───────────── Kartu akses ─────────────

  @Get('security/access-cards')
  @RequirePermissions('access:manage')
  cards(@CurrentAuth() auth: AuthContext, @Query({ schema: CardQuerySchema }) q: z.infer<typeof CardQuerySchema>) {
    return this.access.cardHolders(auth, q);
  }

  @Post('security/access-cards/issue')
  @RequirePermissions('access:manage')
  issue(@CurrentAuth() auth: AuthContext, @Body({ schema: IssueCardsSchema }) body: z.infer<typeof IssueCardsSchema>, @Req() req: Request) {
    return this.access.issueCards(auth, body, requestMeta(req));
  }

  @Post('security/access-cards/:id/revoke')
  @HttpCode(204)
  @RequirePermissions('access:manage')
  revoke(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RevokeCardSchema }) body: z.infer<typeof RevokeCardSchema>, @Req() req: Request) {
    return this.access.revokeCard(auth, id, body.reason, requestMeta(req));
  }

  @Get('security/access-cards/print')
  @RequirePermissions('access:manage')
  print(@CurrentAuth() auth: AuthContext, @Query({ schema: PrintQuery }) q: z.infer<typeof PrintQuery>, @Req() req: Request) {
    return this.access.printCards(auth, q, requestMeta(req));
  }

  /** Kartu milik sendiri (siswa dan pegawai). */
  @Get('me/access-card')
  myCard(@CurrentAuth() auth: AuthContext) {
    return this.access.myCard(auth);
  }

  @Post('me/access-card/lost')
  @HttpCode(204)
  lost(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.access.reportLost(auth, requestMeta(req));
  }

  // ───────────── Pemindaian ─────────────

  @Get('security/scan/options')
  @RequirePermissions('security:operate')
  scanOptions(@CurrentAuth() auth: AuthContext) {
    return this.access.scanOptions(auth);
  }

  @Post('security/scan')
  @RequirePermissions('security:operate')
  scan(@CurrentAuth() auth: AuthContext, @Body({ schema: ScanSchema }) body: z.infer<typeof ScanSchema>) {
    return this.access.scan(auth, body);
  }

  @Post('security/access-events/manual')
  @RequirePermissions('security:operate')
  manual(@CurrentAuth() auth: AuthContext, @Body({ schema: ManualAccessSchema }) body: z.infer<typeof ManualAccessSchema>, @Req() req: Request) {
    return this.access.manual(auth, body, requestMeta(req));
  }

  @Get('security/access-events/person-options')
  @RequirePermissions('security:operate')
  personOptions(@CurrentAuth() auth: AuthContext, @Query({ schema: PersonPickQuerySchema }) q: z.infer<typeof PersonPickQuerySchema>) {
    return this.access.personOptions(auth, q.q);
  }

  @Post('security/access-events/:id/decision')
  @RequirePermissions('security:operate')
  decide(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: AccessDecisionSchema }) body: z.infer<typeof AccessDecisionSchema>, @Req() req: Request) {
    return this.access.decide(auth, id, body, requestMeta(req));
  }

  // ───────────── Log, anomali, perkiraan ─────────────

  @Get('security/access-events')
  events(@CurrentAuth() auth: AuthContext, @Query({ schema: AccessLogQuerySchema }) q: z.infer<typeof AccessLogQuerySchema>) {
    return this.access.events(auth, q);
  }

  @Get('security/access-anomalies')
  anomalies(@CurrentAuth() auth: AuthContext, @Query({ schema: AnomalyQuerySchema }) q: z.infer<typeof AnomalyQuerySchema>) {
    return this.access.anomalies(auth, q);
  }

  @Post('security/access-anomalies/:id/resolve')
  @HttpCode(204)
  resolve(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ResolveAnomalySchema }) body: z.infer<typeof ResolveAnomalySchema>, @Req() req: Request) {
    return this.access.resolveAnomaly(auth, id, body.note, requestMeta(req));
  }

  @Get('security/access-occupancy')
  occupancy(@CurrentAuth() auth: AuthContext) {
    return this.access.occupancy(auth);
  }

  @Get('security/access-summary')
  summary(@CurrentAuth() auth: AuthContext) {
    return this.access.summary(auth);
  }
}
