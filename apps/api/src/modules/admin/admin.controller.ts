import {
  Body,
  Controller,
  Delete,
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

  @Delete('users/:id')
  @RequirePermission('users:delete')
  deleteUser(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.admin.deleteUser(req.admin, id, body?.reason, req.ip);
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
    return { missions: this.admin.listMissions() };
  }

  @Post('missions')
  @RequirePermission('missions:write')
  async createMission(@Req() req: any, @Body() body: any) {
    await this.admin.requireWorkingChannel(body);
    return this.admin.createMission(req.admin, body, req.ip);
  }

  @Patch('missions/:id')
  @RequirePermission('missions:write')
  async updateMission(@Req() req: any, @Param('id') id: string, @Body() body: unknown) {
    await this.admin.requireWorkingChannel(body);
    return this.admin.updateMission(req.admin, id, body, req.ip);
  }

  @Get('missions/:id/channel')
  @RequirePermission('missions:read')
  missionChannel(@Param('id') id: string) {
    return this.admin.missionChannelStatus(id);
  }

  @Patch('missions/:id/status')
  @RequirePermission('missions:write')
  toggleMission(@Req() req: any, @Param('id') id: string, @Body() body: { status: 'ACTIVE' | 'PAUSED' | 'ENDED' }) {
    return { mission: this.admin.setMissionStatus(req.admin, id, body?.status, req.ip) };
  }

  @Delete('missions/:id')
  @RequirePermission('missions:write')
  deleteMission(@Req() req: any, @Param('id') id: string) {
    return this.admin.deleteMission(req.admin, id, req.ip);
  }

  @Get('sponsors')
  @RequirePermission('sponsors:read')
  listSponsors() {
    return { sponsors: this.admin.listSponsors() };
  }

  @Post('sponsors')
  @RequirePermission('sponsors:write')
  createSponsor(@Req() req: any, @Body() body: unknown) {
    return this.admin.createSponsor(req.admin, body, req.ip);
  }

  @Patch('sponsors/:id')
  @RequirePermission('sponsors:write')
  updateSponsor(@Req() req: any, @Param('id') id: string, @Body() body: unknown) {
    return this.admin.updateSponsor(req.admin, id, body, req.ip);
  }

  @Delete('sponsors/:id')
  @RequirePermission('sponsors:write')
  deleteSponsor(@Req() req: any, @Param('id') id: string) {
    return this.admin.deleteSponsor(req.admin, id, req.ip);
  }

  @Get('ads')
  @RequirePermission('analytics:read')
  listAds() {
    return { adEvents: Array.from(this.store.adEvents.values()).slice(-300).reverse() };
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

  @Delete('gifts/:id')
  @RequirePermission('gifts:write')
  deleteGift(@Req() req: any, @Param('id') id: string) {
    return this.admin.deleteGift(req.admin, id, req.ip);
  }

  @Get('orders')
  @RequirePermission('gifts:read')
  listOrders() {
    return {
      orders: Array.from(this.store.redemptions.values())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((o) => ({ ...o, username: this.store.users.get(o.userId)?.username })),
    };
  }

  @Post('orders/:id/fulfill')
  @RequirePermission('gifts:fulfill')
  fulfillOrder(@Req() req: any, @Param('id') id: string, @Body() body: { deliveryRef?: string }) {
    return this.admin.fulfillManualOrder(req.admin, id, body?.deliveryRef || '', req.ip);
  }

  @Post('orders/:id/reject')
  @RequirePermission('gifts:fulfill')
  rejectOrder(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.admin.rejectOrder(req.admin, id, body?.reason, req.ip);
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
