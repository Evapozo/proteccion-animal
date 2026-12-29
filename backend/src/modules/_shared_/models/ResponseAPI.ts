export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'CSRF_INVALID'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'DEPENDENCY_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiSuccessBody<T> {
  data: T;
}

export interface ApiPagination {
  readonly limit: number;
  readonly offset: number;
  readonly total: number;
}

export interface ApiListBody<T> {
  readonly data: readonly T[];
  readonly pagination: ApiPagination;
}

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}
