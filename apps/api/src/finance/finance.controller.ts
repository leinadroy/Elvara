import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  AdjustmentSchema,
  APPROVAL_KINDS,
  ApprovalDecisionSchema,
  BillingRequestSchema,
  DiscountListQuerySchema,
  DiscountSchema,
  FeeItemSchema,
  FeePlanListQuerySchema,
  FeePlanSchema,
  FinanceReportQuerySchema,
  FinanceSettingSchema,
  FinanceStudentQuerySchema,
  GuardianFinanceQuerySchema,
  InvoiceListQuerySchema,
  PaymentListQuerySchema,
  PeriodCloseSchema,
  PublishBillingSchema,
  PublishTransportBillingSchema,
  ReconDecisionSchema,
  ReconImportSchema,
  ReconListQuerySchema,
  RecordPaymentSchema,
  RefundListQuerySchema,
  RefundPaidSchema,
  RefundSchema,
  RejectSchema,
  RevokeSchema,
  SettlementCreateSchema,
  SettlementPaidSchema,
  SingleInvoiceSchema,
  TransportBillingRequestSchema,
  TransferConfirmationSchema,
  UuidParamSchema,
  VoidRequestSchema,
  WalletLimitSchema,
  WalletListQuerySchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import type { UploadedFile as Upload } from '../documents/documents.service.js';
import { FinanceService } from './finance.service.js';
import { ReconciliationService } from './reconciliation.service.js';
import { TransportBillingService } from './transport-billing.service.js';
import { WalletService } from './wallet.service.js';

const KindSchema = z.enum(APPROVAL_KINDS);

/**
 * Keuangan (PRD R3c, ADR 0013). `finance:read` membaca, `finance:manage` (Staf TU/Admin) mencatat dan mengajukan,
 * `finance:approve` (kepala sekolah) memutuskan dan menutup periode. Rute portal wali tanpa dekorator izin:
 * hubungan wali dan hak keuangan diperiksa di service.
 */
@ApiTags('Keuangan')
@Controller('finance')
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly recon: ReconciliationService,
    private readonly wallets: WalletService,
    private readonly transport: TransportBillingService,
  ) {}

  // ───────────── Pengaturan dan katalog ─────────────

  @Get('settings')
  @RequirePermissions('finance:read')
  settings(@CurrentAuth() auth: AuthContext) {
    return this.finance.settings(auth.schoolId);
  }

  @Put('settings')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async saveSettings(@CurrentAuth() auth: AuthContext, @Body({ schema: FinanceSettingSchema }) body: z.infer<typeof FinanceSettingSchema>, @Req() req: Request) {
    await this.finance.saveSettings(auth, body, requestMeta(req));
  }

  @Get('options')
  @RequirePermissions('finance:read')
  options(@CurrentAuth() auth: AuthContext) {
    return this.finance.options(auth);
  }

  @Get('fee-items')
  @RequirePermissions('finance:read')
  feeItems(@CurrentAuth() auth: AuthContext) {
    return this.finance.feeItems(auth);
  }

  @Post('fee-items')
  @RequirePermissions('finance:manage')
  createFeeItem(@CurrentAuth() auth: AuthContext, @Body({ schema: FeeItemSchema }) body: z.infer<typeof FeeItemSchema>, @Req() req: Request) {
    return this.finance.saveFeeItem(auth, null, body, requestMeta(req));
  }

  @Put('fee-items/:id')
  @RequirePermissions('finance:manage')
  updateFeeItem(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: FeeItemSchema }) body: z.infer<typeof FeeItemSchema>, @Req() req: Request) {
    return this.finance.saveFeeItem(auth, id, body, requestMeta(req));
  }

  @Get('fee-plans')
  @RequirePermissions('finance:read')
  feePlans(@CurrentAuth() auth: AuthContext, @Query({ schema: FeePlanListQuerySchema }) q: z.infer<typeof FeePlanListQuerySchema>) {
    return this.finance.feePlans(auth, q);
  }

  @Post('fee-plans')
  @RequirePermissions('finance:manage')
  createFeePlan(@CurrentAuth() auth: AuthContext, @Body({ schema: FeePlanSchema }) body: z.infer<typeof FeePlanSchema>, @Req() req: Request) {
    return this.finance.createFeePlan(auth, body, requestMeta(req));
  }

  @Post('fee-plans/:id/retire')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async retireFeePlan(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    await this.finance.retireFeePlan(auth, id, requestMeta(req));
  }

  // ───────────── Penerbitan dan tagihan ─────────────

  @Post('billing/preview')
  @RequirePermissions('finance:manage')
  @HttpCode(200)
  preview(@CurrentAuth() auth: AuthContext, @Body({ schema: BillingRequestSchema }) body: z.infer<typeof BillingRequestSchema>) {
    return this.finance.preview(auth, body);
  }

  @Post('billing/publish')
  @RequirePermissions('finance:manage')
  publish(@CurrentAuth() auth: AuthContext, @Body({ schema: PublishBillingSchema }) body: z.infer<typeof PublishBillingSchema>, @Req() req: Request) {
    return this.finance.publish(auth, body, requestMeta(req));
  }

  @Get('billing/batches')
  @RequirePermissions('finance:read')
  batches(@CurrentAuth() auth: AuthContext) {
    return this.finance.batches(auth);
  }

  @Get('invoices')
  @RequirePermissions('finance:read')
  invoices(@CurrentAuth() auth: AuthContext, @Query({ schema: InvoiceListQuerySchema }) q: z.infer<typeof InvoiceListQuerySchema>) {
    return this.finance.invoices(auth, q);
  }

  @Get('invoices/export')
  @RequirePermissions('finance:read')
  async exportInvoices(@CurrentAuth() auth: AuthContext, @Query({ schema: InvoiceListQuerySchema }) q: z.infer<typeof InvoiceListQuerySchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const out = await this.finance.exportInvoices(auth, q, requestMeta(req));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${out.fileName}"`, 'Cache-Control': 'private, no-store' });
    return out.content;
  }

  @Post('invoices')
  @RequirePermissions('finance:manage')
  createInvoice(@CurrentAuth() auth: AuthContext, @Body({ schema: SingleInvoiceSchema }) body: z.infer<typeof SingleInvoiceSchema>, @Req() req: Request) {
    return this.finance.createInvoice(auth, body, requestMeta(req));
  }

  @Get('invoices/:id')
  @RequirePermissions('finance:read')
  invoice(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.finance.invoice(auth, id);
  }

  @Post('invoices/:id/adjustments')
  @RequirePermissions('finance:manage')
  adjust(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: AdjustmentSchema }) body: z.infer<typeof AdjustmentSchema>, @Req() req: Request) {
    return this.finance.requestAdjustment(auth, id, body, requestMeta(req));
  }

  // ───────────── Siswa ─────────────

  @Get('students')
  @RequirePermissions('finance:read')
  students(@CurrentAuth() auth: AuthContext, @Query({ schema: FinanceStudentQuerySchema }) q: z.infer<typeof FinanceStudentQuerySchema>) {
    return this.finance.searchStudents(auth, q.q);
  }

  @Get('students/:id')
  @RequirePermissions('finance:read')
  student(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.finance.studentAccount(auth, id);
  }

  @Post('students/:id/apply-credit')
  @RequirePermissions('finance:manage')
  applyCredit(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.finance.useCredit(auth, id, requestMeta(req));
  }

  // ───────────── Pembayaran ─────────────

  @Get('payments')
  @RequirePermissions('finance:read')
  payments(@CurrentAuth() auth: AuthContext, @Query({ schema: PaymentListQuerySchema }) q: z.infer<typeof PaymentListQuerySchema>) {
    return this.finance.payments(auth, q);
  }

  @Post('payments')
  @RequirePermissions('finance:manage')
  record(@CurrentAuth() auth: AuthContext, @Body({ schema: RecordPaymentSchema }) body: z.infer<typeof RecordPaymentSchema>, @Req() req: Request) {
    return this.finance.recordPayment(auth, body, requestMeta(req));
  }

  @Get('payments/:id')
  @RequirePermissions('finance:read')
  payment(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.finance.payment(auth, id);
  }

  @Post('payments/:id/verify')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async verify(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    await this.finance.verifyPayment(auth, id, requestMeta(req));
  }

  @Post('payments/:id/reject')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async reject(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RejectSchema }) body: z.infer<typeof RejectSchema>, @Req() req: Request) {
    await this.finance.rejectPayment(auth, id, body.reason, requestMeta(req));
  }

  @Post('payments/:id/void-request')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async voidRequest(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: VoidRequestSchema }) body: z.infer<typeof VoidRequestSchema>, @Req() req: Request) {
    await this.finance.requestVoid(auth, id, body.reason, requestMeta(req));
  }

  /** Bukti transfer (JPG/PNG/PDF ≤ 5 MB): wali pengirim selama menunggu verifikasi, atau petugas keuangan. */
  @Post('payments/:id/proof')
  @HttpCode(204)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  async uploadProof(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    await this.finance.setProof(auth, id, file, requestMeta(req));
  }

  @Get('payments/:id/proof')
  async proof(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const f = await this.finance.openProof(auth, id, requestMeta(req));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(f.stream, { type: f.mimeType, length: f.size, disposition: `inline; filename="${encodeURIComponent(f.fileName)}"` });
  }

  @Get('payments/:id/receipt')
  receipt(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.finance.receipt(auth, id);
  }

  // ───────────── Keringanan, refund, persetujuan ─────────────

  @Get('discounts')
  @RequirePermissions('finance:read')
  discounts(@CurrentAuth() auth: AuthContext, @Query({ schema: DiscountListQuerySchema }) q: z.infer<typeof DiscountListQuerySchema>) {
    return this.finance.discounts(auth, q);
  }

  @Post('discounts')
  @RequirePermissions('finance:manage')
  requestDiscount(@CurrentAuth() auth: AuthContext, @Body({ schema: DiscountSchema }) body: z.infer<typeof DiscountSchema>, @Req() req: Request) {
    return this.finance.requestDiscount(auth, body, requestMeta(req));
  }

  @Post('discounts/:id/revoke')
  @RequirePermissions('finance:read')
  @HttpCode(204)
  async revoke(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RevokeSchema }) body: z.infer<typeof RevokeSchema>, @Req() req: Request) {
    if (!auth.permissions.has('finance:manage') && !auth.permissions.has('finance:approve')) throw new ForbiddenException('Anda tidak memiliki izin untuk mencabut keringanan.');
    await this.finance.revokeDiscount(auth, id, body.reason, requestMeta(req));
  }

  @Get('refunds')
  @RequirePermissions('finance:read')
  refunds(@CurrentAuth() auth: AuthContext, @Query({ schema: RefundListQuerySchema }) q: z.infer<typeof RefundListQuerySchema>) {
    return this.finance.refunds(auth, q);
  }

  @Post('refunds')
  @RequirePermissions('finance:manage')
  requestRefund(@CurrentAuth() auth: AuthContext, @Body({ schema: RefundSchema }) body: z.infer<typeof RefundSchema>, @Req() req: Request) {
    return this.finance.requestRefund(auth, body, requestMeta(req));
  }

  @Post('refunds/:id/paid')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async refundPaid(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RefundPaidSchema }) body: z.infer<typeof RefundPaidSchema>, @Req() req: Request) {
    await this.finance.markRefundPaid(auth, id, body, requestMeta(req));
  }

  @Get('approvals')
  @RequirePermissions('finance:read')
  approvals(@CurrentAuth() auth: AuthContext) {
    return this.finance.approvals(auth);
  }

  @Post('approvals/:kind/:id')
  @RequirePermissions('finance:approve')
  @HttpCode(204)
  async decide(
    @CurrentAuth() auth: AuthContext,
    @Param('kind', { schema: KindSchema }) kind: z.infer<typeof KindSchema>,
    @Param('id', { schema: UuidParamSchema }) id: string,
    @Body({ schema: ApprovalDecisionSchema }) body: z.infer<typeof ApprovalDecisionSchema>,
    @Req() req: Request,
  ) {
    await this.finance.decide(auth, kind, id, body, requestMeta(req));
  }

  // ───────────── Rekonsiliasi dan periode ─────────────

  @Post('reconciliation/import')
  @RequirePermissions('finance:manage')
  importStatement(@CurrentAuth() auth: AuthContext, @Body({ schema: ReconImportSchema }) body: z.infer<typeof ReconImportSchema>, @Req() req: Request) {
    return this.recon.import(auth, body, requestMeta(req));
  }

  @Get('reconciliation')
  @RequirePermissions('finance:read')
  reconciliation(@CurrentAuth() auth: AuthContext, @Query({ schema: ReconListQuerySchema }) q: z.infer<typeof ReconListQuerySchema>) {
    return this.recon.list(auth, q);
  }

  @Post('reconciliation/:id/decision')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async reconDecision(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ReconDecisionSchema }) body: z.infer<typeof ReconDecisionSchema>, @Req() req: Request) {
    await this.recon.decide(auth, id, body, requestMeta(req));
  }

  @Get('periods')
  @RequirePermissions('finance:read')
  periods(@CurrentAuth() auth: AuthContext) {
    return this.finance.periods(auth);
  }

  @Post('periods')
  @RequirePermissions('finance:approve')
  @HttpCode(204)
  async closePeriod(@CurrentAuth() auth: AuthContext, @Body({ schema: PeriodCloseSchema }) body: z.infer<typeof PeriodCloseSchema>, @Req() req: Request) {
    await this.finance.closePeriod(auth, body, requestMeta(req));
  }

  @Get('reports')
  @RequirePermissions('finance:read')
  report(@CurrentAuth() auth: AuthContext, @Query({ schema: FinanceReportQuerySchema }) q: z.infer<typeof FinanceReportQuerySchema>) {
    return this.finance.report(auth, q);
  }

  // ───────────── Portal wali ─────────────

  @Get('portal')
  portal(@CurrentAuth() auth: AuthContext, @Query({ schema: GuardianFinanceQuerySchema }) q: z.infer<typeof GuardianFinanceQuerySchema>) {
    return this.finance.guardianFinance(auth, q.studentId);
  }

  @Get('portal/invoices/:id')
  portalInvoice(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.finance.guardianInvoice(auth, id);
  }

  @Post('portal/transfers')
  confirmTransfer(@CurrentAuth() auth: AuthContext, @Body({ schema: TransferConfirmationSchema }) body: z.infer<typeof TransferConfirmationSchema>, @Req() req: Request) {
    return this.finance.confirmTransfer(auth, body, requestMeta(req));
  }

  // ───────────── R3d-2: tagihan antar-jemput, saldo kantin, setoran kios (ADR 0014) ─────────────

  @Post('transport-billing/preview')
  @RequirePermissions('finance:manage')
  @HttpCode(200)
  transportPreview(@CurrentAuth() auth: AuthContext, @Body({ schema: TransportBillingRequestSchema }) body: z.infer<typeof TransportBillingRequestSchema>) {
    return this.transport.preview(auth, body);
  }

  @Post('transport-billing/publish')
  @RequirePermissions('finance:manage')
  transportPublish(@CurrentAuth() auth: AuthContext, @Body({ schema: PublishTransportBillingSchema }) body: z.infer<typeof PublishTransportBillingSchema>, @Req() req: Request) {
    return this.transport.publish(auth, body, requestMeta(req));
  }

  @Get('wallets')
  @RequirePermissions('finance:read')
  walletOverview(@CurrentAuth() auth: AuthContext, @Query({ schema: WalletListQuerySchema }) q: z.infer<typeof WalletListQuerySchema>) {
    return this.wallets.overview(auth, q);
  }

  /** Batas belanja harian: petugas keuangan atau wali berhak keuangan (diperiksa di service). */
  @Post('wallets/limit')
  @HttpCode(204)
  async walletLimit(@CurrentAuth() auth: AuthContext, @Body({ schema: WalletLimitSchema }) body: z.infer<typeof WalletLimitSchema>, @Req() req: Request) {
    await this.wallets.setLimit(auth, body, requestMeta(req));
  }

  @Get('wallets/:id')
  wallet(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.wallets.wallet(auth, id);
  }

  @Get('canteen-settlements')
  @RequirePermissions('finance:read')
  settlements(@CurrentAuth() auth: AuthContext) {
    return this.wallets.settlements(auth);
  }

  @Get('canteen-settlements/mine')
  @RequirePermissions('canteen:operate')
  mySettlements(@CurrentAuth() auth: AuthContext) {
    return this.wallets.mySettlements(auth);
  }

  @Post('canteen-settlements')
  @RequirePermissions('finance:manage')
  createSettlement(@CurrentAuth() auth: AuthContext, @Body({ schema: SettlementCreateSchema }) body: z.infer<typeof SettlementCreateSchema>, @Req() req: Request) {
    return this.wallets.createSettlement(auth, body, requestMeta(req));
  }

  @Post('canteen-settlements/:id/paid')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async settlementPaid(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: SettlementPaidSchema }) body: z.infer<typeof SettlementPaidSchema>, @Req() req: Request) {
    await this.wallets.markSettlementPaid(auth, id, body, requestMeta(req));
  }

  @Post('canteen-settlements/:id/cancel')
  @RequirePermissions('finance:manage')
  @HttpCode(204)
  async settlementCancel(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    await this.wallets.cancelSettlement(auth, id, requestMeta(req));
  }
}
