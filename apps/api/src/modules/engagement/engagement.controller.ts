import {
  Body,
  Controller,
  ForbiddenException,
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

  /** Sandbox only: production rewards arrive through the Monetag postback. */
  @Post('ads/rewarded')
  @UseGuards(PlayerAuthGuard)
  rewardedAd(
    @Req() req: any,
    @Body() body: { providerId?: string; impressionId: string; placement?: string; targetId?: string },
  ) {
    if (process.env.SANDBOX_MODE !== 'true') throw new ForbiddenException('SERVER_VERIFIED_ADS_ONLY');
    return this.engagement.recordRewardedAdWatch(
      req.player.id,
      body.providerId || 'adsgram_sandbox',
      body.impressionId,
      body,
    );
  }

  @Post('ads/rewarded/start')
  @UseGuards(PlayerAuthGuard)
  startRewardedAd(@Req() req: any, @Body() body?: { placement?: string; targetId?: string }) {
    return this.engagement.startRewardedAd(req.player.id, body);
  }

  @Get('ads/rewarded/:ymid')
  @UseGuards(PlayerAuthGuard)
  rewardedAdStatus(@Req() req: any, @Param('ymid') ymid: string) {
    return this.engagement.getRewardedAdStatus(req.player.id, ymid);
  }

  /** Monetag server-to-server postback; the secret query parameter authenticates it. */
  @Get('ads/monetag/postback')
  monetagPostback(@Query() query: Record<string, string>) {
    return this.engagement.handleMonetagPostback(query);
  }

  @Get('referrals')
  @UseGuards(PlayerAuthGuard)
  getReferrals(@Req() req: any) {
    return this.engagement.getReferralOverview(req.player.id);
  }

  @Post('referrals/share')
  @UseGuards(PlayerAuthGuard)
  shareReferral(@Req() req: any) {
    return this.engagement.prepareReferralShare(req.player.id);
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
