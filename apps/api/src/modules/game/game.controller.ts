import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { LocaleCode } from '@glitch-pet/shared';
import { PlayerAuthGuard } from '../../common/auth.guard';
import { LedgerService } from '../../common/ledger.service';
import { StoreService } from '../../common/store.service';
import { GameService } from './game.service';

@Controller('v1')
@UseGuards(PlayerAuthGuard)
export class GameController {
  constructor(
    private readonly game: GameService,
    private readonly ledger: LedgerService,
    private readonly store: StoreService,
  ) {}

  @Get('users/me')
  getMe(@Req() req: any) {
    return this.game.getProfilePayload(req.player.id);
  }

  @Post('users/onboarding')
  completeOnboarding(@Req() req: any) {
    req.player.onboardingCompleted = true;
    return { onboardingCompleted: true };
  }

  @Patch('users/settings')
  updateSettings(
    @Req() req: any,
    @Body() body: { locale?: LocaleCode; displayName?: string; botNotifications?: boolean },
  ) {
    if (typeof body.botNotifications === "boolean") {
      req.player.botNotifications = body.botNotifications;
    }
    if (body.locale && Object.values(LocaleCode).includes(body.locale)) {
      req.player.locale = body.locale;
    }
    if (typeof body.displayName === 'string' && body.displayName.trim().length >= 2) {
      req.player.displayName = body.displayName.trim().slice(0, 64);
    }
    return { user: req.player };
  }

  @Get('ledger/history')
  getLedgerHistory(@Req() req: any) {
    return {
      wallets: this.ledger.getUserWallets(req.player.id),
      transactions: this.ledger.getUserHistory(req.player.id, 100),
    };
  }

  @Post('pets/:petId/feed')
  feedPet(@Req() req: any, @Param('petId') petId: string) {
    return this.game.feedPet(req.player.id, petId);
  }

  @Post('pets/:petId/play')
  playWithPet(@Req() req: any, @Param('petId') petId: string) {
    return this.game.playWithPet(req.player.id, petId);
  }

  @Post('pets/:petId/cuddle')
  cuddlePet(@Req() req: any, @Param('petId') petId: string) {
    return this.game.cuddlePet(req.player.id, petId);
  }

  @Post('pets/:petId/sleep')
  sleepPet(@Req() req: any, @Param('petId') petId: string, @Body() body: { sleeping?: boolean }) {
    return this.game.setSleeping(req.player.id, petId, body?.sleeping !== false);
  }

  @Post('pets/:petId/tap')
  tapPet(@Req() req: any, @Param('petId') petId: string, @Body() body: { taps?: number }) {
    return this.game.tapPet(req.player.id, petId, body?.taps ?? 1);
  }

  @Post('boosts/upgrade')
  upgradeBoost(@Req() req: any, @Body() body: { boost: string }) {
    return this.game.upgradeBoost(req.player.id, body?.boost);
  }

  @Post('boosts/daily')
  activateDailyBooster(@Req() req: any, @Body() body: { booster: string; petId?: string }) {
    return this.game.activateDailyBooster(req.player.id, body?.booster, body?.petId);
  }

  @Post('boosts/autotap/claim')
  claimAutoTap(@Req() req: any) {
    return this.game.claimAutoTap(req.player.id);
  }

  @Get('expeditions')
  listExpeditions(@Req() req: any) {
    return this.game.listExpeditions(req.player.id);
  }

  @Post('expeditions')
  startExpedition(@Req() req: any, @Body() body: any) {
    return this.game.startExpedition(req.player.id, body);
  }

  @Post('expeditions/:id/claim')
  claimExpedition(@Req() req: any, @Param('id') id: string) {
    return this.game.claimExpedition(req.player.id, id);
  }

  @Post('pets/:petId/upgrade')
  upgradePet(
    @Req() req: any,
    @Param('petId') petId: string,
    @Body()
    body: { attribute: string },
  ) {
    return this.game.upgradePetAttribute(req.player.id, petId, body?.attribute);
  }

  @Patch('pets/:petId/rename')
  renamePet(@Req() req: any, @Param('petId') petId: string, @Body() body: { nickname: string }) {
    return this.game.renamePet(req.player.id, petId, body);
  }

  @Post('pets/:petId/evolve')
  evolvePet(@Req() req: any, @Param('petId') petId: string) {
    return this.game.evolvePet(req.player.id, petId);
  }

  @Post('pets/unlock')
  unlockSpecies(@Req() req: any, @Body() body: { speciesId: string }) {
    return this.game.unlockSpecies(req.player.id, body.speciesId);
  }

  @Post('pets/:petId/skin')
  skinPet(
    @Req() req: any,
    @Param('petId') petId: string,
    @Body() body: { skinId: string },
  ) {
    return this.game.equipOrUnlockSkin(req.player.id, petId, body.skinId);
  }

  @Post('pets/:petId/activate')
  activatePet(@Req() req: any, @Param('petId') petId: string) {
    return this.game.activatePet(req.player.id, petId);
  }

  @Get('eggs')
  getEggs(@Req() req: any) {
    return this.game.getEggsState(req.player.id);
  }

  @Post('eggs/buy')
  buyEgg(@Req() req: any, @Body() body: { tier: 'COMMON' | 'RARE' | 'MYTHIC' }) {
    return this.game.buyEgg(req.player.id, body?.tier || 'COMMON');
  }

  @Post('eggs/:eggId/hatch')
  hatchEgg(@Req() req: any, @Param('eggId') eggId: string) {
    return this.game.hatchEgg(req.player.id, eggId);
  }

  @Post('game/checkin/claim')
  claimDailyCheckIn(@Req() req: any) {
    return this.game.claimDailyCheckIn(req.player.id);
  }

  @Get('achievements')
  getAchievements(@Req() req: any) {
    return { achievements: this.game.getAchievements(req.player.id) };
  }

  @Post('achievements/:id/claim')
  claimAchievement(@Req() req: any, @Param('id') id: string) {
    return this.game.claimAchievement(req.player.id, id);
  }

  @Get('notifications')
  getNotifications(@Req() req: any) {
    return {
      notifications: this.store.notifications.filter((n) => n.userId === req.player.id).slice(0, 50),
    };
  }

  @Post('notifications/read-all')
  markAllRead(@Req() req: any) {
    for (const n of this.store.notifications) {
      if (n.userId === req.player.id) n.isRead = true;
    }
    return { ok: true };
  }
}
