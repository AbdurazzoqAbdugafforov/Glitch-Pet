import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlayerAuthGuard } from '../../common/auth.guard';
import { EngagementService } from './engagement.service';

@Controller('v1')
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  @Get('missions')
  @UseGuards(PlayerAuthGuard)
  listMissions(@Req() req: any) {
    return { missions: this.engagement.listMissions(req.player.id) };
  }

  @Post('missions/:id/verify')
  @UseGuards(PlayerAuthGuard)
  verifyMission(@Req() req: any, @Param('id') id: string) {
    return this.engagement.verifyAndClaimMission(req.player.id, id);
  }

  @Post('webhooks/sponsors/:sponsorId')
  sponsorWebhook(
    @Param('sponsorId') sponsorId: string,
    @Headers('x-glitchpet-signature') signatureHex: string,
    @Body() body: { missionId: string; userId: string; conversionId: string },
  ) {
    return this.engagement.handleSignedSponsorWebhook({
      sponsorId,
      missionId: body.missionId,
      userId: body.userId,
      conversionId: body.conversionId,
      signatureHex: signatureHex || '',
      rawPayload: JSON.stringify(body),
    });
  }

  @Post('ads/rewarded')
  @UseGuards(PlayerAuthGuard)
  rewardedAd(
    @Req() req: any,
    @Body() body: { providerId?: string; impressionId: string },
  ) {
    return this.engagement.recordRewardedAdWatch(
      req.player.id,
      body.providerId || 'adsgram_sandbox',
      body.impressionId,
    );
  }

  @Get('referrals')
  @UseGuards(PlayerAuthGuard)
  getReferrals(@Req() req: any) {
    return this.engagement.getReferralOverview(req.player.id);
  }

  @Post('battles/fight')
  @UseGuards(PlayerAuthGuard)
  fight(
    @Req() req: any,
    @Body()
    body: {
      petId?: string;
      stance?: 'BLITZ' | 'TACTICAL' | 'FORTRESS';
      tier?: 'TRAINING' | 'RANKED' | 'BOSS';
    },
  ) {
    return this.engagement.fightPvP(req.player.id, body);
  }

  @Get('battles/history')
  @UseGuards(PlayerAuthGuard)
  battleHistory(@Req() req: any) {
    return { battles: this.engagement.getBattleHistory(req.player.id) };
  }

  @Get('leaderboard')
  @UseGuards(PlayerAuthGuard)
  leaderboard(@Query('category') category?: 'power' | 'spark' | 'battles' | 'referrals') {
    return {
      category: category || 'power',
      season: 'S1_GENESIS',
      entries: this.engagement.getLeaderboard(category || 'power'),
    };
  }
}
