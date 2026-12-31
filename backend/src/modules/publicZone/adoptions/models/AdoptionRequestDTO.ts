export type AdoptionRequestStatus = 'PENDING' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED' | 'CLOSED';

export type AdoptionRequestReason =
  'CREATED' | 'TRANSITION' | 'OTHER_APPROVED' | 'ANIMAL_ARCHIVED' | 'MIGRATED';

export interface AdoptionRequestApplicantDTO {
  readonly id: number;
  readonly name: string;
  readonly email: string;
}

export interface AdoptionRequestDTO {
  readonly id: number;
  readonly animal_id: number;
  readonly user_id: number;
  readonly status: AdoptionRequestStatus;
  readonly created_at: string;
  readonly updated_at: string;
  /** Solo ADMIN. */
  readonly admin_notes?: string | null;
  /** Solo ADMIN. */
  readonly applicant?: AdoptionRequestApplicantDTO;
}

export interface AdoptionRequestRow {
  readonly id: number;
  readonly animal_id: number;
  readonly user_id: number;
  readonly status: AdoptionRequestStatus;
  readonly admin_notes: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly applicant_name: string;
  readonly applicant_email: string;
}

export interface AdoptionRequestHistoryDTO {
  readonly id: number;
  readonly request_id: number;
  readonly previous_status: AdoptionRequestStatus | null;
  readonly new_status: AdoptionRequestStatus;
  readonly reason: AdoptionRequestReason;
  readonly created_at: string;
  /** Solo ADMIN; nullable en MIGRATED. */
  readonly actor_id?: number | null;
}

export interface AdoptionRequestHistoryRow {
  readonly id: number;
  readonly request_id: number;
  readonly actor_id: number | null;
  readonly previous_status: AdoptionRequestStatus | null;
  readonly new_status: AdoptionRequestStatus;
  readonly reason: AdoptionRequestReason;
  readonly created_at: Date;
}

export function toAdoptionRequestDTO(
  row: AdoptionRequestRow,
  isAdmin: boolean,
): AdoptionRequestDTO {
  return {
    id: row.id,
    animal_id: row.animal_id,
    user_id: row.user_id,
    status: row.status,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    ...(isAdmin
      ? {
          admin_notes: row.admin_notes,
          applicant: {
            id: row.user_id,
            name: row.applicant_name,
            email: row.applicant_email,
          },
        }
      : {}),
  };
}

export function toAdoptionRequestHistoryDTO(
  row: AdoptionRequestHistoryRow,
  isAdmin: boolean,
): AdoptionRequestHistoryDTO {
  return {
    id: row.id,
    request_id: row.request_id,
    previous_status: row.previous_status,
    new_status: row.new_status,
    reason: row.reason,
    created_at: row.created_at.toISOString(),
    ...(isAdmin ? { actor_id: row.actor_id } : {}),
  };
}
