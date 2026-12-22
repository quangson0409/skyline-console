import { neutronApi } from '@/api/network/neutron';
import { mapById } from '../common';
import { decorateTapFlow, decorateTapMirror, decorateTapService, taasBackend } from './helpers';

const { tapServices, tapFlows, tapMirrors } = neutronApi.resources;

/** Project pages list the current project; administrator pages list every project */
export const scopeParams = ({ isAdmin, projectId } = {}) => (!isAdmin && projectId ? { project_id: projectId } : {});

const listOf = (request, key) => request.then((res) => res?.[key] || []);

// names are a nicety: a failed lookup leaves the ids in place instead of failing the list
const lookup = (request, key) => listOf(request, key).catch(() => []);

export const listPorts = (params) => listOf(neutronApi.listPorts(params), 'ports');

const portMap = async (ctx) => mapById(await lookup(neutronApi.listPorts(scopeParams(ctx)), 'ports'));

const singlePortMap = async (id) => {
  const port = id
    ? await neutronApi.resources.ports.show(id).then(
        (res) => res?.port,
        () => null
      )
    : null;
  return port ? { [port.id]: port } : {};
};

const withPort = async (request, key, decorate) => {
  const item = (await request)?.[key];
  return item && decorate(item, await singlePortMap(item.port_id));
};

export const listTapServices = (ctx) => listOf(tapServices.list(scopeParams(ctx)), 'tap_services');

export const fetchTapServices = async (ctx) => {
  const [services, ports] = await Promise.all([listTapServices(ctx), portMap(ctx)]);
  return services.map((it) => decorateTapService(it, ports));
};

export const fetchTapService = (id) => withPort(tapServices.show(id), 'tap_service', decorateTapService);

/** `tapServiceId` narrows the list on the client: TaaS does not declare its attributes as list filters */
export const fetchTapFlows = async (ctx, tapServiceId) => {
  const [flows, services, ports] = await Promise.all([
    listOf(tapFlows.list(scopeParams(ctx)), 'tap_flows'),
    lookup(tapServices.list(scopeParams(ctx)), 'tap_services'),
    portMap(ctx),
  ]);
  const lookups = { services: mapById(services), ports };
  return flows
    .filter((it) => !tapServiceId || it.tap_service_id === tapServiceId)
    .map((it) => decorateTapFlow(it, lookups));
};

export const fetchTapMirrors = async (ctx) => {
  const [mirrors, ports] = await Promise.all([listOf(tapMirrors.list(scopeParams(ctx)), 'tap_mirrors'), portMap(ctx)]);
  return mirrors.map((it) => decorateTapMirror(it, ports));
};

export const fetchTapMirror = (id) => withPort(tapMirrors.show(id), 'tap_mirror', decorateTapMirror);

/** 'ovn' | 'ovs' | null: listing agents needs an admin role, anyone else gets null (unknown) */
export const fetchTaasBackend = () =>
  neutronApi.resources.agents.list().then(
    (res) => taasBackend(res?.agents),
    () => null
  );
