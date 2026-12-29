export type AnimalStatus = 'AVAILABLE' | 'ADOPTED';

export interface AnimalDTO {
  readonly id: number;
  readonly name: string;
  readonly species: string;
  readonly breed: string;
  readonly age: number;
  readonly sex: string;
  readonly status: AnimalStatus;
  readonly description: string | null;
  readonly image_url: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  /** Solo ADMIN; null mientras no esté archivado. */
  readonly archived_at?: string | null;
}

export interface AnimalRow {
  readonly id: number;
  readonly name: string;
  readonly species: string;
  readonly breed: string;
  readonly age: number;
  readonly sex: string;
  readonly status: AnimalStatus;
  readonly description: string | null;
  readonly image_url: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly archived_at: Date | null;
}

export function toAnimalDTO(row: AnimalRow, isAdmin: boolean): AnimalDTO {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    breed: row.breed,
    age: row.age,
    sex: row.sex,
    status: row.status,
    description: row.description,
    image_url: row.image_url,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    ...(isAdmin ? { archived_at: row.archived_at?.toISOString() ?? null } : {}),
  };
}
