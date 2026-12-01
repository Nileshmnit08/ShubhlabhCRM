import React, { useEffect, useState, useCallback } from 'react';
import {
  RefreshCw,
  Layers,
  AlertCircle,
  Plug,
  Archive,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  fetchAppExplorerAssessment,
  fetchExternalIntegrations,
  PLANNED_LEGACY_SYSTEMS,
  INTEGRATION_STATUS,
} from '../../lib/appExplorerData';
import AppSummaryCard from '../../components/app-explorer/AppSummaryCard';

const INTEGRATION_BADGE_STYLES = {
  [INTEGRATION_STATUS.CONNECTED]: { bg: '#DCFCE7', color: '#15803D', border: '#BBF7D0', Icon: CheckCircle2 },
  [INTEGRATION_STATUS.DEGRADED]: { bg: '#FEF3C7', color: '#B45309', border: '#FDE68A', Icon: AlertTriangle },
  [INTEGRATION_STATUS.UNREACHABLE]: { bg: '#FEF2F2', color: '#B91C1C', border: '#FECACA', Icon: AlertCircle },
  [INTEGRATION_STATUS.NOT_VERIFIED]: { bg: '#F1F5F9', color: '#475569', border: '#CBD5E1', Icon: HelpCircle },
  [INTEGRATION_STATUS.MANUAL]: { bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE', Icon: Plug },
  [INTEGRATION_STATUS.CLIENT_ONLY]: { bg: '#F3E8FF', color: '#6D28D9', border: '#DDD6FE', Icon: Plug },
};

export default function AppExplorer() {
  const [apps, setApps] = useState([]);
  const [integrations, setIntegrations] = useState([]);
  const [showPlanned, setShowPlanned] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadAssessment = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [appResults, intResults] = await Promise.all([
        fetchAppExplorerAssessment(supabase),
        fetchExternalIntegrations(supabase),
      ]);
      setApps(appResults || []);
      setIntegrations(intResults || []);
    } catch (err) {
      setError(err?.message || 'Failed to assess application data completeness.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAssessment();
  }, [loadAssessment]);

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '24px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#DCFCE7',
                color: '#16A34A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Layers size={20} />
            </div>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#0F172A' }}>
              Business Apps at a Glance
            </h1>
          </div>
          <p style={{ margin: '6px 0 0', fontSize: '14px', color: '#64748B' }}>
            Explore connected applications, shared CRM core modules, and integration health.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAssessment}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 16px',
            borderRadius: '10px',
            border: '1px solid #CBD5E1',
            background: '#FFFFFF',
            color: '#0F172A',
            fontSize: '13px',
            fontWeight: 600,
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.65 : 1,
          }}
        >
          <RefreshCw size={15} />
          {loading ? 'Checking...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '14px 16px',
            borderRadius: '12px',
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#B91C1C',
            marginBottom: '20px',
            fontSize: '14px',
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading && apps.length === 0 ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: '18px',
          }}
        >
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              style={{
                height: '164px',
                borderRadius: '14px',
                background: '#F1F5F9',
                border: '1px solid #E2E8F0',
              }}
            />
          ))}
        </div>
      ) : apps.length === 0 ? (
        <div
          style={{
            padding: '40px',
            textAlign: 'center',
            background: '#FFFFFF',
            borderRadius: '14px',
            border: '1px solid #E2E8F0',
            color: '#64748B',
          }}
        >
          No connected applications found.
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
            gap: '18px',
          }}
        >
          {apps.map((app) => (
            <AppSummaryCard key={app.id} app={app} />
          ))}
        </div>
      )}

      {/* External Integrations (Connection-Health Only — Not Scored as Completeness %) */}
      <div
        style={{
          marginTop: '28px',
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: '14px',
          padding: '18px 20px',
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
          <Plug size={17} color="#0F766E" />
          <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0F172A' }}>
            External Integrations
          </h2>
          <span style={{ fontSize: '12px', color: '#64748B' }}>
            (Connection health indicators — excluded from data completeness %)
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: '12px',
          }}
        >
          {integrations.map((item) => {
            const st = INTEGRATION_BADGE_STYLES[item.status] || INTEGRATION_BADGE_STYLES[INTEGRATION_STATUS.NOT_VERIFIED];
            const Icon = st.Icon;
            return (
              <div
                key={item.id}
                title={item.detail}
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#F8FAFC',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>{item.name}</span>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 600,
                      background: st.bg,
                      color: st.color,
                      border: `1px solid ${st.border}`,
                    }}
                  >
                    <Icon size={12} />
                    {item.status}
                  </span>
                </div>
                <span style={{ fontSize: '11px', color: '#64748B' }}>{item.category}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Planned & Legacy Systems (Isolated from Active App Completeness %) */}
      <div
        style={{
          marginTop: '18px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          borderRadius: '14px',
          padding: '14px 20px',
        }}
      >
        <button
          type="button"
          onClick={() => setShowPlanned((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'transparent',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            color: '#334155',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Archive size={16} color="#64748B" />
            <span style={{ fontSize: '14px', fontWeight: 700 }}>
              Planned & Legacy Systems ({PLANNED_LEGACY_SYSTEMS.length})
            </span>
            <span style={{ fontSize: '12px', color: '#64748B' }}>
              — Excluded from active application completion
            </span>
          </div>
          {showPlanned ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showPlanned && (
          <div style={{ marginTop: '14px', display: 'grid', gap: '10px' }}>
            {PLANNED_LEGACY_SYSTEMS.map((sys) => (
              <div
                key={sys.id}
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>{sys.name}</div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>{sys.detail}</div>
                </div>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '3px 10px',
                    borderRadius: '999px',
                    background: '#F1F5F9',
                    color: '#475569',
                    border: '1px solid #CBD5E1',
                  }}
                >
                  {sys.classification}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
