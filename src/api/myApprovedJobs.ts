import { professionalApiClient } from '@/api/apiClient';
import { formatApiFailure, type WorkItem } from '@/api/work';
import type { FacilityLocation } from '@/utils/facilityLocation';

export type MyApprovedJobApplication = {
  id: number;
  status?: string | null;
  job?: {
    id?: number;
    facility?: string | null;
    facility_id?: number | null;
    facility_location?: FacilityLocation | null;
    profession?: string | { name?: string } | null;
    speciality?: string | { name?: string } | null;
    state?: string | null;
    city?: string | null;
    duration?: string | null;
    start_date?: string | null;
    detail?: string | null;
    fix_time?: boolean;
    tra_assign?: boolean;
    per_place?: boolean;
  } | null;
};

type PageResponse = {
  count?: number;
  next?: string | null;
  results?: MyApprovedJobApplication[];
};

export type MyApprovedJobsPage = {
  results: MyApprovedJobApplication[];
  hasMore: boolean;
};

/** Permanent/fixed/traveling application status filter. `all` omits the query param. */
export type MyJobStatusFilter = 'all' | 'Approved' | 'Pending' | 'Rejected';

export async function fetchMyApprovedJobs(
  page: number,
  options?: { status?: MyJobStatusFilter },
): Promise<MyApprovedJobsPage> {
  const query = [`page=${page}`];
  const status = options?.status;
  if (status && status !== 'all') {
    query.push(`status=${encodeURIComponent(status)}`);
  }
  const response = await professionalApiClient.get<PageResponse | MyApprovedJobApplication[]>(
    `/permanent_job_applications/?${query.join('&')}`,
  );
  if (!response.ok) {
    throw new Error(formatApiFailure(response, 'Unable to load your jobs.'));
  }

  if (Array.isArray(response.data)) {
    return { results: response.data, hasMore: false };
  }

  const results = Array.isArray(response.data?.results) ? response.data.results : null;
  if (!results) throw new Error('The server returned an invalid jobs list.');
  return { results, hasMore: Boolean(response.data?.next) };
}

export function jobProfessionName(job: MyApprovedJobApplication['job']): string {
  const profession = job?.profession;
  if (typeof profession === 'string' && profession.trim()) return profession;
  if (profession && typeof profession === 'object' && typeof profession.name === 'string') {
    return profession.name;
  }
  return 'Position';
}

export function jobSpecialityName(job: MyApprovedJobApplication['job']): string {
  const speciality = job?.speciality;
  if (typeof speciality === 'string' && speciality.trim()) return speciality;
  if (speciality && typeof speciality === 'object' && typeof speciality.name === 'string') {
    return speciality.name;
  }
  return '—';
}

export function permanentJobType(job: MyApprovedJobApplication['job'] | WorkItem | null | undefined): string {
  if (!job) return '—';
  if (job.fix_time) return 'Fixed Term Contract';
  if (job.tra_assign) return 'Traveling Assignment';
  if (job.per_place) return 'Permanent Placement';
  return '—';
}
