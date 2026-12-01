import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Link2Off,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { MODULE_STATUS } from '../../lib/appExplorerData';

const STATUS_STYLES = {
  [MODULE_STATUS.COMPLETE]: {
    bg: '#DCFCE7',
    color: '#15803D',
    border: '#BBF7D0',
    Icon: CheckCircle2,
  },
  [MODULE_STATUS.INCOMPLETE]: {
    bg: '#FEF3C7',
    color: '#B45309',
    border: '#FDE68A',
    Icon: AlertCircle,
  },
  [MODULE_STATUS.NEEDS_REVIEW]: {
    bg: '#FFEDD5',
    color: '#C2410C',
    border: '#FED7AA',
    Icon: AlertTriangle,
  },
  [MODULE_STATUS.NOT_CONNECTED]: {
    bg: '#F1F5F9',
    color: '#475569',
    border: '#CBD5E1',
    Icon: Link2Off,
  },
};

export default function ModuleStatusCard({ mod }) {
  const [expanded, setExpanded] = useState(false);
  const style = STATUS_STYLES[mod.status] || STATUS_STYLES[MODULE_STATUS.INCOMPLETE];
  const StatusIcon = style.Icon;
  const hasAffected = Array.isArray(mod.affectedRecords) && mod.affectedRecords.length > 0;

  return (
    <div
      style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '12px',
        padding: '18px 20px',
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0F172A' }}>
              {mod.name}
            </h3>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 600,
                background: style.bg,
                color: style.color,
                border: `1px solid ${style.border}`,
              }}
            >
              <StatusIcon size={13} />
              {mod.status}
            </span>
            {typeof mod.completenessPct === 'number' && (
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>
                {mod.completenessPct}%
              </span>
            )}
          </div>

          <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
            {mod.issueSummary || mod.description}
          </p>

          <div
            style={{
              marginTop: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              flexWrap: 'wrap',
              fontSize: '12px',
              color: '#64748B',
            }}
          >
            <span>
              Checked: <strong style={{ color: '#0F172A' }}>{mod.totalChecked ?? 0}</strong>
            </span>
            <span>
              Missing: <strong style={{ color: mod.missingCount > 0 ? '#B45309' : '#0F172A' }}>{mod.missingCount ?? 0}</strong>
            </span>
            <span>
              Review: <strong style={{ color: mod.reviewCount > 0 ? '#C2410C' : '#0F172A' }}>{mod.reviewCount ?? 0}</strong>
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
          {hasAffected && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#334155',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {expanded ? 'Hide Details' : `Details (${mod.affectedRecords.length})`}
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
          {mod.route && (
            <Link
              to={mod.route}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                borderRadius: '8px',
                background: '#16A34A',
                color: '#FFFFFF',
                textDecoration: 'none',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              Open in CRM <ExternalLink size={14} />
            </Link>
          )}
        </div>
      </div>

      {expanded && hasAffected && (
        <div
          style={{
            marginTop: '14px',
            paddingTop: '12px',
            borderTop: '1px solid #F1F5F9',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>
            Sample Affected Records (up to 15):
          </div>
          <div style={{ display: 'grid', gap: '6px' }}>
            {mod.affectedRecords.map((rec, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '6px 10px',
                  background: '#F8FAFC',
                  borderRadius: '6px',
                  fontSize: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontWeight: 600, color: '#0F172A' }}>{rec.label || 'Record'}</span>
                <span style={{ color: '#64748B' }}>
                  {rec.missing?.length > 0 && `Missing: ${rec.missing.join(', ')}`}
                  {rec.missing?.length > 0 && rec.review?.length > 0 && ' • '}
                  {rec.review?.length > 0 && `Review: ${rec.review.join(', ')}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
