import fs from 'fs';
import { createClient } from '@supabase/supabase-js';

const envContent = fs.readFileSync('LabourHisaab/.env', 'utf8');
let url = '', key = '';
envContent.split('\n').forEach(l => {
  const line = l.trim();
  if (line.startsWith('EXPO_PUBLIC_SUPABASE_URL=')) url = line.replace('EXPO_PUBLIC_SUPABASE_URL=', '').trim();
  if (line.startsWith('EXPO_PUBLIC_SUPABASE_ANON_KEY=')) key = line.replace('EXPO_PUBLIC_SUPABASE_ANON_KEY=', '').trim();
});

const client = createClient(url, key);

async function check() {
  console.log('Connected to Supabase:', url);
  
  // 1. Contractors
  const { data: contractors, error: cErr } = await client.from('contractors').select('*');
  console.log('\n--- CONTRACTORS ---');
  if (cErr) console.error(cErr);
  else contractors.forEach(c => console.log(c.id, c.name));

  // 2. Labourers
  const { data: labourers, error: lErr } = await client.from('labourers').select('*').order('name');
  console.log('\n--- LABOURERS (' + (labourers?.length || 0) + ') ---');
  if (lErr) console.error(lErr);
  else labourers.forEach(l => console.log(l.id, l.local_id, l.name, 'active:', l.is_active));

  // 3. Work entries in Nov 2026
  const { data: entries, error: eErr } = await client.from('daily_work_entries')
    .select('*, labour_work_allocations(*)')
    .gte('work_date', '2026-11-01')
    .lte('work_date', '2026-11-30')
    .order('work_date');
  console.log('\n--- WORK ENTRIES NOV 2026 (' + (entries?.length || 0) + ') ---');
  if (eErr) console.error(eErr);
  else entries.forEach(e => {
    console.log(e.work_date, e.id, 'Amt:', e.calculated_labour_amount, 'Status:', e.approval_status, 'AllocsCount:', e.labour_work_allocations?.length);
    if (e.labour_work_allocations && e.labour_work_allocations.length > 0) {
      console.log('   Allocs:', e.labour_work_allocations.map(l => l.labourer_id + ':' + l.allocated_amount).join(', '));
    }
  });

  // 4. Contractor members
  const { data: members, error: mErr } = await client.from('contractor_members').select('*');
  console.log('\n--- CONTRACTOR MEMBERS (' + (members?.length || 0) + ') ---');
  if (mErr) console.error(mErr);
  else members.forEach(m => console.log(m.contractor_id, m.user_id, m.role));
}

check().catch(console.error);
