import { UserEntity } from '../entities/user.entity';
import { RoleType } from '../../common/enums/role-type.enum';

export class ProfileResponseDto {
  id: number;
  name: string;
  lastName: string;
  avatar: string | null;

  constructor(profile: {
    id: number;
    name: string;
    lastName: string;
    avatar?: string | null;
  }) {
    this.id = profile.id;
    this.name = profile.name;
    this.lastName = profile.lastName;
    this.avatar = profile.avatar ?? null;
  }
}

export class UserResponseDto {
  id: number;
  email: string;
  isActive: boolean;
  role: RoleType | null;
  profile: ProfileResponseDto;
  createdAt: Date;
  updatedAt: Date;

  constructor(entity: UserEntity) {
    this.id = entity.id;
    this.email = entity.email;
    this.isActive = entity.isActive;
    this.role = entity.role?.type ?? null;
    this.profile = new ProfileResponseDto(entity.profile);
    this.createdAt = entity.createdAt;
    this.updatedAt = entity.updatedAt;
  }
}
