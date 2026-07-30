import { Inject, Injectable } from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'crypto';

import { UsersService } from '../../users/services/users.service';
import { UserEntity } from '../../users/entities/user.entity';
import { TokenEntity } from '../entities/token.entity';
import { RefreshTokenEntity } from '../entities/refresh-token.entity';
import { ChangePasswordDto } from '../dto/change-password.dto';

import { Payload } from '../models/payload.model';
import { RoleType } from '../../common/enums/role-type.enum';
import { CreateUserDto } from '../../users/dto/create-user.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { TokenType } from '../enum/token-type.enum';
import { NOTIFICATIONS_SERVICE } from '../auth.constants';

const REFRESH_TOKEN_TTL_DAYS = 30;

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly dataSource: DataSource,

    @Inject(NOTIFICATIONS_SERVICE)
    private readonly notificationsClient: ClientProxy,

    @InjectRepository(TokenEntity)
    private readonly tokenRepo: Repository<TokenEntity>,

    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokenRepo: Repository<RefreshTokenEntity>,
  ) {}

  // ==========================
  // VALIDATE (usado por el handler de login)
  // ==========================

  async validateUser(email: string, password: string): Promise<UserEntity> {
    const user = await this.usersService.findByEmail(email);

    if (!user)
      throw new RpcException({ status: 401, message: 'Credenciales inválidas' });

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch)
      throw new RpcException({ status: 401, message: 'Credenciales inválidas' });

    if (!user.isActive) {
      throw new RpcException({
        status: 401,
        message: 'La cuenta no está activada',
      });
    }

    return user;
  }

  // ==========================
  // LOGIN — access + refresh token
  // ==========================

  async login(
    user: UserEntity,
  ): Promise<{ access_token: string; refresh_token: string }> {
    const access_token = this.generateToken(user);
    const refresh_token = await this.issueRefreshToken(user.id);
    return { access_token, refresh_token };
  }

  // ==========================
  // VERIFY — usado por el futuro gateway (auth.verify.user)
  // ==========================

  verifyToken(token: string): Payload {
    try {
      return this.jwtService.verify<Payload>(token);
    } catch {
      throw new RpcException({
        status: 401,
        message: 'Token inválido o expirado',
      });
    }
  }

  // ==========================
  // REFRESH — rotate refresh token
  // ==========================

  async refresh(
    rawToken: string,
  ): Promise<{ access_token: string; refresh_token: string }> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RefreshTokenEntity);
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');

      const tokenEntity = await repo.findOne({
        where: { tokenHash },
        lock: { mode: 'pessimistic_write' },
      });

      if (!tokenEntity)
        throw new RpcException({
          status: 401,
          message: 'Token de refresco inválido',
        });
      if (tokenEntity.isRevoked)
        throw new RpcException({
          status: 401,
          message: 'El token de refresco fue revocado',
        });
      if (tokenEntity.isExpired)
        throw new RpcException({
          status: 401,
          message: 'El token de refresco ha expirado',
        });

      // Revocar dentro del lock: si algo falla después, la transacción
      // hace rollback y el token viejo queda válido → el cliente puede reintentar.
      tokenEntity.revokedAt = new Date();
      await repo.save(tokenEntity);

      const user = await this.usersService.findOne(tokenEntity.userId);
      const payload: Payload = { sub: user.id, role: user.role };
      const access_token = this.jwtService.sign(payload);

      const raw = randomBytes(64).toString('hex');
      const newTokenHash = createHash('sha256').update(raw).digest('hex');
      const expiresAt = new Date(
        Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      );
      const newEntity = repo.create({
        userId: user.id,
        tokenHash: newTokenHash,
        expiresAt,
        revokedAt: null,
      });
      await repo.save(newEntity);

      return { access_token, refresh_token: raw };
    });
  }

  // ==========================
  // LOGOUT — revoke refresh token
  // ==========================

  async logout(rawToken: string): Promise<void> {
    const tokenEntity = await this.findValidRefreshToken(rawToken);
    tokenEntity.revokedAt = new Date();
    await this.refreshTokenRepo.save(tokenEntity);
  }

  // ==========================
  // GENERATE ACCESS TOKEN
  // ==========================

  generateToken(user: UserEntity): string {
    const payload: Payload = {
      sub: user.id,
      role: (user.role?.type as RoleType) ?? null,
    };
    return this.jwtService.sign(payload);
  }

  // ==========================
  // REGISTER
  // ==========================

  async register(dto: CreateUserDto): Promise<void> {
    const user = await this.usersService.create(dto);

    const token = await this.createToken(
      user.id,
      TokenType.ACCOUNT_ACTIVATION,
      24,
    );

    this.notificationsClient.emit('notification.activation.send', {
      to: user.email,
      name: user.profile.name,
      token,
    });
  }

  // ==========================
  // ACTIVATE ACCOUNT
  // ==========================

  async activateAccount(token: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const tokenEntity = await manager.findOne(TokenEntity, {
        where: { tokenHash, type: TokenType.ACCOUNT_ACTIVATION },
        lock: { mode: 'pessimistic_write' },
      });

      if (!tokenEntity)
        throw new RpcException({ status: 400, message: 'Token inválido o expirado' });
      if (tokenEntity.isUsed)
        throw new RpcException({ status: 400, message: 'El token ya fue utilizado' });
      if (tokenEntity.isExpired)
        throw new RpcException({ status: 400, message: 'El token ha expirado' });

      const user = await manager.findOne(UserEntity, {
        where: { id: tokenEntity.userId },
      });

      if (!user)
        throw new RpcException({ status: 400, message: 'Usuario no encontrado' });
      if (user.isActive)
        throw new RpcException({
          status: 400,
          message: 'La cuenta ya fue activada',
        });

      await manager.update(UserEntity, tokenEntity.userId, { isActive: true });

      tokenEntity.usedAt = new Date();
      await manager.save(TokenEntity, tokenEntity);
    });
  }

  // ==========================
  // FORGOT PASSWORD
  // ==========================

  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);

    // no dar pistas si el email existe o no
    if (!user || !user.isActive) return;

    // invalidar tokens previos de reset
    await this.tokenRepo.update(
      { userId: user.id, type: TokenType.PASSWORD_RESET },
      { usedAt: new Date() },
    );

    const token = await this.createToken(user.id, TokenType.PASSWORD_RESET, 1);

    this.notificationsClient.emit('notification.password_reset.send', {
      to: user.email,
      name: user.profile.name,
      token,
    });
  }

  // ==========================
  // RESET PASSWORD
  // ==========================

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const tokenEntity = await this.findValidToken(
      dto.token,
      TokenType.PASSWORD_RESET,
    );

    // Invalidar primero: si el update de password falla, el token queda quemado
    // y no puede reutilizarse. Es más seguro que el orden inverso.
    await this.tokenRepo.update(
      { userId: tokenEntity.userId, type: TokenType.PASSWORD_RESET },
      { usedAt: new Date() },
    );

    await this.usersService.updatePassword(tokenEntity.userId, dto.password);
  }

  // ==========================
  // CHANGE PASSWORD (authenticated)
  // ==========================

  async changePassword(userId: number, dto: ChangePasswordDto): Promise<void> {
    const user = await this.usersService.findEntityWithPassword(userId);

    if (!user)
      throw new RpcException({ status: 400, message: 'Usuario no encontrado' });

    const passwordMatch = await bcrypt.compare(
      dto.currentPassword,
      user.password,
    );
    if (!passwordMatch)
      throw new RpcException({
        status: 400,
        message: 'La contraseña actual es incorrecta',
      });

    await this.usersService.updatePassword(userId, dto.newPassword);
  }

  // ==========================
  // LOGOUT ALL DEVICES
  // ==========================

  async logoutAll(userId: number): Promise<void> {
    await this.refreshTokenRepo.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  // ==========================
  // PRIVATE — issue refresh token
  // ==========================

  private async issueRefreshToken(userId: number): Promise<string> {
    const raw = randomBytes(64).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(
      Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const entity = this.refreshTokenRepo.create({
      userId,
      tokenHash,
      expiresAt,
      revokedAt: null,
    });
    await this.refreshTokenRepo.save(entity);

    return raw;
  }

  // ==========================
  // PRIVATE — find and validate refresh token
  // ==========================

  private async findValidRefreshToken(
    rawToken: string,
  ): Promise<RefreshTokenEntity> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const entity = await this.refreshTokenRepo.findOne({
      where: { tokenHash },
    });

    if (!entity)
      throw new RpcException({
        status: 401,
        message: 'Token de refresco inválido',
      });
    if (entity.isRevoked)
      throw new RpcException({
        status: 401,
        message: 'El token de refresco fue revocado',
      });
    if (entity.isExpired)
      throw new RpcException({
        status: 401,
        message: 'El token de refresco ha expirado',
      });

    return entity;
  }

  // ==========================
  // PRIVATE — crear token de email
  // ==========================

  private async createToken(
    userId: number,
    type: TokenType,
    expiresInHours: number,
  ): Promise<string> {
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

    const tokenEntity = this.tokenRepo.create({
      tokenHash,
      type,
      userId,
      expiresAt,
      usedAt: null,
    });

    await this.tokenRepo.save(tokenEntity);
    return raw;
  }

  // ==========================
  // PRIVATE — validar token de email
  // ==========================

  private async findValidToken(
    raw: string,
    type: TokenType,
  ): Promise<TokenEntity> {
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    const tokenEntity = await this.tokenRepo.findOne({
      where: { tokenHash, type },
    });

    if (!tokenEntity)
      throw new RpcException({ status: 400, message: 'Token inválido o expirado' });
    if (tokenEntity.isUsed)
      throw new RpcException({ status: 400, message: 'El token ya fue utilizado' });
    if (tokenEntity.isExpired)
      throw new RpcException({ status: 400, message: 'El token ha expirado' });

    return tokenEntity;
  }
}
