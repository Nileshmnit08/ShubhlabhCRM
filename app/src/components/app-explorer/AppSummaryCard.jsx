import React from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  ShoppingCart,
  HardHat,
  Globe,
  Database,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Layers,
} from 'lucide-react';

const APP_ICONS = {
  'field-assist': Users,
  'order-app': ShoppingCart,
  'labour-hisaab': HardHat,
  'website-cms': Globe,
  'crm-core': Database,
};

function CircularProgressRing({ percentage, color }) {
  const size = 56;
  const strokeWidth = 5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const hasPct = typeof percentage === 'number';
  const clamped = hasPct ? Math.max(0, Math.min(100, percentage)) : 0;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E2E8F0"
          strokeWidth={strokeWidth}
        />
        {hasPct && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color || '#16A34A'}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            style={{ transition: 'stroke-dashoffset 0.35s ease' }}
          />
        )}
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: hasPct ? '12px' : '10px',
          fontWeight: 700,
          color: '#0F172A',
        }}
      >
        {hasPct ? `${clamped}%` : 'Pending'}
      </div>
    </div>
  );
}

export default function AppSummaryCard({ app }) {
  const Icon = APP_ICONS[app.id] || Layers;
  const pendingCount = (app.incompleteModules || 0) + (app.needsReviewModules || 0) + (app.notConnectedModules || 0);

  return (
    <Link
      to={`/app-explorer/${app.id}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '14px',
        padding: '20px',
        textDecoration: 'none',
        color: 'inherit',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
        transition: 'transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'translateY(-2px)';
        e.currentTarget.style.boxShadow = '0 6px 16px rgba(15, 23, 42, 0.08)';
        e.currentTarget.style.borderColor = '#CBD5E1';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = 'translateY(0)';
        e.currentTarget.style.boxShadow = '0 1px 3px rgba(15, 23, 42, 0.05)';
        e.currentTarget.style.borderColor = '#E2E8F0';
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: app.accentBg || '#DCFCE7',
              color: app.accentColor || '#16A34A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Icon size={22} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: '16px',
                  fontWeight: 700,
                  color: '#0F172A',
                  lineHeight: 1.3,
                }}
              >
                {app.name}
              </h3>
              {app.isCore && (
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: '#CCFBF1',
                    color: '#0F766E',
                    textTransform: 'uppercase',
                    letterSpacing: '0.03em',
                  }}
                >
                  Central Core
                </span>
              )}
            </div>
            <p
              style={{
                margin: '3px 0 0',
                fontSize: '13px',
                color: '#64748B',
                lineHeight: 1.4,
              }}
            >
              {app.description}
            </p>
          </div>
        </div>
        <CircularProgressRing percentage={app.completenessPct} color={app.accentColor} />
      </div>

      <div
        style={{
          marginTop: '18px',
          paddingTop: '14px',
          borderTop: '1px solid #F1F5F9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '13px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#15803D', fontWeight: 600 }}>
            <CheckCircle2 size={15} />
            {app.completeModules || 0} Complete
          </span>
          {pendingCount > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#B45309', fontWeight: 600 }}>
              {(app.needsReviewModules || 0) > 0 && (app.incompleteModules || 0) === 0 ? (
                <AlertTriangle size={15} />
              ) : (
                <AlertCircle size={15} />
              )}
              {pendingCount} Pending
            </span>
          )}
          <span style={{ color: '#64748B', fontSize: '12px' }}>
            {app.totalModules || 0} Modules
          </span>
        </div>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '13px',
            fontWeight: 600,
            color: '#16A34A',
          }}
        >
          Explore <ArrowRight size={15} />
        </span>
      </div>
    </Link>
  );
}
