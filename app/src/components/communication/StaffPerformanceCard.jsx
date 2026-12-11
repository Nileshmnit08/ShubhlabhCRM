import React from 'react';
import { Users } from 'lucide-react';

export default function StaffPerformanceCard({
  rows = [],
  selectedStaffId = 'all',
  onSelectStaff,
}) {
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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Users size={17} color="#16A34A" />
          <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#0F172A' }}>
            Staff performance
          </h3>
        </div>
        {selectedStaffId !== 'all' && onSelectStaff && (
          <button
            type="button"
            onClick={() => onSelectStaff('all')}
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: '#16A34A',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            Show All Staff
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748B', fontSize: '0.85rem' }}>
          No staff activity recorded in this period.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', fontSize: '0.76rem' }}>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'left' }}>Staff</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Calls</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Connected</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Unique Customers</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Follow-ups Due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isSelected = selectedStaffId && r.staffId && selectedStaffId === r.staffId;
                return (
                  <tr
                    key={r.staffId || r.staffName}
                    onClick={() => r.staffId && onSelectStaff && onSelectStaff(isSelected ? 'all' : r.staffId)}
                    style={{
                      borderBottom: '1px solid #F1F5F9',
                      cursor: r.staffId && onSelectStaff ? 'pointer' : 'default',
                      background: isSelected ? '#F0FDF4' : 'transparent',
                    }}
                  >
                    <td style={{ padding: '0.55rem 0.5rem', fontWeight: 600, color: '#0F172A' }}>{r.staffName}</td>
                    <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', fontWeight: 700 }}>{r.totalCalls}</td>
                    <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{r.connectedCalls}</td>
                    <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{r.uniqueCustomers}</td>
                    <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          minWidth: '22px',
                          textAlign: 'center',
                          padding: '2px 7px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          background: r.followUpsDue > 0 ? '#FEE2E2' : '#DCFCE7',
                          color: r.followUpsDue > 0 ? '#B91C1C' : '#15803D',
                        }}
                      >
                        {r.followUpsDue}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
