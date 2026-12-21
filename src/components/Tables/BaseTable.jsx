import React, { useState, useMemo, useRef } from 'react';
import { Table, Input, Button, Space, Card, Tooltip, Typography, Switch, Pagination } from 'antd';
import { SearchOutlined, ReloadOutlined, PlusOutlined } from '@ant-design/icons';
import { t } from '@/core/i18n';
import ResourceEmptyState from '@/components/Common/ResourceEmptyState';
import MagicInput from '@/components/Tables/MagicInput';
import ItemActionButtons from '@/components/Action/ItemActionButtons';
import { useThemeStore, THEMES } from '@/store/themeStore';
import { useLocation } from 'react-router-dom';
import { checkActionPolicy, usePolicyStore } from '@/core/policy';
import { TableTools, loadHiddenColumns, columnKey, isHideable } from './tableTools';
import { useAuthStore } from '@/store/authStore';

const { Text } = Typography;

export default function BaseTable({
  columns = [],
  dataSource = [],
  loading = false,
  rowKey = 'id',
  searchPlaceholder,
  searchFields = ['name', 'id'],
  filterParams, // Legacy Skyline MagicInput params
  filters = {},
  onFilterChange,
  onRefresh,
  primaryAction,
  primaryActions = [],
  batchActions = [],
  rowActions,
  extraActions,
  selectedRowKeys = [],
  onSelectChange,
  pagination = { pageSize: 10 },
  style = {},
  isAdmin = false,
  onActionClick,
  getCheckboxProps,
  autoRefresh,
  onAutoRefreshChange,
  tableKey,
  resourceName,
  showTools = true,
  // Server-side mode (legacy isFilterByBackend / isSortByBackend), see hooks/useServerPaging:
  // { page, pageSize, pageSizeOptions, total, hasNext, onPageChange(page, size),
  //   sortKey, sortOrder, onSortChange({ sortKey, sortOrder }), fetchAll(onProgress), clientSort }
  // Rows are not filtered / sliced locally; columns declaring `sortKey` sort on the backend.
  // clientSort: list paged by the backend but sorted in the browser (legacy isFilterByBackend
  // without isSortByBackend): columns keep their own `sorter`, applied to the current page.
  remote,
}) {
  const [searchText, setSearchText] = useState('');
  const [internalFilters, setInternalFilters] = useState(filters);
  const { currentTheme } = useThemeStore();
  const { pathname } = useLocation();
  const policyRules = usePolicyStore((st) => st.rules);
  const isSystemReaderOnly = useAuthStore((st) => st.isSystemReaderOnly);
  const policyCtx = { isAdminPage: /-admin(\/|$)/.test(pathname), isSystemReaderOnly };
  const visibleBatchActions = batchActions.filter((a) => checkActionPolicy(a, policyCtx));
  // legacy CustomColumns: hidden column keys persisted per table (default key = route path)
  const storageTableKey = tableKey || pathname.replace(/\/detail\/.*$/, '/detail');
  const [hiddenColumns, setHiddenColumns] = useState(() => loadHiddenColumns(storageTableKey, columns));
  const [page, setPage] = useState({ current: 1, pageSize: pagination?.pageSize || 10 });
  const isDark = currentTheme === THEMES.DARK;
  // rows lacking the configured key (partial payloads) fall back to id / uuid / name, then to a generated key
  // remembered per record object (antd's rowKey `index` argument is deprecated)
  const fallbackKeys = useRef({ map: new WeakMap(), next: 0 });
  const tableRowKey = (record) => {
    if (typeof rowKey === 'function') return rowKey(record);
    const v = record?.[rowKey] ?? record?.id ?? record?.uuid ?? record?.name ?? record?.key;
    if (v !== undefined && v !== null && v !== '') return String(v);
    const fb = fallbackKeys.current;
    if (!fb.map.has(record)) {
      fb.next += 1;
      fb.map.set(record, `row-${fb.next}`);
    }
    return fb.map.get(record);
  };

  // Handle filter change for MagicInput
  const handleFilterChange = (newFilters) => {
    setInternalFilters(newFilters);
    if (onFilterChange) {
      onFilterChange(newFilters);
    }
  };

  // Search and multi-criteria filtering
  const filteredData = useMemo(() => {
    let result = dataSource;
    // server-side mode: the backend already filtered the current page
    if (remote) return result;

    // 1. If using MagicInput filterParams
    if (filterParams && filterParams.length > 0) {
      const activeFilterEntries = Object.entries(internalFilters).filter(([_, v]) => Boolean(v));
      if (activeFilterEntries.length > 0) {
        result = result.filter((item) => {
          for (const [key, val] of activeFilterEntries) {
            const q = String(val).toLowerCase().trim();
            if (key === 'name') {
              const match =
                (item.name && item.name.toLowerCase().includes(q)) || (item.id && item.id.toLowerCase().includes(q));
              if (!match) return false;
            } else if (key === 'status') {
              if (item.status && item.status.toUpperCase() !== q.toUpperCase()) return false;
            } else if (key === 'keyword') {
              const matchAny = searchFields.some((field) => {
                const fVal = item[field];
                return fVal && String(fVal).toLowerCase().includes(q);
              });
              if (!matchAny) return false;
            } else {
              const itemVal = item[key];
              if (itemVal === undefined || itemVal === null) return false;
              if (!String(itemVal).toLowerCase().includes(q)) return false;
            }
          }
          return true;
        });
      }
    } else if (searchText.trim()) {
      // 2. Simple search fallback
      const query = searchText.toLowerCase().trim();
      result = result.filter((item) =>
        searchFields.some((field) => {
          const val = item[field];
          return val && String(val).toLowerCase().includes(query);
        })
      );
    }

    return result;
  }, [dataSource, searchText, internalFilters, filterParams, searchFields, remote]);

  // Combine columns with rowActions if provided and not already present
  const finalColumns = useMemo(() => {
    if (!rowActions) return columns;
    const hasActionCol = columns.some((c) => c.key === 'action' || c.dataIndex === 'action');
    if (hasActionCol) return columns;

    const actionColumn = {
      title: t('Action'),
      key: 'action',
      fixed: 'right',
      align: 'left',
      render: (_, record) => (
        <ItemActionButtons
          firstAction={rowActions.firstAction}
          moreActions={rowActions.moreActions}
          menuVariant={rowActions.menuVariant}
          item={record}
          isAdmin={isAdmin}
          onActionClick={onActionClick}
        />
      ),
    };
    return [...columns, actionColumn];
  }, [columns, rowActions, isAdmin, onActionClick]);

  const remoteSortKey = remote?.sortKey;
  const remoteSortOrder = remote?.sortOrder;
  const shownColumns = useMemo(() => {
    const visible = finalColumns.filter((c, i) => !(isHideable(c, i) && hiddenColumns.includes(columnKey(c))));
    if (!remote) return visible;
    // legacy backend sort: only columns with a sort key are sortable, the order is controlled
    return visible.map((c) => {
      if (c.sortKey) {
        return {
          ...c,
          sorter: true,
          sortOrder: remoteSortKey === c.sortKey ? remoteSortOrder || null : null,
          sortDirections: ['ascend', 'descend', 'ascend'],
        };
      }
      if ((c.sorter || c.sortOrder) && !remote.clientSort) {
        const { sorter, sortOrder, defaultSortOrder, ...rest } = c;
        return rest;
      }
      return c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalColumns, hiddenColumns, Boolean(remote), remote?.clientSort, remoteSortKey, remoteSortOrder]);
  const currentPageRows = remote
    ? filteredData
    : filteredData.slice((page.current - 1) * page.pageSize, page.current * page.pageSize);

  // remote pagination: real total when the backend counts, else legacy "has next" paging
  const remotePagination = remote
    ? (() => {
        const { page: current = 1, pageSize = 10, total, hasNext } = remote;
        const known = typeof total === 'number';
        const computed = (current - 1) * pageSize + filteredData.length;
        let displayTotal = computed;
        if (known) displayTotal = Math.max(total, computed);
        else if (hasNext) displayTotal = current * pageSize + 1;
        return {
          current,
          pageSize,
          total: displayTotal,
          showSizeChanger: true,
          pageSizeOptions: (remote.pageSizeOptions || [10, 20, 50, 100]).map(String),
          showTotal: () => (known || !hasNext ? `${t('Total')}: ${known ? total : computed}` : null),
          onChange: (p, size) => remote.onPageChange && remote.onPageChange(p, size),
        };
      })()
    : null;

  // Row selection configuration
  const rowSelection = onSelectChange
    ? {
        selectedRowKeys,
        onChange: onSelectChange,
        getCheckboxProps,
      }
    : undefined;

  // Primary action list
  const allPrimaryActions = useMemo(() => {
    const list = [...primaryActions];
    if (primaryAction && !list.some((a) => a.id === primaryAction.id || a.label === primaryAction.label)) {
      list.unshift(primaryAction);
    }
    return list.filter((a) => checkActionPolicy(a, policyCtx));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryAction, primaryActions, policyRules, pathname, isSystemReaderOnly]);

  return (
    <div style={{ ...style }}>
      {/* Table Action Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 16,
        }}
      >
        {/* Left: Search / MagicInput & Refresh & Batch Actions */}
        <Space wrap size={12}>
          {filterParams && filterParams.length > 0 ? (
            <MagicInput
              filterParams={filterParams}
              value={internalFilters}
              onChange={handleFilterChange}
              placeholder={searchPlaceholder || t('Filter by tags or type keyword...')}
              style={{ width: 360 }}
            />
          ) : (
            <Input
              placeholder={searchPlaceholder || t('Search')}
              prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (remote && !e.target.value && onFilterChange) onFilterChange({});
              }}
              onPressEnter={
                remote && onFilterChange
                  ? () => onFilterChange(searchText.trim() ? { name: searchText.trim() } : {})
                  : undefined
              }
              style={{ width: 280, borderRadius: 6 }}
              allowClear
            />
          )}

          {onRefresh && (
            <Tooltip title={t('Refresh')}>
              <Button icon={<ReloadOutlined />} onClick={onRefresh} style={{ borderRadius: 6 }} />
            </Tooltip>
          )}

          {onAutoRefreshChange && (
            <Tooltip title={autoRefresh ? t('Stop auto refreshing data') : t('Start auto refreshing data')}>
              <Space size={6} style={{ fontSize: 12, color: 'var(--sk-text-tertiary)' }}>
                <Switch size="small" checked={Boolean(autoRefresh)} onChange={onAutoRefreshChange} />
                <span>{t('Auto Refresh')}</span>
              </Space>
            </Tooltip>
          )}

          {/* Batch Actions when rows are selected */}
          {selectedRowKeys.length > 0 && visibleBatchActions.length > 0 && (
            <Space>
              <Text type="secondary" style={{ fontSize: 13 }}>
                {t('Selected')} <b>{selectedRowKeys.length}</b> {t('items')}:
              </Text>
              {visibleBatchActions.map((action, idx) => (
                <Button
                  key={action.id || idx}
                  danger={Boolean(action.danger || action.isDanger)}
                  type={['primary', 'dashed', 'link', 'text'].includes(action.type) ? action.type : 'default'}
                  icon={action.icon}
                  disabled={Boolean(action.disabled)}
                  onClick={() =>
                    action.onClick
                      ? action.onClick(selectedRowKeys)
                      : onActionClick && onActionClick(action, selectedRowKeys)
                  }
                  style={{ borderRadius: 6 }}
                >
                  {action.title || action.label || action.buttonText}
                </Button>
              ))}
            </Space>
          )}
        </Space>

        {/* Right: Primary Action button & Extra Actions */}
        <Space wrap>
          {showTools && (
            <TableTools
              columns={finalColumns}
              hidden={hiddenColumns}
              onHiddenChange={setHiddenColumns}
              tableKey={storageTableKey}
              currentRows={currentPageRows}
              allRows={filteredData}
              resourceName={resourceName}
              fetchAllRows={remote?.fetchAll}
            />
          )}
          {extraActions}
          {allPrimaryActions.map((act, idx) => (
            <Button
              key={act.id || idx}
              type={idx === 0 ? 'primary' : 'default'}
              icon={act.icon || <PlusOutlined />}
              onClick={act.onClick ? act.onClick : () => onActionClick && onActionClick(act)}
              disabled={act.disabled}
              style={{
                borderRadius: 6,
                fontWeight: 600,
                ...(idx === 0 ? { background: '#0068ff' } : {}),
              }}
            >
              {act.title || act.label || act.buttonText || t('Create')}
            </Button>
          ))}
        </Space>
      </div>

      {/* Main Table Card (Ant Design 5 tokens) */}
      <Card
        variant="borderless"
        style={{
          // legacy @base-shadow / @border-radius
          boxShadow: '0 4px 8px 0 rgba(36, 46, 66, 0.06)',
          borderRadius: 4,
          overflow: 'hidden',
          background: isDark ? '#141c2b' : '#ffffff',
        }}
        styles={{ body: { padding: 0 } }}
      >
        <Table
          columns={shownColumns}
          dataSource={filteredData}
          loading={loading}
          rowKey={tableRowKey}
          rowSelection={rowSelection}
          onChange={
            remote
              ? (_pagination, _filters, sorter, extra) => {
                  if (extra?.action !== 'sort' || !remote.onSortChange) return;
                  const s = Array.isArray(sorter) ? sorter[0] : sorter;
                  if (remote.clientSort && !s?.column?.sortKey) return;
                  const sortKey = s?.order ? s?.column?.sortKey : undefined;
                  remote.onSortChange({ sortKey, sortOrder: sortKey ? s.order : undefined });
                }
              : undefined
          }
          pagination={
            remote
              ? false
              : {
                  showSizeChanger: true,
                  showTotal: (total) => `${t('Total')}: ${total}`,
                  ...pagination,
                  current: page.current,
                  pageSize: page.pageSize,
                  onChange: (current, pageSize) => setPage({ current, pageSize }),
                }
          }
          locale={{
            emptyText: (
              <ResourceEmptyState
                resourceName={t('data')}
                description={t('No matching data found')}
                onAction={allPrimaryActions[0] ? allPrimaryActions[0].onClick : undefined}
                actionText={allPrimaryActions[0] ? allPrimaryActions[0].title || allPrimaryActions[0].label : undefined}
              />
            ),
          }}
          size="middle"
          // wide tables scroll horizontally instead of squeezing/wrapping columns (legacy behaviour)
          scroll={{ x: 'max-content' }}
          tableLayout="auto"
        />
        {remotePagination && (filteredData.length > 0 || remotePagination.current > 1) ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '16px' }}>
            <Pagination {...remotePagination} />
          </div>
        ) : null}
      </Card>
    </div>
  );
}
