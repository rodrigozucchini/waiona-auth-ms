import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UserEntity } from './entities/user.entity';
import { ProfileEntity } from './entities/profile.entity';
import { RoleEntity } from './entities/role.entity';
import { UsersService } from './services/users.service';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, ProfileEntity, RoleEntity])],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
