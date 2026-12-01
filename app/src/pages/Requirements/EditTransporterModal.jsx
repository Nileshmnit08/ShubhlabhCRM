import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Truck, AlertCircle, X } from 'lucide-react';
import { validateTransportDetails } from '../../lib/transporterDispatch';

/**
 * EditTransporterModal (CRM-DISPATCH-EDIT-01)
 *
 * Compact modal for inline editing of Transporter Name and Mobile Number
 * on an existing Dispatched Requirement record.
 */
export default function EditTransporterModal({
  isOpen,
  req,
  onClose,
  onSave,
  isSaving = false,
}) {
  const [transporterName, setTransporterName] = useState(
    () => req?.transporter_info?.transporterName || ''
  );
  const [mobileNumber, setMobileNumber] = useState(
    () => req?.transporter_info?.mobileNumber || ''
  );
  const [errorText, setErrorText] = useState('');
  const nameInputRef = useRef(null);

  useEffect(() => {
    if (isOpen && req) {
      setTransporterName(req.transporter_info?.transporterName || '');
      setMobileNumber(req.transporter_info?.mobileNumber || '');
      setErrorText('');
      setTimeout(() => nameInputRef.current?.focus(), 0);
    }
  }, [isOpen, req]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen || !req) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving) return;

    const validation = validateTransportDetails({ transporterName, mobileNumber });
    if (!validation.isValid) {
      setErrorText(validation.error);
      return;
    }

    setErrorText('');
    try {
      await onSave(validation.sanitized, setErrorText);
    } catch (err) {
      setErrorText(err?.message || 'Failed to update transporter details.');
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-transporter-title"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        zIndex: 10050,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={() => !isSaving && onClose()}
    >
      <div
        style={{
          background: 'var(--bg-card, #FFFFFF)',
          borderRadius: '10px',
          width: '100%',
          maxWidth: '420px',
          boxShadow: '0 20px 35px rgba(0, 0, 0, 0.2)',
          border: '1px solid var(--border, #E2E8F0)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid var(--border, #E2E8F0)',
            background: '#F8FAFC',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Truck size={18} style={{ color: '#2563EB' }} />
            <h3 id="edit-transporter-title" style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: '#0F172A' }}>
              Edit Transporter Details
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close modal"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: isSaving ? 'not-allowed' : 'pointer',
              color: '#64748B',
              padding: '4px',
              display: 'flex',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ fontSize: '0.82rem', color: '#475569', background: '#F8FAFC', padding: '8px 10px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
            <strong>Customer:</strong> {req.customer_name || '—'}
          </div>

          {errorText && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '6px',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                color: '#B91C1C',
                fontSize: '0.84rem',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{errorText}</span>
            </div>
          )}

          <div>
            <label htmlFor="edit-transporter-name" style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, color: '#1E293B', marginBottom: '5px' }}>
              Transporter Name <span style={{ color: '#DC2626' }}>*</span>
            </label>
            <input
              id="edit-transporter-name"
              ref={nameInputRef}
              type="text"
              className="form-control"
              value={transporterName}
              onChange={(e) => {
                setTransporterName(e.target.value);
                if (errorText) setErrorText('');
              }}
              placeholder="Enter transporter name"
              disabled={isSaving}
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label htmlFor="edit-transporter-mobile" style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, color: '#1E293B', marginBottom: '5px' }}>
              Transporter Mobile Number <span style={{ color: '#DC2626' }}>*</span>
            </label>
            <input
              id="edit-transporter-mobile"
              type="tel"
              className="form-control"
              value={mobileNumber}
              onChange={(e) => {
                setMobileNumber(e.target.value);
                if (errorText) setErrorText('');
              }}
              placeholder="10-digit Indian mobile (e.g. 9828539054)"
              disabled={isSaving}
              style={{ width: '100%' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSaving}
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
