import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import {
  AdminPermissionCode,
  AdminRoleCode,
  ROLE_PERMISSIONS,
  UserStatus,
} from '@glitch-pet/shared';
import { StoreService } from './store.service';

export const PERMISSION_KEY = 'required_permission';
export const RequirePermission = (permission: AdminPermissionCode) =>
  SetMetadata(PERMISSION_KEY, permission);

export interface JwtPlayerPayload {
  sub: string;
  typ: 'player';
  tgId: string;
}

export interface JwtAdminPayload {
  sub: string;
  typ: 'admin';
  role: AdminRoleCode;
  email: string;
}

@Injectable()
export class PlayerAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly store: StoreService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const header = req.headers?.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('MISSING_BEARER_TOKEN');
    }
    const token = header.slice(7);
    let payload: JwtPlayerPayload;
    try {
      payload = this.jwt.verify<JwtPlayerPayload>(token, {
        secret: process.env.JWT_SECRET || 'glitch-pet-dev-jwt-secret-change-in-prod',
      });
    } catch {
      throw new UnauthorizedException('INVALID_OR_EXPIRED_TOKEN');
    }
    if (payload.typ !== 'player') {
      throw new UnauthorizedException('INVALID_TOKEN_TYPE');
    }
    const user = this.store.users.get(payload.sub);
    if (!user) {
      throw new UnauthorizedException('USER_NOT_FOUND');
    }
    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('ACCOUNT_SUSPENDED');
    }
    req.player = user;
    return true;
  }
}

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly store: StoreService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const header = req.headers?.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('MISSING_ADMIN_TOKEN');
    }
    const token = header.slice(7);
    let payload: JwtAdminPayload;
    try {
      payload = this.jwt.verify<JwtAdminPayload>(token, {
        secret: process.env.JWT_SECRET || 'glitch-pet-dev-jwt-secret-change-in-prod',
      });
    } catch {
      throw new UnauthorizedException('INVALID_OR_EXPIRED_ADMIN_TOKEN');
    }
    if (payload.typ !== 'admin') {
      throw new ForbiddenException('ADMIN_TOKEN_REQUIRED');
    }
    const admin = this.store.adminUsers.get(payload.sub);
    if (!admin || !admin.isActive) {
      throw new UnauthorizedException('ADMIN_ACCOUNT_INACTIVE');
    }

    const requiredPerm = this.reflector.getAllAndOverride<AdminPermissionCode | undefined>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredPerm) {
      const allowed = ROLE_PERMISSIONS[admin.role] ?? [];
      if (!allowed.includes(requiredPerm)) {
        throw new ForbiddenException(`MISSING_PERMISSION:${requiredPerm}`);
      }
    }

    req.admin = admin;
    return true;
  }
}
