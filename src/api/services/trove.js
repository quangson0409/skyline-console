import apiClient from '../core/client';
import { serviceBase, currentProjectId } from '../core/endpoints';

/**
 * OpenStack Trove (Database) API v1.0 - port of legacy src/client/trove
 * Legacy client has `projectInUrl`, so every path is /v1.0/{project_id}/...
 * Base path resolved per call: serviceBase('trove') -> /openstack/<region>/trove/v1.0
 */
const p = () => `${serviceBase('trove')}/${currentProjectId()}`;
const enc = (v) => encodeURIComponent(v);

export const troveApi = {
  // -------------------------------------------------------------- Instances
  listInstances: (params) => apiClient.get(`${p()}/instances`, { params }),
  getInstance: (id) => apiClient.get(`${p()}/instances/${id}`),
  createInstance: (body) => apiClient.post(`${p()}/instances`, body),
  deleteInstance: (id) => apiClient.delete(`${p()}/instances/${id}`),
  /** legacy store.patch({ id }, { instance: { name } }) */
  patchInstance: (id, body) => apiClient.patch(`${p()}/instances/${id}`, body),
  /** PUT /instances/{id} - attach / detach a configuration group */
  updateInstance: (id, body) => apiClient.put(`${p()}/instances/${id}`, body),
  /** POST /instances/{id}/action { restart | reboot | resize ... } */
  instanceAction: (id, body) => apiClient.post(`${p()}/instances/${id}/action`, body),
  /**
   * GET /mgmt/instances: instances of every project (admin). Trove ignores `all_projects` on /instances
   * and returns only the caller's project; `deleted=false` hides soft-deleted rows, which mgmt lists too.
   */
  listAdminInstances: (params) => apiClient.get(`${p()}/mgmt/instances`, { params: { deleted: false, ...params } }),
  /** GET /mgmt/instances/{id}: adds server, guest_status, service_status and task_description (admin) */
  getAdminInstance: (id) => apiClient.get(`${p()}/mgmt/instances/${id}`),
  /**
   * POST /mgmt/instances/{id}/action, one of { stop: {} } (legacy instancesAdmin.action), { reboot: {} },
   * { migrate: { host? } }, { 'reset-task-status': {} }, { rebuild: { image_id } }
   */
  adminInstanceAction: (id, body) => apiClient.post(`${p()}/mgmt/instances/${id}/action`, body),

  // --------------------------------------------------- Instance sub resources
  listUsers: (id, params) => apiClient.get(`${p()}/instances/${id}/users`, { params }),
  createUsers: (id, body) => apiClient.post(`${p()}/instances/${id}/users`, body),
  deleteUser: (id, name) => apiClient.delete(`${p()}/instances/${id}/users/${enc(name)}`),
  /** legacy grantDatabase: PUT /instances/{id}/users/{name}/databases */
  grantDatabases: (id, name, body) => apiClient.put(`${p()}/instances/${id}/users/${enc(name)}/databases`, body),
  listDatabases: (id, params) => apiClient.get(`${p()}/instances/${id}/databases`, { params }),
  createDatabases: (id, body) => apiClient.post(`${p()}/instances/${id}/databases`, body),
  deleteDatabase: (id, name) => apiClient.delete(`${p()}/instances/${id}/databases/${enc(name)}`),
  listInstanceBackups: (id) => apiClient.get(`${p()}/instances/${id}/backups`),
  listInstanceLogs: (id) => apiClient.get(`${p()}/instances/${id}/log`),

  // ------------------------------------------------------------- Datastores
  listDatastores: () => apiClient.get(`${p()}/datastores`),

  // ---------------------------------------------------------------- Backups
  listBackups: (params) => apiClient.get(`${p()}/backups`, { params }),
  getBackup: (id) => apiClient.get(`${p()}/backups/${id}`),
  createBackup: (body) => apiClient.post(`${p()}/backups`, body),
  deleteBackup: (id) => apiClient.delete(`${p()}/backups/${id}`),

  // --------------------------------------------------------- Configurations
  listConfigurations: (params) => apiClient.get(`${p()}/configurations`, { params }),
  getConfiguration: (id) =>
    apiClient.get(`${p()}/configurations/${id}`, { headers: { 'content-type': 'application/json' } }),
  createConfiguration: (body) => apiClient.post(`${p()}/configurations`, body),
  deleteConfiguration: (id) => apiClient.delete(`${p()}/configurations/${id}`),
  listConfigurationInstances: (id) => apiClient.get(`${p()}/configurations/${id}/instances`),

  // ----------------------------------------------------------------- Quotas
  /** GET /mgmt/quotas/{project_id} -> { quotas: [{ resource, in_use, limit, reserved }] } */
  getQuota: (projectId) => apiClient.get(`${p()}/mgmt/quotas/${projectId || currentProjectId()}`),
};

export default troveApi;
