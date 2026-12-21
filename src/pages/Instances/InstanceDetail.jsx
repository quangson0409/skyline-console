import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { checkActionPolicy, usePolicyStore } from '@/core/policy';
import { buildGroupedMenuItems } from '@/components/Action/moreMenu';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Card, Tabs, Button, Spin, Alert, Result, message } from 'antd';
import { novaApi } from '@/api/compute/nova';
import { useAuthStore } from '@/store/authStore';
import { useTranslation } from '@/core/i18n';
import { useActionRunner } from '@/components/Action/useActionRunner';
import { getInstanceActions } from '@/pages/Instances/actions';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { hasEndpoint } from '@/api/core/endpoints';
import { useIsAdminPage } from '@/components/ResourcePage/helpers';
import { normalizeServer, isInstanceTransition, isIronicInstance } from '@/pages/Instances/resources';
import {
  VolumesTab,
  SnapshotsTab,
  InterfacesTab,
  FloatingIpsTab,
  ActionLogTab,
  LogsTab,
  ConsoleTab,
  AddButton,
} from '@/pages/Instances/detail/tabs';
import MonitorTab from '@/pages/Instances/detail/MonitorTab';
import InstanceHeader from '@/pages/Instances/detail/InstanceHeader';
import OverviewTab from '@/pages/Instances/detail/OverviewTab';
import SecurityGroupsTab from '@/pages/Instances/detail/SecurityGroupsTab';
import { loadInstanceDetail, buildNetworkList } from '@/pages/Instances/detail/instanceData';

/** legacy tab keys (?tab=) and the keys used by the previous version of this page */
const TAB_ALIASES = {
  details: 'detail',
  interfaces: 'interface',
  'security-groups': 'securityGroup',
  'action-logs': 'action',
  'console-log': 'logs',
  floatingips: 'floatingIps',
};

export default function InstanceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { hasAdminRole, user, currentProject } = useAuthStore();
  const isAdmin = Boolean(hasAdminRole || (user?.roles || []).includes('admin'));
  const isAdminPage = useIsAdminPage();
  const isSystemReaderOnly = useAuthStore((st) => st.isSystemReaderOnly);
  usePolicyStore((st) => st.rules); // re-render when policies load
  // legacy Instance Detail `get policy()` (also the recycle bin detail, which reuses this page)
  const canView = checkActionPolicy({ policy: 'os_compute_api:servers:show' });
  // inline (non action) operations of the page: same legacy policy check as the actions
  const allow = (policy) => checkActionPolicy({ policy }, { isAdminPage, isSystemReaderOnly });
  // legacy tab components with their own list policy are hidden when it is denied
  const canTab = (policy) => checkActionPolicy({ policy });
  const { pathname } = useLocation();
  const isRecycleBinDetail = pathname.includes('recycle-bin');
  const listPath = isRecycleBinDetail
    ? `/management/recycle-bin${isAdminPage ? '-admin' : ''}`
    : `/compute/instance${isAdminPage ? '-admin' : ''}`;
  const A = getInstanceActions(isAdminPage);
  const {
    AttachVolume: AttachVolumeAction,
    AttachInterface: AttachInterfaceAction,
    AssociateFip: AssociateFipAction,
    ManageSecurityGroup: ManageSecurityGroupAction,
    Resize: ResizeAction,
    ModifyTags: ModifyTagsAction,
    Delete: DeleteAction,
  } = A;

  const [instance, setInstance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'detail';
  const activeTab = TAB_ALIASES[rawTab] || rawTab;
  const setActiveTab = useCallback(
    (key) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', key);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );
  const [serverGroup, setServerGroup] = useState(null);
  // interface picked in the Security Groups tab; also filters the groups of the Details tab
  const [sgPortId, setSgPortId] = useState('all');

  // Enriched sub-resources
  const [volumes, setVolumes] = useState([]);
  const [ports, setPorts] = useState([]);
  // security groups of the instance project, for the attach / remote group selectors
  const [allProjectSgs, setAllProjectSgs] = useState([]);

  // Fetch instance details and resolve all related entities
  const fetchServerDetail = useCallback(
    async (opts) => {
      if (!id) return;
      if (!canView) {
        setLoading(false);
        return;
      }
      const quiet = Boolean(opts && opts.quiet);
      if (!quiet) setLoading(true);
      try {
        const data = await loadInstanceDetail(id, {
          t,
          fallbackProjectId: currentProject?.id,
          redirectSoftDeleted: !isRecycleBinDetail,
        });
        if (data.softDeletedId) {
          navigate(`/management/recycle-bin${isAdminPage ? '-admin' : ''}/detail/${data.softDeletedId}`, {
            replace: true,
          });
          return;
        }
        if (!data.instance) {
          setInstance(null);
          return;
        }
        setAllProjectSgs(data.projectSecurityGroups);
        setInstance(data.instance);
        setVolumes(data.volumes);
        setPorts(data.ports);
        if (data.serverGroupId) {
          novaApi
            .getServerGroupV(data.serverGroupId)
            .then((r) => setServerGroup(r?.server_group || null))
            .catch(() => setServerGroup(null));
        }
      } catch (err) {
        if (!quiet) message.error(t('Failed to load instance details: ') + err.message);
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [id, t, canView, isRecycleBinDetail, isAdminPage, navigate, currentProject?.id]
  );

  const { handleAction, actionModal } = useActionRunner({ onRefresh: () => fetchServerDetail({ quiet: true }) });

  // normalized item for the legacy action checks (status, vm_state, locked, flavor_info, addresses...)
  const actionItem = useMemo(() => (instance?.raw ? normalizeServer(instance.raw) : null), [instance]);

  // legacy TabDetail watcher: poll while the server is in a transition status
  useAutoRefresh({
    data: actionItem,
    refetch: fetchServerDetail,
    initialAuto: false,
    isTransition: isInstanceTransition,
  });

  const can = (action) => {
    if (!action || !actionItem) return false;
    if (action.adminOnly && !isAdmin) return false;
    // legacy policy rules (same check as list row actions)
    if (!checkActionPolicy(action, { item: actionItem, isAdminPage, isSystemReaderOnly })) return false;
    try {
      return action.allowed ? Boolean(action.allowed(actionItem)) : true;
    } catch {
      return false;
    }
  };
  const runAction = (action) => handleAction(action, actionItem);

  useEffect(() => {
    fetchServerDetail();
  }, [fetchServerDetail]);

  // Delete (legacy SoftDelete) then back to the list
  const handleDeleteInstance = () =>
    handleAction(
      {
        ...DeleteAction,
        onSubmit: async (target) => {
          await DeleteAction.onSubmit(target);
          navigate(listPath);
        },
      },
      actionItem
    );

  // "More Actions" menu built from the legacy row action groups (project / administrator sets)
  // with the legacy allowed rules; Delete navigates back to the list.
  const rowActionConfig = useMemo(() => A.getRowActions(), [A]);
  const moreMenuItems = useMemo(() => {
    if (!actionItem) return [];
    // same builder as the Instance list rows (components/Action/moreMenu.jsx)
    return buildGroupedMenuItems(rowActionConfig.moreActions, {
      can,
      tooltip: (act) => act.description || act.title,
      onClick: (act) => (act.id === 'delete' ? handleDeleteInstance() : handleAction(act, actionItem)),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionItem, rowActionConfig, isAdmin, handleAction]);

  // Structured network list from addresses and neutron ports
  const networkList = useMemo(() => buildNetworkList(instance, ports), [instance, ports]);

  if (!canView) {
    return (
      <Result
        status="403"
        title={t("You don't have access to get {name}.", { name: t('Instance') })}
        extra={<Button onClick={() => navigate(listPath)}>{t('Back')}</Button>}
      />
    );
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '120px 0' }}>
        <Spin size="large" />
        <div style={{ marginTop: 16, color: 'var(--sk-text-tertiary)', fontSize: 13 }}>
          {t('Loading OpenStack instance details...')}
        </div>
      </div>
    );
  }

  if (!instance) {
    return (
      <div style={{ padding: 24 }}>
        <Alert
          type="error"
          message={t('Instance not found')}
          description={t('The instance does not exist or has been deleted from the OpenStack cluster.')}
        />
        <Button style={{ marginTop: 16 }} onClick={() => navigate(listPath)}>
          {t('Back to instance list')}
        </Button>
      </div>
    );
  }

  const ironic = isIronicInstance(actionItem || {});
  // legacy tabs: Volumes only with cinder, Volumes / Snapshots hidden for ironic instances
  const showVolumes = hasEndpoint('cinder') && !ironic && canTab('volume:get_all');
  const selectedSgPort = sgPortId !== 'all' ? ports.find((p) => p.id === sgPortId) : null;
  const allSecurityGroups = instance.security_groups || [];
  const securityGroups = selectedSgPort
    ? allSecurityGroups.filter((sg) => (selectedSgPort.security_groups || []).includes(sg.id))
    : allSecurityGroups;
  const addButton = (action, label) =>
    can(action) ? <AddButton onClick={() => runAction(action)}>{label}</AddButton> : null;

  return (
    <div style={{ maxWidth: 1400, margin: '0 auto', paddingBottom: 40 }}>
      <InstanceHeader
        instance={instance}
        isAdminPage={isAdminPage}
        isRecycleBinDetail={isRecycleBinDetail}
        actions={A}
        can={can}
        onAction={runAction}
        moreMenuItems={moreMenuItems}
        onBack={() => navigate(listPath)}
      />

      {/* Main Tabs Container */}
      <Card
        variant="borderless"
        style={{
          borderRadius: 12,
          border: '1px solid var(--sk-border)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
        }}
      >
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'detail',
              label: t('Details'),
              children: (
                <OverviewTab
                  instance={instance}
                  volumes={volumes}
                  networkList={networkList}
                  securityGroups={securityGroups}
                  serverGroup={serverGroup}
                  ironic={ironic}
                  isAdminPage={isAdminPage}
                  showFaultDetails={hasAdminRole}
                  onResize={() => runAction(ResizeAction)}
                  onEditTags={() => runAction(ModifyTagsAction)}
                  onShowSecurityGroups={() => setActiveTab('securityGroup')}
                  onRefresh={fetchServerDetail}
                />
              ),
            },
            showVolumes && {
              key: 'volumes',
              label: t('Volumes'),
              children: (
                <VolumesTab
                  item={actionItem}
                  isAdminPage={isAdminPage}
                  attachButton={addButton(AttachVolumeAction, t('Attach Volume'))}
                />
              ),
            },
            !ironic &&
              canTab('get_images') && {
                key: 'snapshots',
                label: t('Snapshots'),
                children: <SnapshotsTab item={actionItem} />,
              },
            canTab('get_port') && {
              key: 'interface',
              label: t('Interfaces'),
              children: (
                <InterfacesTab
                  item={actionItem}
                  count={ports.length}
                  attachButton={addButton(AttachInterfaceAction, t('Attach Interface'))}
                />
              ),
            },
            canTab('get_floatingip') && {
              key: 'floatingIps',
              label: t('Floating IPs'),
              children: (
                <FloatingIpsTab
                  item={actionItem}
                  isAdminPage={isAdminPage}
                  associateButton={addButton(AssociateFipAction, t('Associate Floating IP'))}
                />
              ),
            },
            {
              key: 'securityGroup',
              label: t('Security Groups'),
              children: (
                <SecurityGroupsTab
                  instance={instance}
                  securityGroups={securityGroups}
                  projectSecurityGroups={allProjectSgs}
                  ports={ports}
                  sgPortId={sgPortId}
                  onSgPortChange={setSgPortId}
                  selectedSgPort={selectedSgPort}
                  isAdminPage={isAdminPage}
                  allow={allow}
                  canManage={can(ManageSecurityGroupAction)}
                  onManage={() =>
                    handleAction(ManageSecurityGroupAction, {
                      ...actionItem,
                      __portId: selectedSgPort ? selectedSgPort.id : undefined,
                    })
                  }
                  onRefresh={fetchServerDetail}
                />
              ),
            },
            canTab('os_compute_api:os-instance-actions:list') && {
              key: 'action',
              label: t('Action Logs'),
              children: <ActionLogTab item={actionItem} isAdminPage={isAdminPage} />,
            },
            {
              key: 'logs',
              label: t('Logs'),
              children: <LogsTab item={actionItem} />,
            },
            {
              key: 'console',
              label: t('Console'),
              children: activeTab === 'console' ? <ConsoleTab item={actionItem} /> : null,
            },
            !ironic && {
              key: 'monitor',
              label: t('Monitor'),
              children: activeTab === 'monitor' ? <MonitorTab item={actionItem} ports={ports} /> : null,
            },
          ].filter(Boolean)}
        />
      </Card>

      {/* Mount Dynamic Action Modal for Attach Volume, Resize, Snapshot, Password, etc. */}
      {actionModal}
    </div>
  );
}
