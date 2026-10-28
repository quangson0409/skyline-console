/** SDN link provisioning modal (instance -> subnet / router -> subnet / WAN -> router). Extracted from Topology.jsx; props are the Topology locals it reads. */
import React from 'react';
import {
  Input,
  Modal,
  Radio,
  Select,
  Space,
  } from 'antd';
import {
  ApiOutlined,
  } from '@ant-design/icons';
import { t } from '@/core/i18n';


/* ---------------- Main Topology Page ---------------- */

export default function SdnLinkModal({ handleConfirmSdnConnect, model, sdnModal, sdnSubmitting, setSdnModal }) {
  return (
    <>
    {/* ================= INTERACTIVE SDN LINK PROVISIONING MODAL ================= */}
    <Modal
      open={Boolean(sdnModal)}
      title={
        <Space>
          <ApiOutlined style={{ color: '#0068FF' }} />
          <span>{t('SDN Topology Link Provisioning')}</span>
        </Space>
      }
      onCancel={() => setSdnModal(null)}
      onOk={handleConfirmSdnConnect}
      confirmLoading={sdnSubmitting}
      okText={t('Connect SDN Link')}
      width={520}
    >
      {sdnModal && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 8 }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
              {t('Connection Type')}
            </div>
            <Radio.Group
              value={sdnModal.linkKind}
              onChange={(e) =>
                setSdnModal((prev) => ({ ...prev, linkKind: e.target.value }))
              }
            >
              <Radio.Button value="vm-subnet">{t('Instance → Subnet (Attach NIC)')}</Radio.Button>
              <Radio.Button value="router-subnet">{t('Router → Subnet')}</Radio.Button>
              <Radio.Button value="wan-router">{t('WAN → Router')}</Radio.Button>
            </Radio.Group>
          </div>

          {sdnModal.linkKind === 'vm-subnet' && (
            <>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('Source Instance (VM)')}
                </div>
                <Select
                  style={{ width: '100%' }}
                  showSearch
                  optionFilterProp="label"
                  value={sdnModal.vmId}
                  onChange={(val) => setSdnModal((prev) => ({ ...prev, vmId: val }))}
                  options={model.serverItems.map((vm) => ({
                    value: vm.id,
                    label: `${vm.name} (${vm.hasNic ? vm.fixedAddresses.join(', ') || 'NIC Attached' : 'No NIC'
                      })`,
                  }))}
                />
              </div>

              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('Target vSwitch Subnet')}
                </div>
                <Select
                  style={{ width: '100%' }}
                  showSearch
                  optionFilterProp="label"
                  value={sdnModal.subnetId}
                  onChange={(val) => setSdnModal((prev) => ({ ...prev, subnetId: val }))}
                  options={model.allSubnetsFlat
                    .filter((s) => !s.isUnattachedPool)
                    .map((s) => ({
                      value: s.id,
                      label: `${s.name} (${s.cidr}) · VPC: ${s.networkName}`,
                    }))}
                />
              </div>

              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('IPv4 Assignment Mode')}
                </div>
                <Radio.Group
                  value={sdnModal.ipMode}
                  onChange={(e) =>
                    setSdnModal((prev) => ({ ...prev, ipMode: e.target.value }))
                  }
                >
                  <Radio value="dhcp">{t('Auto DHCP Allocation')}</Radio>
                  <Radio value="fixed">{t('Specify Fixed IP')}</Radio>
                </Radio.Group>
              </div>

              {sdnModal.ipMode === 'fixed' && (
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                    {t('Fixed IPv4 Address')}
                  </div>
                  <Input
                    placeholder="e.g. 192.168.1.50"
                    value={sdnModal.fixedIp}
                    onChange={(e) =>
                      setSdnModal((prev) => ({ ...prev, fixedIp: e.target.value }))
                    }
                  />
                </div>
              )}
            </>
          )}

          {sdnModal.linkKind === 'router-subnet' && (
            <>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('Virtual Router')}
                </div>
                <Select
                  style={{ width: '100%' }}
                  value={sdnModal.routerId}
                  onChange={(val) => setSdnModal((prev) => ({ ...prev, routerId: val }))}
                  options={model.allRouters.map((r) => ({
                    value: r.id,
                    label: `${r.name} (${r.status})`,
                  }))}
                />
              </div>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('Target Subnet')}
                </div>
                <Select
                  style={{ width: '100%' }}
                  value={sdnModal.subnetId}
                  onChange={(val) => setSdnModal((prev) => ({ ...prev, subnetId: val }))}
                  options={model.allSubnetsFlat
                    .filter((s) => !s.isUnattachedPool)
                    .map((s) => ({
                      value: s.id,
                      label: `${s.name} (${s.cidr})`,
                    }))}
                />
              </div>
            </>
          )}

          {sdnModal.linkKind === 'wan-router' && (
            <>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('External WAN Network')}
                </div>
                <Select
                  style={{ width: '100%' }}
                  value={sdnModal.wanId}
                  onChange={(val) => setSdnModal((prev) => ({ ...prev, wanId: val }))}
                  options={model.extNetworks.map((en) => ({
                    value: en.id,
                    label: en.name || en.id,
                  }))}
                />
              </div>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                  {t('Virtual Router')}
                </div>
                <Select
                  style={{ width: '100%' }}
                  value={sdnModal.routerId}
                  onChange={(val) => setSdnModal((prev) => ({ ...prev, routerId: val }))}
                  options={model.allRouters.map((r) => ({
                    value: r.id,
                    label: `${r.name} (${r.status})`,
                  }))}
                />
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
    </>
  );
}
