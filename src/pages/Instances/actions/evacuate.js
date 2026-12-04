// Pure helpers for the admin Evacuate action. A Service is an os-services entry:
// { host, binary, state, status, forced_down }.

const isCompute = (s) => s && s.binary === 'nova-compute';

export const isComputeHostDown = (services, host) =>
  (services || []).some((s) => isCompute(s) && s.host === host && (s.state === 'down' || s.forced_down === true));

export const evacuateTargetHosts = (services, currentHost) => {
  const hosts = (services || [])
    .filter(
      (s) => isCompute(s) && s.host !== currentHost && s.state === 'up' && s.status === 'enabled' && !s.forced_down
    )
    .map((s) => s.host);
  return [...new Set(hosts)];
};

export const buildEvacuateBody = ({ host, adminPass } = {}) => {
  const body = {};
  if (host) body.host = host;
  if (adminPass) body.adminPass = adminPass;
  return body;
};

const isVersionRejection = (error) => {
  const status = error && error.response && error.response.status;
  if (status === 406) return true;
  if (status !== 400) return false;
  const data = error.response.data;
  const text = `${(error && error.message) || ''} ${typeof data === 'string' ? data : JSON.stringify(data || '')}`;
  return /version/i.test(text);
};

export const submitEvacuate = async (api, id, values) => {
  const body = buildEvacuateBody(values);
  try {
    await api.evacuateServer(id, body, '2.95');
    return { microversionUsed: '2.95' };
  } catch (error) {
    if (!isVersionRejection(error)) throw error;
    await api.evacuateServer(id, body, null);
    return { microversionUsed: 'default' };
  }
};
