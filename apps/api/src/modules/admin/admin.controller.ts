import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserStatus } from '@glitch-pet/shared';
import { AdminAuthGuard, RequirePermission } from '../../common/auth.guard';
import { StoreService } from '../../common/store.service';
import { AdminService } from './admin.service';

@Controller('v1/admin')
@UseGuards(AdminAuthGuard)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly store: StoreService,
  ) {}

  @Get('overview')
  @RequirePermission('dashboard:read')
  overview() {
    return this.admin.getOverview();
  }

  @Get('users')
  @RequirePermission('users:read')
  listUsers(@Query('q') q?: string) {
    return { users: this.admin.listUsers(q) };
  }

  @Get('users/:id')
  @RequirePermission('users:read')
  userDetails(@Param('id') id: string) {
    return this.admin.getUserDetails(id);
  }

  @Patch('users/:id/status')
  @RequirePermission('users:moderate')
  updateUserStatus(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { status: UserStatus; reason: string },
  ) {
    return this.admin.updateUserStatus(req.admin, id, body.status, body.reason, req.ip);
  }

  @Get('economy')
  @RequirePermission('economy:read')
  getEconomy() {
    return {
      current: this.store.economy,
      history: [...this.store.economyVersions].reverse(),
    };
  }

  @Patch('economy')
  @RequirePermission('economy:write')
  updateEconomy(@Req() req: any, @Body() body: { patch: any; reason: string }) {
    return this.admin.updateEconomyConfig(req.admin, body.patch || body, body.reason || 'Admin update', req.ip);
  }

  @Get('ledger')
  @RequirePermission('ledger:read')
  getLedger() {
    return {
      transactions: Array.from(this.store.ledgerTransactions.values()).slice(-150).reverse(),
      entries: this.store.ledgerEntries.slice(0, 150),
    };
  }

  @Post('ledger/adjust')
  @RequirePermission('ledger:adjust')
  adjustBalance(@Req() req: any, @Body() body: any) {
    return this.admin.adjustUserBalance(req.admin, body, req.ip);
  }

  @Get('missions')
  @RequirePermission('missions:read')
  listMissions() {
    return { missions: Array.from(this.store.missions.values()) };
  }

  @Post('missions')
  @RequirePermission('missions:write')
  createMission(@Req() req: any, @Body() body: any) {
    return this.admin.createMission(req.admin, body, req.ip);
  }

  @Patch('missions/:id/status')
  @RequirePermission('missions:write')
  toggleMission(@Req() req: any, @Param('id') id: string, @Body() body: { status: 'ACTIVE' | 'PAUSED' | 'ENDED' }) {
    if (!['ACTIVE', 'PAUSED', 'ENDED'].includes(body?.status)) {
      throw new BadRequestException('INVALID_MISSION_STATUS');
    }
    const m = this.store.missions.get(id);
    if (m) {
      m.status = body.status;
      this.store.createAuditLog({
        adminUserId: req.admin.id,
        adminEmail: req.admin.email,
        actorType: 'admin',
        action: 'MISSION_STATUS_CHANGED',
        targetType: 'mission',
        targetId: id,
        after: { status: body.status },
        ipAddress: req.ip,
      });
    }
    return { mission: m };
  }

  @Get('sponsors')
  @RequirePermission('sponsors:read')
  listSponsors() {
    return { sponsors: Array.from(this.store.sponsors.values()) };
  }

  @Get('ads')
  @RequirePermission('analytics:read')
  listAds() {
    return { adEvents: Array.from(this.store.adEvents.values()).reverse() };
  }

  @Get('gifts')
  @RequirePermission('gifts:read')
  listGifts() {
    return { gifts: Array.from(this.store.gifts.values()) };
  }

  @Post('gifts')
  @RequirePermission('gifts:write')
  createGift(@Req() req: any, @Body() body: any) {
    return this.admin.createGift(req.admin, body, req.ip);
  }

  @Patch('gifts/:id')
  @RequirePermission('gifts:write')
  updateGift(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateGift(req.admin, id, body, req.ip);
  }

  @Get('orders')
  @RequirePermission('gifts:read')
  listOrders() {
    return {
      orders: Array.from(this.store.redemptions.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    };
  }

  @Post('orders/:id/fulfill')
  @RequirePermission('gifts:fulfill')
  fulfillOrder(@Req() req: any, @Param('id') id: string, @Body() body: { deliveryRef?: string }) {
    return this.admin.fulfillManualOrder(req.admin, id, body?.deliveryRef || '', req.ip);
  }

  @Get('payments')
  @RequirePermission('payments:read')
  listPayments() {
    return {
      payments: Array.from(this.store.starPayments.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    };
  }

  @Get('fraud')
  @RequirePermission('fraud:read')
  listFraud() {
    return {
      events: Array.from(this.store.fraudEvents.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    };
  }

  @Patch('fraud/:id')
  @RequirePermission('fraud:resolve')
  resolveFraud(@Req() req: any, @Param('id') id: string, @Body() body: { status: 'DISMISSED' | 'CONFIRMED' }) {
    return this.admin.resolveFraudEvent(req.admin, id, body.status, req.ip);
  }

  @Get('roles')
  @RequirePermission('roles:read')
  getRoles() {
    return { roles: this.admin.getRolesOverview() };
  }

  @Get('audit')
  @RequirePermission('audit:read')
  getAuditLogs() {
    return { logs: this.store.auditLogs.slice(0, 200) };
  }
}
