import axios from 'axios';
import { handleSessionExpired, isTokenExpired } from '../core/client';
import { t } from '@/core/i18n';

/**
 * Adjutant client: quota and project requests approved by an admin (docs/ADJUTANT.md).
 * Separate axios instance: Adjutant is NOT behind /api. audit-proxy (production) and Vite (dev) send
 * /adjutant-api/* to Adjutant's /*. Adjutant validates the Keystone token itself.
 */
const adjutantClient = axios.create({
  baseURL: import.meta.env.VITE_ADJUTANT_URL || '/adjutant-api',
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
});

export class AdjutantUnavailableError extends Error {
  constructor(message) {
    super(message || t('Request service is not available'));
    this.name = 'AdjutantUnavailableError';
    this.adjutantUnavailable = true;
  }
}

export const isAdjutantUnavailable = (err) => Boolean(err && err.adjutantUnavailable);

/** Adjutant answers {errors: [...]} or {errors: {field: [...]}} or {notes: [...]} */
export const adjutantErrorMessage = (data) => {
  const errors = data?.errors;
  if (Array.isArray(errors)) return errors.join(' ');
  if (errors && typeof errors === 'object') {
    return Object.entries(errors)
      .map(([field, v]) => `${field}: ${Array.isArray(v) ? v.join(' ') : v}`)
      .join('; ');
  }
  if (typeof data?.error === 'string') return data.error;
  if (Array.isArray(data?.notes)) return data.notes.join(' ');
  return '';
};

adjutantClient.interceptors.request.use((config) => {
  if (isTokenExpired()) {
    handleSessionExpired(t('Your OpenStack session has expired.'));
    return Promise.reject(new axios.Cancel('Session expired'));
  }
  const token = localStorage.getItem('keystone_token');
  if (token) config.headers['X-Auth-Token'] = token;
  return config;
});

adjutantClient.interceptors.response.use(
  (response) => {
    // a missing proxy answers with the SPA index.html (200, text/html): not our service
    const data = response.data;
    if (response.status !== 204 && (data === null || typeof data !== 'object')) throw new AdjutantUnavailableError();
    return data;
  },
  (error) => {
    if (axios.isCancel(error)) return Promise.reject(error);
    const status = error.response?.status;
    const data = error.response?.data;
    // audit-proxy without UPSTREAM_ADJUTANT answers 404 {error: 'not found'}; Adjutant's own 404s carry `errors`
    const noRoute = status === 404 && data?.error === 'not found';
    if (!error.response || noRoute || [502, 503, 504].includes(status) || typeof data === 'string') {
      return Promise.reject(new AdjutantUnavailableError());
    }
    if (status === 401) handleSessionExpired(t('Your OpenStack session has expired. Please log in again.'));
    const msg = adjutantErrorMessage(data);
    if (msg) error.message = msg;
    return Promise.reject(error);
  }
);

export const REQUEST_TASK_TYPES = ['update_quota', 'request_custom_quota', 'request_project'];

/** Status of a task from its flags (Adjutant has no status field) */
export const taskStatus = (task = {}) => {
  if (task.cancelled) return 'cancelled';
  if (task.completed) return 'completed';
  if (task.approved) return 'approved';
  return 'pending';
};

/**
 * The merged action data of a task: {size, regions} for a size change, {quota, previous, regions, reason} for custom
 * values, {project_name, description} for a project
 */
export const taskData = (task = {}) =>
  (task.actions || []).reduce((acc, action) => ({ ...acc, ...(action.data || {}) }), {});

/** filters query param for GET /v1/tasks */
export const taskFilters = ({ status = 'pending', types = REQUEST_TASK_TYPES } = {}) => {
  const filters = { task_type: { in: types } };
  if (status === 'pending') Object.assign(filters, { cancelled: { exact: false }, approved: { exact: false } });
  return JSON.stringify(filters);
};

export const adjutantApi = {
  /** anonymous version document: used to know whether the service answers */
  ping: () => adjutantClient.get('/v1'),

  // quota (project_admin / project_mod / admin of the current project)
  getQuotas: () => adjutantClient.get('/v1/openstack/quotas'),
  requestQuota: ({ size, regions }) => adjutantClient.post('/v1/openstack/quotas', { size, regions }),
  // custom values (plugin skyline_adjutant): quota = {nova: {cores: 40}}; only the given resources change
  listCustomQuotaRequests: () => adjutantClient.get('/v1/actions/RequestCustomQuota'),
  requestCustomQuota: ({ quota, regions, reason }) =>
    adjutantClient.post('/v1/actions/RequestCustomQuota', { quota, regions, reason }),

  // new project (any logged-in user; the requester comes from the token)
  listProjectRequests: () => adjutantClient.get('/v1/actions/RequestProject'),
  requestProject: ({ project_name, description }) =>
    adjutantClient.post('/v1/actions/RequestProject', { project_name, description }),

  // admin
  listTasks: ({ status = 'pending', page = 1, pageSize = 50 } = {}) =>
    adjutantClient.get('/v1/tasks', {
      params: { filters: taskFilters({ status }), page, tasks_per_page: pageSize },
    }),
  getTask: (uuid) => adjutantClient.get(`/v1/tasks/${uuid}`),
  approveTask: (uuid) => adjutantClient.post(`/v1/tasks/${uuid}`, { approved: true }),
  cancelTask: (uuid) => adjutantClient.delete(`/v1/tasks/${uuid}`),
};
