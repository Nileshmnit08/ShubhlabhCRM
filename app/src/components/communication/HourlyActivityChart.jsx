import React from 'react';
import { BarChart3 } from 'lucide-react';

export default function HourlyActivityChart({ buckets = [], incomingTotal = 0, outgoingTotal = 0 }) {
  const maxVal = Math.max(
    1,
    ...buckets.map((b) => Math.max(b.incoming || 0, b.outgoing || 0))
  );

  return (
    <div
      style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '14px',
        padding: '1rem 1.15rem',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <BarChart3 size={17} color="#16A34A" />
          <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#0F172A' }}>
            Today&apos;s activity <span style={{ fontWeight: 500, color: '#64748B', fontSize: '0.82rem' }}>— Calls by hour (IST)</span>
          </h3>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', fontSize: '0.78rem', fontWeight: 600 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#15803D' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#16A34A' }} />
            Incoming ({incomingTotal})
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#4D7C0F' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#84CC16' }} />
            Outgoing ({outgoingTotal})
          </span>
        </div>
      </div>

      {buckets.length === 0 ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: '#64748B', fontSize: '0.85rem' }}>
          No call activity in selected range.
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem', height: '150px', overflowX: 'auto', paddingBottom: '0.25rem' }}>
          {buckets.map((b) => {
            const inH = Math.round(((b.incoming || 0) / maxVal) * 110);
            const outH = Math.round(((b.outgoing || 0) / maxVal) * 110);
            return (
              <div
                key={b.hour}
                style={{
                  flex: '1 0 36px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '124px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    {b.incoming > 0 && <span style={{ fontSize: '10px', color: '#15803D', fontWeight: 700 }}>{b.incoming}</span>}
                    <div
                      title={`${b.label}: ${b.incoming} Incoming`}
                      style={{
                        width: '12px',
                        height: `${Math.max(b.incoming > 0 ? 6 : 2, inH)}px`,
                        background: b.incoming > 0 ? '#16A34A' : '#E2E8F0',
                        borderRadius: '3px 3px 0 0',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    {b.outgoing > 0 && <span style={{ fontSize: '10px', color: '#4D7C0F', fontWeight: 700 }}>{b.outgoing}</span>}
                    <div
                      title={`${b.label}: ${b.outgoing} Outgoing`}
                      style={{
                        width: '12px',
                        height: `${Math.max(b.outgoing > 0 ? 6 : 2, outH)}px`,
                        background: b.outgoing > 0 ? '#84CC16' : '#E2E8F0',
                        borderRadius: '3px 3px 0 0',
                      }}
                    />
                  </div>
                </div>
                <span style={{ fontSize: '10px', color: '#64748B', whiteSpace: 'nowrap' }}>{b.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
