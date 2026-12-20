import { Body, Controller, Post, Req } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('telegram')
  async telegramAuth(@Body() body: { initData: string }) {
    return this.auth.authenticateTelegram(body?.initData);
  }

  @Post('sandbox')
  async sandboxAuth(
    @Body()
    body: {
      telegramId?: string;
      username?: string;
      displayName?: string;
      referralCode?: string;
    },
  ) {
    return this.auth.authenticateSandbox(body || {});
  }

  @Post('admin/login')
  async adminLogin(
    @Body() body: { email: string; password: string; mfaCode?: string },
    @Req() req: any,
  ) {
    return this.auth.loginAdmin(
      body?.email || '',
      body?.password || '',
      body?.mfaCode,
      req.ip,
    );
  }
}
