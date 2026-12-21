import apiClient from './core/client';
import novaApi from './compute/nova';
import glanceApi from './storage/glance';
import cinderApi from './storage/cinder';
import neutronApi from './network/neutron';
import keystoneApi from './identity/keystone';
import skylineApi from './console/skyline';

export const client = {
  http: apiClient,
  nova: novaApi,
  glance: glanceApi,
  cinder: cinderApi,
  neutron: neutronApi,
  keystone: keystoneApi,
  skyline: skylineApi,
};

export { apiClient, novaApi, glanceApi, cinderApi, neutronApi, keystoneApi, skylineApi };

export default client;
