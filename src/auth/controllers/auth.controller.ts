import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { AuthService } from '../services/auth.service';
import { CreateUserDto } from '../../users/dto/create-user.dto';
import { UserResponseDto } from '../../users/dto/user-response.dto';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { LoginDto } from '../dto/login.dto';

@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @MessagePattern('auth.register.user')
  async register(@Payload() dto: CreateUserDto): Promise<{ message: string }> {
    await this.authService.register(dto);
    return {
      message:
        'Registration successful — check your email to activate your account',
    };
  }

  @MessagePattern('auth.activate.account')
  async activate(
    @Payload() data: { token: string },
  ): Promise<{ message: string }> {
    await this.authService.activateAccount(data.token);
    return { message: 'Account activated successfully' };
  }

  @MessagePattern('auth.login.user')
  async login(@Payload() dto: LoginDto): Promise<{
    user: UserResponseDto;
    access_token: string;
    refresh_token: string;
  }> {
    const user = await this.authService.validateUser(dto.email, dto.password);
    const tokens = await this.authService.login(user);
    return { user: new UserResponseDto(user), ...tokens };
  }

  @MessagePattern('auth.verify.user')
  verify(@Payload() data: { token: string }) {
    return this.authService.verifyToken(data.token);
  }

  @MessagePattern('auth.refresh.token')
  async refresh(
    @Payload() dto: RefreshTokenDto,
  ): Promise<{ access_token: string; refresh_token: string }> {
    return this.authService.refresh(dto.refresh_token);
  }

  @MessagePattern('auth.logout.user')
  async logout(@Payload() dto: RefreshTokenDto): Promise<{ message: string }> {
    await this.authService.logout(dto.refresh_token);
    return { message: 'Logged out successfully' };
  }

  @MessagePattern('auth.forgot.password')
  async forgotPassword(
    @Payload() dto: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    await this.authService.forgotPassword(dto.email);
    // siempre responder OK — no dar pistas sobre si el email existe
    return {
      message: 'If the email exists, you will receive a reset link shortly',
    };
  }

  @MessagePattern('auth.reset.password')
  async resetPassword(
    @Payload() dto: ResetPasswordDto,
  ): Promise<{ message: string }> {
    await this.authService.resetPassword(dto);
    return { message: 'Password reset successfully' };
  }

  @MessagePattern('auth.change.password')
  async changePassword(
    @Payload() data: { userId: number } & ChangePasswordDto,
  ): Promise<{ message: string }> {
    const { userId, ...dto } = data;
    await this.authService.changePassword(userId, dto);
    return { message: 'Password changed successfully' };
  }

  @MessagePattern('auth.logout.all')
  async logoutAll(
    @Payload() data: { userId: number },
  ): Promise<{ message: string }> {
    await this.authService.logoutAll(data.userId);
    return { message: 'Logged out from all devices' };
  }
}
