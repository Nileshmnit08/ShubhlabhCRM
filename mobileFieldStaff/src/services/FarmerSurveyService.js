import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { SyncService } from './SyncService';
import { buildFarmerSurveyPayload, SURVEY_STATUS } from '../utils/farmerSurvey';

const getDraftKey = (partyId) => `@farmer_survey_draft_${partyId}`;

export const FarmerSurveyService = {
  async loadLocalDraft(partyId) {
    if (!partyId) return null;
    try {
      const raw = await AsyncStorage.getItem(getDraftKey(partyId));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  async saveLocalDraft(partyId, draft) {
    if (!partyId) return;
    await AsyncStorage.setItem(getDraftKey(partyId), JSON.stringify(draft));
  },

  async clearLocalDraft(partyId) {
    if (!partyId) return;
    await AsyncStorage.removeItem(getDraftKey(partyId));
  },

  /**
   * Fetches server farmer profile and reconciles with any local unsynced draft
   * using timestamp conflict protection (newer local draft wins).
   */
  async fetchFarmerProfile(partyId) {
    if (!partyId) return null;
    const localDraft = await this.loadLocalDraft(partyId);
    let serverRow = null;

    try {
      const { data, error } = await supabase
        .from('crm_farmer_profiles')
        .select('*')
        .eq('party_id', partyId)
        .maybeSingle();
      if (!error && data) {
        serverRow = data;
      }
    } catch {
      // Offline or table not provisioned yet — fall back to local draft
    }

    if (localDraft && serverRow) {
      const localTs = Date.parse(localDraft.updated_at || 0);
      const serverTs = Date.parse(serverRow.updated_at || 0);
      if (localDraft.pendingSync || localTs > serverTs) {
        return localDraft;
      }
      return serverRow;
    }

    return localDraft || serverRow || null;
  },

  /**
   * Saves survey draft or completed submission locally first and enqueues
   * an idempotent upsert on party_id via SyncService.
   */
  async saveSurvey({ partyId, formData, staffId, status = SURVEY_STATUS.IN_PROGRESS, currentStep = 1, userId }) {
    const payload = buildFarmerSurveyPayload({
      partyId,
      formData,
      staffId,
      status,
      currentStep,
    });

    const localRecord = {
      ...payload,
      pendingSync: true,
    };
    await this.saveLocalDraft(partyId, localRecord);

    if (userId) {
      await SyncService.enqueueOperation('crm_farmer_profiles', payload, userId, 'upsert', 'party_id');
    }

    return localRecord;
  },

  /**
   * Loads approved products from existing master tables (never invents names).
   */
  async fetchApprovedProducts() {
    try {
      const { data: coreProds } = await supabase
        .from('products')
        .select('id, name')
        .eq('active', true)
        .order('name');
      if (coreProds && coreProds.length > 0) return coreProds;

      const { data: webProds } = await supabase
        .from('website_products')
        .select('id, name')
        .eq('status', 'published')
        .order('name');
      if (webProds && webProds.length > 0) return webProds;

      const { data: rmProds } = await supabase
        .from('raw_materials')
        .select('id, name_en, name_hi')
        .eq('active', true)
        .order('name_en');
      return (rmProds || []).map((r) => ({ id: r.id, name: r.name_hi ? `${r.name_hi} (${r.name_en})` : r.name_en }));
    } catch {
      return [];
    }
  },
};
