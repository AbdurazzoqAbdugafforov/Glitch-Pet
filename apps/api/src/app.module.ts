import { Controller, Get, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AdminAuthGuard, PlayerAuthGuard } from './common/auth.guard';
import { LedgerService } from './common/ledger.service';
import { PersistenceService } from './common/persistence.service';
import { StoreService } from './common/store.service';
import { AdminController } from './modules/admin/admin.controller';
import { AdminService } from './modules/admin/admin.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { BotService } from './modules/bot/bot.service';
import { TelegramSetupService } from './modules/bot/telegram-setup.service';
import { EngagementController } from './modules/engagement/engagement.controller';
import { EngagementService } from './modules/engagement/engagement.service';
import { GameController } from './modules/game/game.controller';
import { GameService } from './modules/game/game.service';
import { GiftsController } from './modules/gifts/gifts.controller';
import { GiftsService } from './modules/gifts/gifts.service';
import { TelegramGiftAdapter } from './modules/gifts/telegram-gift.adapter';

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'glitch-pet-api',
      sandboxMode: process.env.SANDBOX_MODE === 'true',
      timestamp: new Date().toISOString(),
    };
  }
}

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET || 'glitch-pet-dev-jwt-secret-change-in-prod',
    }),
  ],
  controllers: [
    HealthController,
    AuthController,
    GameController,
    EngagementController,
    GiftsController,
    AdminController,
  ],
  providers: [
    StoreService,
    PersistenceService,
    LedgerService,
    PlayerAuthGuard,
    AdminAuthGuard,
    TelegramGiftAdapter,
    AuthService,
    GameService,
    EngagementService,
    GiftsService,
    AdminService,
    BotService,
    TelegramSetupService,
  ],
})
export class AppModule {}
