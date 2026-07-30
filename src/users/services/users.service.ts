import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';

import { UserEntity } from '../entities/user.entity';
import { ProfileEntity } from '../entities/profile.entity';
import { RoleEntity } from '../entities/role.entity';
import { CreateUserDto } from '../dto/create-user.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import { RoleType } from '../../common/enums/role-type.enum';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,

    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,

    private readonly dataSource: DataSource,
  ) {}

  /* =======================
      CREATE
  ======================= */
  async create(dto: CreateUserDto): Promise<UserResponseDto> {
    const existing = await this.userRepo.findOne({
      where: { email: dto.email },
    });
    if (existing)
      throw new RpcException({ status: 409, message: 'El email ya está en uso' });

    const clientRole = await this.roleRepo.findOne({
      where: { type: RoleType.CLIENT },
    });

    // transacción — si falla el save del user el profile no queda huérfano
    const saved = await this.dataSource.transaction(async (manager) => {
      const profile = manager.create(ProfileEntity, {
        name: dto.name,
        lastName: dto.lastName,
        avatar: dto.avatar ?? null,
      });

      const user = manager.create(UserEntity, {
        email: dto.email,
        password: dto.password,
        profile,
        role: clientRole ?? undefined,
      });

      try {
        return await manager.save(UserEntity, user);
      } catch (err: any) {
        if (err.code === '23505')
          throw new RpcException({
            status: 409,
            message: 'El email ya está en uso',
          });
        throw err;
      }
    });

    return new UserResponseDto(saved);
  }

  /* =======================
      FIND
  ======================= */

  async findByEmail(email: string): Promise<UserEntity | null> {
    return this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.password')
      .leftJoinAndSelect('user.profile', 'profile')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.email = :email', { email })
      .andWhere('user.deletedAt IS NULL')
      .getOne();
  }

  async findOne(id: number): Promise<UserResponseDto> {
    return new UserResponseDto(await this.findEntity(id));
  }

  async findEntityWithPassword(id: number): Promise<UserEntity | null> {
    return this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :id', { id })
      .andWhere('user.deletedAt IS NULL')
      .getOne();
  }

  /* =======================
      UPDATE PASSWORD
  ======================= */
  async updatePassword(id: number, newPassword: string): Promise<void> {
    await this.findEntity(id);
    const hashed = await bcrypt.hash(newPassword, 10);
    await this.userRepo.update(id, { password: hashed });
  }

  /* =======================
      INTERNAL
  ======================= */
  private async findEntity(id: number): Promise<UserEntity> {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user)
      throw new RpcException({
        status: 404,
        message: `Usuario con id ${id} no encontrado`,
      });
    return user;
  }
}
