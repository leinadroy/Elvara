import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  CancelOrderSchema,
  CanteenItemsQuerySchema,
  CanteenQueueQuerySchema,
  CanteenRecapQuerySchema,
  MenuDecisionSchema,
  MenuItemSchema,
  OrderProgressSchema,
  PickupWindowSchema,
  PlaceOrderSchema,
  PortalGradesQuerySchema,
  SoldOutSchema,
  TenantMemberSchema,
  TenantSchema,
  UuidParamSchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import { CanteenService } from './canteen.service.js';

const ActiveSchema = z.object({ isActive: z.boolean() });

/**
 * Kantin (PRD R3d E36–E37, ADR 0011). Koordinator `canteen:manage`, akun kantin `canteen:operate`; rute yang boleh
 * dipakai keduanya tidak memakai dekorator izin dan diperiksa di service (penyewa milik akun kantin, kontrak aktif).
 */
@ApiTags('Kantin')
@Controller('canteen')
export class CanteenController {
  constructor(private readonly canteen: CanteenService) {}

  // ───────────── Siswa dan wali ─────────────

  @Get('menu')
  menu(@CurrentAuth() auth: AuthContext) {
    return this.canteen.todayMenu(auth);
  }

  @Get('mine')
  mine(@CurrentAuth() auth: AuthContext, @Query({ schema: PortalGradesQuerySchema }) q: z.infer<typeof PortalGradesQuerySchema>) {
    return this.canteen.mine(auth, q.studentId);
  }

  @Post('orders')
  place(@CurrentAuth() auth: AuthContext, @Body({ schema: PlaceOrderSchema }) body: z.infer<typeof PlaceOrderSchema>, @Req() req: Request) {
    return this.canteen.place(auth, body, requestMeta(req));
  }

  @Post('orders/:id/cancel')
  @HttpCode(204)
  async cancel(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CancelOrderSchema }) body: z.infer<typeof CancelOrderSchema>, @Req() req: Request) {
    await this.canteen.cancel(auth, id, body, requestMeta(req));
  }

  // ───────────── Akun kantin ─────────────

  @Get('my-tenant')
  @RequirePermissions('canteen:operate')
  myTenant(@CurrentAuth() auth: AuthContext) {
    return this.canteen.myTenant(auth);
  }

  @Get('queue')
  queue(@CurrentAuth() auth: AuthContext, @Query({ schema: CanteenQueueQuerySchema }) q: z.infer<typeof CanteenQueueQuerySchema>) {
    return this.canteen.queue(auth, q);
  }

  @Post('orders/:id/progress')
  @HttpCode(204)
  async progress(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: OrderProgressSchema }) body: z.infer<typeof OrderProgressSchema>, @Req() req: Request) {
    await this.canteen.progress(auth, id, body, requestMeta(req));
  }

  @Get('recap')
  recap(@CurrentAuth() auth: AuthContext, @Query({ schema: CanteenRecapQuerySchema }) q: z.infer<typeof CanteenRecapQuerySchema>) {
    return this.canteen.recap(auth, q);
  }

  // ───────────── Menu ─────────────

  @Get('items')
  items(@CurrentAuth() auth: AuthContext, @Query({ schema: CanteenItemsQuerySchema }) q: z.infer<typeof CanteenItemsQuerySchema>) {
    return this.canteen.items(auth, q);
  }

  @Post('items')
  createItem(@CurrentAuth() auth: AuthContext, @Body({ schema: MenuItemSchema }) body: z.infer<typeof MenuItemSchema>, @Req() req: Request) {
    return this.canteen.createItem(auth, body, requestMeta(req));
  }

  @Put('items/:id')
  updateItem(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: MenuItemSchema }) body: z.infer<typeof MenuItemSchema>, @Req() req: Request) {
    return this.canteen.updateItem(auth, id, body, requestMeta(req));
  }

  @Post('items/:id/decision')
  @RequirePermissions('canteen:manage')
  decide(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: MenuDecisionSchema }) body: z.infer<typeof MenuDecisionSchema>, @Req() req: Request) {
    return this.canteen.decideItem(auth, id, body, requestMeta(req));
  }

  @Put('items/:id/sold-out')
  @HttpCode(204)
  async soldOut(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: SoldOutSchema }) body: z.infer<typeof SoldOutSchema>, @Req() req: Request) {
    await this.canteen.setSoldOut(auth, id, body.soldOut, requestMeta(req));
  }

  // ───────────── Koordinator: penyewa dan jam ambil ─────────────

  @Get('tenants')
  @RequirePermissions('canteen:manage')
  tenants(@CurrentAuth() auth: AuthContext) {
    return this.canteen.tenants(auth);
  }

  @Post('tenants')
  @RequirePermissions('canteen:manage')
  createTenant(@CurrentAuth() auth: AuthContext, @Body({ schema: TenantSchema }) body: z.infer<typeof TenantSchema>, @Req() req: Request) {
    return this.canteen.saveTenant(auth, null, body, requestMeta(req));
  }

  @Put('tenants/:id')
  @RequirePermissions('canteen:manage')
  updateTenant(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TenantSchema }) body: z.infer<typeof TenantSchema>, @Req() req: Request) {
    return this.canteen.saveTenant(auth, id, body, requestMeta(req));
  }

  @Post('tenants/:id/members')
  @RequirePermissions('canteen:manage')
  addMember(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TenantMemberSchema }) body: z.infer<typeof TenantMemberSchema>, @Req() req: Request) {
    return this.canteen.addMember(auth, id, body, requestMeta(req));
  }

  @Post('members/:id/reinvite')
  @RequirePermissions('canteen:manage')
  reinvite(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.canteen.reinviteMember(auth, id, requestMeta(req));
  }

  @Put('members/:id/active')
  @RequirePermissions('canteen:manage')
  @HttpCode(204)
  async memberActive(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ActiveSchema }) body: z.infer<typeof ActiveSchema>, @Req() req: Request) {
    await this.canteen.setMemberActive(auth, id, body.isActive, requestMeta(req));
  }

  @Get('windows')
  windows(@CurrentAuth() auth: AuthContext) {
    return this.canteen.windows(auth);
  }

  @Post('windows')
  @RequirePermissions('canteen:manage')
  createWindow(@CurrentAuth() auth: AuthContext, @Body({ schema: PickupWindowSchema }) body: z.infer<typeof PickupWindowSchema>, @Req() req: Request) {
    return this.canteen.saveWindow(auth, null, body, requestMeta(req));
  }

  @Put('windows/:id')
  @RequirePermissions('canteen:manage')
  updateWindow(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: PickupWindowSchema }) body: z.infer<typeof PickupWindowSchema>, @Req() req: Request) {
    return this.canteen.saveWindow(auth, id, body, requestMeta(req));
  }
}
