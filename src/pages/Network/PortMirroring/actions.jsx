import { neutronApi } from '@/api/network/neutron';
import { deleteAction } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { listPorts, listTapServices, scopeParams } from './data';
import { portField } from './portField';
import {
  DIRECTIONS,
  MIRROR_TYPES,
  buildTapFlowPayload,
  buildTapMirrorPayload,
  buildTapServicePayload,
  buildUpdatePayload,
  directionText,
  directionsError,
  explainTaasCreateError,
  mirrorTypeText,
  remoteIpError,
  tunnelIdError,
  vlanFilterError,
} from './helpers';

const { tapServices, tapFlows, tapMirrors } = neutronApi.resources;

/** antd rule from a `(value) => message | null` checker */
const checkRule = (check) => ({
  validator: (_, value) => {
    const error = check(value);
    return error ? Promise.reject(new Error(error)) : Promise.resolve();
  },
});

const nameField = () => ({ name: 'name', label: t('Name'), type: 'input', required: true });
const descriptionField = () => ({ name: 'description', label: t('Description'), type: 'textarea', rows: 3 });

/** Ports a new TaaS resource may use: the current project's own ports */
const projectPorts = (ctx) => listPorts(scopeParams({ ...ctx, isAdmin: false }));

const editAction = ({ id, policy, title, resource }) => ({
  id,
  type: 'modal',
  aliasPolicy: policy,
  title,
  buttonText: t('Edit'),
  getDefaultValues: (item) => ({ name: item.name, description: item.description }),
  formItems: [nameField(), descriptionField()],
  onSubmit: (values, item) => resource.update(item.id, buildUpdatePayload(values)),
});

const removeAction = ({ policy, name, title, resource, description }) => ({
  ...deleteAction({ name, title, onDelete: (item) => resource.delete(item.id) }),
  aliasPolicy: policy,
  description,
});

const rowActions = (edit, remove) => ({ firstAction: edit, moreActions: [{ action: remove }] });

/* ---------------- tap services ---------------- */

export const createTapServiceAction = (ctx) => ({
  id: 'create-tap-service',
  type: 'modal',
  aliasPolicy: 'neutron:create_tap_service',
  title: t('Create Tap Service'),
  buttonText: t('Create'),
  width: 960,
  getFormItems: async () => [
    nameField(),
    descriptionField(),
    portField({
      name: 'port_id',
      label: t('Destination Port'),
      tip: t('The port of the instance that receives the mirrored traffic.'),
      ports: await projectPorts(ctx),
    }),
  ],
  onSubmit: (values) =>
    tapServices.create(buildTapServicePayload(values)).catch((err) => {
      throw explainTaasCreateError(err, t);
    }),
});

export const deleteTapServiceAction = () =>
  removeAction({
    policy: 'neutron:delete_tap_service',
    name: t('Tap Service'),
    title: t('Delete Tap Service'),
    resource: tapServices,
    description: t('Deleting a tap service also deletes its tap flows.'),
  });

export const tapServiceRowActions = () =>
  rowActions(
    editAction({
      id: 'edit-tap-service',
      policy: 'neutron:update_tap_service',
      title: t('Edit Tap Service'),
      resource: tapServices,
    }),
    deleteTapServiceAction()
  );

/* ---------------- tap flows ---------------- */

/** `tapServiceId` preselects the tap service (create from the tap service detail page) */
export const createTapFlowAction = (ctx, { tapServiceId, vlanFilter } = {}) => ({
  id: 'create-tap-flow',
  type: 'modal',
  aliasPolicy: 'neutron:create_tap_flow',
  title: t('Create Tap Flow'),
  buttonText: t('Create'),
  width: 960,
  getDefaultValues: () => ({ tap_service_id: tapServiceId, direction: 'BOTH' }),
  getFormItems: async () => {
    const [services, ports] = await Promise.all([listTapServices({ ...ctx, isAdmin: false }), projectPorts(ctx)]);
    const directions = directionText();
    const servicePorts = new Set(services.map((s) => s.port_id));
    return [
      nameField(),
      descriptionField(),
      {
        name: 'tap_service_id',
        label: t('Tap Service'),
        type: 'select',
        required: true,
        disabled: Boolean(tapServiceId),
        options: services.map((s) => ({ value: s.id, label: s.name || s.id })),
      },
      portField({
        name: 'source_port',
        label: t('Source Port'),
        tip: t('The port whose traffic is mirrored. A tap service port cannot be a source port.'),
        ports,
        disabledFunc: (port) => servicePorts.has(port.id),
      }),
      {
        name: 'direction',
        label: t('Direction'),
        type: 'radio',
        required: true,
        options: DIRECTIONS.map((value) => ({ value, label: directions[value] })),
      },
      vlanFilter && {
        name: 'vlan_filter',
        label: t('VLAN Filter'),
        type: 'input',
        placeholder: '9,18,27-36',
        tip: t('Mirror only these VLAN IDs. Leave empty to mirror all traffic.'),
        rules: [checkRule(vlanFilterError)],
      },
    ].filter(Boolean);
  },
  onSubmit: (values) =>
    tapFlows.create(buildTapFlowPayload(values)).catch((err) => {
      throw explainTaasCreateError(err, t);
    }),
});

export const deleteTapFlowAction = () =>
  removeAction({
    policy: 'neutron:delete_tap_flow',
    name: t('Tap Flow'),
    title: t('Delete Tap Flow'),
    resource: tapFlows,
  });

export const tapFlowRowActions = () =>
  rowActions(
    editAction({
      id: 'edit-tap-flow',
      policy: 'neutron:update_tap_flow',
      title: t('Edit Tap Flow'),
      resource: tapFlows,
    }),
    deleteTapFlowAction()
  );

/* ---------------- tap mirrors ---------------- */

const tunnelIdField = (name, label) => ({
  name,
  label,
  type: 'number',
  placeholder: t('Tunnel ID'),
  dependencies: [name === 'direction_in' ? 'direction_out' : 'direction_in'],
  rules: [
    checkRule(tunnelIdError),
    ({ getFieldsValue }) => checkRule(() => directionsError(getFieldsValue(['direction_in', 'direction_out']))),
  ],
});

export const createTapMirrorAction = (ctx) => ({
  id: 'create-tap-mirror',
  type: 'modal',
  aliasPolicy: 'neutron:create_tap_mirror',
  title: t('Create Tap Mirror'),
  buttonText: t('Create'),
  width: 960,
  getDefaultValues: () => ({ mirror_type: 'erspanv1' }),
  getFormItems: async () => {
    const types = mirrorTypeText();
    return [
      nameField(),
      descriptionField(),
      portField({
        name: 'port_id',
        label: t('Source Port'),
        tip: t('The port whose traffic is sent through the tunnel.'),
        ports: await projectPorts(ctx),
      }),
      {
        name: 'mirror_type',
        label: t('Mirror Type'),
        type: 'radio',
        required: true,
        options: MIRROR_TYPES.map((value) => ({ value, label: types[value] })),
      },
      {
        name: 'remote_ip',
        label: t('Remote IP'),
        type: 'input',
        required: true,
        placeholder: '192.0.2.10',
        tip: t('The remote end of the GRE or ERSPAN tunnel.'),
        rules: [checkRule(remoteIpError)],
      },
      {
        type: 'alert',
        name: 'directions-alert',
        alertType: 'info',
        message: t('Set a tunnel ID for each direction to mirror. At least one direction is required.'),
      },
      tunnelIdField('direction_in', t('IN Tunnel ID')),
      tunnelIdField('direction_out', t('OUT Tunnel ID')),
    ];
  },
  onSubmit: (values) => tapMirrors.create(buildTapMirrorPayload(values)),
});

export const deleteTapMirrorAction = () =>
  removeAction({
    policy: 'neutron:delete_tap_mirror',
    name: t('Tap Mirror'),
    title: t('Delete Tap Mirror'),
    resource: tapMirrors,
  });

export const tapMirrorRowActions = () =>
  rowActions(
    editAction({
      id: 'edit-tap-mirror',
      policy: 'neutron:update_tap_mirror',
      title: t('Edit Tap Mirror'),
      resource: tapMirrors,
    }),
    deleteTapMirrorAction()
  );
