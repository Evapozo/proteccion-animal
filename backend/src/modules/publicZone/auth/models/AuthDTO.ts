export type UserRole = 'USER' | 'VOLUNTEER' | 'ADMIN';

export interface UserDTO {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly role: UserRole;
  readonly active: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface UserRow {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly password_hash: string;
  readonly role: UserRole;
  readonly active: boolean;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export function toUserDTO(row: UserRow): UserDTO {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}
