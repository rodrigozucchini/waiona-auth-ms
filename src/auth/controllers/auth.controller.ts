import { Controller, UseFilters } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';

import { AuthService } from '../services/auth.service';
import { GrpcExceptionFilter } from '../filters/grpc-exception.filter';
import { CreateUserDto } from '../../users/dto/create-user.dto';
import { UserResponseDto } from '../../users/dto/user-response.dto';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { LoginDto } from '../dto/login.dto';

function toGrpcUser(user: UserResponseDto) {
  return {
    id: user.id,
    email: user.email,
    isActive: user.isActive,
    role: user.role ?? undefined,
    profile: {
      id: user.profile.id,
      name: user.profile.name,
      lastName: user.profile.lastName,
      avatar: user.profile.avatar ?? undefined,
    },
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

@Controller()
@UseFilters(new GrpcExceptionFilter())
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @GrpcMethod('AuthService', 'Register')
  async register(dto: CreateUserDto): Promise<{ message: string }> {
    await this.authService.register(dto);
    return {
      message:
        'Registration successful — check your email to activate your account',
    };
  }

  @GrpcMethod('AuthService', 'Activate')
  async activate(data: { token: string }): Promise<{ message: string }> {
    await this.authService.activateAccount(data.token);
    return { message: 'Account activated successfully' };
  }

  @GrpcMethod('AuthService', 'Login')
  async login(dto: LoginDto): Promise<{
    user: ReturnType<typeof toGrpcUser>;
    access_token: string;
    refresh_token: string;
  }> {
    const user = await this.authService.validateUser(dto.email, dto.password);
    const tokens = await this.authService.login(user);
    return { user: toGrpcUser(new UserResponseDto(user)), ...tokens };
  }

  @GrpcMethod('AuthService', 'Verify')
  verify(data: { token: string }) {
    const payload = this.authService.verifyToken(data.token);
    return { sub: payload.sub, role: payload.role ?? undefined };
  }

  @GrpcMethod('AuthService', 'Refresh')
  async refresh(
    dto: RefreshTokenDto,
  ): Promise<{ access_token: string; refresh_token: string }> {
    return this.authService.refresh(dto.refresh_token);
  }

  @GrpcMethod('AuthService', 'Logout')
  async logout(dto: RefreshTokenDto): Promise<{ message: string }> {
    await this.authService.logout(dto.refresh_token);
    return { message: 'Logged out successfully' };
  }

  @GrpcMethod('AuthService', 'ForgotPassword')
  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    await this.authService.forgotPassword(dto.email);
    // siempre responder OK — no dar pistas sobre si el email existe
    return {
      message: 'If the email exists, you will receive a reset link shortly',
    };
  }

  @GrpcMethod('AuthService', 'ResetPassword')
  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    await this.authService.resetPassword(dto);
    return { message: 'Password reset successfully' };
  }

  @GrpcMethod('AuthService', 'ChangePassword')
  async changePassword(
    data: { userId: number } & ChangePasswordDto,
  ): Promise<{ message: string }> {
    const { userId, ...dto } = data;
    await this.authService.changePassword(userId, dto);
    return { message: 'Password changed successfully' };
  }

  @GrpcMethod('AuthService', 'LogoutAll')
  async logoutAll(data: { userId: number }): Promise<{ message: string }> {
    await this.authService.logoutAll(data.userId);
    return { message: 'Logged out from all devices' };
  }
}
