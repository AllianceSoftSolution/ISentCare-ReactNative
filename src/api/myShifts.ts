import { professionalApiClient } from '@/api/apiClient';
import { formatApiFailure } from '@/api/work';

export type MyShiftApplication = {
  id: number;
  status?: string | null;
  shift_id?: number | null;
  job?: {
    id?: number;
    start_date?: string | null;
    timing?: string | null;
    bill_rate?: number | string | null;
    facility?: string | null;
    state?: string | null;
    profession?: string | { name?: string } | null;
  } | null;
};

type PageResponse = {
  count?: number;
  next?: string | null;
  results?: MyShiftApplication[];
};

export type MyShiftsPage = {
  results: MyShiftApplication[];
  hasMore: boolean;
};

/** Application status filter for per-diem picks. Omit / `all` returns every status. */
export type MyShiftStatusFilter = 'all' | 'A' | 'P' | 'R';

export async function fetchMyShiftApplications(
  page: number,
  options?: { status?: MyShiftStatusFilter },
): Promise<MyShiftsPage> {
  const query = [`page=${page}`];
  const status = options?.status;
  if (status && status !== 'all') {
    query.push(`status=${encodeURIComponent(status)}`);
  }
  const response = await professionalApiClient.get<PageResponse | MyShiftApplication[]>(
    `/per_diem_job_applications/?${query.join('&')}`,
  );
  if (!response.ok) {
    throw new Error(formatApiFailure(response, 'Unable to load your shifts.'));
  }

  if (Array.isArray(response.data)) {
    return { results: response.data, hasMore: false };
  }

  const results = Array.isArray(response.data?.results) ? response.data.results : null;
  if (!results) throw new Error('The server returned an invalid shifts list.');
  return { results, hasMore: Boolean(response.data?.next) };
}

export async function dropShiftApplication(applicationId: number): Promise<void> {
  // Prefer POST for the mutation; fall back to GET for older server builds.
  const url = `/per_diem_job_applications/${applicationId}/cancel_shift/`;
  let response = await professionalApiClient.post(url);
  if (!response.ok && (response.status === 405 || response.status === 404)) {
    response = await professionalApiClient.get(url);
  }
  if (!response.ok) {
    throw new Error(formatApiFailure(response, 'Unable to drop this shift.'));
  }
}

export function professionName(value: MyShiftApplication['job']): string {
  const profession = value?.profession;
  if (typeof profession === 'string') return profession;
  if (profession && typeof profession === 'object' && typeof profession.name === 'string') {
    return profession.name;
  }
  return 'Profession';
}
