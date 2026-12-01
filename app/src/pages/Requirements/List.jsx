import React, { useEffect, useState, useContext, useRef } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../lib/supabase';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { ClipboardList, Search, Filter, ChevronRight, AlertCircle, RefreshCw, XCircle, Trash2, MoreVertical, LayoutGrid, List as ListIcon, ChevronDown, ChevronUp, Plus, Edit, CheckCircle, XSquare, Undo2, FileText, Truck, Check, Phone, Calendar, Info, Package, Share2 } from 'lucide-react';
import CallAction from '../../components/CallAction';
import WhatsAppAction from '../../components/WhatsAppAction';
import { AuthContext } from '../../AuthContext';
import {
  INACTIVE_DISPATCH_STATUSES, UNDISPATCH_REASON, activeDispatches, checkUndispatch, restoreStatus, needsStatusRestore,
} from '../../lib/requirementUndispatch';
import DailyPendingDispatchReport from '../../components/requirements/DailyPendingDispatchReport';
import {
  confirmRequirementDispatch,
  updateDispatchTransporter
} from '../../lib/transporterDispatch';
import {
  isRequirementDispatched,
  resolveTransportDetails,
  filterRequirements,
  formatDisplayDate,
  formatDisplayPhone,
  buildCustomerLatestDispatchMap,
  resolveRequirementTransporter
} from '../../lib/dispatchedTransportSummary';
import MarkDispatchedModal from './MarkDispatchedModal';
import EditTransporterModal from './EditTransporterModal';
import ShareDispatchListModal from './ShareDispatchListModal';
import {
  getCanonicalRequirementItems,
  formatItemQtyAndWeight,
  formatCompatibleUnitTotals,
  getDistinctProductNames
} from '../../lib/canonicalRequirements';

// --- SL-DISPATCHED-TRANSPORT-SUMMARY-03: Transport Details Display ---
const TransportDetailsBox = ({ details, compact = false }) => {
  const truckIcon = <Truck size={16} style={{ color: '#F97316', flexShrink: 0 }} />;
  const phoneIcon = <Phone size={13} style={{ color: '#16A34A', flexShrink: 0 }} />;
  const calendarIcon = <Calendar size={13} style={{ color: '#2563EB', flexShrink: 0 }} />;

  const formatDateDisplay = (dateString) => {
    if (!dateString) return '-';
    try {
      const options = { day: '2-digit', month: 'short', year: 'numeric' };
      return new Date(dateString).toLocaleDateString('en-GB', options);
    } catch {
      return dateString;
    }
  };

  if (!details || !details.hasDetails) {
    return (
      <div className="transport-details-box" style={{
        marginTop: '10px',
        padding: compact ? '8px 10px' : '10px 14px',
        background: '#F8FAFC',
        border: '1px solid #E2E8F0',
        borderRadius: '8px',
        fontSize: '0.82rem',
        color: 'var(--text-secondary)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '3px' }}>
          {truckIcon} <span>Transport Details</span>
        </div>
        <div style={{ fontStyle: 'italic', color: '#94A3B8', fontSize: '0.8rem' }}>
          Transport details not available
        </div>
        {details?.dispatchDate && (
          <div style={{ marginTop: '3px', fontSize: '0.76rem', color: '#64748B' }}>
            Dispatch Date: {formatDateDisplay(details.dispatchDate)}
          </div>
        )}
      </div>
    );
  }

  const { transporterName, mobileNumber, dispatchDate } = details;

  return (
    <div className="transport-details-box" style={{
      marginTop: '10px',
      padding: compact ? '10px 12px' : '12px 14px',
      background: '#EFF6FF',
      border: '1.5px solid #BFDBFE',
      borderRadius: '8px',
      color: '#1E40AF',
      fontSize: '0.86rem',
      textAlign: 'left'
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '8px',
        borderBottom: '1px solid #DBEAFE',
        paddingBottom: '5px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: '#1D4ED8', fontSize: '0.88rem' }}>
          {truckIcon} <span>Transport Details</span>
        </div>
        {dispatchDate && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#2563EB', fontSize: '0.78rem', fontWeight: 600 }}>
            {calendarIcon} {formatDateDisplay(dispatchDate)}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        {/* Field 1: Transporter Name */}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: '#4B5563', fontSize: '0.8rem', minWidth: '82px' }}>Transporter:</span>
          <strong style={{ color: '#0F172A', fontSize: '0.92rem', fontWeight: 700 }}>
            {transporterName || 'Transport details not available'}
          </strong>
        </div>

        {/* Field 2: Mobile Number (Clickable Phone Link) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: '#4B5563', fontSize: '0.8rem', minWidth: '82px' }}>Mobile:</span>
          {mobileNumber ? (
            <a
              href={`tel:${mobileNumber}`}
              onClick={(e) => e.stopPropagation()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                color: '#15803D',
                background: '#DCFCE7',
                border: '1px solid #BBF7D0',
                padding: '2px 8px',
                borderRadius: '6px',
                fontWeight: 600,
                textDecoration: 'none',
                fontSize: '0.84rem'
              }}
              title="Click to call transporter"
            >
              {phoneIcon} <span>{mobileNumber}</span>
            </a>
          ) : (
            <span style={{ color: '#94A3B8', fontStyle: 'italic', fontSize: '0.8rem' }}>Not recorded</span>
          )}
        </div>

        {/* Field 3: Dispatch Date */}
        {dispatchDate && (
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ color: '#4B5563', fontSize: '0.8rem', minWidth: '82px' }}>Dispatch Date:</span>
            <span style={{ color: '#334155', fontWeight: 500, fontSize: '0.85rem' }}>
              {formatDateDisplay(dispatchDate)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};


// --- SL-REQUIREMENTS-TRANSPORTER-COLUMN-01: Transporter (Last Used) Cell Component ---
const TransporterCell = ({ info, onEdit = null }) => {
  if (!info || !info.hasDetails) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Truck size={14} style={{ opacity: 0.45 }} />
          <span>{info?.fallbackMessage || (info?.isDispatched ? 'Transport details unavailable' : 'No transporter history')}</span>
        </div>
        {info?.isDispatched && info?.dispatchId && onEdit && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onEdit(); }}
            className="btn-icon"
            title="Edit transporter details"
            aria-label="Edit transporter details"
            style={{ padding: '4px', color: '#2563EB', flexShrink: 0 }}
          >
            <Edit size={13} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', minWidth: '220px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <div style={{
          width: '28px',
          height: '28px',
          borderRadius: '50%',
          backgroundColor: '#E8F5E9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0
        }}>
          <Truck size={14} style={{ color: '#16A34A' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <span style={{
              fontWeight: 600,
              fontSize: '0.88rem',
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}>
              {info.transporterName || 'Transporter'}
            </span>
            {info.isDispatched && info.dispatchId && onEdit && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onEdit(); }}
                className="btn-icon"
                title="Edit transporter details"
                aria-label="Edit transporter details"
                style={{ padding: '3px', color: '#2563EB', flexShrink: 0 }}
              >
                <Edit size={13} />
              </button>
            )}
          </div>
          {info.mobileNumber ? (
            <a
              href={`tel:${info.mobileNumber}`}
              onClick={(e) => e.stopPropagation()}
              style={{
                color: 'var(--text-secondary)',
                fontSize: '0.78rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                textDecoration: 'none',
                marginTop: '1px',
                width: 'fit-content'
              }}
              title={`Call ${info.transporterName || ''} at ${info.mobileNumber}`}
            >
              <Phone size={11} style={{ color: 'var(--text-secondary)' }} />
              <span>{formatDisplayPhone(info.mobileNumber)}</span>
            </a>
          ) : null}
        </div>
      </div>

      {/* For non-dispatched requirements: show small "Last used: DD MMM YYYY" pill badge */}
      {!info.isDispatched && info.date && (
        <div style={{
          background: '#F1F5F9',
          border: '1px solid #E2E8F0',
          borderRadius: '6px',
          padding: '2px 7px',
          fontSize: '0.70rem',
          color: '#475569',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          lineHeight: 1.25,
          flexShrink: 0
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 500, color: '#2563EB' }}>
            <Info size={10} /> Last used
          </div>
          <div style={{ fontWeight: 500, marginTop: '1px' }}>
            {formatDisplayDate(info.date)}
          </div>
        </div>
      )}
    </div>
  );
};

const ActionMenu = ({ req, openMenuId, setOpenMenuId, navigate, openCancelModal, openDeleteModal, openDispatchModal, openUndispatchModal, isAdmin, menuPosition }) => {
  const actualTotalRequired = req.requirement_items?.length > 0 ? req.requirement_items.reduce((acc, i) => acc + (i.quantity || 0), 0) : (req.required_quantity || req.quantity || 0);
  const actualPending = Math.max(0, actualTotalRequired - (req.total_dispatched_quantity || 0));
  const isDispatched = req.status === 'Dispatched' || req.dispatch_progress === 'Fully Dispatched' || (Number(req.total_dispatched_quantity) > 0 && actualPending === 0);
  
  if (openMenuId !== req.id) return null;
  return createPortal(
    <>
      <div style={{position: 'fixed', top:0, left:0, right:0, bottom:0, zIndex: 9998}} onClick={(e) => { e.stopPropagation(); setOpenMenuId(null); }} />
      <div style={{
        position: 'absolute', right: document.documentElement.clientWidth - menuPosition.right, top: menuPosition.top, background: '#fff', border: '1px solid #E5E7EB', 
        borderRadius: '6px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)', zIndex: 9999, minWidth: '180px', padding: '4px 0', textAlign: 'left'
      }}>
        <button onClick={() => { setOpenMenuId(null); navigate(`/requirements/${req.id}`); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--text-primary)'}}><ClipboardList size={14} /> View details</button>
        <button onClick={() => { setOpenMenuId(null); navigate(`/requirements/${req.id}/edit`); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--text-primary)'}}><Edit size={14} /> Edit requirement</button>
        {actualPending > 0 && req.status !== 'Closed' && !isDispatched ? (
          <button onClick={(e) => { setOpenMenuId(null); openDispatchModal(e, req); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--success)'}}><CheckCircle size={14} /> Mark as Dispatched</button>
        ) : (
          <button onClick={() => { setOpenMenuId(null); navigate(`/dispatches/list?requirement_id=${req.id}`); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--text-primary)'}}><ListIcon size={14} /> View Dispatches</button>
        )}
        {isDispatched && isAdmin && (
          <button onClick={(e) => { setOpenMenuId(null); openUndispatchModal(e, req); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--warning)'}}><Undo2 size={14} /> Mark as Not Dispatched</button>
        )}
        <hr style={{margin: '4px 0', border: 'none', borderTop: '1px solid #E5E7EB'}}/>
        <button onClick={(e) => { setOpenMenuId(null); openCancelModal(e, req); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--warning)'}}><XSquare size={14} /> Cancel requirement</button>
        <button onClick={(e) => { setOpenMenuId(null); openDeleteModal(e, req); }} style={{width: '100%', padding: '8px 16px', background: 'none', border: 'none', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--danger)'}}><Trash2 size={14} /> Delete permanently</button>
      </div>
    </>,
    document.body
  );
};

export default function RequirementList() {
  const { userProfile } = useContext(AuthContext);
  const navigate = useNavigate();
  const [requirements, setRequirements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [users, setUsers] = useState([]);
  
  // View Modes
  const [viewMode, setViewMode] = useState('customer'); // 'customer' | 'requirement' | 'daily_report'
  const [expandedCustomers, setExpandedCustomers] = useState(new Set());

  // Modal & Toast State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [reqToDelete, setReqToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [reqToCancel, setReqToCancel] = useState(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [reqToDispatch, setReqToDispatch] = useState(null);
  const [isDispatching, setIsDispatching] = useState(false);
  const [transporterOptions, setTransporterOptions] = useState([]);

  // CRM-DISPATCH-EDIT-01: Inline transporter edit modal state
  const [editTransporterModalOpen, setEditTransporterModalOpen] = useState(false);
  const [reqToEditTransporter, setReqToEditTransporter] = useState(null);
  const [isSavingTransporterEdit, setIsSavingTransporterEdit] = useState(false);

  const [reqToUndispatch, setReqToUndispatch] = useState(null);
  const [isUndispatching, setIsUndispatching] = useState(false);
  const [shareDispatchModalOpen, setShareDispatchModalOpen] = useState(false);
  const isAdmin = userProfile?.role === 'Admin';

  const [toast, setToast] = useState(null);
  const triggerRef = useRef(null);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState({ top: 0, right: 0 });

  // URL Params State
  const [searchParams, setSearchParams] = useSearchParams();
  
  const statusFilter = searchParams.get('status') || 'All Open';
  const searchQuery = searchParams.get('q') || '';
  const ownerFilter = searchParams.get('owner') || 'All Owners';
  const dateField = searchParams.get('dateField') || 'expected_date';
  const dateRange = searchParams.get('dateRange') || 'All Time';
  const startDate = searchParams.get('startDate') || '';
  const endDate = searchParams.get('endDate') || '';
  const includeCompleted = searchParams.get('includeCompleted') === 'true';

  useEffect(() => {
    fetchUsers();
  }, []);

  useEffect(() => {
    fetchRequirements();

    // Subscribe to real-time changes on requirements table
    const channel = supabase.channel('requirements_board_changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'requirements' }, (payload) => {
        // Refetch requirements when there is an insert/update/delete
        fetchRequirements();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [statusFilter, ownerFilter, dateField, dateRange, startDate, endDate, includeCompleted]);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Push filter changes to URL
  const updateFilter = (key, value) => {
    const newParams = new URLSearchParams(searchParams);
    if (value && value !== 'All Open' && value !== 'All Owners' && value !== 'All Time' && value !== 'expected_date' && value !== 'false') {
      newParams.set(key, value);
    } else {
      newParams.delete(key);
    }
    if (key === 'dateRange' && value !== 'Custom') {
      newParams.delete('startDate');
      newParams.delete('endDate');
    }
    setSearchParams(newParams);
  };

  const clearFilters = () => {
    setSearchParams(new URLSearchParams());
  };

  async function fetchUsers() {
    try {
      const { data } = await supabase.from('v_board_requirements').select('assigned_to, owner_email').not('assigned_to', 'is', null);
      if (data) {
        const uniqueUsers = [];
        const map = new Map();
        for (const item of data) {
          if (!map.has(item.assigned_to)) {
            map.set(item.assigned_to, true);
            uniqueUsers.push({ id: item.assigned_to, email: item.owner_email });
          }
        }
        setUsers(uniqueUsers);
      }
    } catch (err) {
      console.error("Could not fetch users", err);
    }
  }

  async function fetchRequirements() {
    setLoading(true);
    setError(null);
    try {
      let query = supabase
        .from('v_board_requirements')
        .select('*')
        .order('created_at', { ascending: false });

      if (statusFilter === 'Dispatched') {
        query = query.or('dispatch_progress.eq.Fully Dispatched,total_dispatched_quantity.gt.0,status.eq.Dispatched');
      } else if (statusFilter === 'Not Dispatched') {
        query = query.eq('dispatch_progress', 'Not Dispatched').eq('total_dispatched_quantity', 0).neq('status', 'Dispatched');
        if (!includeCompleted) {
          query = query.not('status', 'in', '(Closed,Fulfilled,Completed,Cancelled,Lost,Won)');
        }
      } else if (statusFilter === 'Overdue') {
        const today = new Date().toISOString().split('T')[0];
        query = query.lt('expected_date', today)
          .eq('is_pending', true)
          .not('status', 'in', '(Closed,Fulfilled,Completed,Cancelled,Lost,Won,Dispatched)')
          .neq('dispatch_progress', 'Fully Dispatched');
      } else if (statusFilter === 'All Open') {
        query = query.eq('is_pending', true)
          .not('status', 'in', '(Closed,Fulfilled,Completed,Cancelled,Lost,Won,Dispatched)')
          .neq('dispatch_progress', 'Fully Dispatched');
      } else {
        if (!includeCompleted) {
          query = query.not('status', 'in', '(Closed,Fulfilled,Completed,Cancelled,Lost,Won)');
        }
        if (statusFilter !== 'All') {
          query = query.eq('status', statusFilter);
        }
      }

      if (ownerFilter === 'My Requirements' && userProfile?.id) {
        query = query.eq('assigned_to', userProfile.id);
      } else if (ownerFilter === 'Unassigned') {
        query = query.is('assigned_to', null);
      } else if (ownerFilter !== 'All Owners') {
        query = query.eq('assigned_to', ownerFilter);
      }

      if (dateRange !== 'All Time') {
        const today = new Date();
        const pad = (n) => n.toString().padStart(2, '0');
        const formatDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        
        let startStr = null;
        let endStr = null;

        if (dateRange === 'Today') {
          startStr = formatDateStr(today);
          endStr = startStr;
        } else if (dateRange === 'Tomorrow') {
          const tmrw = new Date(today); tmrw.setDate(tmrw.getDate() + 1);
          startStr = formatDateStr(tmrw);
          endStr = startStr;
        } else if (dateRange === 'This Week') {
          const first = today.getDate() - today.getDay();
          startStr = formatDateStr(new Date(today.setDate(first)));
          endStr = formatDateStr(new Date(today.setDate(first + 6)));
        } else if (dateRange === 'Next 7 Days') {
          startStr = formatDateStr(today);
          const next = new Date(today); next.setDate(next.getDate() + 7);
          endStr = formatDateStr(next);
        } else if (dateRange === 'This Month') {
          startStr = formatDateStr(new Date(today.getFullYear(), today.getMonth(), 1));
          endStr = formatDateStr(new Date(today.getFullYear(), today.getMonth() + 1, 0));
        } else if (dateRange === 'Custom' && startDate && endDate) {
          startStr = startDate;
          endStr = endDate;
        } else if (dateRange === 'Overdue') {
          endStr = formatDateStr(today);
        }

        if (startStr && dateRange !== 'Overdue') query = query.gte(dateField, startStr);
        if (endStr && dateRange !== 'Overdue') query = query.lte(dateField, endStr);
        if (dateRange === 'Overdue') query = query.lt(dateField, endStr);
      }

      const { data, error } = await query;
      if (error) throw error;

      if (data && data.length > 0) {
        const reqIds = data.map(r => r.id);
        
        // 1. Fetch line items and active dispatch records in parallel chunks
        let allItems = [];
        let allDispatches = [];
        let itemsFetchFailed = false;
        const chunkSize = 100;
        
        for (let i = 0; i < reqIds.length; i += chunkSize) {
          const chunk = reqIds.slice(i, i + chunkSize);
          
          const [itemsRes, dispatchesRes] = await Promise.all([
            supabase
              .from('requirement_items')
              .select('*')
              .in('requirement_id', chunk),
            supabase
              .from('requirement_dispatches')
              .select('id, requirement_id, transporter_name, driver_mobile, dispatch_date, quantity, unit, status, created_at, updated_at')
              .in('requirement_id', chunk)
              .not('status', 'in', '("Cancelled","Voided","Deleted","Reversed")')
              .order('dispatch_date', { ascending: false })
              .order('created_at', { ascending: false })
          ]);
            
          if (itemsRes.error) {
            console.error("fetchRequirements: Error fetching requirement_items chunk:", itemsRes.error);
            itemsFetchFailed = true;
          }
          if (itemsRes.data) {
            allItems.push(...itemsRes.data);
          }

          if (dispatchesRes.data) {
            allDispatches.push(...dispatchesRes.data);
          }
        }
        
        // 2. Fetch transporter metadata map once for phone number fallback
        const metaMap = {};
        try {
          const { data: transMeta } = await supabase
            .from('transporter_metadata')
            .select('transporter_name, contact_number');
          if (transMeta) {
            transMeta.forEach(m => {
              if (m.transporter_name) metaMap[m.transporter_name] = m;
            });
          }
        } catch (mErr) {
          console.warn('Could not load transporter metadata:', mErr);
        }

        const itemsMap = {};
        allItems.forEach(item => {
          if (!itemsMap[item.requirement_id]) itemsMap[item.requirement_id] = [];
          itemsMap[item.requirement_id].push(item);
        });

        const dispatchesMap = {};
        allDispatches.forEach(d => {
          if (!dispatchesMap[d.requirement_id]) dispatchesMap[d.requirement_id] = [];
          dispatchesMap[d.requirement_id].push(d);
        });
        
        // 2b. Batch query customer dispatch history for customer-wise suggestions
        const partyIds = [...new Set(data.map(r => r.party_id).filter(Boolean))];
        let allCustomerDispatches = [];
        if (partyIds.length > 0) {
          for (let i = 0; i < partyIds.length; i += chunkSize) {
            const pChunk = partyIds.slice(i, i + chunkSize);
            try {
              const { data: cDisp, error: cErr } = await supabase
                .from('requirement_dispatches')
                .select('id, requirement_id, transporter_name, driver_mobile, dispatch_date, status, created_at, requirements!inner(id, party_id)')
                .in('requirements.party_id', pChunk)
                .not('status', 'in', '("Cancelled","Voided","Deleted","Reversed")')
                .order('dispatch_date', { ascending: false })
                .order('created_at', { ascending: false });
              if (!cErr && cDisp) {
                allCustomerDispatches.push(...cDisp);
              }
            } catch (cErr) {
              console.warn("Could not batch load customer dispatches:", cErr);
            }
          }
        }

        // Combine dispatches to build customer latest successful dispatch map
        const combinedDispatches = [...allDispatches, ...allCustomerDispatches];
        const customerDispatchMap = buildCustomerLatestDispatchMap(combinedDispatches, data, metaMap);

        data.forEach(req => {
          req.requirement_items = itemsMap[req.id] || [];
          req.items_fetch_failed = itemsFetchFailed && !itemsMap[req.id];

          // Associate dispatches and compute structured transport details
          const reqDispatches = dispatchesMap[req.id] || [];
          req.dispatches = reqDispatches;
          req.transport_details = resolveTransportDetails(reqDispatches, metaMap, req.latest_dispatch_date);

          // SL-REQUIREMENTS-TRANSPORTER-COLUMN-01: Resolve transporter info (suggested for pending, actual for dispatched)
          req.transporter_info = resolveRequirementTransporter(req, customerDispatchMap, metaMap);
        });
        
        if (itemsFetchFailed) {
          setError("Failed to load line items for some requirements. Displaying partial data.");
        }
      }

      setRequirements(data || []);
      
      // Auto-expand customers when viewing Dispatched or with overdue requirements
      if (data && data.length > 0) {
        const newExpanded = new Set();
        data.forEach(req => {
          if (statusFilter === 'Dispatched') {
            newExpanded.add(req.party_id || req.customer_name);
          } else {
            const actualTotalRequired = req.requirement_items?.length > 0 ? req.requirement_items.reduce((acc, i) => acc + (i.quantity || 0), 0) : (req.required_quantity || req.quantity || 0);
            const actualPending = Math.max(0, actualTotalRequired - (req.total_dispatched_quantity || 0));
            const isDispatched = isRequirementDispatched(req);
            const isActualPending = actualPending > 0 && !isDispatched;
            
            const isOverdue = req.expected_date && new Date(req.expected_date) < new Date(new Date().toDateString()) && isActualPending;
            if (isOverdue) {
              newExpanded.add(req.party_id || req.customer_name);
            }
          }
        });
        setExpandedCustomers(newExpanded);
      }

    } catch (err) {
      console.error("fetchRequirements caught error:", err);
      setError('Failed to load requirements. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const toggleExpand = (customerId) => {
    setExpandedCustomers(prev => {
      const next = new Set(prev);
      if (next.has(customerId)) next.delete(customerId);
      else next.add(customerId);
      return next;
    });
  };

  // --- Delete Flow ---
  const openDeleteModal = (e, req) => {
    e.preventDefault();
    e.stopPropagation();
    triggerRef.current = e.currentTarget;
    setReqToDelete(req);
    setDeleteModalOpen(true);
    setOpenMenuId(null);
  };

  const closeDeleteModal = () => {
    setDeleteModalOpen(false);
    setReqToDelete(null);
    if (triggerRef.current) triggerRef.current.focus();
  };

  const executeDelete = async () => {
    if (!reqToDelete) return;
    setIsDeleting(true);
    try {
      const { error } = await supabase.from('requirements').delete().eq('id', reqToDelete.id);
      if (error) throw error;
      
      if (userProfile?.id) {
        await supabase.from('activity_logs').insert([{
          actor_id: userProfile.id,
          module: 'Requirements',
          action_type: 'DELETED',
          entity_type: 'requirements',
          entity_id: reqToDelete.id,
          summary: `Deleted requirement for ${reqToDelete.product_type}`,
          metadata: {
            requirement_id: reqToDelete.id,
            product: reqToDelete.product_type,
            customer: reqToDelete.customer_name,
            party_id: reqToDelete.party_id,
            deleted_by_email: userProfile.email || 'Unknown'
          }
        }]);
      }
      
      setToast({ type: 'success', message: 'Requirement deleted successfully.' });
      setRequirements(prev => prev.filter(r => r.id !== reqToDelete.id));
      closeDeleteModal();
    } catch (err) {
      console.error("Delete Error:", err);
      setToast({ type: 'error', message: 'Could not delete requirement. Please try again.' });
    } finally {
      setIsDeleting(false);
    }
  };

  // --- Cancel Flow ---
  const openCancelModal = (e, req) => {
    e.preventDefault();
    e.stopPropagation();
    triggerRef.current = e.currentTarget;
    setReqToCancel(req);
    setCancelReason('');
    setCancelModalOpen(true);
    setOpenMenuId(null);
  };

  const closeCancelModal = () => {
    setCancelModalOpen(false);
    setReqToCancel(null);
    if (triggerRef.current) triggerRef.current.focus();
  };

  const executeCancel = async () => {
    if (!reqToCancel) return;
    setIsCancelling(true);
    try {
      const { error } = await supabase
        .from('requirements')
        .update({ status: 'Closed' })
        .eq('id', reqToCancel.id);
        
      if (error) throw error;
      
      setToast({ type: 'success', message: 'Requirement cancelled successfully.' });
      // If we are not including completed/cancelled, remove it from view
      if (!includeCompleted) {
        setRequirements(prev => prev.filter(r => r.id !== reqToCancel.id));
      } else {
        fetchRequirements(); // Reload to get updated view state
      }
      closeCancelModal();
    } catch (err) {
      console.error("Cancel Error:", err);
      setToast({ type: 'error', message: 'Could not cancel requirement. Please try again.' });
    } finally {
      setIsCancelling(false);
    }
  };

  // --- Transporter Options & Dispatch Flow ---
  const loadTransporterOptions = async () => {
    try {
      const { data, error } = await supabase
        .from('transporter_metadata')
        .select('transporter_name, contact_number, is_fraud')
        .eq('is_fraud', false)
        .order('transporter_name');
      if (!error && data) {
        setTransporterOptions(data);
      }
    } catch (err) {
      console.warn('Error fetching transporters:', err);
    }
  };

  const openDispatchModal = (e, reqOrId) => {
    e.preventDefault();
    e.stopPropagation();
    triggerRef.current = e.currentTarget;
    
    // Explicitly lookup the requirement by its unique ID to ensure we have the exact object
    const reqId = typeof reqOrId === 'string' ? reqOrId : reqOrId?.id;
    
    // Search in all groups if in customer view, otherwise search in flat requirements array
    let selected = null;
    if (viewMode === 'customer') {
      for (const group of groupedCustomers) {
        const found = group.requirements.find(r => r.id === reqId);
        if (found) {
          selected = found;
          break;
        }
      }
    } else {
      selected = requirements.find(r => r.id === reqId);
    }
    
    const targetReq = selected || (typeof reqOrId === 'object' ? reqOrId : null);
    setReqToDispatch(targetReq);
    loadTransporterOptions();
    setDispatchModalOpen(true);
    setOpenMenuId(null);
  };

  const closeDispatchModal = () => {
    setDispatchModalOpen(false);
    setReqToDispatch(null);
    if (triggerRef.current) triggerRef.current.focus();
  };

  const handleConfirmDispatch = async (sanitizedTransport, setModalError) => {
    if (!reqToDispatch) return;
    setIsDispatching(true);

    try {
      const { data: session } = await supabase.auth.getSession();

      const result = await confirmRequirementDispatch(supabase, {
        requirement: reqToDispatch,
        transporterName: sanitizedTransport.transporterName,
        mobileNumber: sanitizedTransport.mobileNumber,
        userProfile,
        sessionUser: session?.session?.user
      });

      setToast({
        type: 'success',
        message: `Requirement marked as dispatched via ${result.transporter.transporter_name}.`
      });

      // Update local state immediately so UI refreshes without delay
      setRequirements(prev => prev.map(r => {
        if (r.id === reqToDispatch.id) {
          return {
            ...r,
            status: 'Closed',
            dispatch_progress: 'Fully Dispatched',
            total_dispatched_quantity: reqToDispatch.required_quantity || reqToDispatch.quantity || 0,
            pending_quantity: 0,
            latest_dispatch_date: new Date().toISOString().split('T')[0]
          };
        }
        return r;
      }));

      closeDispatchModal();
      fetchRequirements();
    } catch (err) {
      console.error("Dispatch Error:", err);
      const errMsg = err.message || 'Could not mark as dispatched. Please try again.';
      if (typeof setModalError === 'function') {
        setModalError(errMsg);
      }
      setToast({ type: 'error', message: errMsg });
    } finally {
      setIsDispatching(false);
    }
  };

  // --- CRM-DISPATCH-EDIT-01: Inline Transporter Name & Mobile Edit Flow ---
  const openEditTransporterModal = (req) => {
    if (!req?.transporter_info?.dispatchId) return;
    setReqToEditTransporter(req);
    setEditTransporterModalOpen(true);
  };

  const closeEditTransporterModal = () => {
    if (isSavingTransporterEdit) return;
    setEditTransporterModalOpen(false);
    setReqToEditTransporter(null);
  };

  const handleSaveTransporterEdit = async (sanitizedTransport, setModalError) => {
    if (!reqToEditTransporter?.transporter_info?.dispatchId) return;
    setIsSavingTransporterEdit(true);
    try {
      const { data: session } = await supabase.auth.getSession();
      const result = await updateDispatchTransporter(supabase, {
        dispatchId: reqToEditTransporter.transporter_info.dispatchId,
        requirementId: reqToEditTransporter.id,
        transporterName: sanitizedTransport.transporterName,
        mobileNumber: sanitizedTransport.mobileNumber,
        expectedUpdatedAt: reqToEditTransporter.transporter_info.updatedAt || null,
        userProfile,
        sessionUser: session?.session?.user,
      });

      const updatedDispatch = result.dispatch;
      // Update ONLY the exact requirement/dispatch record in local state
      setRequirements(prev => prev.map(r => {
        if (r.id !== reqToEditTransporter.id) return r;
        const nextDispatches = (r.dispatches || []).map(d =>
          d.id === updatedDispatch.id ? { ...d, ...updatedDispatch } : d
        );
        return {
          ...r,
          dispatches: nextDispatches,
          transport_details: {
            ...(r.transport_details || {}),
            hasDetails: true,
            transporterName: updatedDispatch.transporter_name,
            mobileNumber: updatedDispatch.driver_mobile,
            dispatchId: updatedDispatch.id,
            updatedAt: updatedDispatch.updated_at || null,
          },
          transporter_info: {
            ...(r.transporter_info || {}),
            hasDetails: true,
            transporterName: updatedDispatch.transporter_name,
            mobileNumber: updatedDispatch.driver_mobile,
            dispatchId: updatedDispatch.id,
            updatedAt: updatedDispatch.updated_at || null,
          },
        };
      }));

      setToast({
        type: 'success',
        message: `Transporter updated to ${updatedDispatch.transporter_name} (${updatedDispatch.driver_mobile}).`,
      });
      setEditTransporterModalOpen(false);
      setReqToEditTransporter(null);
    } catch (err) {
      console.error('CRM-DISPATCH-EDIT-01 Update Error:', err);
      const errMsg = err?.message || 'Could not update transporter details. Please try again.';
      if (typeof setModalError === 'function') {
        setModalError(errMsg);
      }
      setToast({ type: 'error', message: errMsg });
    } finally {
      setIsSavingTransporterEdit(false);
    }
  };

  // --- Undispatch Flow (CRM-REQUIREMENT-UNDISPATCH-01): admin correction of a mistaken "Dispatched" ---
  const openUndispatchModal = (e, req) => {
    e.preventDefault();
    e.stopPropagation();
    triggerRef.current = e.currentTarget;
    setReqToUndispatch(req);
    setOpenMenuId(null);
  };

  const closeUndispatchModal = () => {
    setReqToUndispatch(null);
    if (triggerRef.current) triggerRef.current.focus();
  };

  const executeUndispatch = async () => {
    if (!reqToUndispatch || !isAdmin) return;
    setIsUndispatching(true);
    const req = reqToUndispatch;
    try {
      const { data: dispatches, error: dErr } = await supabase
        .from('requirement_dispatches')
        .select('id, status, return_quantity')
        .eq('requirement_id', req.id);
      if (dErr) throw dErr;
      const check = checkUndispatch(dispatches);
      if (!check.ok) throw new Error(check.reason);

      // 1. Cancel (not delete) the active dispatch records; the summary view excludes cancelled ones.
      const ids = activeDispatches(dispatches).map((d) => d.id);
      const { error: cErr } = await supabase
        .from('requirement_dispatches')
        .update({ status: 'Cancelled', cancellation_reason: UNDISPATCH_REASON })
        .in('id', ids)
        .not('status', 'in', `(${INACTIVE_DISPATCH_STATUSES.map((s) => `"${s}"`).join(',')})`);
      if (cErr) throw cErr;

      // 2. Reopen the requirement at the status it had before it was closed as dispatched.
      if (needsStatusRestore(req.status)) {
        const { data: history } = await supabase
          .from('requirement_status_history')
          .select('old_status, new_status, created_at')
          .eq('requirement_id', req.id);
        const restored = restoreStatus(history);
        const { error: sErr } = await supabase.from('requirements').update({ status: restored }).eq('id', req.id);
        if (sErr) throw new Error(`Dispatch cancelled, but the requirement status could not be restored: ${sErr.message}`);
        if (userProfile?.id) {
          await supabase.from('requirement_status_history').insert({
            requirement_id: req.id,
            old_status: req.status,
            new_status: restored,
            note: 'Marked as not dispatched from requirements list (dispatch status set by mistake).',
            changed_by: userProfile.id,
          });
        }
      }

      setToast({ type: 'success', message: 'Requirement marked as not dispatched.' });
      closeUndispatchModal();
      fetchRequirements();
    } catch (err) {
      console.error('Undispatch Error:', err);
      setToast({ type: 'error', message: err.message || 'Could not mark as not dispatched. Please try again.' });
    } finally {
      setIsUndispatching(false);
    }
  };

  const getProductName = (req) => {
    if (req.items_fetch_failed) return <span style={{color: 'var(--danger)', fontSize: '0.85rem'}}>Error loading items</span>;
    if (req.requirement_items?.length > 0) return req.requirement_items.map(i => i.product_name).join(', ');
    return req.product_type === 'General Requirement' ? '-' : (req.product_type || '-');
  };

  const getProductQuantity = (req) => {
    if (req.items_fetch_failed) return '-';
    if (req.requirement_items?.length > 0) return req.requirement_items.reduce((acc, i) => acc + (Number(i.quantity) || 0), 0);
    return req.product_type === 'General Requirement' ? '-' : (req.required_quantity || req.quantity || 0);
  };

  const getProductUnit = (req) => {
    if (req.items_fetch_failed) return '';
    if (req.requirement_items?.length > 0) return req.requirement_items[0].unit;
    return req.product_type === 'General Requirement' ? '' : (req.unit || 'Bags');
  };

  // --- Filtering (SL-DISPATCHED-TRANSPORT-SUMMARY-03) ---
  const filteredRequirements = filterRequirements(requirements, {
    statusFilter,
    dateRange,
    searchQuery,
    ownerFilter,
    includeCompleted,
    userProfileId: userProfile?.id
  });

    // --- Grouping for Customer View ---
  const groupedCustomers = [];
  if (viewMode === 'customer') {
    const map = new Map();
    filteredRequirements.forEach(req => {
      const pid = req.party_id || `unknown-${req.customer_name}`;
      if (!map.has(pid)) {
        map.set(pid, {
          party_id: req.party_id,
          customer_name: req.customer_name || 'Unknown Customer',
          customer_city: req.customer_city || '',
          customer_mobile: req.customer_mobile,
          customer_whatsapp: req.customer_whatsapp,
          requirements: [],
          active_items: [],
          total_qty_display: '',
          product_names: [],
          earliest_date: null,
          has_overdue: false,
          has_high_priority: false,
          owner_email: req.owner_email || 'Unassigned',
          products: new Set()
        });
      }
      const group = map.get(pid);
      group.requirements.push(req);
      
      const canonicalItems = getCanonicalRequirementItems(req);
      const actualTotalRequired = canonicalItems.reduce((acc, i) => acc + (i.quantity || 0), 0);
      const actualPending = Math.max(0, actualTotalRequired - (req.total_dispatched_quantity || 0));
      const isDispatched = req.status === 'Dispatched' || req.dispatch_progress === 'Fully Dispatched' || (Number(req.total_dispatched_quantity) > 0 && actualPending === 0);

      if (statusFilter === 'Dispatched') {
        group.active_items.push(...canonicalItems);
      } else if (!isDispatched && req.status !== 'Closed') {
        group.active_items.push(...canonicalItems);
      }

      canonicalItems.forEach(item => {
        if (item.product_name) group.products.add(item.product_name);
      });
      
      const isActualPending = actualPending > 0 && !['Closed', 'Fulfilled', 'Completed', 'Cancelled', 'Lost', 'Won', 'Dispatched'].includes(req.status) && !isDispatched;
      const isOverdue = req.expected_date && new Date(req.expected_date) < new Date(new Date().toDateString()) && isActualPending;
      if (isOverdue) group.has_overdue = true;
      if (req.priority === 'High' || req.priority === 'Urgent') group.has_high_priority = true;
      
      if (req.expected_date) {
        if (!group.earliest_date || new Date(req.expected_date) < new Date(group.earliest_date)) {
          group.earliest_date = req.expected_date;
        }
      }
    });

    map.forEach(group => {
      group.total_qty_display = formatCompatibleUnitTotals(group.active_items);
      group.product_names = getDistinctProductNames(group.active_items);
    });

    groupedCustomers.push(...Array.from(map.values()));
    
    groupedCustomers.sort((a, b) => {
      if (a.has_overdue !== b.has_overdue) return a.has_overdue ? -1 : 1;
      const todayStr = new Date().toDateString();
      const aDueToday = a.earliest_date && new Date(a.earliest_date).toDateString() === todayStr;
      const bDueToday = b.earliest_date && new Date(b.earliest_date).toDateString() === todayStr;
      if (aDueToday !== bDueToday) return aDueToday ? -1 : 1;
      if (a.has_high_priority !== b.has_high_priority) return a.has_high_priority ? -1 : 1;
      
      if (a.earliest_date && b.earliest_date) return new Date(a.earliest_date) - new Date(b.earliest_date);
      if (a.earliest_date) return -1;
      if (b.earliest_date) return 1;
      return 0;
    });
  }

  // --- Formatting Helpers ---
  const getStatusBadge = (status) => {
    if (status === 'Dispatched') return 'badge badge-dispatched';
    if (status === 'Identified' || status === 'New') return 'badge badge-dormant';
    if (status === 'Engaged' || status === 'Qualified') return 'badge badge-active';
    if (status === 'Commercial Intent' || status === 'Negotiation') return 'badge badge-warning';
    if (status === 'Won' || status === 'Fulfilled' || status === 'Completed' || status === 'Confirmed' || status === 'Closed') return 'badge badge-success';
    if (status === 'Lost' || status === 'Cancelled') return 'badge badge-danger';
    if (status === 'On Hold') return 'badge badge-neutral';
    return 'badge';
  };

  const formatRate = (rate) => {
    if (!rate) return '-';
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(rate);
  };

  const formatDate = (dateString) => {
    if (!dateString) return '-';
    const options = { day: '2-digit', month: 'short', year: 'numeric' };
    return new Date(dateString).toLocaleDateString('en-GB', options);
  };

  const getFriendlyDate = (dateString) => {
    if (!dateString) return 'No date';
    const date = new Date(dateString);
    const today = new Date();
    today.setHours(0,0,0,0);
    date.setHours(0,0,0,0);
    const diffTime = date - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays < 0) return 'Overdue';
    if (diffDays === 0) return 'Due today';
    if (diffDays === 1) return 'Due tomorrow';
    if (diffDays <= 7 && diffDays > 1) return `Due in ${diffDays} days`;
    
    return formatDate(dateString);
  };

  const getPriorityColor = (priority) => {
    if (priority === 'High' || priority === 'Urgent') return 'var(--danger)';
    if (priority === 'Normal') return 'var(--warning)';
    return 'var(--primary)'; // Low/Neutral
  };

  const activeFilterCount = Array.from(searchParams.keys()).length;

  return (
    <div className="animate-fade-in" style={{ paddingBottom: '4rem' }}>
      <div className="page-header" style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem'}}>
        <div>
          <h1 style={{margin: 0}}>Requirements Board</h1>
          <p className="text-secondary" style={{marginTop: '0.25rem'}}>
            {viewMode === 'daily_report' ? (
              <span>Daily Pending Dispatch Report • WhatsApp Sharing</span>
            ) : viewMode === 'customer' ? (
              <span>{groupedCustomers.length} customers • {filteredRequirements.length} {statusFilter === 'Dispatched' ? 'dispatched' : statusFilter === 'Not Dispatched' ? 'not dispatched' : includeCompleted || statusFilter === 'All' ? 'total' : 'active'} requirements</span>
            ) : (
              <span>Showing {filteredRequirements.length} {statusFilter === 'Dispatched' ? 'dispatched' : statusFilter === 'Not Dispatched' ? 'not dispatched' : includeCompleted || statusFilter === 'All' ? 'total' : 'active'} requirements</span>
            )}
          </p>
        </div>
        <div style={{display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap'}}>
          <div style={{display: 'flex', background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '8px', padding: '2px'}}>
            <button 
              onClick={() => setViewMode('customer')}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '6px', fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer',
                border: 'none', background: viewMode === 'customer' ? 'var(--primary)' : 'transparent', color: viewMode === 'customer' ? '#fff' : 'var(--text-secondary)'
              }}
            >
              <ListIcon size={14} /> Customer View
            </button>
            <button 
              onClick={() => setViewMode('requirement')}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '6px', fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer',
                border: 'none', background: viewMode === 'requirement' ? 'var(--primary)' : 'transparent', color: viewMode === 'requirement' ? '#fff' : 'var(--text-secondary)'
              }}
            >
              <LayoutGrid size={14} /> Flat List
            </button>
            <button 
              onClick={() => setViewMode('daily_report')}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '6px', fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer',
                border: 'none', background: viewMode === 'daily_report' ? 'var(--primary)' : 'transparent', color: viewMode === 'daily_report' ? '#fff' : 'var(--text-secondary)'
              }}
            >
              <FileText size={14} /> Daily Report
            </button>
          </div>
          <button 
            onClick={() => setShareDispatchModalOpen(true)}
            className="btn btn-secondary"
            title="Share consolidated dispatch list"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '8px',
              fontSize: '0.85rem',
              fontWeight: 600,
              border: '1.5px solid #10B981',
              background: '#ffffff',
              color: '#065F46',
              cursor: 'pointer',
              boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={e => { e.currentTarget.style.background = '#ECFDF5'; e.currentTarget.style.borderColor = '#059669'; }}
            onMouseLeave={e => { e.currentTarget.style.background = '#ffffff'; e.currentTarget.style.borderColor = '#10B981'; }}
          >
            <Share2 size={15} style={{ color: '#059669' }} /> Share Dispatch List
          </button>
          <Link to="/customers" className="btn btn-primary">
            <Plus size={16}/> Add Requirement
          </Link>
        </div>
      </div>

      {/* Quick Filter Chips */}
      <div style={{display: 'flex', gap: '0.5rem', marginBottom: '1rem', overflowX: 'auto', paddingBottom: '4px'}}>
        <button onClick={() => { clearFilters(); updateFilter('status', 'All Open'); }} className={`badge ${statusFilter === 'All Open' ? 'badge-primary' : 'badge-neutral'}`} style={{cursor: 'pointer'}}>All active</button>
        <button onClick={() => updateFilter('status', 'Overdue')} className={`badge ${statusFilter === 'Overdue' ? 'badge-danger' : 'badge-neutral'}`} style={{cursor: 'pointer'}}>Overdue</button>
        <button onClick={() => updateFilter('status', 'Dispatched')} className={`badge ${statusFilter === 'Dispatched' ? 'badge-dispatched' : 'badge-neutral'}`} style={{cursor: 'pointer'}}>Dispatched</button>
        <button onClick={() => updateFilter('dateRange', 'Today')} className={`badge ${dateRange === 'Today' ? 'badge-warning' : 'badge-neutral'}`} style={{cursor: 'pointer'}}>Due today</button>
        <button onClick={() => updateFilter('owner', 'My Requirements')} className={`badge ${ownerFilter === 'My Requirements' ? 'badge-primary' : 'badge-neutral'}`} style={{cursor: 'pointer'}}>My requirements</button>
      </div>

      {/* Filters Toolbar */}
      <div className="glass-panel" style={{display: 'flex', gap: '1rem', marginBottom: '2rem', flexWrap: 'wrap', padding: '1rem', alignItems: 'flex-end'}}>
        <div style={{flex: '1 1 200px', position: 'relative'}}>
          <label className="text-muted" style={{display: 'block', fontSize: '0.85rem', marginBottom: '0.25rem'}}>Search</label>
          <Search size={16} style={{position: 'absolute', left: '0.75rem', top: '2.25rem', color: 'var(--text-muted)'}} />
          <input 
            type="text" 
            placeholder="Customer, product, city..." 
            value={searchQuery}
            onChange={(e) => updateFilter('q', e.target.value)}
            style={{width: '100%', padding: '0.5rem 1rem 0.5rem 2.25rem', borderRadius: '4px', background: 'var(--bg-base)', border: '1px solid var(--border)'}}
          />
        </div>
        
        <div style={{flex: '1 1 150px'}}>
          <label className="text-muted" style={{display: 'block', fontSize: '0.85rem', marginBottom: '0.25rem'}}>Pipeline Stage</label>
          <select value={statusFilter} onChange={(e) => updateFilter('status', e.target.value)} style={{width: '100%', padding: '0.5rem', borderRadius: '4px', background: 'var(--bg-base)', border: '1px solid var(--border)'}}>
            <option value="All Open">Active Pipeline</option>
            <option value="Overdue">Overdue</option>
            <option value="Identified">Identified</option>
            <option value="Engaged">Engaged</option>
            <option value="Qualified">Qualified</option>
            <option value="Commercial Intent">Commercial Intent</option>
            <option value="Dispatched">Dispatched</option>
            <option value="Not Dispatched">Not Dispatched</option>
            <option value="On Hold">On Hold</option>
            <option value="All">All Statuses</option>
          </select>
        </div>

        <div style={{flex: '1 1 150px'}}>
          <label className="text-muted" style={{display: 'block', fontSize: '0.85rem', marginBottom: '0.25rem'}}>Date Range</label>
          <select value={dateRange} onChange={(e) => updateFilter('dateRange', e.target.value)} style={{width: '100%', padding: '0.5rem', borderRadius: '4px', background: 'var(--bg-base)', border: '1px solid var(--border)'}}>
            <option value="All Time">All Time</option>
            <option value="Today">Today</option>
            <option value="Tomorrow">Tomorrow</option>
            <option value="This Week">This Week</option>
            <option value="Next 7 Days">Next 7 Days</option>
            <option value="This Month">This Month</option>
            <option value="Overdue">Overdue</option>
            <option value="Custom">Custom Range</option>
          </select>
        </div>

        <div style={{flex: '1 1 150px'}}>
          <label className="text-muted" style={{display: 'block', fontSize: '0.85rem', marginBottom: '0.25rem'}}>Assigned Owner</label>
          <select value={ownerFilter} onChange={(e) => updateFilter('owner', e.target.value)} style={{width: '100%', padding: '0.5rem', borderRadius: '4px', background: 'var(--bg-base)', border: '1px solid var(--border)'}}>
            <option value="All Owners">All Owners</option>
            <option value="Unassigned">Unassigned</option>
            <option value="My Requirements">My Requirements</option>
            {users.map(u => (
              <option key={u.id} value={u.id}>{u.email?.split('@')[0] || 'Unknown'}</option>
            ))}
          </select>
        </div>
        
        <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem', paddingBottom: '0.5rem'}} className="text-muted">
          <input type="checkbox" checked={includeCompleted} onChange={(e) => updateFilter('includeCompleted', e.target.checked.toString())} />
          Include completed
        </label>

        {activeFilterCount > 0 && (
          <button className="btn cv-btn-subtle" onClick={clearFilters} style={{color: 'var(--danger)', marginBottom: '0.2rem'}}>
            <XCircle size={16}/> Clear
          </button>
        )}
      </div>

      {error ? (
        <div className="cv-panel" style={{ padding: '4rem 2rem', textAlign: 'center' }}>
          <AlertCircle size={48} className="text-danger" style={{ margin: '0 auto 1rem', opacity: 0.8 }} />
          <h3>{error}</h3>
          <button className="btn btn-primary" onClick={fetchRequirements}><RefreshCw size={16}/> Retry</button>
        </div>
      ) : loading ? (
        <div style={{padding: '3rem', textAlign: 'center'}} className="text-muted">Loading pipeline...</div>
      ) : viewMode === 'daily_report' ? (
        <DailyPendingDispatchReport 
          requirements={filteredRequirements} 
          loading={loading} 
          onRefresh={fetchRequirements} 
        />
      ) : filteredRequirements.length === 0 ? (
        <div className="glass-panel" style={{padding: '4rem', textAlign: 'center'}}>
          <ClipboardList size={48} className="text-secondary" style={{margin: '0 auto 1rem', opacity: 0.5}} />
          {ownerFilter === 'My Requirements' ? (
            <>
              <h3 style={{marginBottom: '0.5rem'}}>You have no requirements assigned to you.</h3>
              <p className="text-secondary">Active requirements from other users or channels exist, but none are currently assigned to you.</p>
            </>
          ) : (
            <>
              <h3 style={{marginBottom: '0.5rem'}}>Pipeline is clear</h3>
              <p className="text-secondary">No requirements match the selected filters.</p>
            </>
          )}
          {activeFilterCount > 0 && <button className="btn btn-secondary" style={{marginTop: '1rem'}} onClick={clearFilters}>Clear Filters</button>}
        </div>
      ) : viewMode === 'customer' ? (
        // CUSTOMER VIEW
        <div style={{display: 'flex', flexDirection: 'column', gap: '1rem'}}>
          {groupedCustomers.map(group => {
            const isExpanded = expandedCustomers.has(group.party_id || group.customer_name);
            const productDisplay = group.product_names?.length > 0
              ? group.product_names.join(', ')
              : (Array.from(group.products).join(', ') || '-');
            
            return (
              <div key={group.party_id || group.customer_name} className="glass-panel" style={{background: '#ffffff', borderRadius: '12px', border: group.has_overdue ? '1px solid var(--danger)' : '1px solid #E5E7EB', overflow: 'hidden'}}>
                
                {/* Collapsed Header Bar */}
                <div 
                  onClick={() => toggleExpand(group.party_id || group.customer_name)}
                  style={{padding: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', transition: 'background 0.2s'}}
                  onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(0,0,0,0.02)'}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                >
                  <div style={{flex: 1, display: 'flex', flexDirection: 'column', gap: '8px'}}>
                    <div style={{display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap'}}>
                      <h3 style={{margin: 0, fontSize: '1.15rem', color: 'var(--text-primary)'}}>{group.customer_name}</h3>
                      <span className="text-muted" style={{fontSize: '0.9rem'}}>{group.customer_city || 'Location N/A'}</span>
                      <span style={{background: '#F3F4F6', color: '#4B5563', padding: '2px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600}}>
                        {group.requirements.length} requirement{group.requirements.length !== 1 && 's'}
                      </span>
                    </div>
                    
                    <div style={{display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.9rem'}}>
                      {group.has_overdue && <span style={{color: 'var(--danger)', fontWeight: 600, fontSize: '0.8rem', padding: '2px 6px', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '4px'}}>OVERDUE</span>}
                      {group.has_high_priority && !group.has_overdue && <span style={{color: 'var(--warning)', fontWeight: 600, fontSize: '0.8rem', padding: '2px 6px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: '4px'}}>HIGH PRIORITY</span>}
                      {group.earliest_date && !group.has_overdue && !group.has_high_priority && (
                         <span style={{color: 'var(--primary)', fontWeight: 600, fontSize: '0.8rem', padding: '2px 6px', background: 'rgba(59, 130, 246, 0.1)', borderRadius: '4px', textTransform: 'uppercase'}}>
                           {getFriendlyDate(group.earliest_date)}
                         </span>
                      )}
                      <span style={{color: 'var(--text-primary)', fontWeight: 600}}>• {group.total_qty_display ? `${group.total_qty_display} total active qty` : '0 active qty'}</span>
                      <span className="text-muted">• Owner: {group.owner_email.split('@')[0]}</span>
                    </div>
                    
                    <div className="text-muted" style={{fontSize: '0.85rem'}}>
                      Products: <strong style={{color: 'var(--text-primary)'}}>{productDisplay}</strong>
                    </div>

                    {/* SL-DISPATCHED-TRANSPORT-SUMMARY-03: Transport Details Preview on Customer Card */}
                    {group.requirements.some(r => isRequirementDispatched(r)) && (
                      <div style={{
                        marginTop: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        fontSize: '0.82rem',
                        background: '#EFF6FF',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid #BFDBFE'
                      }}>
                        <strong style={{ color: '#1D4ED8', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <Truck size={15} style={{ color: '#F97316' }} /> Transport Details:
                        </strong>
                        {group.requirements.filter(r => isRequirementDispatched(r)).map((r, idx) => {
                          const td = r.transport_details;
                          if (!td || !td.hasDetails) return (
                            <span key={r.id || idx} style={{ fontStyle: 'italic', color: '#64748B' }}>
                              Transport details not available
                            </span>
                          );
                          return (
                            <span key={r.id || idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#1E3A8A' }}>
                              <span><strong>{td.transporterName}</strong></span>
                              {td.mobileNumber && (
                                <a
                                  href={`tel:${td.mobileNumber}`}
                                  onClick={e => e.stopPropagation()}
                                  style={{ color: '#15803D', fontWeight: 600, textDecoration: 'none', background: '#DCFCE7', border: '1px solid #BBF7D0', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                  title="Click to call transporter"
                                >
                                  <Phone size={12} /> {td.mobileNumber}
                                </a>
                              )}
                              {td.dispatchDate && <span style={{ color: '#2563EB', fontSize: '0.78rem' }}>({formatDate(td.dispatchDate)})</span>}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div style={{paddingLeft: '16px', color: 'var(--text-muted)'}}>
                    {isExpanded ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
                  </div>
                </div>

                {/* Expanded Requirements List */}
                {isExpanded && (
                  <div style={{borderTop: '1px solid #E5E7EB', padding: '16px 20px', background: 'rgba(249, 250, 251, 0.5)'}}>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px'}}>
                      <span className="text-muted" style={{fontSize: '0.85rem'}}>Showing {group.requirements.length} matching requirement(s)</span>
                      <div style={{display: 'flex', gap: '12px'}}>
                        {group.party_id && group.customer_mobile ? (
                           <>
                             <CallAction party={{id: group.party_id, mobile: group.customer_mobile}} onComplete={fetchRequirements} showLabel={false} />
                             <WhatsAppAction party={{id: group.party_id, whatsapp: group.customer_whatsapp, mobile: group.customer_mobile}} onComplete={fetchRequirements} />
                           </>
                        ) : (
                          <span className="text-muted" style={{fontSize: '0.85rem', display: 'flex', alignItems: 'center'}}>No valid phone number</span>
                        )}
                        <Link to={group.party_id ? `/requirements/new?party_id=${group.party_id}` : '/customers'} className="btn btn-secondary" style={{padding: '4px 12px', fontSize: '0.85rem'}}>
                          + Add requirement
                        </Link>
                      </div>
                    </div>
                    
                    {/* Desktop Table View */}
                    <div style={{overflowX: 'auto'}}>
                      <table style={{width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', textAlign: 'left'}}>
                        <thead>
                          <tr style={{borderBottom: '2px solid #E5E7EB', color: 'var(--text-muted)'}}>
                            <th style={{padding: '8px 12px', fontWeight: 600}}>Product</th>
                            <th style={{padding: '8px 12px', fontWeight: 600}}>Qty</th>
                            <th style={{padding: '8px 12px', fontWeight: 600}}>Target Rate</th>
                            <th style={{padding: '8px 12px', fontWeight: 600}}>Required By</th>
                            <th style={{padding: '8px 12px', fontWeight: 600}}>Stage</th>
                            <th style={{padding: '8px 12px', fontWeight: 600, background: '#ECFDF5', color: '#166534', borderRadius: '4px 4px 0 0'}}>Transporter (Last Used)</th>
                            <th style={{padding: '8px 12px', fontWeight: 600}}>Priority</th>
                            <th style={{padding: '8px 12px', fontWeight: 600, textAlign: 'right'}}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.requirements.map(req => {
                            const canonicalItems = getCanonicalRequirementItems(req);
                            const actualTotalRequired = canonicalItems.reduce((acc, i) => acc + (i.quantity || 0), 0);
                            const actualPending = Math.max(0, actualTotalRequired - (req.total_dispatched_quantity || 0));
                            const isDispatched = req.status === 'Dispatched' || req.dispatch_progress === 'Fully Dispatched' || (Number(req.total_dispatched_quantity) > 0 && actualPending === 0);
                            const isActualPending = actualPending > 0 && !['Closed', 'Fulfilled', 'Completed', 'Cancelled', 'Lost', 'Won', 'Dispatched'].includes(req.status) && !isDispatched;
                            const isReqOverdue = req.expected_date && new Date(req.expected_date) < new Date(new Date().toDateString()) && isActualPending;
                            const isPartiallyDispatched = (Number(req.total_dispatched_quantity) > 0 && actualPending > 0);
                            const rowCount = Math.max(1, canonicalItems.length);

                            return canonicalItems.map((item, itemIdx) => {
                              const isFirstItem = itemIdx === 0;
                              const isLastItem = itemIdx === rowCount - 1;
                              const itemFormatted = formatItemQtyAndWeight(item);

                              return (
                                <tr 
                                  key={`${req.id}-${item.id || itemIdx}`} 
                                  style={{
                                    borderBottom: isLastItem ? '2px solid #E5E7EB' : '1px dashed #E2E8F0', 
                                    transition: 'background 0.2s', 
                                    cursor: 'default',
                                    background: isDispatched ? 'rgba(59, 130, 246, 0.04)' : 'transparent'
                                  }} 
                                  onMouseEnter={e => e.currentTarget.style.background = isDispatched ? 'rgba(59, 130, 246, 0.08)' : '#F3F4F6'} 
                                  onMouseLeave={e => e.currentTarget.style.background = isDispatched ? 'rgba(59, 130, 246, 0.04)' : 'transparent'}
                                >
                                  {/* Product Name */}
                                  <td style={{padding: '10px 12px', verticalAlign: 'top'}}>
                                    {isFirstItem ? (
                                      <Link to={`/requirements/${req.id}`} style={{color: 'var(--primary)', fontWeight: 600, textDecoration: 'none'}}>
                                        {req.demand_ref ? <span style={{display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)'}}>{req.demand_ref}</span> : null}
                                        <span>{item.product_name}</span>
                                        {item.category && item.category !== 'Pallet' && (
                                          <span style={{marginLeft: '6px', fontSize: '0.72rem', background: '#F1F5F9', color: '#475569', padding: '1px 6px', borderRadius: '4px', fontWeight: 500}}>
                                            {item.category}
                                          </span>
                                        )}
                                      </Link>
                                    ) : (
                                      <div style={{paddingLeft: '8px', borderLeft: '2px solid #CBD5E1', display: 'flex', alignItems: 'center', gap: '6px'}}>
                                        <span style={{fontWeight: 600, color: 'var(--text-primary)'}}>{item.product_name}</span>
                                        {item.category && item.category !== 'Pallet' && (
                                          <span style={{fontSize: '0.72rem', background: '#F1F5F9', color: '#475569', padding: '1px 6px', borderRadius: '4px', fontWeight: 500}}>
                                            {item.category}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>

                                  {/* Qty & Packaging Weight */}
                                  <td style={{padding: '10px 12px', verticalAlign: 'top', fontWeight: 500}}>
                                    <div style={{fontWeight: 600, color: 'var(--text-primary)'}}>{itemFormatted.primary}</div>
                                    {itemFormatted.weightSub && (
                                      <div style={{fontSize: '0.74rem', color: '#64748B', marginTop: '1px'}}>
                                        {itemFormatted.weightSub}
                                      </div>
                                    )}
                                    {isFirstItem && isPartiallyDispatched && !isDispatched && (
                                      <div style={{fontSize: '0.72rem', color: '#065F46', marginTop: '3px'}}>
                                        Disp: {req.total_dispatched_quantity} | Pend: {actualPending}
                                      </div>
                                    )}
                                  </td>

                                  {/* Requirement-level columns spanned across rows */}
                                  {isFirstItem && (
                                    <>
                                      <td rowSpan={rowCount} style={{padding: '10px 12px', verticalAlign: 'top'}}>
                                        {formatRate(req.expected_rate)}
                                      </td>
                                      <td rowSpan={rowCount} style={{padding: '10px 12px', verticalAlign: 'top', color: isReqOverdue ? 'var(--danger)' : 'inherit', fontWeight: isReqOverdue ? 600 : 400}}>
                                        {isDispatched ? formatDate(req.expected_date) : getFriendlyDate(req.expected_date)}
                                      </td>
                                      <td rowSpan={rowCount} style={{padding: '10px 12px', verticalAlign: 'top'}}>
                                        {isDispatched ? (
                                          <div style={{display: 'flex', flexDirection: 'column', gap: '3px'}}>
                                            <span className="badge badge-dispatched" style={{fontSize: '0.75rem', padding: '3px 8px', width: 'fit-content'}}>
                                              DISPATCHED
                                            </span>
                                            {(req.transporter_info?.date || req.latest_dispatch_date) && (
                                              <div style={{fontSize: '0.74rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px'}}>
                                                <Calendar size={12} /> {formatDisplayDate(req.transporter_info?.date || req.latest_dispatch_date)}
                                              </div>
                                            )}
                                            <div style={{fontSize: '0.74rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px'}}>
                                              <Package size={12} /> {formatCompatibleUnitTotals(canonicalItems)}
                                            </div>
                                          </div>
                                        ) : (
                                          <span className={getStatusBadge(req.status)} style={{fontSize: '0.75rem', padding: '3px 8px'}}>
                                            {req.status}
                                          </span>
                                        )}
                                      </td>
                                      <td rowSpan={rowCount} style={{padding: '10px 12px', verticalAlign: 'top'}}>
                                        <TransporterCell info={req.transporter_info} onEdit={() => openEditTransporterModal(req)} />
                                      </td>
                                      <td rowSpan={rowCount} style={{padding: '10px 12px', verticalAlign: 'top'}}>
                                        <div style={{display: 'flex', alignItems: 'center', gap: '6px'}}>
                                          <div style={{width: '8px', height: '8px', borderRadius: '50%', backgroundColor: getPriorityColor(req.priority)}}></div>
                                          {req.priority || 'Normal'}
                                        </div>
                                      </td>
                                      <td rowSpan={rowCount} style={{padding: '10px 12px', verticalAlign: 'top', textAlign: 'right'}}>
                                        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px'}}>
                                          <button onClick={() => navigate(`/requirements/${req.id}/edit`)} className="btn-icon" title="Edit requirement" style={{padding: '6px', color: 'var(--text-muted)'}}>
                                            <Edit size={16}/>
                                          </button>
                                          <button onClick={(e) => openDeleteModal(e, req)} className="btn-icon" title="Delete requirement" style={{padding: '6px', color: 'var(--danger)'}}>
                                            <Trash2 size={16}/>
                                          </button>
                                          
                                          {/* Action Dropdown Menu */}
                                          <div style={{position: 'relative'}}>
                                            <button 
                                              type="button"
                                              onClick={(e) => { 
                                                e.stopPropagation(); 
                                                if (openMenuId === req.id) {
                                                  setOpenMenuId(null);
                                                } else {
                                                  const rect = e.currentTarget.getBoundingClientRect();
                                                  setMenuPosition({ top: rect.bottom + window.scrollY, right: rect.right });
                                                  setOpenMenuId(req.id);
                                                }
                                              }}
                                              className="btn-icon"
                                              style={{padding: '6px', color: 'var(--text-muted)'}}
                                              aria-label="More actions"
                                            >
                                              <MoreVertical size={16} />
                                            </button>
                                            <ActionMenu 
                                              req={req} openMenuId={openMenuId} setOpenMenuId={setOpenMenuId} 
                                              navigate={navigate} openCancelModal={openCancelModal} openDeleteModal={openDeleteModal} 
                                              openDispatchModal={openDispatchModal} openUndispatchModal={openUndispatchModal} isAdmin={isAdmin} menuPosition={menuPosition}
                                            />
                                          </div>
                                        </div>
                                      </td>
                                    </>
                                  )}
                                </tr>
                              );
                            });
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        // REQUIREMENT VIEW (FLAT LIST) - Keeping the previous layout design for flat view
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.5rem'}}>
          {filteredRequirements.map(req => {
            const actualTotalRequired = req.requirement_items?.length > 0 ? req.requirement_items.reduce((acc, i) => acc + (i.quantity || 0), 0) : (req.required_quantity || req.quantity || 0);
            const actualPending = Math.max(0, actualTotalRequired - (req.total_dispatched_quantity || 0));
            const isDispatched = req.status === 'Dispatched' || req.dispatch_progress === 'Fully Dispatched' || (Number(req.total_dispatched_quantity) > 0 && actualPending === 0);
            const isActualPending = actualPending > 0 && !['Closed', 'Fulfilled', 'Completed', 'Cancelled', 'Lost', 'Won', 'Dispatched'].includes(req.status) && !isDispatched;
            const isOverdue = req.expected_date && new Date(req.expected_date) < new Date(new Date().toDateString()) && isActualPending;
            const isPartiallyDispatched = (Number(req.total_dispatched_quantity) > 0 && actualPending > 0);
            
            return (
              <div 
                key={req.id} 
                className="glass-panel" 
                style={{
                  position: 'relative', display: 'flex', flexDirection: 'column', 
                  background: isDispatched ? 'rgba(59, 130, 246, 0.03)' : '#ffffff', 
                  borderRadius: '12px', padding: '20px', 
                  border: isDispatched ? '1.5px solid #93C5FD' : isOverdue ? '1px solid var(--danger)' : '1px solid #E5E7EB', 
                  boxShadow: isDispatched ? '0 4px 12px rgba(59, 130, 246, 0.08)' : undefined,
                  transition: 'transform 0.2s, box-shadow 0.2s',
                }}
              >
                {/* 1. Header */}
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px'}}>
                  <div style={{flex: 1, paddingRight: '12px'}}>
                    <div style={{fontWeight: 700, fontSize: '1.1rem', lineHeight: 1.3, marginBottom: '4px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', color: 'var(--text-primary)'}}>{req.customer_name}</div>
                    <div className="text-muted" style={{fontSize: '0.8rem'}}>{req.customer_city || 'Location N/A'} • {req.owner_email ? req.owner_email.split('@')[0] : 'Unassigned'}</div>
                  </div>
                  <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem'}}>
                    <span className={isDispatched ? 'badge badge-dispatched' : getStatusBadge(req.status)} style={{whiteSpace: 'nowrap'}}>{isDispatched ? 'Dispatched' : req.status}</span>
                    <button type="button" onClick={(e) => openDeleteModal(e, req)} className="btn-icon" title="Delete requirement" style={{padding: '4px', color: 'var(--danger)'}}>
                      <Trash2 size={18} />
                    </button>
                    <div style={{position: 'relative'}}>
                      <button 
                        type="button" 
                        onClick={(e) => { 
                          e.stopPropagation(); 
                          if (openMenuId === req.id) {
                            setOpenMenuId(null);
                          } else {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setMenuPosition({ top: rect.bottom + window.scrollY, right: rect.right });
                            setOpenMenuId(req.id);
                          }
                        }} 
                        className="btn-icon" 
                        style={{padding: '4px', color: 'var(--text-muted)'}}
                      >
                        <MoreVertical size={18} />
                      </button>
                      <ActionMenu 
                        req={req} openMenuId={openMenuId} setOpenMenuId={setOpenMenuId} 
                        navigate={navigate} openCancelModal={openCancelModal} openDeleteModal={openDeleteModal} 
                        openDispatchModal={openDispatchModal} openUndispatchModal={openUndispatchModal} isAdmin={isAdmin} menuPosition={menuPosition}
                      />
                    </div>
                  </div>
                </div>
                
                {/* 2. Main requirement summary */}
                {(() => {
                  const canonicalItems = getCanonicalRequirementItems(req);
                  const isMultiItem = canonicalItems.length > 1;
                  const singleItem = canonicalItems[0] || {};
                  const singleFormatted = formatItemQtyAndWeight(singleItem);

                  return (
                    <div style={{display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '16px'}}>
                      {/* Top Quantity & Reference */}
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                        <div style={{display: 'flex', alignItems: 'baseline', gap: '6px'}}>
                          <span style={{fontSize: '1.85rem', fontWeight: 700, lineHeight: 1, color: 'var(--text-primary)'}}>
                            {formatCompatibleUnitTotals(canonicalItems)}
                          </span>
                        </div>
                        <div style={{fontSize: '0.8rem', color: 'var(--text-muted)'}}>
                          {req.demand_ref || `REQ-${req.id.substring(0, 5).toUpperCase()}`}
                        </div>
                      </div>

                      {/* Product Information */}
                      {isMultiItem ? (
                        <div style={{marginTop: '4px', border: '1px solid #E2E8F0', borderRadius: '8px', overflow: 'hidden', background: '#F8FAFC'}}>
                          <div style={{padding: '6px 10px', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748B', borderBottom: '1px solid #E2E8F0'}}>
                            Ordered Products ({canonicalItems.length})
                          </div>
                          {canonicalItems.map((item, idx) => {
                            const formatted = formatItemQtyAndWeight(item);
                            return (
                              <div 
                                key={idx} 
                                style={{
                                  display: 'flex', 
                                  justifyContent: 'space-between', 
                                  alignItems: 'center',
                                  padding: '7px 10px', 
                                  fontSize: '0.85rem', 
                                  borderBottom: idx < canonicalItems.length - 1 ? '1px solid #E2E8F0' : 'none',
                                  background: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'
                                }}
                              >
                                <div>
                                  <strong style={{color: 'var(--text-primary)'}}>{item.product_name}</strong>
                                  {item.category && item.category !== 'Pallet' && (
                                    <span style={{marginLeft: '6px', fontSize: '0.7rem', color: '#64748B'}}>({item.category})</span>
                                  )}
                                </div>
                                <div style={{textAlign: 'right'}}>
                                  <span style={{fontWeight: 600, color: '#0F172A'}}>{formatted.primary}</span>
                                  {formatted.weightSub && (
                                    <span style={{fontSize: '0.72rem', color: '#64748B', display: 'block'}}>{formatted.weightSub}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{marginTop: '2px'}}>
                          <div style={{fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary)'}}>
                            {singleItem.product_name || '-'}
                          </div>
                          {singleFormatted.weightSub && (
                            <div style={{fontSize: '0.78rem', color: '#64748B', marginTop: '2px'}}>
                              {singleFormatted.weightSub}
                            </div>
                          )}
                        </div>
                      )}

                      <div style={{marginTop: '4px'}}>
                         <span style={{display: 'inline-block', fontSize: '0.75rem', padding: '2px 8px', background: '#F3F4F6', color: '#4B5563', borderRadius: '4px', fontWeight: 500}}>
                           {req.intent_type || 'Product Interest'}
                         </span>
                      </div>
                      {/* Requirement Date */}
                      <div style={{ fontSize: '0.8rem', color: '#4B5563', marginTop: '2px' }}>
                        Requirement Date: <strong style={{ color: '#0F172A' }}>{formatDate(req.expected_date)}</strong>
                      </div>

                      {/* SL-REQUIREMENTS-TRANSPORTER-COLUMN-01: Transporter (Last Used) Section on Card */}
                      <div style={{
                        marginTop: '10px',
                        padding: '8px 12px',
                        background: isDispatched ? '#EFF6FF' : '#F9FAFB',
                        border: isDispatched ? '1px solid #BFDBFE' : '1px solid #E5E7EB',
                        borderRadius: '8px'
                      }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 600, color: isDispatched ? '#1E40AF' : '#166534', marginBottom: '3px' }}>
                          Transporter {req.transporter_info?.isSuggested ? '(Last Used)' : ''}
                        </div>
                        <TransporterCell info={req.transporter_info} onEdit={() => openEditTransporterModal(req)} />
                      </div>
                      {isPartiallyDispatched && !isDispatched && (
                        <div style={{ fontSize: '0.8rem', padding: '6px 10px', background: '#ECFDF5', borderRadius: '4px', border: '1px solid #D1FAE5', color: '#065F46', display: 'flex', justifyContent: 'space-between', marginTop: '8px' }}>
                          <span>Dispatched: {req.total_dispatched_quantity}</span>
                          <strong style={{color: '#B45309'}}>Pending: {actualPending}</strong>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 3. Commercial and timeline details */}
                <hr style={{border: 'none', borderTop: '1px solid #F0F1F3', margin: '0 0 16px 0'}} />
                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', marginBottom: '16px'}}>
                  <div style={{display: 'flex', flexDirection: 'column', gap: '4px'}}>
                    <span className="text-muted" style={{fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600}}>Target Rate</span>
                    <span style={{fontSize: '0.9rem', fontWeight: 500, color: 'var(--text-primary)'}}>{formatRate(req.expected_rate)}</span>
                  </div>
                  <div style={{display: 'flex', flexDirection: 'column', gap: '4px'}}>
                    <span className="text-muted" style={{fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600}}>Required By</span>
                    <span style={{fontSize: '0.9rem', fontWeight: 500, color: isOverdue ? 'var(--danger)' : 'var(--text-primary)'}}>{formatDate(req.expected_date)}</span>
                  </div>
                  <div style={{display: 'flex', flexDirection: 'column', gap: '4px'}}>
                    <span className="text-muted" style={{fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600}}>Priority</span>
                    <div style={{display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem', fontWeight: 500, color: 'var(--text-primary)'}}>
                      <div style={{width: '8px', height: '8px', borderRadius: '50%', backgroundColor: getPriorityColor(req.priority)}}></div>
                      {req.priority || 'Normal'}
                    </div>
                  </div>
                </div>

                {/* 4. Footer actions */}
                <hr style={{border: 'none', borderTop: '1px solid #F0F1F3', margin: 'auto 0 16px 0'}} />
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                  <div style={{display: 'flex', gap: '8px'}}>
                    <div onClick={e => { e.preventDefault(); e.stopPropagation(); }}>
                      {req.party_id && <CallAction party={{id: req.party_id, mobile: req.customer_mobile}} onComplete={fetchRequirements} showLabel={false} />}
                    </div>
                    <div onClick={e => { e.preventDefault(); e.stopPropagation(); }}>
                      {req.party_id && <WhatsAppAction party={{id: req.party_id, whatsapp: req.customer_whatsapp, mobile: req.customer_mobile}} onComplete={fetchRequirements} />}
                    </div>
                  </div>
                  <Link to={`/requirements/${req.id}`} className="btn btn-secondary" style={{padding: '6px 12px', fontSize: '0.85rem'}}>
                    View <ChevronRight size={14} />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {toast && (
        <div role="status" aria-live="polite" style={{ position: 'fixed', bottom: '1.5rem', right: '1.5rem', padding: '1rem 1.5rem', background: toast.type === 'success' ? 'var(--success)' : 'var(--danger)', color: '#fff', borderRadius: '6px', zIndex: 9999, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', fontWeight: 500, fontSize: '0.95rem'}}>
          {toast.message}
        </div>
      )}

      {/* Cancel Requirement Modal */}
      {cancelModalOpen && reqToCancel && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={closeCancelModal}>
          <div style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', maxWidth: '400px', width: '90%', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') closeCancelModal(); }} tabIndex={-1} ref={el => el && el.focus()}>
            <h3 style={{ margin: '0 0 1rem 0', color: 'var(--text-primary)', fontSize: '1.25rem' }}>Cancel this requirement?</h3>
            <div style={{ background: 'var(--bg-base)', padding: '1rem', borderRadius: '6px', marginBottom: '1rem', fontSize: '0.9rem' }}>
              <div><strong>Customer:</strong> {reqToCancel.customer_name}</div>
              <div style={{marginTop: '4px'}}><strong>Products & Quantities:</strong></div>
              {getCanonicalRequirementItems(reqToCancel).map((it, idx) => (
                <div key={idx} style={{paddingLeft: '8px', color: '#334155', fontSize: '0.85rem'}}>
                  • {it.product_name} – {formatItemQtyAndWeight(it).fullLabel}
                </div>
              ))}
              <div style={{marginTop: '4px'}}><strong>Required By:</strong> {formatDate(reqToCancel.expected_date)}</div>
            </div>
            <p style={{ margin: '0 0 1.5rem 0', color: 'var(--text-secondary)', lineHeight: 1.5, fontSize: '0.9rem' }}>
              This will cancel <strong>only this requirement</strong>. Other requirements for this customer will remain active.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button type="button" className="btn btn-secondary" onClick={closeCancelModal} disabled={isCancelling}>Keep requirement</button>
              <button type="button" className="btn btn-primary" style={{ background: 'var(--warning)', borderColor: 'var(--warning)', color: '#000' }} onClick={executeCancel} disabled={isCancelling}>
                {isCancelling ? 'Cancelling...' : 'Cancel requirement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteModalOpen && reqToDelete && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={closeDeleteModal}>
          <div style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', maxWidth: '400px', width: '90%', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') closeDeleteModal(); }} tabIndex={-1} ref={el => el && el.focus()}>
            <h3 style={{ margin: '0 0 1rem 0', color: 'var(--danger)', fontSize: '1.25rem' }}>Delete requirement?</h3>
            <div style={{ background: 'var(--bg-base)', padding: '1rem', borderRadius: '6px', marginBottom: '1rem', fontSize: '0.9rem' }}>
              <div><strong>Customer:</strong> {reqToDelete.customer_name}</div>
              <div style={{marginTop: '4px'}}><strong>Products & Quantities:</strong></div>
              {getCanonicalRequirementItems(reqToDelete).map((it, idx) => (
                <div key={idx} style={{paddingLeft: '8px', color: '#334155', fontSize: '0.85rem'}}>
                  • {it.product_name} – {formatItemQtyAndWeight(it).fullLabel}
                </div>
              ))}
            </div>
            <p style={{ margin: '0 0 1.5rem 0', color: 'var(--text-secondary)', lineHeight: 1.5, fontSize: '0.9rem' }}>
              This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button type="button" className="btn btn-secondary" onClick={closeDeleteModal} disabled={isDeleting}>Cancel</button>
              <button type="button" className="btn btn-primary" style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={executeDelete} disabled={isDeleting}>
                {isDeleting ? 'Deleting...' : 'Delete requirement'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Dispatch Modal */}
      {dispatchModalOpen && reqToDispatch && (
        <MarkDispatchedModal
          isOpen={dispatchModalOpen}
          req={reqToDispatch}
          onClose={closeDispatchModal}
          onConfirm={handleConfirmDispatch}
          isDispatching={isDispatching}
          transporterOptions={transporterOptions}
        />
      )}
      {/* Edit Transporter Modal (CRM-DISPATCH-EDIT-01) */}
      {editTransporterModalOpen && reqToEditTransporter && (
        <EditTransporterModal
          isOpen={editTransporterModalOpen}
          req={reqToEditTransporter}
          onClose={closeEditTransporterModal}
          onSave={handleSaveTransporterEdit}
          isSaving={isSavingTransporterEdit}
        />
      )}
      {/* Undispatch Modal */}
      {reqToUndispatch && createPortal(
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={closeUndispatchModal}>
          <div style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', maxWidth: '400px', width: '90%', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') closeUndispatchModal(); }} tabIndex={-1} ref={el => el && el.focus()}>
            <h3 style={{ margin: '0 0 1rem 0', color: 'var(--warning)', fontSize: '1.25rem' }}>Mark this requirement as not dispatched?</h3>
            <div style={{ background: 'var(--bg-base)', padding: '1rem', borderRadius: '6px', marginBottom: '1rem', fontSize: '0.9rem' }}>
              <div><strong>Customer:</strong> {reqToUndispatch.customer_name}</div>
              <div style={{marginTop: '4px'}}><strong>Products & Quantities:</strong></div>
              {getCanonicalRequirementItems(reqToUndispatch).map((it, idx) => (
                <div key={idx} style={{paddingLeft: '8px', color: '#334155', fontSize: '0.85rem'}}>
                  • {it.product_name} – {formatItemQtyAndWeight(it).fullLabel}
                </div>
              ))}
            </div>
            <p style={{ margin: '0 0 1.5rem 0', color: 'var(--text-secondary)', lineHeight: 1.5, fontSize: '0.9rem' }}>
              This will correct its dispatch status. The dispatch record is kept and marked cancelled.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button type="button" className="btn btn-secondary" onClick={closeUndispatchModal} disabled={isUndispatching}>Cancel</button>
              <button type="button" className="btn btn-primary" style={{ background: 'var(--warning)', borderColor: 'var(--warning)', color: '#fff' }} onClick={executeUndispatch} disabled={isUndispatching}>
                {isUndispatching ? 'Updating...' : 'Mark as Not Dispatched'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Share Dispatch List Modal */}
      {shareDispatchModalOpen && (
        <ShareDispatchListModal
          isOpen={shareDispatchModalOpen}
          onClose={() => setShareDispatchModalOpen(false)}
          requirements={filteredRequirements}
          statusFilter={statusFilter}
          includeCompleted={includeCompleted}
        />
      )}
    </div>
  );
}
