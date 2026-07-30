import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientsModule, Transport } from '@nestjs/microservices';

import { UsersModule } from '../users/users.module';

import { AuthService } from './services/auth.service';
import { AuthController } from './controllers/auth.controller';

import { TokenEntity } from './entities/token.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { Env } from '../env.model';
import { NOTIFICATIONS_SERVICE } from './auth.constants';

@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([TokenEntity, RefreshTokenEntity]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<Env>) => ({
        secret: configService.get('JWT_SECRET', { infer: true }),
        signOptions: { expiresIn: '15m' },
      }),
    }),
    ClientsModule.registerAsync([
      {
        name: NOTIFICATIONS_SERVICE,
        inject: [ConfigService],
        useFactory: (configService: ConfigService<Env>) => ({
          transport: Transport.NATS,
          options: {
            servers: [configService.get('NATS_SERVERS', { infer: true })!],
          },
        }),
      },
    ]),
  ],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
