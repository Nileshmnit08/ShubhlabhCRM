import React from 'react';
import { CalendarClock, AlertCircle, Phone, MessageCircle, CheckCircle2 } from 'lucide-react';
import { buildTelLink, buildWhatsAppLink } from '../../lib/communicationHub';

function formatDueLabel(item) {
  const raw = item.due_at || item.follow_up_date;
  if (!raw) return 'No date';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: item.due_at ? '2-digit' : undefined,
    minute: item.due_at ? '2-digit' : undefined,
  });
}

function FollowUpRow({ item, onComplete, completingId }) {
  const name = item.party?.display_name || item.party_name || 'Customer';
  const mobile = item.party?.mobile || item.mobile || '';
  const owner = item.assigned_owner?.display_name || 'Unassigned';
  const telUrl = buildTelLink(mobile);
  const waUrl = buildWhatsAppLink(mobile);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.65rem',
        padding: '0.65rem 0.75rem',
        borderRadius: '10px',
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {name}
        </div>
        <div style={{ fontSize: '0.75rem', color: '#64748B', marginTop: '2px' }}>
          {formatDueLabel(item)} • {owner}
        </div>
        {item.reason && (
          <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {item.reason}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
        {telUrl && (
          <a
            href={telUrl}
            title={`Call ${name}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 8px',
              borderRadius: '6px',
              background: '#ECFDF5',
              color: '#15803D',
              border: '1px solid #BBF7D0',
              fontSize: '0.74rem',
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            <Phone size={12} /> Call
          </a>
        )}
        {waUrl && (
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`WhatsApp ${name}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 8px',
              borderRadius: '6px',
              background: '#16A34A',
              color: '#FFFFFF',
              fontSize: '0.74rem',
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            <MessageCircle size={12} /> WA
          </a>
        )}
        {onComplete && (
          <button
            type="button"
            disabled={completingId === item.id}
            onClick={() => onComplete(item)}
            title="Mark Completed"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '4px 6px',
              borderRadius: '6px',
              border: '1px solid #CBD5E1',
              background: '#F8FAFC',
              color: '#334155',
              cursor: 'pointer',
              fontSize: '0.74rem',
            }}
          >
            <CheckCircle2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export default function FollowUpDesk({ dueToday = [], overdue = [], onComplete, completingId = null }) {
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
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
        <CalendarClock size={18} color="#16A34A" />
        <div>
          <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#0F172A' }}>Follow-up desk</h3>
          <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748B' }}>Customers to contact and pending callbacks</p>
        </div>
      </div>

      {/* Due Today */}
      <div style={{ marginBottom: '0.9rem' }}>
        <div
          style={{
            padding: '0.35rem 0.6rem',
            borderRadius: '8px',
            background: '#DCFCE7',
            color: '#15803D',
            fontSize: '0.78rem',
            fontWeight: 700,
            marginBottom: '0.5rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
          }}
        >
          <CalendarClock size={13} /> Due today ({dueToday.length})
        </div>
        {dueToday.length === 0 ? (
          <div style={{ fontSize: '0.78rem', color: '#64748B', padding: '0.4rem 0.25rem' }}>
            No follow-ups due today.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '0.45rem', maxHeight: '190px', overflowY: 'auto' }}>
            {dueToday.slice(0, 6).map((item) => (
              <FollowUpRow key={item.id} item={item} onComplete={onComplete} completingId={completingId} />
            ))}
          </div>
        )}
      </div>

      {/* Overdue */}
      <div>
        <div
          style={{
            padding: '0.35rem 0.6rem',
            borderRadius: '8px',
            background: '#FEE2E2',
            color: '#B91C1C',
            fontSize: '0.78rem',
            fontWeight: 700,
            marginBottom: '0.5rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
          }}
        >
          <AlertCircle size={13} /> Overdue ({overdue.length})
        </div>
        {overdue.length === 0 ? (
          <div style={{ fontSize: '0.78rem', color: '#64748B', padding: '0.4rem 0.25rem' }}>
            No overdue follow-ups.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '0.45rem', maxHeight: '190px', overflowY: 'auto' }}>
            {overdue.slice(0, 6).map((item) => (
              <FollowUpRow key={item.id} item={item} onComplete={onComplete} completingId={completingId} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
