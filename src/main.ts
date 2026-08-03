import { join } from 'path';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { Env } from './env.model';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService<Env>);

  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));

  app.connectMicroservice<MicroserviceOptions>(
    {
      transport: Transport.GRPC,
      options: {
        package: 'auth',
        protoPath: join(__dirname, 'proto/auth.proto'),
        url: configService.get('AUTH_GRPC_URL', { infer: true })!,
        // @grpc/proto-loader por default pasa los campos a camelCase
        // (access_token → accessToken); mantenemos snake_case tal cual
        // está declarado en el .proto para que matchee con el resto del
        // sistema (DTOs, respuesta REST del gateway al browser).
        loader: { keepCase: true },
      },
    },
    { inheritAppConfig: true },
  );

  await app.startAllMicroservices();
  await app.listen(configService.get('PORT', { infer: true }) ?? 3002);
}
bootstrap();
