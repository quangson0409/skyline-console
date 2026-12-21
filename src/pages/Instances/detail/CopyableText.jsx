import React, { useState } from 'react';
import { Button, Space, Tooltip, message } from 'antd';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';

// Quick-copy helper with visual feedback
export default function CopyableText({ text, display, style }) {
  const [copied, setCopied] = useState(false);
  const { t } = useTranslation();

  const handleCopy = (e) => {
    e.stopPropagation();
    if (!text) return;
    navigator.clipboard.writeText(String(text));
    setCopied(true);
    message.success(t('Copied to clipboard'));
    setTimeout(() => setCopied(false), 2000);
  };

  if (!text) return <span style={{ color: '#94a3b8' }}>-</span>;

  return (
    <Space size={4} style={style}>
      <code
        style={{
          fontFamily: 'Consolas, Monaco, monospace',
          fontSize: 12,
          color: 'var(--sk-text)',
          backgroundColor: 'var(--sk-surface-muted)',
          padding: '2px 6px',
          borderRadius: 4,
          border: '1px solid var(--sk-border)',
        }}
      >
        {display || text}
      </code>
      <Tooltip title={copied ? t('Copied!') : t('Copy')}>
        <Button
          type="text"
          size="small"
          icon={
            copied ? (
              <CheckOutlined style={{ fontSize: 12, color: '#10b981' }} />
            ) : (
              <CopyOutlined style={{ fontSize: 12, color: '#94a3b8' }} />
            )
          }
          onClick={handleCopy}
          style={{ width: 22, height: 22, minWidth: 22, padding: 0 }}
        />
      </Tooltip>
    </Space>
  );
}
