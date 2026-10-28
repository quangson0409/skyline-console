/**
 * Adds a `_rowKey` to rows that have no unique field (e.g. Nova / Zun action events), so tables can use
 * rowKey="_rowKey" instead of antd's deprecated rowKey(record, index).
 */
export const withRowKeys = (rows = [], prefix = 'row') => rows.map((r, i) => ({ ...r, _rowKey: `${prefix}-${i}` }));

export default withRowKeys;
