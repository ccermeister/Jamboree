import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  LayoutDashboard, Users, Receipt, HeartHandshake, Award,
  Banknote, FileCheck2, Landmark, FileBarChart2, Settings, ShieldAlert,
  Search, Plus, Printer, CheckCircle2, XCircle, AlertTriangle, Bell, Car, Clock3,
  Upload, Download, Menu, ChevronLeft, ChevronRight, Lock, Unlock, RefreshCw, Eye, FileText, X
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip
} from 'recharts';
import { QRCodeSVG } from 'qrcode.react';
import { formatPHP, numberToWordsPHP } from './lib/utils';
import {
  buildContingentExcelBuffer,
  buildParticipantLookupUrl,
  triggerExcelDownload,
} from './lib/contingentExcelExport';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import CashAdvanceManagement from './components/CashAdvanceManagement';
import ContingentEditModal from './components/ContingentEditModal';
import ExternalFundsManagement from './components/ExternalFundsManagement';
import FinancialReports from './components/FinancialReports';
import PalaroRegistration from './components/PalaroRegistration';
import StaffRegistration from './components/StaffRegistration';
import CashAvailableManagement from './components/CashAvailableManagement';
import SafeFromHarm from './components/SafeFromHarm';
import AccompanyingAdultCarPass from './components/AccompanyingAdultCarPass';
import {
  addSafeFromHarmName,
  createAccompanyingAdultCarPass,
  archiveRegistrationGroup,
  deleteStaffMember,
  deleteServiceTeamMember,
  deleteSafeFromHarmName,
  loadJamboreeData,
  registerPalaroParticipants,
  registerContingent,
  resetJamboreeRecords,
  saveStaffMembers,
  issueStaffCarPass,
  issueAccompanyingAdultCarPass,
  setAccompanyingAdultCarPassValidity,
  setAccompanyingAdultRestrictionExempt,
  setStaffCarPassDeactivated,
  saveServiceTeamMembers,
  updateStaffMember,
  updateServiceTeamMember,
  saveJamboreeStatus,
  saveRegistrationRates,
  savePalaroRates,
  saveTokenCategory,
  updatePalaroRegistrationGroup,
  updateRegistrationGroup,
  recordContingentPayments,
  writeAuditLog,
  searchRegistrationId,
} from './lib/jamboreeRepository';

const INITIAL_SETTINGS = {
  jamboreeName: '2026 Council-wide Scouts Jamboree',
  theme: 'Scouts: Building Resilient & Green Communities',
  venue: 'BSP Campsite, Brgy. Alubijid, Buenavista, Agusan del Norte',
  startDate: '2026-12-19',
  endDate: '2026-12-23',
  status: 'Active', // Draft | Active | Closed | Archived
};

const INITIAL_RATES = {
  'Kid Scouts': 500,
  'Kab Scouts': 500,
  'Boy Scouts': 500,
  'Senior Scouts': 500,
  'Rover Scouts': 500,
  'Unit Leader': 500,
};
const REGISTRATION_TEMPLATE_HEADERS = ['Full Name', 'Age', 'Gender', 'Section', 'School or Unit'];
const REGISTRATION_SECTIONS = Object.keys(INITIAL_RATES);
const INITIAL_PALARO_RATES = {
  'Kid Scouts': 200,
  'Kab Scouts': 200,
  'Kawan Leader': 200,
  'Langkay Leader': 200,
};

const INITIAL_GROUPS = [];

const INITIAL_PARTICIPANTS = [];

const INITIAL_CRVS = [];
const CRVS_PER_PAGE = 5;

const INITIAL_DONATIONS = [];

const INITIAL_TOKENS = [];

const INITIAL_ACCOUNTS = [
  { id: 'ACC-01', name: 'Council Petty Cash Vault', type: 'Cash on Hand', balance: 0 },
  { id: 'ACC-02', name: 'LandBank Butuan – BSP Council Trust', type: 'Bank Account', balance: 0 },
  { id: 'ACC-03', name: 'BSP Agusan Official GCash Merchant', type: 'E-Wallet', balance: 0 },
];

const INITIAL_ADVANCES = [];

const INITIAL_LIQUIDATIONS = [];

function RegistrationPieTooltip({ active, payload }) {
  const entry = payload?.[0]?.payload;
  if (!active || !entry) return null;

  return (
    <div className="max-w-64 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg">
      <div className="font-semibold text-slate-900">{entry.district || entry.name}</div>
      {entry.division && <div className="text-xs text-slate-500">{entry.division}</div>}
      <div className="mt-1 font-medium text-slate-700">{entry.value} participants</div>
      {entry.schools?.length > 0 && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Registered from</div>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
            {entry.schools.map((school) => (
              <li key={school.key} className="flex items-start justify-between gap-3">
                <span className="break-words text-slate-700">{school.name}</span>
                <span className="shrink-0 font-mono text-slate-600">{school.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(isSupabaseConfigured));
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState('');
  const [authError, setAuthError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [activeRole, setActiveRole] = useState('');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [displayNameModalOpen, setDisplayNameModalOpen] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [displayNameBusy, setDisplayNameBusy] = useState(false);
  const [idLookupQuery, setIdLookupQuery] = useState(
    () => new URLSearchParams(window.location.search).get('lookup') || '',
  );
  const [idLookupResults, setIdLookupResults] = useState(null);
  const [idLookupMessage, setIdLookupMessage] = useState('');
  const [idLookupBusy, setIdLookupBusy] = useState(false);
  const initialLookupHandled = useRef(false);
  const [adultPassLookupQuery, setAdultPassLookupQuery] = useState('');

  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const [rates, setRates] = useState(INITIAL_RATES);
  const [rateForm, setRateForm] = useState(INITIAL_RATES);
  const [groups, setGroups] = useState(INITIAL_GROUPS);
  const [participants, setParticipants] = useState(INITIAL_PARTICIPANTS);
  const [staffMembers, setStaffMembers] = useState([]);
  const [serviceTeamMembers, setServiceTeamMembers] = useState([]);
  const [accompanyingAdultCarPasses, setAccompanyingAdultCarPasses] = useState([]);
  const [safeFromHarmNames, setSafeFromHarmNames] = useState([]);
  const [registrationCollections, setRegistrationCollections] = useState(0);
  const [registrationPayments, setRegistrationPayments] = useState([]);
  const [palaroRates, setPalaroRates] = useState(INITIAL_PALARO_RATES);
  const [palaroRegistrations, setPalaroRegistrations] = useState([]);
  const [palaroRegistrationGroups, setPalaroRegistrationGroups] = useState([]);
  const [palaroCollections, setPalaroCollections] = useState(0);
  const [palaroRegistrationBusy, setPalaroRegistrationBusy] = useState(false);
  const [palaroGroupEditBusy, setPalaroGroupEditBusy] = useState(false);
  const [palaroRatesBusy, setPalaroRatesBusy] = useState(false);
  const [externalFunds, setExternalFunds] = useState([]);
  const [cashAvailableEntries, setCashAvailableEntries] = useState([]);
  const [participantHistory, setParticipantHistory] = useState([]);
  const [nextGroupNumber, setNextGroupNumber] = useState(1);
  const [crvs, setCrvs] = useState(INITIAL_CRVS);
  const [crvPage, setCrvPage] = useState(0);
  const [donations, setDonations] = useState(INITIAL_DONATIONS);
  const [tokens, setTokens] = useState(INITIAL_TOKENS);
  const [editingTokenId, setEditingTokenId] = useState(null);
  const [tokenDraft, setTokenDraft] = useState(null);
  const [accounts, setAccounts] = useState(INITIAL_ACCOUNTS);
  const [advances, setAdvances] = useState(INITIAL_ADVANCES);
  const [liquidations, setLiquidations] = useState(INITIAL_LIQUIDATIONS);
  const [cashAdvanceTransactions, setCashAdvanceTransactions] = useState([]);
  const [cashAdvanceReimbursements, setCashAdvanceReimbursements] = useState([]);
  const [cashAdvanceHistory, setCashAdvanceHistory] = useState([]);
  const [auditLogs, setAuditLogs] = useState([
    { id: 1, timestamp: '2026-11-14 08:30:12', actor: 'System Administrator', action: 'SYSTEM_INIT', details: 'Initialized 2026 Council-wide Scouts Jamboree workspace' },
  ]);

  // Modals & Interactive States
  const [selectedCrv, setSelectedCrv] = useState(null);
  const [viewingGroup, setViewingGroup] = useState(null);
  const [selectedRegistrationBreakdown, setSelectedRegistrationBreakdown] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [scoutSearchTerm, setScoutSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [editingGroup, setEditingGroup] = useState(null);
  const [groupEditBusy, setGroupEditBusy] = useState(false);
  const [archivingGroupId, setArchivingGroupId] = useState('');
  const [excelExportBusy, setExcelExportBusy] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [contingentPaymentDraft, setContingentPaymentDraft] = useState(null);
  const [contingentPaymentBusy, setContingentPaymentBusy] = useState(false);
  const receivableAutoOpened = useRef(false);
  const notificationCenterRef = useRef(null);

  // Registration Form
  const [regForm, setRegForm] = useState({
    division: '',
    district: '',
    school: '',
    bankReference: '',
    roster: [{ rowId: 1, fullName: '', age: '', sex: 'Male', category: 'Boy Scouts', school: '' }],
  });
  const [registrationConfirmation, setRegistrationConfirmation] = useState(null);
  const [registrationBusy, setRegistrationBusy] = useState(false);
  const [expandedGroupId, setExpandedGroupId] = useState(null);
  const [importNotice, setImportNotice] = useState('');
  const rosterFileInput = useRef(null);

  const isLocked = settings.status === 'Archived';

  const notify = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const refreshWorkspace = async (currentProfile = profile) => {
    if (!currentProfile) return;
    setWorkspaceError('');
    const data = await loadJamboreeData(currentProfile);
    setSettings(data.settings);
    setRates(data.rates);
    setRateForm(data.rates);
    setGroups(data.groups);
    setParticipants(data.participants);
    setStaffMembers(data.staffMembers);
    setServiceTeamMembers(data.serviceTeamMembers);
    setAccompanyingAdultCarPasses(data.accompanyingAdultCarPasses || []);
    setSafeFromHarmNames(data.safeFromHarmNames);
    setRegistrationCollections(data.registrationCollections);
    setRegistrationPayments(data.registrationPayments);
    setPalaroRates({ ...INITIAL_PALARO_RATES, ...data.palaroRates });
    setPalaroRegistrations(data.palaroRegistrations);
    setPalaroRegistrationGroups(data.palaroRegistrationGroups);
    setPalaroCollections(data.palaroCollections);
    setExternalFunds(data.externalFunds);
    setCashAvailableEntries(data.cashAvailableEntries);
    setParticipantHistory(data.participantHistory);
    setNextGroupNumber(data.nextGroupNumber);
    setCrvs(data.crvs);
    setDonations(data.donations);
    setTokens(data.tokens);
    setAccounts(data.accounts);
    setAdvances(data.advances);
    setLiquidations(data.liquidations);
    setCashAdvanceTransactions(data.cashAdvanceTransactions);
    setCashAdvanceReimbursements(data.cashAdvanceReimbursements);
    setCashAdvanceHistory(data.cashAdvanceHistory);
    setAuditLogs(data.auditLogs);
    return data;
  };

  const logAudit = async (action, details) => {
    if (!profile) return;
    try {
      await writeAuditLog({ actorId: profile.id, action, details });
      setAuditLogs((prev) => [
        { id: Date.now(), timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19), actor: profile.full_name, action, details },
        ...prev,
      ]);
    } catch (error) {
      console.error('Unable to write audit log:', error);
      notify(`The action completed, but its audit entry could not be saved: ${error.message}`, 'error');
    }
  };

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return undefined;
    }

    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthError('');
    });

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthError(error.message);
      setSession(data?.session || null);
      setAuthLoading(false);
    }).catch((error) => {
      if (!active) return;
      setAuthError(error.message);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session?.user?.id) {
      setProfile(null);
      setActiveRole('');
      setWorkspaceLoading(false);
      return undefined;
    }

    let active = true;
    setWorkspaceLoading(true);
    setWorkspaceError('');
    supabase
      .from('user_profiles')
      .select('id, full_name, email, role, is_active, can_self_approve_cash_advances')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) throw error;
        if (!data) throw new Error('Your account has no user profile. Ask a System Administrator to create one.');
        if (!data.is_active) throw new Error('This account is inactive. Ask a System Administrator for access.');
        setProfile(data);
        setActiveRole(data.role);
        await refreshWorkspace(data);
      })
      .catch((error) => {
        if (!active) return;
        console.error('Unable to load Supabase workspace:', error);
        setWorkspaceError(error.message || 'Unable to load the Supabase workspace.');
      })
      .finally(() => {
        if (active) setWorkspaceLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session]);

  const handleSignIn = async (event) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      setPassword('');
    } catch (error) {
      setAuthError(error.message || 'Unable to sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const performIdLookup = async (query) => {
    setIdLookupBusy(true);
    setIdLookupResults(null);
    setIdLookupMessage('');
    try {
      setIdLookupResults(await searchRegistrationId(query));
    } catch (error) {
      console.error('Unable to search registration ID:', error);
      setIdLookupMessage(`Unable to search right now: ${error.message}`);
    } finally {
      setIdLookupBusy(false);
    }
  };

  const handleIdLookup = async (event) => {
    event.preventDefault();
    const query = idLookupQuery.trim();
    if (!query) {
      setIdLookupResults(null);
      setIdLookupMessage('Enter an ID number to search.');
      return;
    }

    await performIdLookup(query);
  };

  useEffect(() => {
    const query = new URLSearchParams(window.location.search).get('lookup')?.trim();
    if (!isSupabaseConfigured || authLoading || !query || initialLookupHandled.current) return;

    if (!session) {
      initialLookupHandled.current = true;
      setIdLookupQuery(query);
      void performIdLookup(query);
      return;
    }

    if (workspaceLoading || !profile) return;

    initialLookupHandled.current = true;
    const normalizedQuery = query.toLocaleLowerCase();
    const matchesParticipant = participants.some(
      (participant) => participant.id.toLocaleLowerCase() === normalizedQuery,
    );
    const matchesStaffOrService =
      staffMembers.some((member) => member.idNumber.toLocaleLowerCase() === normalizedQuery) ||
      serviceTeamMembers.some((member) => member.idNumber.toLocaleLowerCase() === normalizedQuery);
    const matchesAdultPass = accompanyingAdultCarPasses.some(
      (adult) => adult.passCode.toLocaleLowerCase() === normalizedQuery,
    );

    if (matchesAdultPass) {
      setAdultPassLookupQuery(query);
      setActiveTab('adultCarPass');
      return;
    }

    if (matchesParticipant || !matchesStaffOrService) {
      setScoutSearchTerm(query);
      setActiveTab('scoutSearch');
    }
  }, [authLoading, session, workspaceLoading, profile, participants, staffMembers, serviceTeamMembers, accompanyingAdultCarPasses]);

  const handleStaffImport = async (members) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can import staff.');
    }
    const savedMembers = await saveStaffMembers(members);
    setStaffMembers((currentMembers) => {
      const membersById = new Map(currentMembers.map((member) => [member.idNumber, member]));
      savedMembers.forEach((member) => {
        membersById.set(member.id_number, {
          idNumber: member.id_number,
          fullName: member.full_name,
          designation: member.designation,
          carPassIssued: member.car_pass_issued,
          carPassDeactivated: member.car_pass_deactivated,
        });
      });
      return [...membersById.values()].sort((first, second) => first.fullName.localeCompare(second.fullName));
    });
    await logAudit('STAFF_ROSTER_IMPORT', `Imported or updated ${savedMembers.length} staff records`);
    return savedMembers.length;
  };

  const handleStaffUpdate = async (currentIdNumber, member) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can edit staff.');
    }
    const savedMember = await updateStaffMember(currentIdNumber, member);
    const updated = {
      idNumber: savedMember.id_number,
      fullName: savedMember.full_name,
      designation: savedMember.designation,
      carPassIssued: savedMember.car_pass_issued,
      carPassDeactivated: savedMember.car_pass_deactivated,
    };
    setStaffMembers((currentMembers) => currentMembers
      .map((current) => current.idNumber === currentIdNumber ? updated : current)
      .sort((first, second) => first.fullName.localeCompare(second.fullName)));
    await logAudit('STAFF_RECORD_UPDATE', `Updated staff record ${currentIdNumber} to ${updated.idNumber}`);
    return updated;
  };

  const handleStaffCarPassIssue = async (idNumber) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can issue staff car passes.');
    }

    const updatedMember = await issueStaffCarPass(idNumber);
    setStaffMembers((currentMembers) => currentMembers.map((member) => (
      member.idNumber === updatedMember.id_number
        ? {
          ...member,
          carPassIssued: updatedMember.car_pass_issued,
          carPassDeactivated: updatedMember.car_pass_deactivated,
        }
        : member
    )));
    await logAudit('STAFF_CAR_PASS_ISSUED', `Issued car pass to staff ${idNumber}`);
  };

  const handleStaffCarPassDeactivation = async (idNumber, isDeactivated) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can change staff car-pass status.');
    }

    const updatedMember = await setStaffCarPassDeactivated(idNumber, isDeactivated);
    setStaffMembers((currentMembers) => currentMembers.map((member) => (
      member.idNumber === updatedMember.id_number
        ? { ...member, carPassDeactivated: updatedMember.car_pass_deactivated }
        : member
    )));
    await logAudit(
      isDeactivated ? 'STAFF_CAR_PASS_DEACTIVATED' : 'STAFF_CAR_PASS_REACTIVATED',
      `${isDeactivated ? 'Deactivated' : 'Reactivated'} car pass for staff ${idNumber}`,
    );
  };

  const mapAccompanyingAdultPass = (pass) => ({
    id: pass.id,
    passCode: pass.pass_code,
    fullName: pass.full_name,
    contactNumber: pass.contact_number || '',
    vehiclePlate: pass.vehicle_plate,
    scoutParticipantCodes: pass.scout_participant_codes || [],
    carPassIssued: pass.car_pass_issued,
    restrictionExempt: pass.restriction_exempt,
    validFrom: pass.valid_from,
    validUntil: pass.valid_until,
    issuedAt: pass.issued_at,
  });

  const handleAccompanyingAdultCreate = async (details) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can register accompanying adults.');
    }
    const savedPass = await createAccompanyingAdultCarPass(details);
    const adultPass = mapAccompanyingAdultPass(savedPass);
    setAccompanyingAdultCarPasses((current) => [adultPass, ...current]);
    await logAudit('ACCOMPANYING_ADULT_REGISTERED', `Registered accompanying adult ${adultPass.passCode}`);
    return adultPass;
  };

  const handleAccompanyingAdultIssue = async (passId) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can issue adult car passes.');
    }
    const savedPass = await issueAccompanyingAdultCarPass(passId);
    const adultPass = mapAccompanyingAdultPass(savedPass);
    setAccompanyingAdultCarPasses((current) => current.map((pass) => pass.id === passId ? adultPass : pass));
    await logAudit('ACCOMPANYING_ADULT_CAR_PASS_ISSUED', `Issued car pass ${adultPass.passCode}`);
    return adultPass;
  };

  const handleAccompanyingAdultRestriction = async (passId, isExempt) => {
    if (activeRole !== 'System Administrator') {
      throw new Error('Only a System Administrator can lift or restore the adult car-pass time restriction.');
    }
    const savedPass = await setAccompanyingAdultRestrictionExempt(passId, isExempt);
    const adultPass = mapAccompanyingAdultPass(savedPass);
    setAccompanyingAdultCarPasses((current) => current.map((pass) => pass.id === passId ? adultPass : pass));
    await logAudit(
      isExempt ? 'ADULT_CAR_PASS_RESTRICTION_LIFTED' : 'ADULT_CAR_PASS_RESTRICTION_RESTORED',
      `${isExempt ? 'Lifted' : 'Restored'} time restriction for car pass ${adultPass.passCode}`,
    );
    return adultPass;
  };

  const handleAccompanyingAdultValidity = async (passId, validFrom, validUntil) => {
    if (activeRole !== 'System Administrator') {
      throw new Error('Only a System Administrator can change accompanying adult Car Pass validity hours.');
    }
    const savedPass = await setAccompanyingAdultCarPassValidity(passId, validFrom, validUntil);
    const adultPass = mapAccompanyingAdultPass(savedPass);
    setAccompanyingAdultCarPasses((current) => current.map((pass) => pass.id === passId ? adultPass : pass));
    await logAudit('ADULT_CAR_PASS_VALIDITY_UPDATED', `Updated validity hours for car pass ${adultPass.passCode}`);
    return adultPass;
  };

  const handleStaffDelete = async (idNumber) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can delete staff.');
    }
    await deleteStaffMember(idNumber);
    setStaffMembers((currentMembers) => currentMembers.filter((member) => member.idNumber !== idNumber));
    await logAudit('STAFF_RECORD_DELETE', `Deleted staff record ${idNumber}`);
  };

  const handleServiceTeamImport = async (members) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can import service team members.');
    }
    const savedMembers = await saveServiceTeamMembers(members);
    setServiceTeamMembers((currentMembers) => {
      const membersById = new Map(currentMembers.map((member) => [member.idNumber, member]));
      savedMembers.forEach((member) => {
        membersById.set(member.id_number, {
          idNumber: member.id_number,
          fullName: member.full_name,
          designation: member.designation,
        });
      });
      return [...membersById.values()].sort((first, second) => first.fullName.localeCompare(second.fullName));
    });
    await logAudit('SERVICE_TEAM_ROSTER_IMPORT', `Imported or updated ${savedMembers.length} service team records`);
    return savedMembers.length;
  };

  const handleServiceTeamUpdate = async (currentIdNumber, member) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can edit service team members.');
    }
    const savedMember = await updateServiceTeamMember(currentIdNumber, member);
    const updated = {
      idNumber: savedMember.id_number,
      fullName: savedMember.full_name,
      designation: savedMember.designation,
    };
    setServiceTeamMembers((currentMembers) => currentMembers
      .map((current) => current.idNumber === currentIdNumber ? updated : current)
      .sort((first, second) => first.fullName.localeCompare(second.fullName)));
    await logAudit('SERVICE_TEAM_RECORD_UPDATE', `Updated service team record ${currentIdNumber} to ${updated.idNumber}`);
    return updated;
  };

  const handleServiceTeamDelete = async (idNumber) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can delete service team members.');
    }
    await deleteServiceTeamMember(idNumber);
    setServiceTeamMembers((currentMembers) => currentMembers.filter((member) => member.idNumber !== idNumber));
    await logAudit('SERVICE_TEAM_RECORD_DELETE', `Deleted service team record ${idNumber}`);
  };

  const handleSafeFromHarmAdd = async (fullName) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can manage Safe From Harm names.');
    }
    const saved = await addSafeFromHarmName(fullName);
    setSafeFromHarmNames((current) => [
      ...current,
      { id: saved.id, fullName: saved.full_name },
    ].sort((first, second) => first.fullName.localeCompare(second.fullName)));
    await logAudit('SAFE_FROM_HARM_ADD', `Added "${fullName}" to the Safe From Harm roster`);
  };

  const handleSafeFromHarmDelete = async (id) => {
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      throw new Error('Only Registration Personnel or a System Administrator can manage Safe From Harm names.');
    }
    await deleteSafeFromHarmName(id);
    setSafeFromHarmNames((current) => current.filter((entry) => entry.id !== id));
    await logAudit('SAFE_FROM_HARM_REMOVE', `Removed Safe From Harm record ${id}`);
  };

  const handleSignOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(error.message);
      return;
    }
    setProfile(null);
    setActiveRole('');
  };

  const openDisplayNameModal = () => {
    setDisplayNameDraft(profile.full_name || '');
    setDisplayNameModalOpen(true);
  };

  const handleSaveDisplayName = async (event) => {
    event.preventDefault();
    const displayName = displayNameDraft.trim();
    if (!displayName) return notify('Enter a display name.', 'error');
    if (displayName.length > 80) return notify('Display name must be 80 characters or fewer.', 'error');

    setDisplayNameBusy(true);
    try {
      const { error } = await supabase.rpc('update_my_display_name', {
        p_display_name: displayName,
      });
      if (error) throw error;

      const previousName = profile.full_name;
      setProfile((current) => ({ ...current, full_name: displayName }));
      setDisplayNameModalOpen(false);
      notify('Display name updated.');

      try {
        await writeAuditLog({
          actorId: profile.id,
          action: 'UPDATE_DISPLAY_NAME',
          details: `Changed display name from "${previousName}" to "${displayName}".`,
        });
      } catch (auditError) {
        console.error('Unable to write display name audit entry:', auditError);
      }
    } catch (error) {
      console.error('Unable to update display name:', error);
      notify(error.message || 'Unable to update display name.', 'error');
    } finally {
      setDisplayNameBusy(false);
    }
  };

  const handleSystemReset = async () => {
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can reset system records.', 'error');
    }
    if (!window.confirm('Clear all registered scouts, cash advances, liquidations, donations, external funds, CRVs, tokens, and reset account balances to zero?')) {
      return;
    }

    try {
      await resetJamboreeRecords();
      await refreshWorkspace();
      setSelectedCrv(null);
      setSearchTerm('');
      setCategoryFilter('All');
      setExpandedGroupId(null);
      setRegistrationConfirmation(null);
      setImportNotice('');
      await logAudit('SYSTEM_RESET', 'Cleared system records and reset account balances to zero');
      notify('All system records were cleared and balances reset to zero.');
    } catch (error) {
      console.error('Unable to reset Supabase records:', error);
      notify(`Unable to reset records: ${error.message}`, 'error');
    }
  };

  // KPIs
  const metrics = useMemo(() => {
    const totalExpected = participants.reduce((s, p) => s + p.feeSnapshot, 0);
    const totalCollected = registrationCollections;
    const outstanding = participants.reduce(
      (sum, participant) => sum + Math.max(participant.feeSnapshot - participant.paidAmount, 0),
      0,
    );
    const totalDonations = donations.reduce((s, d) => s + d.amount, 0);
    const totalCash = accounts.reduce((s, a) => s + a.balance, 0);
    const releasedAdvances = advances
      .filter((a) => ['Approved', 'Released', 'Partially Liquidated', 'Fully Liquidated'].includes(a.status))
      .reduce((s, a) => s + a.amount, 0);
    const activeExternalFunds = externalFunds.filter((fund) => fund.status === 'active');
    const totalCouncilFunds = activeExternalFunds
      .filter((fund) => fund.fundType === 'Council Funds')
      .reduce((sum, fund) => sum + fund.amount, 0);
    const totalExternalDonationFunds = activeExternalFunds
      .filter((fund) => fund.fundType === 'Donation Funds')
      .reduce((sum, fund) => sum + fund.amount, 0);
    const palaroRegistrationAmount = palaroRegistrations
      .reduce((sum, participant) => sum + participant.fee, 0);
    const totalJamboreeFund = totalExpected + totalDonations + totalExternalDonationFunds + totalCouncilFunds + palaroRegistrationAmount;
    const verifiedCashAdvanceExpenses = cashAdvanceTransactions
      .filter((transaction) => transaction.type === 'Verified Expense')
      .reduce((sum, transaction) => sum + transaction.amount, 0);
    const releasedCashAdvances = cashAdvanceTransactions
      .filter((transaction) => transaction.type === 'Cash Advance Release')
      .reduce((sum, transaction) => sum + transaction.amount, 0);
    const returnedCashAdvances = cashAdvanceTransactions
      .filter((transaction) => transaction.type === 'Returned Cash')
      .reduce((sum, transaction) => sum + transaction.amount, 0);
    const totalUnliquidated = advances
      .filter((advance) => ['Open', 'Ongoing'].includes(advance.status))
      .reduce((sum, advance) => sum + advance.amount, 0);
    const totalScouts = participants.filter((participant) => participant.category !== 'Unit Leader').length;
    const totalLeaders = participants.length - totalScouts;
    const palaroScoutCount = palaroRegistrations
      .filter((participant) => ['Kid Scouts', 'Kab Scouts'].includes(participant.category))
      .length;
    return {
      totalParticipants: participants.length,
      totalScouts,
      totalLeaders,
      palaroScoutCount,
      palaroRegistrationAmount,
      totalExpected,
      totalCollected,
      outstanding,
      totalDonations,
      totalCouncilFunds,
      totalExternalDonationFunds,
      totalJamboreeFund,
      totalCash,
      releasedAdvances,
      releasedCashAdvances,
      returnedCashAdvances,
      totalUnliquidated,
      totalFundsAvailable: totalJamboreeFund - releasedCashAdvances + returnedCashAdvances,
      verifiedCashAdvanceExpenses,
    };
  }, [participants, palaroRegistrations, registrationCollections, donations, externalFunds, accounts, advances, cashAdvanceTransactions]);

  const canApproveAdvances = ['Finance Admin', 'System Administrator'].includes(activeRole);
  const canRecordContingentPayments = ['System Administrator', 'Registration Personnel', 'Collection Personnel'].includes(activeRole);
  const canViewNotifications = canApproveAdvances || canRecordContingentPayments;
  const pendingAdvanceApprovals = !isLocked && canApproveAdvances
    ? advances.filter((advance) => advance.status === 'Pending').length
    : 0;
  const contingentReceivables = useMemo(() => (
    groups
      .map((group) => {
        const groupParticipants = participants.filter((participant) => participant.groupId === group.id);
        const unpaidParticipants = groupParticipants.filter(
          (participant) => participant.feeSnapshot - participant.paidAmount > 0,
        );
        const totalFees = groupParticipants.reduce((sum, participant) => sum + participant.feeSnapshot, 0);
        const totalPaid = groupParticipants.reduce((sum, participant) => sum + participant.paidAmount, 0);
        const balance = unpaidParticipants.reduce(
          (sum, participant) => sum + Math.max(participant.feeSnapshot - participant.paidAmount, 0),
          0,
        );
        return {
          group,
          totalFees,
          totalPaid,
          balance,
          unpaidParticipants,
        };
      })
      .filter((entry) => entry.balance > 0)
  ), [groups, participants]);
  const totalNotifications = pendingAdvanceApprovals + contingentReceivables.length;

  useEffect(() => {
    if (!session?.user?.id) {
      receivableAutoOpened.current = false;
      setNotificationsOpen(false);
      return;
    }
    if (workspaceLoading || !profile || !canViewNotifications) return;

    if (contingentReceivables.length > 0 && !receivableAutoOpened.current) {
      receivableAutoOpened.current = true;
      setNotificationsOpen(true);
    } else if (contingentReceivables.length === 0) {
      receivableAutoOpened.current = false;
    }
  }, [session?.user?.id, workspaceLoading, profile, canViewNotifications, contingentReceivables.length]);

  useEffect(() => {
    if (!notificationsOpen) return undefined;

    const handlePointerDown = (event) => {
      if (notificationCenterRef.current && !notificationCenterRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setNotificationsOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notificationsOpen]);

  const closeViewingGroupModal = () => {
    if (contingentPaymentBusy) return;
    setViewingGroup(null);
    setContingentPaymentDraft(null);
  };

  const openContingentPaymentForm = (group, targetParticipants) => {
    const unpaid = targetParticipants.filter(
      (participant) => participant.feeSnapshot - participant.paidAmount > 0,
    );
    if (unpaid.length === 0) return;

    const maxPayable = Number(
      unpaid
        .reduce((sum, participant) => sum + Math.max(participant.feeSnapshot - participant.paidAmount, 0), 0)
        .toFixed(2),
    );
    setContingentPaymentDraft({
      groupId: group.id,
      groupRefNo: group.refNo,
      school: group.school,
      participants: unpaid,
      maxPayable,
      payableAmount: String(maxPayable),
      paymentMethod: 'Bank Transfer',
      referenceNumber: group.bankReference || '',
      remarks: '',
    });
  };

  const openContingentFromReceivable = (group, targetParticipants, { openPaymentForm = true } = {}) => {
    setNotificationsOpen(false);
    setActiveTab('registration');
    setMobileNavOpen(false);
    setExpandedGroupId(group.id);
    setViewingGroup(group);
    if (openPaymentForm && canRecordContingentPayments && !isLocked) {
      openContingentPaymentForm(group, targetParticipants);
    } else {
      setContingentPaymentDraft(null);
    }
  };

  const handleConfirmContingentPayment = async (event) => {
    event.preventDefault();
    if (!contingentPaymentDraft || contingentPaymentBusy) return;
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    if (!canRecordContingentPayments) {
      return notify('Access denied: only System Administrator, Registration Personnel, or Collection Personnel can record registration payments.', 'error');
    }

    const { groupRefNo, participants: unpaidParticipants, maxPayable, payableAmount, paymentMethod, referenceNumber, remarks } = contingentPaymentDraft;
    const parsedPayable = Number(payableAmount);
    if (!Number.isFinite(parsedPayable) || parsedPayable <= 0) {
      return notify('Enter a payable amount greater than zero.', 'error');
    }
    if (parsedPayable > maxPayable + 0.001) {
      return notify(`Payable amount cannot exceed ${formatPHP(maxPayable)}.`, 'error');
    }
    if (paymentMethod !== 'Cash' && !referenceNumber.trim()) {
      return notify('Enter a payment reference number for non-cash payments.', 'error');
    }

    setContingentPaymentBusy(true);
    try {
      const result = await recordContingentPayments({
        participantIds: unpaidParticipants.map((participant) => participant.dbId).filter(Boolean),
        payableAmount: parsedPayable,
        paymentMethod,
        referenceNumber,
        remarks,
        recordedBy: profile.id,
      });
      setContingentPaymentDraft(null);
      await logAudit(
        'REGISTRATION_PAYMENT',
        `Marked ${result.count} participant${result.count === 1 ? '' : 's'} paid in ${groupRefNo} (${formatPHP(result.totalPaid)} via ${paymentMethod}${referenceNumber.trim() ? `; ref ${referenceNumber.trim()}` : ''})`,
      );
      try {
        await refreshWorkspace();
      } catch (refreshError) {
        console.error('Payment was recorded, but workspace refresh failed:', refreshError);
        return notify(`Payment of ${formatPHP(result.totalPaid)} was saved for ${groupRefNo}, but the workspace could not refresh: ${refreshError.message}`, 'error');
      }
      notify(`Marked ${result.count} participant${result.count === 1 ? '' : 's'} in ${groupRefNo} paid (${formatPHP(result.totalPaid)}).`);
    } catch (error) {
      console.error('Unable to mark contingent payment as paid:', error);
      notify(`Unable to record payment: ${error.message}`, 'error');
    } finally {
      setContingentPaymentBusy(false);
    }
  };

  // Register a contingent and its roster together.
  const handleRegisterContingent = (event) => {
    event?.preventDefault();
    if (isLocked) return notify('Jamboree is Archived. Transactions are locked.', 'error');
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      return notify('Access Denied: Only Registration Personnel or System Admin can register.', 'error');
    }
    if (!regForm.division.trim() || !regForm.district.trim() || !regForm.school.trim()) {
      return notify('Division, district, and school or unit are required.', 'error');
    }
    if (regForm.roster.length === 0 || regForm.roster.some((member) =>
      !member.fullName.trim() || String(member.age).trim() === '' ||
      !Number.isInteger(Number(member.age)) || Number(member.age) < 0 || Number(member.age) > 120
    )) {
      return notify('Add at least one participant and provide each name and a valid age (0–120).', 'error');
    }
    if (!regForm.bankReference.trim()) {
      return notify('Enter the contingent bank transfer/deposit reference number.', 'error');
    }

    const regDate = new Date().toISOString().slice(0, 10);
    const groupNumber = nextGroupNumber;
    const group = {
      id: `GRP-${String(groupNumber).padStart(3, '0')}`,
      refNo: `AGU-${String(groupNumber).padStart(3, '0')}`,
      division: regForm.division.trim(),
      district: regForm.district.trim(),
      school: regForm.school.trim(),
      bankReference: regForm.bankReference.trim(),
      regDate,
      personnel: activeRole,
    };
    const newParticipants = regForm.roster.map((member, index) => ({
      id: `${group.refNo}-${String(index + 1).padStart(4, '0')}`,
      groupId: group.id,
      fullName: member.fullName.trim(),
      sex: member.sex,
      age: Number(member.age),
      school: member.school?.trim() || group.school,
      dob: null,
      category: member.category,
      division: group.division,
      district: group.district,
      regDate,
      feeSnapshot: rates[member.category] ?? 500,
      paidAmount: 0,
    }));

    const duplicateMatches = participantHistory.filter((participant) =>
      newParticipants.some((member) =>
        participant.fullName.toLowerCase().trim() === member.fullName.toLowerCase().trim()
      )
    );
    setRegistrationConfirmation({
      group,
      participants: newParticipants,
      duplicateMatches,
    });
  };

  const confirmContingentRegistration = async () => {
    if (!registrationConfirmation || registrationBusy) return;
    if (isLocked) {
      setRegistrationConfirmation(null);
      return notify('Jamboree is Archived. Transactions are locked.', 'error');
    }

    const { group, participants: newParticipants } = registrationConfirmation;
    if (!group.bankReference?.trim()) {
      return notify('Enter the contingent bank reference number before confirming.', 'error');
    }

    setRegistrationBusy(true);
    try {
      const createdGroup = await registerContingent({
        division: group.division,
        district: group.district,
        school: group.school,
        bankReference: group.bankReference,
        participants: newParticipants,
      });
      setRegistrationConfirmation(null);
      setRegForm({
        division: '',
        district: '',
        school: '',
        bankReference: '',
        roster: [{ rowId: 1, fullName: '', age: '', sex: 'Male', category: 'Boy Scouts', school: '' }],
      });
      setImportNotice('');
      const totalPaid = Number(createdGroup.total_paid);
      await logAudit('REGISTER_CONTINGENT', `Registered ${createdGroup.group_ref_no} (${group.school}) with ${newParticipants.length} participants`);
      await logAudit('REGISTRATION_PAYMENT', `Recorded ${formatPHP(totalPaid)} as paid by Bank Transfer; reference ${group.bankReference}`);
      try {
        await refreshWorkspace();
      } catch (error) {
        console.error('Registration was saved, but workspace refresh failed:', error);
        return notify(`Registration ${createdGroup.group_ref_no} was saved, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify(`Registered and marked ${newParticipants.length} participant${newParticipants.length === 1 ? '' : 's'} fully paid. No CRV is issued for registration.`);
    } catch (error) {
      console.error('Unable to register contingent in Supabase:', error);
      notify(`Registration was not saved: ${error.message}`, 'error');
    } finally {
      setRegistrationBusy(false);
    }
  };

  const saveContingentChanges = async (changes) => {
    if (!editingGroup) return;
    if (activeRole !== 'System Administrator') {
      return notify('Access denied: only a System Administrator can edit contingents.', 'error');
    }
    if (isLocked) return notify('Jamboree is Archived. Registrations are locked.', 'error');

    setGroupEditBusy(true);
    try {
      await updateRegistrationGroup({ groupId: editingGroup.id, ...changes });
      setEditingGroup(null);
      notify(`${editingGroup.refNo} updated.`);
      try {
        await refreshWorkspace();
      } catch (error) {
        console.error('Contingent was updated, but workspace refresh failed:', error);
        notify(`Changes were saved, but the workspace could not refresh: ${error.message}`, 'error');
      }
    } catch (error) {
      console.error('Unable to update contingent:', error);
      notify(`Contingent was not updated: ${error.message}`, 'error');
    } finally {
      setGroupEditBusy(false);
    }
  };

  const archiveContingent = async (group) => {
    if (activeRole !== 'System Administrator') {
      return notify('Access denied: only a System Administrator can archive contingents.', 'error');
    }
    if (isLocked) return notify('Jamboree is Archived. Registrations are locked.', 'error');
    const confirmed = window.confirm(
      `Cancel registration for ${group.refNo} (${group.school})? This removes it from active registrations and voids linked payments from registration and available-cash totals. Payment and CRV history will be preserved for audit.`
    );
    if (!confirmed) return;

    setArchivingGroupId(group.id);
    try {
      await archiveRegistrationGroup(group.id);
      setExpandedGroupId(null);
      notify(`${group.refNo} registration cancelled; linked payments were voided and audited.`);
      try {
        await refreshWorkspace();
      } catch (error) {
        console.error('Contingent was archived, but workspace refresh failed:', error);
        notify(`Contingent was archived, but the workspace could not refresh: ${error.message}`, 'error');
      }
    } catch (error) {
      console.error('Unable to archive contingent:', error);
      notify(`Contingent was not archived: ${error.message}`, 'error');
    } finally {
      setArchivingGroupId('');
    }
  };

  const downloadRegistrationTemplate = async (format) => {
    try {
      const XLSX = await import('xlsx');
      const worksheet = XLSX.utils.aoa_to_sheet([REGISTRATION_TEMPLATE_HEADERS]);
      if (format === 'xlsx') {
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Participants');
        XLSX.writeFile(workbook, 'jamboree-registration-template.xlsx');
        return;
      }

      const csv = XLSX.utils.sheet_to_csv(worksheet);
      const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'jamboree-registration-template.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      console.error('Unable to generate registration template:', error);
      notify('Unable to generate the registration template. Please try again.', 'error');
    }
  };

  const handleRosterFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportNotice('');

    if (isLocked || !['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      notify(isLocked ? 'Jamboree is Archived. Transactions are locked.' : 'Access Denied: Only Registration Personnel or System Admin can register.', 'error');
      event.target.value = '';
      return;
    }

    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setImportNotice('The selected file does not contain a worksheet.');
        return;
      }

      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], {
        header: 1,
        defval: '',
        raw: false,
        blankrows: false,
      });
      if (rows.length < 2) {
        setImportNotice('The file has no participant rows. Add rows below the header before uploading.');
        return;
      }

      const normalizeHeader = (value) => String(value).trim().toLowerCase().replace(/\s+/g, ' ');
      const headers = rows[0].map(normalizeHeader);
      const headerColumnIndexes = REGISTRATION_TEMPLATE_HEADERS.map((header) => headers.indexOf(normalizeHeader(header)));
      const missingHeaders = REGISTRATION_TEMPLATE_HEADERS
        .slice(0, 4)
        .filter((_, index) => headerColumnIndexes[index] === -1);
      const hasHeaders = missingHeaders.length === 0;
      const firstRow = rows[0];
      const firstRowAge = String(firstRow[1] ?? '').trim();
      const firstRowGender = String(firstRow[2] ?? '').trim().toLowerCase();
      const hasHeaderlessRoster = !hasHeaders &&
        firstRow.length >= 4 &&
        String(firstRow[0] ?? '').trim() &&
        firstRowAge !== '' &&
        Number.isInteger(Number(firstRowAge)) &&
        ['male', 'female'].includes(firstRowGender);
      if (!hasHeaders && !hasHeaderlessRoster) {
        setImportNotice(`Missing required column${missingHeaders.length > 1 ? 's' : ''}: ${missingHeaders.join(', ')}. Use the downloadable template.`);
        return;
      }

      const columnIndexes = hasHeaders
        ? headerColumnIndexes
        : REGISTRATION_TEMPLATE_HEADERS.map((_, index) => index);
      const normalizeSectionName = (value) => String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');
      const sectionsByName = new Map([
        ...REGISTRATION_SECTIONS.map((section) => [normalizeSectionName(section), section]),
        ['kid scout', 'Kid Scouts'],
        ['kab scout', 'Kab Scouts'],
        ['boy scout', 'Boy Scouts'],
        ['boy scouting', 'Boy Scouts'],
        ['senior scout', 'Senior Scouts'],
        ['senior scouting', 'Senior Scouts'],
        ['rover scout', 'Rover Scouts'],
        ['rover scouting', 'Rover Scouts'],
        ['unit leaders', 'Unit Leader'],
        ['adult leader', 'Unit Leader'],
        ['adult leaders', 'Unit Leader'],
      ]);
      const importedRoster = [];
      const rowErrors = [];
      (hasHeaders ? rows.slice(1) : rows).forEach((row, index) => {
        const [fullNameValue, ageValue, genderValue, sectionValue, schoolValue] = columnIndexes.map((columnIndex) => row[columnIndex]);
        const fullName = String(fullNameValue ?? '').trim();
        const ageText = String(ageValue ?? '').trim();
        const age = Number(ageText);
        const gender = String(genderValue ?? '').trim().toLowerCase();
        const section = sectionsByName.get(normalizeSectionName(sectionValue));
        const school = String(schoolValue ?? '').trim();
        const rowNumber = index + (hasHeaders ? 2 : 1);
        const errors = [];

        if (!fullName) errors.push('Full Name is required');
        if (!ageText || !Number.isInteger(age) || age < 0 || age > 120) errors.push('Age must be a whole number from 0 to 120');
        if (!['male', 'female'].includes(gender)) errors.push('Gender must be Male or Female');
        if (!section) errors.push(`Section must be one of: ${REGISTRATION_SECTIONS.join(', ')}`);

        if (errors.length > 0) {
          rowErrors.push(`Row ${rowNumber}: ${errors.join('; ')}`);
          return;
        }

        importedRoster.push({
          rowId: Date.now() + rowNumber,
          fullName,
          age: String(age),
          sex: gender === 'male' ? 'Male' : 'Female',
          category: section,
          school,
        });
      });

      if (rowErrors.length > 0) {
        setImportNotice(`No participants were added. Correct these rows and upload again:\n${rowErrors.join('\n')}`);
        return;
      }
      if (importedRoster.length === 0) {
        setImportNotice('No participant rows found in the selected file.');
        return;
      }

      setRegForm((form) => {
        const hasRosterData = form.roster.some((participant) =>
          participant.fullName.trim() || String(participant.age).trim() || participant.school.trim()
        );
        return {
          ...form,
          roster: hasRosterData ? [...form.roster, ...importedRoster] : importedRoster,
        };
      });
      setImportNotice(`Validated and added ${importedRoster.length} participant${importedRoster.length === 1 ? '' : 's'} to the contingent roster.`);
    } catch (error) {
      console.error('Unable to read registration file:', error);
      setImportNotice('Unable to read this file. Please upload a valid Excel (.xlsx, .xls) or CSV file.');
    } finally {
      event.target.value = '';
    }
  };

  const handleSaveRegistrationRates = async (event) => {
    event.preventDefault();
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can update registration prices.', 'error');
    }

    const updatedRates = {};
    for (const section of REGISTRATION_SECTIONS) {
      const amount = Number(rateForm[section]);
      if (!Number.isFinite(amount) || amount < 0) {
        return notify(`Enter a valid non-negative registration price for ${section}.`, 'error');
      }
      updatedRates[section] = amount;
    }

    try {
      await saveRegistrationRates(updatedRates);
      setRates(updatedRates);
      setRateForm(updatedRates);
      await logAudit('REGISTRATION_RATES_UPDATE', 'Updated Jamboree registration prices by section');
      notify('Jamboree registration prices updated.');
    } catch (error) {
      console.error('Unable to save registration rates:', error);
      notify(`Registration prices were not saved: ${error.message}`, 'error');
    }
  };

  const handlePalaroRegister = async (registration, onSuccess) => {
    if (isLocked) return notify('Jamboree is Archived. Registrations are locked.', 'error');
    if (!['System Administrator', 'Registration Personnel'].includes(activeRole)) {
      return notify('Access denied: only Registration Personnel or System Administrator can register Palaro participants.', 'error');
    }

    setPalaroRegistrationBusy(true);
    try {
      const createdRegistration = await registerPalaroParticipants(registration);
      onSuccess();
      try {
        await refreshWorkspace();
      } catch (error) {
        console.error('Palaro registration was saved, but workspace refresh failed:', error);
        return notify(`Palaro registration was saved, but the workspace could not refresh: ${error.message}`, 'error');
      }
      notify(`${createdRegistration.registration_ref_no}: ${registration.participants.length} participant${registration.participants.length === 1 ? '' : 's'} registered for the Kid and Kab Scouts Palaro.`);
    } catch (error) {
      console.error('Unable to register Palaro participant:', error);
      notify(`Palaro registration was not saved: ${error.message}`, 'error');
    } finally {
      setPalaroRegistrationBusy(false);
    }
  };

  const handleSavePalaroGroup = async (group, changes) => {
    if (activeRole !== 'System Administrator') {
      notify('Access denied: only a System Administrator can edit Palaro registrations.', 'error');
      return false;
    }
    if (isLocked) {
      notify('Jamboree is Archived. Registrations are locked.', 'error');
      return false;
    }

    setPalaroGroupEditBusy(true);
    try {
      await updatePalaroRegistrationGroup({ groupId: group.id, ...changes });
      notify(`${group.refNo} updated.`);
      try {
        await refreshWorkspace();
      } catch (error) {
        console.error('Palaro registration was updated, but workspace refresh failed:', error);
        notify(`Changes were saved, but the workspace could not refresh: ${error.message}`, 'error');
      }
      return true;
    } catch (error) {
      console.error('Unable to update Palaro registration:', error);
      notify(`Palaro registration was not updated: ${error.message}`, 'error');
      return false;
    } finally {
      setPalaroGroupEditBusy(false);
    }
  };

  const handleSavePalaroRates = async (ratesToSave) => {
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can update Palaro registration prices.', 'error');
    }

    const updatedRates = {};
    for (const category of Object.keys(INITIAL_PALARO_RATES)) {
      const amount = Number(ratesToSave[category]);
      if (!Number.isFinite(amount) || amount < 0) {
        return notify(`Enter a valid non-negative Palaro registration price for ${category}.`, 'error');
      }
      updatedRates[category] = amount;
    }

    setPalaroRatesBusy(true);
    try {
      await savePalaroRates(updatedRates);
      setPalaroRates(updatedRates);
      await logAudit('PALARO_RATES_UPDATE', 'Updated Kid and Kab Scouts Palaro registration prices');
      notify('Palaro registration prices updated.');
    } catch (error) {
      console.error('Unable to save Palaro registration rates:', error);
      notify(`Palaro registration prices were not saved: ${error.message}`, 'error');
    } finally {
      setPalaroRatesBusy(false);
    }
  };

  const handleJamboreeStatusChange = async (status) => {
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can change Jamboree status.', 'error');
    }
    if (!['Draft', 'Active', 'Closed', 'Archived'].includes(status)) {
      return notify('Select a valid Jamboree status.', 'error');
    }
    try {
      await saveJamboreeStatus(status);
      setSettings((current) => ({ ...current, status }));
      await logAudit('STATUS_CHANGE', `Changed Jamboree status to ${status}`);
      notify(`Jamboree status updated to ${status}`);
    } catch (error) {
      console.error('Unable to update jamboree status:', error);
      notify(`Jamboree status was not updated: ${error.message}`, 'error');
    }
  };

  const startTokenEdit = (token) => {
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can edit token inventory.', 'error');
    }
    setEditingTokenId(token.id);
    setTokenDraft({
      name: token.name,
      description: token.description,
      available: String(token.totalStock - token.issued),
      totalStock: String(token.totalStock),
    });
  };

  const handleTokenDraftChange = (field, value) => {
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can edit token inventory.', 'error');
    }
    setTokenDraft((current) => ({ ...current, [field]: value }));
  };

  const saveTokenEdit = async (tokenId) => {
    if (activeRole !== 'System Administrator') {
      return notify('Only System Administrator can edit token inventory.', 'error');
    }
    const available = Number(tokenDraft?.available);
    const totalStock = Number(tokenDraft?.totalStock);
    if (!tokenDraft?.name.trim() || !tokenDraft.description.trim()) {
      return notify('Enter a title and description for the inventory card.', 'error');
    }
    if (
      tokenDraft.available.trim() === '' ||
      tokenDraft.totalStock.trim() === '' ||
      !Number.isInteger(available) ||
      !Number.isInteger(totalStock) ||
      available < 0 ||
      totalStock < 0 ||
      available > totalStock
    ) {
      return notify('Enter valid whole-number stock values. Available stock cannot exceed total stock.', 'error');
    }

    const original = tokens.find((token) => token.id === tokenId);
    if (!original) return notify('Inventory category could not be found. Refresh and try again.', 'error');
    if (totalStock - available !== original.issued) {
      return notify('Issued stock is calculated from recorded token issuances and cannot be changed here.', 'error');
    }

    try {
      await saveTokenCategory(tokenId, {
        name: tokenDraft.name.trim(),
        description: tokenDraft.description.trim(),
        totalQuantity: totalStock,
      });
      await refreshWorkspace();
      await logAudit('TOKEN_INVENTORY_UPDATE', `Saved inventory card "${original?.name ?? tokenId}"`);
      setEditingTokenId(null);
      setTokenDraft(null);
      notify('Inventory card changes saved.');
    } catch (error) {
      console.error('Unable to save token inventory:', error);
      notify(`Inventory changes were not saved: ${error.message}`, 'error');
    }
  };

  const cancelTokenEdit = () => {
    setEditingTokenId(null);
    setTokenDraft(null);
  };

  const canManageStaff = ['System Administrator', 'Registration Personnel'].includes(activeRole);
  const safeFromHarmNameSet = useMemo(() => new Set(
    safeFromHarmNames.map((entry) => String(entry.fullName || '')
      .normalize('NFKC')
      .trim()
      .replace(/\s+/g, ' ')
      .toLocaleLowerCase()),
  ), [safeFromHarmNames]);
  const isSafeFromHarmName = (fullName, participantId) =>
    String(participantId || '').toLocaleUpperCase() === 'AGU-022-0029' ||
    safeFromHarmNameSet.has(
      String(fullName || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase(),
    );
  const navItems = [
    { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
    { id: 'registration', label: 'Registrations & Contingents', icon: Users },
    { id: 'palaro', label: 'Kid & Kab Scouts Palaro', icon: Award },
    { id: 'scoutSearch', label: 'Scout Search', icon: Search },
    { id: 'staff', label: 'Staff Registration', icon: Users },
    { id: 'serviceTeam', label: 'Service Team Registration', icon: Users },
    { id: 'adultCarPass', label: 'Accompanying Adult Car Pass', icon: Car },
    { id: 'safeFromHarm', label: 'Safe From Harm', icon: ShieldAlert },
    { id: 'cashAvailable', label: 'Total Funds Available', icon: Banknote },
    { id: 'externalFunds', label: 'External Funds', icon: Landmark },
    { id: 'pricing', label: 'Registration Pricing', icon: Banknote },
    { id: 'advances', label: 'Cash Advances & Liquidations', icon: Banknote },
    { id: 'reports', label: 'Financial Reports', icon: FileBarChart2 },
    { id: 'settings', label: 'Jamboree & Audit Setup', icon: Settings },
  ].filter((item) => !['staff', 'serviceTeam', 'adultCarPass', 'safeFromHarm'].includes(item.id) || canManageStaff);

  const filteredGroups = groups.filter((group) => {
    const groupParticipants = participants.filter((participant) => participant.groupId === group.id);
    const query = searchTerm.toLowerCase();
    const matchesSearch =
      group.refNo.toLowerCase().includes(query) ||
      group.school.toLowerCase().includes(query) ||
      group.district.toLowerCase().includes(query) ||
      groupParticipants.some((participant) =>
        participant.fullName.toLowerCase().includes(query) || participant.id.toLowerCase().includes(query)
      );
    const matchesCat = categoryFilter === 'All' || groupParticipants.some((p) => p.category === categoryFilter);
    return matchesSearch && matchesCat;
  });
  const participantSearchQuery = scoutSearchTerm.trim().toLocaleLowerCase();
  const participantSearchResults = participants.filter((participant) => {
    if (!participantSearchQuery) return true;
    const contingent = groups.find((group) => group.id === participant.groupId);
    return [
      participant.id,
      participant.fullName,
      participant.school,
      participant.division,
      participant.district,
      participant.category,
      contingent?.refNo,
    ].some((value) => String(value || '').toLocaleLowerCase().includes(participantSearchQuery));
  });
  const viewingGroupParticipants = viewingGroup
    ? participants.filter((participant) => participant.groupId === viewingGroup.id)
    : [];
  const viewingGroupFees = viewingGroupParticipants.reduce((sum, participant) => sum + participant.feeSnapshot, 0);
  const viewingGroupPaid = viewingGroupParticipants.reduce((sum, participant) => sum + participant.paidAmount, 0);
  const downloadViewingGroupExcel = async () => {
    if (!viewingGroup || excelExportBusy) return;

    setExcelExportBusy(true);
    try {
      const buffer = await buildContingentExcelBuffer({
        group: viewingGroup,
        participants: viewingGroupParticipants,
        settings,
        totalFees: viewingGroupFees,
        totalPaid: viewingGroupPaid,
      });
      const fileRef = String(viewingGroup.refNo || 'contingent').replace(/[^a-zA-Z0-9._-]+/g, '-');
      triggerExcelDownload(buffer, `contingent-registration-${fileRef}.xlsx`);
    } catch (error) {
      console.error('Unable to export contingent registration report:', error);
      notify(`Unable to download the Excel report: ${error.message}`, 'error');
    } finally {
      setExcelExportBusy(false);
    }
  };

  const registrationBreakdown = REGISTRATION_SECTIONS
    .map((section) => {
      const sectionParticipants = participants.filter((participant) => participant.category === section);
      return {
        section,
        count: sectionParticipants.length,
        totalAmount: sectionParticipants.reduce((sum, participant) => sum + participant.feeSnapshot, 0),
      };
    })
    .filter((section) => section.count > 0);
  const divisionBreakdown = groups.reduce((divisions, group) => {
    const divisionName = group.division.trim() || 'Unspecified Division';
    const division = divisions.find((item) => item.name.toLocaleLowerCase() === divisionName.toLocaleLowerCase());
    const count = participants.filter((participant) => participant.groupId === group.id).length;
    if (division) division.value += count;
    else divisions.push({ name: divisionName, value: count });
    return divisions;
  }, []).filter((division) => division.value > 0);
  palaroRegistrations.forEach((registration) => {
    const divisionName = registration.division.trim() || 'Unspecified Division';
    const division = divisionBreakdown.find((item) => item.name.toLocaleLowerCase() === divisionName.toLocaleLowerCase());
    if (division) division.value += 1;
    else divisionBreakdown.push({ name: divisionName, value: 1 });
  });
  const districtBreakdown = groups.reduce((districts, group) => {
    const divisionName = group.division.trim() || 'Unspecified Division';
    const districtName = group.district.trim() || 'Unspecified District';
    const name = `${districtName} (${divisionName})`;
    const district = districts.find((item) =>
      item.division.toLocaleLowerCase() === divisionName.toLocaleLowerCase() &&
      item.district.toLocaleLowerCase() === districtName.toLocaleLowerCase()
    );
    const groupParticipants = participants.filter((participant) => participant.groupId === group.id);
    let districtRow = district;
    if (!districtRow) {
      districtRow = { name, value: 0, division: divisionName, district: districtName, schools: [] };
      districts.push(districtRow);
    }
    groupParticipants.forEach((participant) => {
      districtRow.value += 1;
      const schoolName = participant.school?.trim() || group.school.trim() || 'Unspecified School';
      const schoolKey = schoolName.toLocaleLowerCase();
      const school = districtRow.schools.find((item) => item.key === schoolKey);
      if (school) school.value += 1;
      else districtRow.schools.push({ key: schoolKey, name: schoolName, value: 1 });
    });
    return districts;
  }, []).filter((district) => district.value > 0);
  palaroRegistrations.forEach((registration) => {
    const divisionName = registration.division.trim() || 'Unspecified Division';
    const districtName = registration.district.trim() || 'Unspecified District';
    let district = districtBreakdown.find((item) =>
      item.division.toLocaleLowerCase() === divisionName.toLocaleLowerCase() &&
      item.district.toLocaleLowerCase() === districtName.toLocaleLowerCase()
    );
    if (!district) {
      district = {
        name: `${districtName} (${divisionName})`,
        value: 0,
        division: divisionName,
        district: districtName,
        schools: [],
      };
      districtBreakdown.push(district);
    }
    district.value += 1;
    const schoolName = registration.school.trim() || 'Unspecified School';
    const schoolKey = schoolName.toLocaleLowerCase();
    const school = district.schools.find((item) => item.key === schoolKey);
    if (school) school.value += 1;
    else district.schools.push({ key: schoolKey, name: schoolName, value: 1 });
  });
  const registrationBreakdownRows = selectedRegistrationBreakdown?.type === 'division'
    ? (() => {
      const districts = groups.reduce((rows, group) => {
        const divisionName = group.division.trim() || 'Unspecified Division';
        if (divisionName.toLocaleLowerCase() !== selectedRegistrationBreakdown.item.name.toLocaleLowerCase()) return rows;
        const districtName = group.district.trim() || 'Unspecified District';
        const key = districtName.toLocaleLowerCase();
        const count = participants.filter((participant) => participant.groupId === group.id).length;
        const district = rows.find((item) => item.key === key);
        if (district) district.value += count;
        else rows.push({ key, name: districtName, value: count });
        return rows;
      }, []);
      palaroRegistrations
        .filter((registration) =>
          (registration.division.trim() || 'Unspecified Division').toLocaleLowerCase() ===
          selectedRegistrationBreakdown.item.name.toLocaleLowerCase()
        )
        .forEach((registration) => {
          const districtName = registration.district.trim() || 'Unspecified District';
          const key = districtName.toLocaleLowerCase();
          const district = districts.find((item) => item.key === key);
          if (district) district.value += 1;
          else districts.push({ key, name: districtName, value: 1 });
        });
      return districts.filter((district) => district.value > 0);
    })()
    : selectedRegistrationBreakdown?.type === 'district'
      ? (() => {
        const schools = groups.reduce((rows, group) => {
          const divisionName = group.division.trim() || 'Unspecified Division';
          const districtName = group.district.trim() || 'Unspecified District';
          if (
            divisionName.toLocaleLowerCase() !== selectedRegistrationBreakdown.item.division.toLocaleLowerCase() ||
            districtName.toLocaleLowerCase() !== selectedRegistrationBreakdown.item.district.toLocaleLowerCase()
          ) return rows;
          participants.filter((participant) => participant.groupId === group.id).forEach((participant) => {
            const schoolName = participant.school?.trim() || group.school.trim() || 'Unspecified School';
            const key = schoolName.toLocaleLowerCase();
            const school = rows.find((item) => item.key === key);
            if (school) school.value += 1;
            else rows.push({ key, name: schoolName, value: 1 });
          });
          return rows;
        }, []);
        palaroRegistrations
          .filter((registration) =>
            (registration.division.trim() || 'Unspecified Division').toLocaleLowerCase() ===
              selectedRegistrationBreakdown.item.division.toLocaleLowerCase() &&
            (registration.district.trim() || 'Unspecified District').toLocaleLowerCase() ===
              selectedRegistrationBreakdown.item.district.toLocaleLowerCase()
          )
          .forEach((registration) => {
            const schoolName = registration.school.trim() || 'Unspecified School';
            const key = schoolName.toLocaleLowerCase();
            const school = schools.find((item) => item.key === key);
            if (school) school.value += 1;
            else schools.push({ key, name: schoolName, value: 1 });
          });
        return schools.filter((school) => school.value > 0);
      })()
      : [];
  const registrationBreakdownTotal = registrationBreakdownRows.reduce((total, row) => total + row.value, 0);
  const chartColors = ['#115E34', '#0F766E', '#D97706', '#2563EB', '#7C3AED', '#DB2777', '#64748B'];
  const crvPageCount = Math.max(1, Math.ceil(crvs.length / CRVS_PER_PAGE));
  const currentCrvPage = Math.min(crvPage, crvPageCount - 1);
  const visibleCrvs = crvs.slice(
    currentCrvPage * CRVS_PER_PAGE,
    (currentCrvPage + 1) * CRVS_PER_PAGE,
  );

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <section className="w-full max-w-lg rounded-xl border border-amber-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Supabase configuration required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in the project’s
            <code> .env</code> file, then restart the Vite server.
          </p>
        </section>
      </div>
    );
  }

  if (authLoading || (session && (workspaceLoading || (!profile && !workspaceError)))) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-sm font-medium text-slate-600">
        Connecting to Supabase…
      </div>
    );
  }

  if (session && workspaceError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <section className="w-full max-w-lg rounded-xl border border-rose-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Unable to load your Jamboree workspace</h1>
          <p className="mt-2 text-sm text-rose-700">{workspaceError}</p>
          <div className="mt-5 flex justify-end">
            <button onClick={handleSignOut} className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white">
              Sign out
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <div className="grid w-full max-w-6xl grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(28rem,28rem)] lg:gap-12">
          <section className="w-full space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-emerald-800">Registration lookup</div>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Find a participant, staff member, service team member, or accompanying adult</h2>
              <p className="mt-2 text-sm text-slate-500">Search using the ID number issued during registration. Include the letters and dashes.</p>
            </div>
            <form onSubmit={handleIdLookup} className="space-y-3">
              <label className="block text-sm font-medium text-slate-700">
                ID Number
                <input
                  type="search"
                  value={idLookupQuery}
                  onChange={(event) => setIdLookupQuery(event.target.value)}
                  placeholder="e.g. AGU-001-0001, AAD-000001, or BSP-AC-1101001"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  maxLength={64}
                />
              </label>
              <button
                type="submit"
                disabled={idLookupBusy}
                className="w-full rounded-lg border border-emerald-800 px-4 py-2.5 font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
              >
                {idLookupBusy ? 'Searching…' : 'Search ID number'}
              </button>
            </form>
            {idLookupMessage && (
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{idLookupMessage}</p>
            )}
            {idLookupResults && (
              idLookupResults.length > 0 ? (
                <div className="space-y-3" aria-live="polite">
                  {idLookupResults.map((result) => (
                    <article key={`${result.record_type}-${result.id_number}`} className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                      <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">{result.record_type}</div>
                      <h3 className="mt-1 flex items-center gap-2 font-bold text-slate-900">
                        {result.full_name}
                        {result.safe_from_harm && (
                          <ShieldAlert
                            className="h-5 w-5 shrink-0 text-amber-700"
                            aria-label="Scouts Safe From Harm violation ongoing"
                            title="Scouts Safe From Harm violation ongoing"
                          />
                        )}
                      </h3>
                      <p className="mt-1 font-mono text-sm text-slate-700">{result.id_number}</p>
                      {result.safe_from_harm && (
                        <p role="status" className="mt-3 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
                          <ShieldAlert className="h-4 w-4 shrink-0" /> Scouts Safe From Harm violation: Ongoing
                        </p>
                      )}
                      {result.record_type !== 'Participant' ? (
                        <>
                          <p className="mt-2 text-sm text-slate-600">{result.designation}</p>
                          {result.record_type === 'Staff' && (
                            <p className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${
                              result.car_pass_issued && !result.car_pass_deactivated
                                ? 'bg-emerald-100 text-emerald-800'
                                : result.car_pass_issued
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-slate-100 text-slate-600'
                            }`}>
                              {result.car_pass_issued && !result.car_pass_deactivated ? (
                                <><CheckCircle2 className="h-4 w-4" /> Active Car Pass</>
                              ) : result.car_pass_issued ? (
                                <><XCircle className="h-4 w-4" /> Car Pass Deactivated</>
                              ) : (
                                <><XCircle className="h-4 w-4" /> No Active Car Pass</>
                              )}
                            </p>
                          )}
                          {result.record_type === 'Accompanying Adult' && (
                            <p className={`mt-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${
                              !result.car_pass_issued
                                ? 'bg-slate-100 text-slate-700'
                                : result.car_pass_restricted
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {!result.car_pass_issued ? (
                                <><XCircle className="h-4 w-4" /> Car Pass Not Issued</>
                              ) : result.car_pass_restriction_exempt ? (
                                <><CheckCircle2 className="h-4 w-4" /> Time Restriction Lifted by Administrator</>
                              ) : result.car_pass_restricted ? (
                                <><Clock3 className="h-4 w-4" /> Not Valid Now · Outside valid hours</>
                              ) : (
                                <><CheckCircle2 className="h-4 w-4" /> Valid Now · {result.designation}</>
                              )}
                            </p>
                          )}
                        </>
                      ) : (
                        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                          {result.category && <><dt className="text-slate-500">Section</dt><dd className="text-slate-800">{result.category}</dd></>}
                          {result.district && <><dt className="text-slate-500">District</dt><dd className="text-slate-800">{result.district}</dd></>}
                        </dl>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                  No active participant, staff, or service team record was found for that ID number.
                </p>
              )
            )}
          </section>

          <form onSubmit={handleSignIn} className="w-full space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-emerald-800">BSP Agusan Council</div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Sign in to Jamboree</h1>
            <p className="mt-2 text-sm text-slate-500">Use the Supabase Auth account assigned to you.</p>
          </div>
          {authError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{authError}</p>}
          <label className="block text-sm font-medium text-slate-700">
            Email
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              required
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              required
            />
          </label>
          <button
            type="submit"
            disabled={authBusy}
            className="w-full rounded-lg bg-[#115E34] px-4 py-2.5 font-semibold text-white hover:bg-[#0A361E] disabled:opacity-60"
          >
            {authBusy ? 'Signing in…' : 'Sign in'}
          </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-100 text-slate-800">
      {/* Sidebar */}
      <aside className={`hidden xl:flex ${sidebarOpen ? 'w-64' : 'w-20'} bg-[#0A361E] text-white flex-col transition-all duration-200 shrink-0`}>
        <div className="p-4 border-b border-emerald-900 flex items-center justify-between">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-10 h-10 rounded-lg bg-amber-500 text-[#0A361E] font-black flex items-center justify-center shrink-0">
              BSP
            </div>
            {sidebarOpen && (
              <div className="truncate">
                <div className="font-bold text-sm tracking-wide">AGUSAN COUNCIL</div>
                <div className="text-[11px] text-emerald-300">Jamboree Finance & Reg</div>
              </div>
            )}
          </div>
          <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1.5 rounded hover:bg-emerald-900">
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 py-3 space-y-1 px-2 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  active ? 'bg-emerald-700 text-white shadow-sm' : 'text-emerald-100/80 hover:bg-emerald-900/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {sidebarOpen && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {sidebarOpen && (
          <div className="p-4 border-t border-emerald-900 text-xs text-emerald-300/80">
            <div>Global CRV Sequence</div>
            <div className="font-mono text-white font-semibold mt-0.5">
              Next: CRV-{String(crvs.length + 1).padStart(4, '0')}
            </div>
          </div>
        )}
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex xl:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
            className="absolute inset-0 bg-slate-950/60"
          />
          <aside className="relative flex h-full w-[min(20rem,85vw)] flex-col bg-[#0A361E] text-white shadow-xl">
            <div className="flex items-center justify-between border-b border-emerald-900 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500 font-black text-[#0A361E]">BSP</div>
                <div>
                  <div className="text-sm font-bold tracking-wide">AGUSAN COUNCIL</div>
                  <div className="text-[11px] text-emerald-300">Jamboree Finance &amp; Reg</div>
                </div>
              </div>
              <button type="button" onClick={() => setMobileNavOpen(false)} className="rounded-lg p-2 hover:bg-emerald-900" aria-label="Close menu">
                <XCircle className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                      active ? 'bg-emerald-700 text-white' : 'text-emerald-100/80 hover:bg-emerald-900/70 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-emerald-900 p-4 text-xs text-emerald-300/80">
              <div>Global CRV Sequence</div>
              <div className="mt-0.5 font-mono font-semibold text-white">Next: CRV-{String(crvs.length + 1).padStart(4, '0')}</div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="flex flex-col gap-3 border-b border-slate-200 bg-white px-3 py-3 sm:px-4 xl:flex-row xl:items-center xl:justify-between xl:gap-4 xl:px-6">
          <div className="flex min-w-0 items-start gap-2">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="mt-0.5 shrink-0 rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 xl:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="max-w-full break-words font-bold text-slate-900 text-base md:text-lg">{settings.jamboreeName}</h1>
              <select
                aria-label="Jamboree status"
                value={settings.status}
                onChange={(event) => handleJamboreeStatusChange(event.target.value)}
                disabled={activeRole !== 'System Administrator'}
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border-0 cursor-pointer disabled:cursor-not-allowed ${
                settings.status === 'Active' ? 'bg-emerald-100 text-emerald-800' :
                settings.status === 'Closed' ? 'bg-amber-100 text-amber-800' :
                settings.status === 'Archived' ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-700'
              }`}>
                {['Draft', 'Active', 'Closed', 'Archived'].map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">{settings.venue}</p>
            </div>
          </div>

          <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-end">
            {canViewNotifications && (
              <div ref={notificationCenterRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((open) => !open)}
                  aria-expanded={notificationsOpen}
                  aria-haspopup="dialog"
                  aria-label={totalNotifications
                    ? `${totalNotifications} pending notification${totalNotifications === 1 ? '' : 's'}`
                    : 'No pending notifications'}
                  title={totalNotifications
                    ? `${totalNotifications} pending notification${totalNotifications === 1 ? '' : 's'}`
                    : 'Notifications'}
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-slate-600 hover:bg-slate-50 ${
                    contingentReceivables.length > 0
                      ? 'border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100/70'
                      : 'border-slate-200'
                  }`}
                >
                  <Bell className="h-5 w-5" aria-hidden="true" />
                  {totalNotifications > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white">
                      {totalNotifications > 99 ? '99+' : totalNotifications}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <section
                    role="dialog"
                    aria-label="Notifications"
                    className="fixed left-4 right-4 top-20 z-50 max-h-[80vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-96"
                  >
                    <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
                        <p className="text-xs text-slate-500">
                          {totalNotifications > 0
                            ? `${totalNotifications} item${totalNotifications === 1 ? '' : 's'} needing attention`
                            : 'All caught up'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                        aria-label="Close notifications"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </header>

                    <div className="divide-y divide-slate-100">
                      {contingentReceivables.length > 0 && (
                        <div className="p-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Receivables ({contingentReceivables.length})
                            </span>
                            <span className="font-mono text-xs font-bold text-rose-700">
                              {formatPHP(metrics.outstanding)}
                            </span>
                          </div>
                          <ul className="space-y-2">
                            {contingentReceivables.map((entry) => (
                              <li key={entry.group.id} className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-mono text-xs font-bold text-emerald-900">{entry.group.refNo}</div>
                                    <div className="truncate text-sm font-semibold text-slate-900">{entry.group.school}</div>
                                    <div className="text-xs text-slate-600">
                                      {entry.unpaidParticipants.length} unpaid participant{entry.unpaidParticipants.length === 1 ? '' : 's'}
                                    </div>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <div className="font-mono text-sm font-bold text-rose-700">{formatPHP(entry.balance)}</div>
                                  </div>
                                </div>
                                <div className="mt-2.5 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() => openContingentFromReceivable(entry.group, entry.unpaidParticipants)}
                                    className="rounded-lg bg-[#115E34] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0A361E]"
                                  >
                                    {canRecordContingentPayments && !isLocked ? 'Open & Pay Balance' : 'View Contingent'}
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {canApproveAdvances && pendingAdvanceApprovals > 0 && (
                        <div className="p-4">
                          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                            <div>
                              <div className="text-xs font-bold uppercase tracking-wide text-slate-700">Cash Advances</div>
                              <div className="mt-0.5 text-sm text-slate-800">
                                {pendingAdvanceApprovals} cash advance request{pendingAdvanceApprovals === 1 ? '' : 's'} pending approval
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setNotificationsOpen(false);
                                setActiveTab('advances');
                                setMobileNavOpen(false);
                              }}
                              className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              Review
                            </button>
                          </div>
                        </div>
                      )}

                      {totalNotifications === 0 && (
                        <div className="p-6 text-center text-sm text-slate-500">
                          No unpaid contingent receivables or pending cash advance approvals.
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </div>
            )}
            <div className="min-w-0 text-left sm:text-right">
              <button
                type="button"
                onClick={openDisplayNameModal}
                className="max-w-full truncate text-left text-sm font-semibold text-slate-800 hover:text-emerald-800 hover:underline sm:text-right"
                title="Change display name"
              >
                {profile.full_name}
              </button>
              <div className="truncate text-xs text-slate-500">{activeRole} · {profile.email}</div>
            </div>
            <button
              onClick={handleSignOut}
              className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
            >
              Sign out
            </button>
          </div>
        </header>

        {toast && (
          <div className={`mx-3 mt-3 flex items-start justify-between gap-3 rounded-lg px-3 py-3 text-sm font-medium shadow-sm sm:mx-4 lg:mx-6 lg:mt-4 lg:px-4 ${
            toast.type === 'error' ? 'bg-rose-50 text-rose-800 border border-rose-200' : 'bg-emerald-50 text-emerald-900 border border-emerald-200'
          }`}>
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="text-xs underline">Dismiss</button>
          </div>
        )}

        <main className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-4 xl:space-y-6 xl:p-6">
          {activeTab === 'staff' && canManageStaff && (
            <StaffRegistration
              staffMembers={staffMembers}
              safeFromHarmNames={safeFromHarmNames}
              onImport={handleStaffImport}
              onUpdate={handleStaffUpdate}
              onDelete={handleStaffDelete}
              onIssueCarPass={handleStaffCarPassIssue}
              onSetCarPassDeactivated={handleStaffCarPassDeactivation}
              enableCarPass
            />
          )}
          {activeTab === 'serviceTeam' && canManageStaff && (
            <StaffRegistration
              staffMembers={serviceTeamMembers}
              safeFromHarmNames={safeFromHarmNames}
              onImport={handleServiceTeamImport}
              onUpdate={handleServiceTeamUpdate}
              onDelete={handleServiceTeamDelete}
              pageTitle="Service Team Registration"
              singularLabel="service team member"
              pluralLabel="service team members"
              sheetNames={['Service Team', 'Support Staff', 'Support Staf']}
              sheetDisplayName="Service Team"
            />
          )}
          {activeTab === 'adultCarPass' && canManageStaff && (
            <AccompanyingAdultCarPass
              adults={accompanyingAdultCarPasses}
              participants={participants}
              isAdministrator={activeRole === 'System Administrator'}
              lookupQuery={adultPassLookupQuery}
              onCreate={handleAccompanyingAdultCreate}
              onIssue={handleAccompanyingAdultIssue}
              onSetRestrictionExempt={handleAccompanyingAdultRestriction}
              onSetValidity={handleAccompanyingAdultValidity}
            />
          )}
          {activeTab === 'safeFromHarm' && canManageStaff && (
            <SafeFromHarm
              names={safeFromHarmNames}
              onAdd={handleSafeFromHarmAdd}
              onDelete={handleSafeFromHarmDelete}
            />
          )}
          {activeTab === 'scoutSearch' && (
            <section className="space-y-5">
              <header>
                <h2 className="text-lg font-bold text-slate-900">Scout Search</h2>
                <p className="mt-1 text-sm text-slate-500">Search registered participants by name, school or unit, participant ID, or contingent number.</p>
              </header>

              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
                <label className="relative block flex-1">
                  <span className="sr-only">Search scouts, schools, or registration numbers</span>
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={scoutSearchTerm}
                    onChange={(event) => setScoutSearchTerm(event.target.value)}
                    placeholder="e.g. Christian Cervantes, Riverside Central, AGU-003-0001"
                    className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  />
                </label>
                {scoutSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setScoutSearchTerm('')}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-200 px-4 py-3 text-sm text-slate-600" aria-live="polite">
                  <span className="font-semibold text-slate-900">{participantSearchResults.length}</span>
                  {' '}registered scout{participantSearchResults.length === 1 ? '' : 's'}
                  {participantSearchQuery ? ' match your search.' : ' in total.'}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[950px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Participant ID</th>
                        <th className="px-4 py-3">Scout Name</th>
                        <th className="px-4 py-3">School / Unit</th>
                        <th className="px-4 py-3">Division / District</th>
                        <th className="px-4 py-3">Contingent</th>
                        <th className="px-4 py-3">Section</th>
                        <th className="px-4 py-3 text-right">Age</th>
                        <th className="px-4 py-3">Gender</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {participantSearchResults.map((participant) => {
                        const contingent = groups.find((group) => group.id === participant.groupId);
                        return (
                          <tr key={participant.id} className="hover:bg-slate-50">
                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-emerald-800">{participant.id}</td>
                            <td className="px-4 py-3 font-medium text-slate-900">{participant.fullName}</td>
                            <td className="px-4 py-3">{participant.school || '—'}</td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <span className="block">{participant.division || '—'}</span>
                              <span className="block">{participant.district || '—'}</span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{contingent?.refNo || '—'}</td>
                            <td className="px-4 py-3">{participant.category}</td>
                            <td className="px-4 py-3 text-right">{participant.age ?? '—'}</td>
                            <td className="px-4 py-3">{participant.sex || '—'}</td>
                          </tr>
                        );
                      })}
                      {participantSearchResults.length === 0 && (
                        <tr>
                          <td colSpan="8" className="px-4 py-10 text-center text-sm text-slate-500">
                            {participants.length === 0 ? 'No scouts have been registered yet.' : 'No registered scouts match your search.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* REGISTRATION PRICING */}
          {activeTab === 'pricing' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Jamboree Registration Pricing</h2>
                <p className="text-sm text-slate-500 mt-1">Set the registration price for each Scout section. Prices are snapshotted for participants when their contingent is registered.</p>
              </div>
              <form onSubmit={handleSaveRegistrationRates} className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200">
                  <h3 className="font-bold text-slate-800">Price by Section</h3>
                  <p className="text-xs text-slate-500 mt-1">Prices are entered in Philippine pesos (PHP).</p>
                </div>
                <div className="divide-y divide-slate-100">
                  {REGISTRATION_SECTIONS.map((section) => (
                    <label key={section} className="grid grid-cols-1 sm:grid-cols-2 items-center gap-3 px-4 py-3">
                      <span className="text-sm font-medium text-slate-700">{section}</span>
                      <div className="relative sm:max-w-xs">
                        <span className="absolute left-3 top-2 text-sm text-slate-500">₱</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`${section} registration price`}
                          value={rateForm[section]}
                          onChange={(e) => setRateForm((form) => ({ ...form, [section]: e.target.value }))}
                          disabled={activeRole !== 'System Administrator'}
                          className="w-full border border-slate-300 rounded-lg pl-8 pr-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-500"
                        />
                      </div>
                    </label>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-3 p-4 bg-slate-50 border-t border-slate-200">
                  <p className="text-xs text-slate-500">
                    {activeRole === 'System Administrator' ? 'Only new registrations use updated prices.' : 'System Administrator access is required to change prices.'}
                  </p>
                  <button
                    type="submit"
                    disabled={activeRole !== 'System Administrator'}
                    className="bg-[#115E34] hover:bg-[#0A361E] disabled:bg-slate-400 text-white font-semibold rounded-lg px-4 py-2 text-sm"
                  >
                    Save Prices
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* DASHBOARD */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                 <div className="text-xs font-semibold text-slate-500 uppercase">Registered Scouts</div>
                 <div className="text-2xl font-bold text-slate-900 mt-1">{metrics.totalScouts} Scouts</div>
                 <div className="text-xs text-emerald-700 mt-1">
                   {metrics.totalLeaders} Unit Leaders · {groups.length} Registered Contingents
                 </div>
                </div>
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                 <div className="text-xs font-semibold text-slate-500 uppercase">Total Registration Amount</div>
                 <div className="text-2xl font-bold text-emerald-800 mt-1">{formatPHP(metrics.totalExpected)}</div>
                 <div className="text-xs text-slate-500 mt-1">
                   {metrics.outstanding === 0 ? (
                     `Fully paid · Collected: ${formatPHP(metrics.totalCollected)}`
                   ) : (
                     <>
                       {`Collected: ${formatPHP(metrics.totalCollected)} · `}
                       <button
                         type="button"
                         onClick={() => setNotificationsOpen(true)}
                         className="font-semibold text-amber-800 underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
                       >
                         Receivable: {formatPHP(metrics.outstanding)}
                       </button>
                     </>
                   )}
                 </div>
                </div>
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Total Released Jamboree/Kid And Kab Fund</div>
                  <div className="text-2xl font-bold text-emerald-800 mt-1">{formatPHP(metrics.totalJamboreeFund)}</div>
                  <div className="mt-2 space-y-1 text-xs text-slate-600">
                    <div className="flex justify-between gap-2"><span>Jamboree Registration Amount</span><span className="font-mono">{formatPHP(metrics.totalExpected)}</span></div>
                    <div className="flex justify-between gap-2"><span>Kid &amp; Kab Palaro Amount</span><span className="font-mono">{formatPHP(metrics.palaroRegistrationAmount)}</span></div>
                    <div className="flex justify-between gap-2"><span>Donations</span><span className="font-mono">{formatPHP(metrics.totalDonations + metrics.totalExternalDonationFunds)}</span></div>
                    <div className="flex justify-between gap-2"><span>Council Funds</span><span className="font-mono">{formatPHP(metrics.totalCouncilFunds)}</span></div>
                  </div>
                </div>
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Kid &amp; Kab Palaro Scouts</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">{metrics.palaroScoutCount} Scouts</div>
                  <div className="text-xs text-slate-500 mt-1">Kid Scouts and Kab Scouts registered</div>
                </div>
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Kid &amp; Kab Palaro Registration Amount</div>
                  <div className="text-2xl font-bold text-emerald-800 mt-1">{formatPHP(metrics.palaroRegistrationAmount)}</div>
                  <div className="text-xs text-slate-500 mt-1">All Palaro registrants, including leaders</div>
                </div>
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Total Funds Available for Jamboree/KidKab Operations</div>
                  <div className="text-2xl font-bold text-emerald-800 mt-1">{formatPHP(metrics.totalFundsAvailable)}</div>
                  <div className="mt-2 space-y-1 text-xs text-slate-600">
                    <div className="flex justify-between gap-2"><span>Total Jamboree/Kid &amp; Kab Fund</span><span className="font-mono">{formatPHP(metrics.totalJamboreeFund)}</span></div>
                    <div className="flex justify-between gap-2 border-t border-slate-100 pt-1"><span>Cash Advances Released</span><span className="font-mono">{metrics.releasedCashAdvances >= metrics.returnedCashAdvances ? '−' : '+'}{formatPHP(Math.abs(metrics.releasedCashAdvances - metrics.returnedCashAdvances))}</span></div>
                    <div className="text-slate-500">Liquidation expenses are included in releases.</div>
                  </div>
                </div>
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Verified Cash Advance Expenses</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">{formatPHP(metrics.verifiedCashAdvanceExpenses)}</div>
                  <div className="text-xs text-slate-500 mt-1">Finalized liquidation expenses</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <h2 className="font-bold text-slate-800 mb-4">Actual Registrations by Section</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Section</th>
                          <th className="py-2 px-4 text-right">Number Registered</th>
                          <th className="py-2 pl-4 text-right">Total Registration Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {registrationBreakdown.map((row) => (
                          <tr key={row.section}>
                            <td className="py-3 pr-4 font-medium">{row.section}</td>
                            <td className="py-3 px-4 text-right font-mono">{row.count}</td>
                            <td className="py-3 pl-4 text-right font-mono font-semibold">{formatPHP(row.totalAmount)}</td>
                          </tr>
                        ))}
                        <tr className="border-t-2 border-slate-200 font-bold">
                          <td className="py-3 pr-4">Total</td>
                          <td className="py-3 px-4 text-right font-mono">{metrics.totalParticipants}</td>
                          <td className="py-3 pl-4 text-right font-mono">{formatPHP(metrics.totalExpected)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <h2 className="font-bold text-slate-800 mb-2">Registered Participants by Division</h2>
                  {divisionBreakdown.length ? (
                    <div>
                      <div className="h-48">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={divisionBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={78} onClick={(entry) => setSelectedRegistrationBreakdown({ type: 'division', item: entry.payload || entry })} style={{ cursor: 'pointer' }}>
                              {divisionBreakdown.map((division, index) => (
                                <Cell key={division.name} fill={chartColors[index % chartColors.length]} />
                              ))}
                            </Pie>
                            <Tooltip content={<RegistrationPieTooltip />} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="mt-2 space-y-1">
                        {divisionBreakdown.map((division, index) => (
                          <button
                            key={division.name}
                            type="button"
                            onClick={() => setSelectedRegistrationBreakdown({ type: 'division', item: division })}
                            className="flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: chartColors[index % chartColors.length] }} />
                              <span className="break-words text-slate-700">{division.name}</span>
                            </span>
                            <span className="shrink-0 font-mono text-slate-600">{division.value}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : <p className="text-sm text-slate-500">No participants registered by division yet.</p>}
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <h2 className="font-bold text-slate-800 mb-2">Registered Participants by District</h2>
                  {districtBreakdown.length ? (
                    <div>
                      <div className="h-48">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={districtBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={78} onClick={(entry) => setSelectedRegistrationBreakdown({ type: 'district', item: entry.payload || entry })} style={{ cursor: 'pointer' }}>
                              {districtBreakdown.map((district, index) => (
                                <Cell key={district.name} fill={chartColors[index % chartColors.length]} />
                              ))}
                            </Pie>
                            <Tooltip content={<RegistrationPieTooltip />} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="mt-2 space-y-1">
                        {districtBreakdown.map((district, index) => (
                          <button
                            key={district.name}
                            type="button"
                            onClick={() => setSelectedRegistrationBreakdown({ type: 'district', item: district })}
                            className="flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"
                          >
                            <span className="flex min-w-0 items-start gap-2">
                              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: chartColors[index % chartColors.length] }} />
                              <span className="min-w-0 break-words text-slate-700">
                                <span className="block break-words">{district.district}</span>
                                <span className="block break-words text-xs text-slate-500">{district.division}</span>
                              </span>
                            </span>
                            <span className="shrink-0 font-mono text-slate-600">{district.value}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : <p className="text-sm text-slate-500">No participants registered by district yet.</p>}
                </div>

                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <h2 className="font-bold text-slate-800 mb-3">Recent CRV Issuances</h2>
                  <div className="space-y-3">
                    {visibleCrvs.map((c) => {
                      const isCashAdvance = c.type === 'Cash Advance Release';
                      const advance = isCashAdvance
                        ? advances.find((item) => item.crvNo === c.crvNo)
                        : null;
                      const isLiquidated = advance?.status === 'Liquidated';
                      return (
                        <div key={c.crvNo} className="flex items-center justify-between text-sm border-b border-slate-100 pb-2">
                          <div>
                            <div className="font-mono font-bold text-emerald-800">{c.crvNo}</div>
                            <div className="text-xs text-slate-500 truncate max-w-[180px]">{c.party}</div>
                          </div>
                          <div className="text-right">
                            <div className="font-semibold">{formatPHP(c.amount)}</div>
                            {isCashAdvance && (
                              <div className={`mt-1 text-xs font-semibold ${isLiquidated ? 'text-emerald-700' : 'text-amber-700'}`}>
                                {isLiquidated ? 'Liquidated' : 'Unliquidated'}
                              </div>
                            )}
                            <button onClick={() => setSelectedCrv(c)} className="text-xs text-emerald-700 hover:underline">
                              View Voucher
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {crvs.length > 0 && (
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                      <span>
                        Showing {currentCrvPage * CRVS_PER_PAGE + 1}-{Math.min((currentCrvPage + 1) * CRVS_PER_PAGE, crvs.length)} of {crvs.length}
                      </span>
                      {crvPageCount > 1 && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCrvPage(currentCrvPage - 1)}
                            disabled={currentCrvPage === 0}
                            aria-label="Previous CRV page"
                            className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <span>Page {currentCrvPage + 1} of {crvPageCount}</span>
                          <button
                            type="button"
                            onClick={() => setCrvPage(currentCrvPage + 1)}
                            disabled={currentCrvPage === crvPageCount - 1}
                            aria-label="Next CRV page"
                            className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* REGISTRATION */}
          {activeTab === 'registration' && (
            <div className="space-y-6">
              <form hidden={activeRole === 'Viewer'} onSubmit={(event) => handleRegisterContingent(event)} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-5">
                <div>
                  <h2 className="font-bold text-slate-800">Register Contingent</h2>
                  <p className="text-xs text-slate-500 mt-1">Enter the contingent details and add its complete participant roster before registering.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  <input
                    type="text"
                    placeholder="Division"
                    aria-label="Division"
                    value={regForm.division}
                    onChange={(e) => setRegForm({ ...regForm, division: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                  <input
                    type="text"
                    placeholder="District"
                    aria-label="District"
                    value={regForm.district}
                    onChange={(e) => setRegForm({ ...regForm, district: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                  <input
                    type="text"
                    placeholder="School or Unit"
                    aria-label="School or Unit"
                    value={regForm.school}
                    onChange={(e) => setRegForm({ ...regForm, school: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Bank Transfer / Deposit Reference No."
                    aria-label="Bank Transfer / Deposit Reference Number"
                    value={regForm.bankReference}
                    onChange={(e) => setRegForm({ ...regForm, bankReference: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 border-y border-slate-100 py-4">
                  <input
                    ref={rosterFileInput}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleRosterFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => rosterFileInput.current?.click()}
                    className="border border-emerald-700 text-emerald-800 hover:bg-emerald-50 font-semibold rounded-lg px-3 py-2 text-sm flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4" /> Upload Excel / CSV
                  </button>
                  <span className="text-xs text-slate-500">Required columns: Full Name, Age, Gender, Section. Headerless files are accepted in this order; School or Unit is optional.</span>
                  <div className="ml-auto flex gap-2">
                    <button
                      type="button"
                      onClick={() => downloadRegistrationTemplate('xlsx')}
                      className="text-xs font-semibold text-slate-600 hover:text-emerald-800 flex items-center gap-1"
                    >
                      <Download className="w-4 h-4" /> Excel Format
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadRegistrationTemplate('csv')}
                      className="text-xs font-semibold text-slate-600 hover:text-emerald-800 flex items-center gap-1"
                    >
                      <Download className="w-4 h-4" /> CSV Format
                    </button>
                  </div>
                </div>
                {importNotice && (
                  <div
                    role="status"
                    className={`whitespace-pre-wrap rounded-lg px-3 py-2 text-xs ${
                      importNotice.startsWith('Validated')
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-amber-50 text-amber-900'
                    }`}
                  >
                    {importNotice}
                  </div>
                )}

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-700">Contingent Roster ({regForm.roster.length})</h3>
                    <button
                      type="button"
                      onClick={() => setRegForm((form) => ({
                        ...form,
                        roster: [...form.roster, {
                          rowId: Math.max(0, ...form.roster.map((member) => member.rowId)) + 1,
                          fullName: '',
                          age: '',
                          sex: 'Male',
                          category: 'Boy Scouts',
                          school: '',
                        }],
                      }))}
                      className="text-sm font-semibold text-emerald-800 hover:text-emerald-950 flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" /> Add participant
                    </button>
                  </div>
                  {regForm.roster.map((member, index) => (
                    <div key={member.rowId} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 p-3">
                      <div className="md:col-span-1 text-xs font-semibold text-slate-500">#{index + 1}</div>
                      <input
                        type="text"
                        placeholder="Full name"
                        aria-label={`Participant ${index + 1} full name`}
                        value={member.fullName}
                        onChange={(e) => setRegForm((form) => ({
                          ...form,
                          roster: form.roster.map((row) => row.rowId === member.rowId ? { ...row, fullName: e.target.value } : row),
                        }))}
                        className="md:col-span-3 border border-slate-300 rounded-lg px-3 py-2 text-sm"
                        required
                      />
                      <select
                        aria-label={`Participant ${index + 1} category`}
                        value={member.category}
                        onChange={(e) => setRegForm((form) => ({
                          ...form,
                          roster: form.roster.map((row) => row.rowId === member.rowId ? { ...row, category: e.target.value } : row),
                        }))}
                        className="md:col-span-2 border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      >
                        {Object.keys(rates).map((category) => (
                          <option key={category} value={category}>{category}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        max="120"
                        step="1"
                        placeholder="Age"
                        aria-label={`Participant ${index + 1} age`}
                        value={member.age}
                        onChange={(e) => setRegForm((form) => ({
                          ...form,
                          roster: form.roster.map((row) => row.rowId === member.rowId ? { ...row, age: e.target.value } : row),
                        }))}
                        className="md:col-span-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
                        required
                      />
                      <input
                        type="text"
                        placeholder="School or Unit (optional)"
                        aria-label={`Participant ${index + 1} school or unit`}
                        value={member.school || ''}
                        onChange={(e) => setRegForm((form) => ({
                          ...form,
                          roster: form.roster.map((row) => row.rowId === member.rowId ? { ...row, school: e.target.value } : row),
                        }))}
                        className="md:col-span-3 border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                      <select
                        aria-label={`Participant ${index + 1} gender`}
                        value={member.sex}
                        onChange={(e) => setRegForm((form) => ({
                          ...form,
                          roster: form.roster.map((row) => row.rowId === member.rowId ? { ...row, sex: e.target.value } : row),
                        }))}
                        className="md:col-span-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      >
                        <option>Male</option>
                        <option>Female</option>
                      </select>
                      <button
                        type="button"
                        aria-label={`Remove participant ${index + 1}`}
                        disabled={regForm.roster.length === 1}
                        onClick={() => setRegForm((form) => ({
                          ...form,
                          roster: form.roster.filter((row) => row.rowId !== member.rowId),
                        }))}
                        className="md:col-span-1 p-2 text-slate-400 hover:text-rose-700 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="bg-[#115E34] hover:bg-[#0A361E] text-white font-semibold rounded-lg px-4 py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <Plus className="w-4 h-4" /> Register Contingent
                  </button>
                </div>
              </form>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search contingent, participant, or school..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
                  >
                    <option value="All">All Categories</option>
                    {Object.keys(rates).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Contingent</th>
                        <th className="px-4 py-3">School / Unit</th>
                        <th className="px-4 py-3">Division / District</th>
                        <th className="px-4 py-3 text-right">Participants</th>
                        <th className="px-4 py-3 text-right">Total Fees</th>
                        <th className="px-4 py-3 text-right">Paid</th>
                        <th className="px-4 py-3 text-right">Balance</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredGroups.map((group) => {
                        const groupParticipants = participants.filter((participant) => participant.groupId === group.id);
                        const totalFees = groupParticipants.reduce((sum, participant) => sum + participant.feeSnapshot, 0);
                        const totalPaid = groupParticipants.reduce((sum, participant) => sum + participant.paidAmount, 0);
                        const isExpanded = expandedGroupId === group.id;
                        return (
                          <React.Fragment key={group.id}>
                            <tr className="hover:bg-slate-50">
                              <td className="px-4 py-3">
                                <button
                                  onClick={() => setExpandedGroupId(isExpanded ? null : group.id)}
                                  className="flex items-center gap-2 font-mono font-semibold text-emerald-800"
                                  aria-expanded={isExpanded}
                                >
                                  <ChevronRight className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                                  {group.refNo}
                                </button>
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-900">{group.school}</td>
                              <td className="px-4 py-3 text-xs text-slate-600">{group.division}<br />{group.district}</td>
                              <td className="px-4 py-3 text-right">{groupParticipants.length}</td>
                              <td className="px-4 py-3 text-right font-mono">{formatPHP(totalFees)}</td>
                              <td className="px-4 py-3 text-right font-mono">{formatPHP(totalPaid)}</td>
                              <td className="px-4 py-3 text-right font-mono">{formatPHP(totalFees - totalPaid)}</td>
                              <td className="px-4 py-3">
                                <div className="flex items-center justify-end gap-2">
                                  {totalFees - totalPaid > 0 && canRecordContingentPayments && !isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => openContingentFromReceivable(
                                        group,
                                        groupParticipants.filter((participant) => participant.feeSnapshot - participant.paidAmount > 0),
                                      )}
                                      className="rounded border border-amber-500 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                                    >
                                      Pay Balance
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`View registration for ${group.school}`}
                                    title="View and print registration"
                                    onClick={() => {
                                      setContingentPaymentDraft(null);
                                      setViewingGroup(group);
                                    }}
                                    className="rounded border border-slate-300 p-1.5 text-slate-600 hover:border-emerald-700 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"
                                  >
                                    <Eye className="h-4 w-4" />
                                  </button>
                                  {activeRole === 'System Administrator' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isLocked || Boolean(archivingGroupId)}
                                        onClick={() => setEditingGroup(group)}
                                        className="rounded border border-emerald-700 px-2.5 py-1 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isLocked || Boolean(archivingGroupId)}
                                        onClick={() => archiveContingent(group)}
                                        className="rounded border border-rose-300 px-2.5 py-1 text-xs font-semibold text-rose-700 disabled:opacity-50"
                                      >
                                        {archivingGroupId === group.id ? 'Cancelling…' : 'Cancel Registration'}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={8} className="bg-slate-50 px-8 py-3">
                                  <div className="text-xs font-semibold uppercase text-slate-500 mb-2">
                                    Contingent Roster — {groupParticipants.length} participants
                                  </div>
                                  <div className="space-y-2">
                                    {groupParticipants.map((participant) => {
                                      const status = participant.paidAmount === 0 ? 'Unpaid' : participant.paidAmount < participant.feeSnapshot ? 'Partially Paid' : 'Fully Paid';
                                      return (
                                        <div key={participant.id} className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
                                          <span className="font-mono font-semibold text-emerald-800">{participant.id}</span>
                                          <span className="flex items-center gap-1.5 font-medium text-slate-900">
                                            {participant.fullName}
                                            {isSafeFromHarmName(participant.fullName, participant.id) && (
                                              <ShieldAlert
                                                className="h-4 w-4 shrink-0 text-amber-700"
                                                aria-label="Scouts Safe From Harm violation ongoing"
                                                title="Scouts Safe From Harm violation ongoing"
                                              />
                                            )}
                                          </span>
                                          <span>{participant.category}</span>
                                          <span className="font-mono">{formatPHP(participant.feeSnapshot)} fee · {formatPHP(participant.paidAmount)} paid</span>
                                          <span className="flex items-center gap-2">
                                            <span className={`font-semibold ${
                                              status === 'Fully Paid' ? 'text-emerald-700' :
                                              status === 'Partially Paid' ? 'text-amber-700' : 'text-rose-700'
                                            }`}>{status}</span>
                                            {participant.feeSnapshot - participant.paidAmount > 0 && canRecordContingentPayments && !isLocked && (
                                              <button
                                                type="button"
                                                onClick={() => openContingentFromReceivable(group, [participant])}
                                                className="rounded border border-amber-500 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                              >
                                                Pay Balance
                                              </button>
                                            )}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                      {filteredGroups.length === 0 && (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">No contingents match your search.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              {editingGroup && (
                <ContingentEditModal
                  key={editingGroup.id}
                  group={editingGroup}
                  participants={participants.filter((participant) => participant.groupId === editingGroup.id)}
                  rates={rates}
                  busy={groupEditBusy}
                  onClose={() => setEditingGroup(null)}
                  onSave={saveContingentChanges}
                />
              )}
            </div>
          )}

          {activeTab === 'palaro' && (
            <PalaroRegistration
              registrations={palaroRegistrations}
              groups={palaroRegistrationGroups}
              rates={palaroRates}
              activeRole={activeRole}
              isLocked={isLocked}
              registrationBusy={palaroRegistrationBusy}
              ratesBusy={palaroRatesBusy}
              groupEditBusy={palaroGroupEditBusy}
              settings={settings}
              onRegister={handlePalaroRegister}
              onSaveGroup={handleSavePalaroGroup}
              onSaveRates={handleSavePalaroRates}
            />
          )}

          {/* CRV REGISTER */}
          {activeTab === 'crv' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-slate-800">Cash Release Voucher (CRV) Register</h2>
                  <p className="text-xs text-slate-500">CRVs are issued when approved cash advances or purchase requests are released. Registration payments do not receive a CRV.</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">CRV Serial</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Received From / Payee</th>
                      <th className="px-4 py-3">Method</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {crvs.map((c) => (
                      <tr key={c.crvNo} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono font-bold text-emerald-800">{c.crvNo}</td>
                        <td className="px-4 py-3">{c.date}</td>
                        <td className="px-4 py-3">{c.type}</td>
                        <td className="px-4 py-3">{c.party}</td>
                        <td className="px-4 py-3">{c.method} ({c.refNo})</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold">{formatPHP(c.amount)}</td>
                        <td className="px-4 py-3">
                          <button onClick={() => setSelectedCrv(c)} className="text-emerald-700 font-semibold text-xs hover:underline flex items-center gap-1">
                            <Printer className="w-3.5 h-3.5" /> Print CRV
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* DONATIONS */}
          {activeTab === 'donations' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200">
                <h2 className="font-bold text-slate-800">Segregated Monetary Donations Ledger</h2>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Donor / Organization</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Purpose</th>
                    <th className="px-4 py-3">Payment Reference</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {donations.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-medium">{d.donor}</td>
                      <td className="px-4 py-3">{d.date}</td>
                      <td className="px-4 py-3">{d.purpose}</td>
                      <td className="px-4 py-3 font-mono text-emerald-800">{d.refNo}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatPHP(d.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'externalFunds' && (
            <ExternalFundsManagement
              externalFunds={externalFunds}
              activeRole={activeRole}
              profile={profile}
              onRefresh={refreshWorkspace}
              onAudit={logAudit}
              notify={notify}
            />
          )}

          {activeTab === 'cashAvailable' && (
            <CashAvailableManagement
              entries={cashAvailableEntries}
              totalJamboreeFund={metrics.totalJamboreeFund}
              totalFundsAvailable={metrics.totalFundsAvailable}
              releasedCashAdvances={metrics.releasedCashAdvances}
              returnedCashAdvances={metrics.returnedCashAdvances}
              verifiedCashAdvanceExpenses={metrics.verifiedCashAdvanceExpenses}
            />
          )}

          {/* TOKENS */}
          {activeTab === 'tokens' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {tokens.map((t) => (
                <div key={t.id} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  {editingTokenId === t.id ? (
                    <>
                      <input
                        aria-label={`${t.name} title`}
                        type="text"
                        value={tokenDraft.name}
                        onChange={(event) => handleTokenDraftChange('name', event.target.value)}
                        className="w-full font-bold text-slate-800 border border-slate-300 rounded px-2 py-1"
                      />
                      <textarea
                        aria-label={`${t.name} description`}
                        value={tokenDraft.description}
                        onChange={(event) => handleTokenDraftChange('description', event.target.value)}
                        rows="2"
                        className="w-full text-xs text-slate-500 mt-1 border border-slate-300 rounded px-2 py-1 resize-y"
                      />
                    </>
                  ) : (
                    <>
                      <div className="font-bold text-slate-800">{t.name}</div>
                      <div className="text-xs text-slate-500 mt-1">{t.description}</div>
                    </>
                  )}
                  <div className="mt-4 flex justify-between text-sm">
                    <label className="text-slate-600" htmlFor={`${t.id}-available`}>Available Stock:</label>
                    <div className="flex items-center gap-2 font-mono font-bold text-emerald-800">
                      <input
                        id={`${t.id}-available`}
                        aria-label={`${t.name} available stock`}
                        type="number"
                        min="0"
                        max={editingTokenId === t.id ? tokenDraft.totalStock : t.totalStock}
                        step="1"
                        value={editingTokenId === t.id ? tokenDraft.available : t.totalStock - t.issued}
                        onChange={(event) => handleTokenDraftChange('available', event.target.value)}
                        disabled={editingTokenId !== t.id || activeRole !== 'System Administrator'}
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-right text-sm disabled:bg-slate-50 disabled:border-transparent"
                      />
                      <span>/</span>
                      <input
                        aria-label={`${t.name} total stock`}
                        type="number"
                        min="0"
                        step="1"
                        value={editingTokenId === t.id ? tokenDraft.totalStock : t.totalStock}
                        onChange={(event) => handleTokenDraftChange('totalStock', event.target.value)}
                        disabled={editingTokenId !== t.id || activeRole !== 'System Administrator'}
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-right text-sm disabled:bg-slate-50 disabled:border-transparent"
                      />
                    </div>
                  </div>
                  {activeRole === 'System Administrator' && (
                    <div className="mt-4 flex justify-end gap-2">
                      {editingTokenId === t.id ? (
                        <>
                          <button
                            type="button"
                            onClick={cancelTokenEdit}
                            className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-semibold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => saveTokenEdit(t.id)}
                            className="px-3 py-1.5 bg-[#115E34] text-white rounded-lg text-sm font-semibold"
                          >
                            Save Changes
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startTokenEdit(t)}
                          disabled={editingTokenId !== null}
                          className="px-3 py-1.5 border border-[#115E34] text-[#115E34] rounded-lg text-sm font-semibold disabled:opacity-50"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {activeTab === 'advances' && (
            <CashAdvanceManagement
              advances={advances}
              liquidations={liquidations}
              transactions={cashAdvanceTransactions}
              reimbursements={cashAdvanceReimbursements}
              history={cashAdvanceHistory}
              totalFundsAvailable={metrics.totalFundsAvailable}
              totalUnliquidated={metrics.totalUnliquidated}
              profile={profile}
              activeRole={activeRole}
              isLocked={isLocked}
              onRefresh={refreshWorkspace}
              notify={notify}
            />
          )}

          {/* CASH ACCOUNTS */}
          {activeTab === 'accounts' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {accounts.map((acc) => (
                <div key={acc.id} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                  <div className="text-xs font-semibold text-slate-500 uppercase">{acc.type}</div>
                  <div className="font-bold text-slate-900 text-base mt-1">{acc.name}</div>
                  <div className="text-2xl font-mono font-bold text-emerald-800 mt-3">{formatPHP(acc.balance)}</div>
                </div>
              ))}
            </div>
          )}

          {/* REPORTS */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              <FinancialReports
                registrationPayments={registrationPayments}
                externalFunds={externalFunds}
                liquidations={liquidations}
              />
              <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
                <h2 className="font-bold text-slate-800 text-base">Jamboree Statement of Cash Receipts & Disbursements</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                    <div className="font-bold text-emerald-900">CASH INFLOWS</div>
                    <div className="flex justify-between"><span>Registration Fee Collections:</span><span className="font-mono">{formatPHP(metrics.totalCollected)}</span></div>
                    <div className="flex justify-between"><span>Council Funds:</span><span className="font-mono">{formatPHP(metrics.totalCouncilFunds)}</span></div>
                    <div className="flex justify-between"><span>External Donation Funds:</span><span className="font-mono">{formatPHP(metrics.totalExternalDonationFunds)}</span></div>
                    <div className="flex justify-between"><span>Segregated Monetary Donations:</span><span className="font-mono">{formatPHP(metrics.totalDonations)}</span></div>
                    <div className="flex justify-between font-bold border-t pt-2"><span>Total Inflows:</span><span className="font-mono">{formatPHP(metrics.totalCollected + metrics.totalCouncilFunds + metrics.totalExternalDonationFunds + metrics.totalDonations)}</span></div>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                    <div className="font-bold text-rose-900">OUTFLOWS & ADVANCES</div>
                    <div className="flex justify-between"><span>Approved / Released Cash Advances:</span><span className="font-mono">{formatPHP(metrics.releasedAdvances)}</span></div>
                    <div className="flex justify-between font-bold border-t pt-2"><span>Net Ending Cash Position:</span><span className="font-mono">{formatPHP(metrics.totalCash)}</span></div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SETTINGS & AUDIT LOGS */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
                <h2 className="font-bold text-slate-800">Jamboree Lifecycle Status & Governance</h2>
                <div className="flex flex-wrap gap-2">
                  {['Draft', 'Active', 'Closed', 'Archived'].map((st) => (
                    <button
                      key={st}
                      onClick={() => handleJamboreeStatusChange(st)}
                      disabled={activeRole !== 'System Administrator'}
                      className={`px-4 py-2 rounded-lg text-sm font-semibold border ${
                        settings.status === st ? 'bg-[#115E34] text-white border-[#115E34]' : 'bg-white text-slate-700 border-slate-300'
                      } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-500">
                  Note: Closing an event still allows late registrations, collections, liquidations, and adjustments. Only <strong>Archived</strong> locks ordinary transactions.
                </p>
              </div>

              <div className="bg-rose-50 p-5 rounded-xl border border-rose-200 shadow-sm space-y-3">
                <div>
                  <h2 className="font-bold text-rose-900">Reset System Records</h2>
                  <p className="text-xs text-rose-700 mt-1">
                    Clears registered contingents and participants, cash advances, liquidations, donations, CRVs, and token records. Account balances are reset to zero. Jamboree settings and registration prices are preserved.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSystemReset}
                  disabled={activeRole !== 'System Administrator'}
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-700 text-white hover:bg-rose-800 disabled:bg-slate-300 disabled:text-slate-500"
                >
                  Clear All Records
                </button>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 font-bold text-slate-800">Immutable Security & Financial Audit Trail</div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Timestamp</th>
                      <th className="px-4 py-2.5">Actor Role</th>
                      <th className="px-4 py-2.5">Action</th>
                      <th className="px-4 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-2 font-mono">{log.timestamp}</td>
                        <td className="px-4 py-2 font-semibold">{log.actor}</td>
                        <td className="px-4 py-2 font-mono text-emerald-800">{log.action}</td>
                        <td className="px-4 py-2">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {registrationConfirmation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (!registrationBusy && event.target === event.currentTarget) setRegistrationConfirmation(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="registration-confirm-title"
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <header className="border-b border-slate-200 p-5">
              <h2 id="registration-confirm-title" className="text-lg font-bold text-slate-900">Confirm Registration</h2>
              <p className="mt-1 text-sm text-slate-500">Review the contingent roster and fee breakdown. The shared bank reference is saved with the registration payment; CRVs are reserved for cash advance or purchase releases.</p>
            </header>

            <div className="space-y-5 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
                <div><span className="block text-xs font-semibold uppercase text-slate-500">School / Unit</span><span className="font-medium text-slate-900">{registrationConfirmation.group.school}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">Division</span><span className="font-medium text-slate-900">{registrationConfirmation.group.division}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">District</span><span className="font-medium text-slate-900">{registrationConfirmation.group.district}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">Bank Transfer / Deposit Reference No.</span><span className="font-medium text-slate-900">{registrationConfirmation.group.bankReference}</span></div>
              </div>

              {registrationConfirmation.duplicateMatches.length > 0 && (
                <div className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
                  <div>
                    <div className="font-bold">Possible duplicate participants found</div>
                    <p className="mt-1 text-xs">
                      {registrationConfirmation.duplicateMatches.map((participant) => `${participant.fullName} (${participant.id}, ${participant.school})`).join('; ')}
                    </p>
                    <p className="mt-1 text-xs">Confirm only if these are separate participants.</p>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Participant</th>
                      <th className="px-4 py-3">Age</th>
                      <th className="px-4 py-3">Gender</th>
                      <th className="px-4 py-3">Section</th>
                      <th className="px-4 py-3 text-right">Registration Fee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {registrationConfirmation.participants.map((participant) => (
                      <tr key={participant.id}>
                        <td className="px-4 py-3 font-medium text-slate-900">{participant.fullName}</td>
                        <td className="px-4 py-3">{participant.age}</td>
                        <td className="px-4 py-3">{participant.sex}</td>
                        <td className="px-4 py-3">{participant.category}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatPHP(participant.feeSnapshot)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border border-slate-200">
                <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-800">Fee Breakdown by Section</div>
                <div className="divide-y divide-slate-100">
                  {REGISTRATION_SECTIONS.filter((section) =>
                    registrationConfirmation.participants.some((participant) => participant.category === section)
                  ).map((section) => {
                    const sectionParticipants = registrationConfirmation.participants.filter((participant) => participant.category === section);
                    const subtotal = sectionParticipants.reduce((sum, participant) => sum + participant.feeSnapshot, 0);
                    return (
                      <div key={section} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                        <span className="text-slate-700">{section} <span className="text-xs text-slate-500">({sectionParticipants.length} × {formatPHP(rates[section])})</span></span>
                        <span className="font-mono font-semibold text-slate-900">{formatPHP(subtotal)}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 bg-emerald-50 px-4 py-4">
                  <div>
                    <div className="font-bold text-emerald-950">Total Paid by Bank Transfer</div>
                    <div className="text-xs text-emerald-800">{registrationConfirmation.participants.length} participants · no CRV issued for registration</div>
                  </div>
                  <div className="text-lg font-bold font-mono text-emerald-950">
                    {formatPHP(registrationConfirmation.participants.reduce((sum, participant) => sum + participant.feeSnapshot, 0))}
                  </div>
                </div>
              </div>
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={registrationBusy}
                onClick={() => setRegistrationConfirmation(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Review / Cancel
              </button>
              <button
                type="button"
                disabled={registrationBusy}
                onClick={confirmContingentRegistration}
                className="flex items-center justify-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {registrationBusy ? 'Saving registration...' : 'Confirm & Mark Paid'}
              </button>
            </footer>
          </section>
        </div>
      )}

      {viewingGroup && (
        <div
          id="contingent-registration-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeViewingGroupModal();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="contingent-registration-title"
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div id="printable-contingent-registration" className="overflow-y-auto p-6">
              <header className="mb-6 border-b border-slate-300 pb-4 text-center">
                <div className="text-xs font-bold uppercase tracking-widest text-slate-600">Boy Scouts of the Philippines · Agusan Council</div>
                <h2 id="contingent-registration-title" className="mt-1 text-xl font-bold text-slate-900">{settings.jamboreeName}</h2>
                <p className="mt-1 text-sm text-slate-600">{settings.venue}</p>
                <h3 className="mt-4 text-lg font-bold text-slate-900">Contingent Registration Report</h3>
              </header>

              <div className="mb-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><span className="block text-xs font-semibold uppercase text-slate-500">Contingent</span><span className="font-mono font-semibold text-emerald-800">{viewingGroup.refNo}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">School / Unit</span><span className="font-medium text-slate-900">{viewingGroup.school}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">Division</span><span className="font-medium text-slate-900">{viewingGroup.division}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">District</span><span className="font-medium text-slate-900">{viewingGroup.district}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">Registration Date</span><span className="font-medium text-slate-900">{viewingGroup.regDate || '—'}</span></div>
                <div><span className="block text-xs font-semibold uppercase text-slate-500">Bank Reference</span><span className="font-medium text-slate-900">{viewingGroup.bankReference || '—'}</span></div>
              </div>

              <div className="mb-5 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-4">
                <div><span className="block text-xs text-slate-500">Participants</span><span className="font-mono font-semibold">{viewingGroupParticipants.length}</span></div>
                <div><span className="block text-xs text-slate-500">Total Fees</span><span className="font-mono font-semibold">{formatPHP(viewingGroupFees)}</span></div>
                <div><span className="block text-xs text-slate-500">Paid</span><span className="font-mono font-semibold">{formatPHP(viewingGroupPaid)}</span></div>
                <div>
                  <span className="block text-xs text-slate-500">Balance</span>
                  <span className={`font-mono font-semibold ${viewingGroupFees - viewingGroupPaid > 0 ? 'text-rose-700' : ''}`}>
                    {formatPHP(viewingGroupFees - viewingGroupPaid)}
                  </span>
                </div>
              </div>

              {contingentPaymentDraft && contingentPaymentDraft.groupId === viewingGroup.id && (
                <form
                  onSubmit={handleConfirmContingentPayment}
                  className="mb-5 rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 print:hidden"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-emerald-950">
                        Mark Contingent Receivable as Paid · {viewingGroup.refNo}
                      </h4>
                      <p className="mt-0.5 text-xs text-emerald-900">
                        Recording payment for{' '}
                        {contingentPaymentDraft.participants.length === 1
                          ? contingentPaymentDraft.participants[0].fullName
                          : `${contingentPaymentDraft.participants.length} unpaid participants`}
                        {' · '}
                        <span className="font-mono font-bold">
                          {formatPHP(contingentPaymentDraft.participants.reduce(
                            (sum, participant) => sum + Math.max(participant.feeSnapshot - participant.paidAmount, 0),
                            0,
                          ))}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={contingentPaymentBusy}
                      onClick={() => setContingentPaymentDraft(null)}
                      className="rounded border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-xs font-semibold text-slate-700">
                      Payable Amount (₱) *
                      <input
                        type="number"
                        min="0.01"
                        max={contingentPaymentDraft.maxPayable}
                        step="0.01"
                        value={contingentPaymentDraft.payableAmount}
                        onChange={(event) => setContingentPaymentDraft((current) => ({
                          ...current,
                          payableAmount: event.target.value,
                        }))}
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-700">
                      Payment Method
                      <select
                        value={contingentPaymentDraft.paymentMethod}
                        onChange={(event) => setContingentPaymentDraft((current) => ({
                          ...current,
                          paymentMethod: event.target.value,
                        }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                      >
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Cash">Cash</option>
                        <option value="GCash / E-Wallet">GCash / E-Wallet</option>
                      </select>
                    </label>
                    <label className="text-xs font-semibold text-slate-700">
                      Reference Number {contingentPaymentDraft.paymentMethod === 'Cash' ? '(optional)' : '*'}
                      <input
                        type="text"
                        value={contingentPaymentDraft.referenceNumber}
                        onChange={(event) => setContingentPaymentDraft((current) => ({
                          ...current,
                          referenceNumber: event.target.value,
                        }))}
                        placeholder="e.g. Deposit slip / transfer ref"
                        required={contingentPaymentDraft.paymentMethod !== 'Cash'}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-700">
                      Remarks (optional)
                      <input
                        type="text"
                        value={contingentPaymentDraft.remarks}
                        onChange={(event) => setContingentPaymentDraft((current) => ({
                          ...current,
                          remarks: event.target.value,
                        }))}
                        placeholder="e.g. Paid balance for added scout"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                      />
                    </label>
                  </div>

                  <div className="mt-3 flex justify-end">
                    <button
                      type="submit"
                      disabled={contingentPaymentBusy}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A361E] disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {contingentPaymentBusy ? 'Saving payment…' : 'Confirm Payment'}
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Participant ID</th>
                      <th className="px-3 py-2">Full Name</th>
                      <th className="px-3 py-2">School / Unit</th>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2 text-right">Age</th>
                      <th className="px-3 py-2">Gender</th>
                      <th className="px-3 py-2 text-right print:hidden">Fee</th>
                      <th className="px-3 py-2 text-right print:hidden">Paid</th>
                      <th className="px-3 py-2 text-center">QR Code</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewingGroupParticipants.map((participant) => (
                      <tr key={participant.id}>
                        <td className="px-3 py-2 font-mono text-xs">{participant.id}</td>
                        <td className="px-3 py-2 font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            {participant.fullName}
                            {isSafeFromHarmName(participant.fullName, participant.id) && (
                              <ShieldAlert
                                className="h-4 w-4 shrink-0 text-amber-700"
                                aria-label="Scouts Safe From Harm violation ongoing"
                                title="Scouts Safe From Harm violation ongoing"
                              />
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-2">{participant.school || viewingGroup.school || '—'}</td>
                        <td className="px-3 py-2">{participant.category}</td>
                        <td className="px-3 py-2 text-right">{participant.age ?? '—'}</td>
                        <td className="px-3 py-2">{participant.sex || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono print:hidden">{formatPHP(participant.feeSnapshot)}</td>
                        <td className="px-3 py-2 text-right font-mono print:hidden">{formatPHP(participant.paidAmount)}</td>
                        <td className="px-3 py-2 text-center">
                          <QRCodeSVG
                            value={buildParticipantLookupUrl(participant.id)}
                            size={64}
                            level="M"
                            marginSize={1}
                            title={`Participant lookup QR code for ${participant.fullName} (${participant.id})`}
                            className="mx-auto h-14 w-14 print:h-12 print:w-12"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          <div className="flex items-center justify-end gap-2">
                            <span className={participant.feeSnapshot - participant.paidAmount > 0 ? 'font-semibold text-rose-700' : ''}>
                              {formatPHP(participant.feeSnapshot - participant.paidAmount)}
                            </span>
                            {participant.feeSnapshot - participant.paidAmount > 0 && canRecordContingentPayments && !isLocked && (
                              <button
                                type="button"
                                disabled={contingentPaymentBusy}
                                onClick={() => openContingentPaymentForm(viewingGroup, [participant])}
                                className="rounded border border-amber-500 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 print:hidden"
                              >
                                Pay Balance
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {viewingGroupParticipants.length === 0 && (
                      <tr><td colSpan="10" className="px-3 py-6 text-center text-slate-500">No participants in this contingent.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4 print:hidden">
              {viewingGroupFees - viewingGroupPaid > 0 && canRecordContingentPayments && !isLocked && (
                <button
                  type="button"
                  disabled={contingentPaymentBusy}
                  onClick={() => openContingentPaymentForm(viewingGroup, viewingGroupParticipants)}
                  className="mr-auto flex items-center gap-2 rounded-lg border border-amber-500 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Pay Balance ({formatPHP(viewingGroupFees - viewingGroupPaid)})
                </button>
              )}
              <button
                type="button"
                disabled={contingentPaymentBusy}
                onClick={closeViewingGroupModal}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-60"
              >
                Close
              </button>
              <button
                type="button"
                onClick={downloadViewingGroupExcel}
                disabled={excelExportBusy}
                className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-60"
              >
                <Download className="h-4 w-4" /> {excelExportBusy ? 'Generating Excel...' : 'Download Excel'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white"
              >
                <Printer className="h-4 w-4" /> Print Registration
              </button>
            </footer>
          </section>
        </div>
      )}

      {selectedRegistrationBreakdown && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedRegistrationBreakdown(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="registration-breakdown-title"
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div id="printable-registration-breakdown" className="overflow-y-auto p-6">
              <header className="mb-6 border-b border-slate-300 pb-4 text-center">
                <div className="text-xs font-bold uppercase tracking-widest text-slate-600">Boy Scouts of the Philippines · Agusan Council</div>
                <h2 id="registration-breakdown-title" className="mt-1 text-xl font-bold text-slate-900">{settings.jamboreeName}</h2>
                <p className="mt-1 text-sm text-slate-600">{settings.venue}</p>
                <h3 className="mt-4 text-lg font-bold text-slate-900">
                  Registered Participants by {selectedRegistrationBreakdown.type === 'division' ? 'District' : 'School / Unit'}
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  {selectedRegistrationBreakdown.type === 'division'
                    ? `Division: ${selectedRegistrationBreakdown.item.name}`
                    : `Division: ${selectedRegistrationBreakdown.item.division} · District: ${selectedRegistrationBreakdown.item.district}`}
                </p>
                <p className="mt-1 text-xs text-slate-500">Report generated {new Date().toLocaleDateString()}</p>
              </header>

              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-slate-400 text-xs uppercase text-slate-600">
                    <th className="py-2 pr-4">#</th>
                    <th className="py-2 pr-4">{selectedRegistrationBreakdown.type === 'division' ? 'District' : 'School / Unit'}</th>
                    <th className="py-2 text-right">Number of Participants</th>
                  </tr>
                </thead>
                <tbody>
                  {registrationBreakdownRows.map((row, index) => (
                    <tr key={row.key} className="border-b border-slate-200">
                      <td className="py-3 pr-4 text-slate-500">{index + 1}</td>
                      <td className="py-3 pr-4 font-medium text-slate-900">{row.name}</td>
                      <td className="py-3 text-right font-mono">{row.value}</td>
                    </tr>
                  ))}
                  {registrationBreakdownRows.length === 0 && (
                    <tr>
                      <td colSpan="3" className="py-6 text-center text-slate-500">No participants are currently registered in this breakdown.</td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-400 font-bold">
                    <td colSpan="2" className="py-3 pr-4">Total Participants</td>
                    <td className="py-3 text-right font-mono">{registrationBreakdownTotal}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 p-4 print:hidden">
              <button
                type="button"
                onClick={() => setSelectedRegistrationBreakdown(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-2 rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white"
              >
                <Printer className="h-4 w-4" /> Print Report
              </button>
            </footer>
          </section>
        </div>
      )}

      {displayNameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (!displayNameBusy && event.target === event.currentTarget) setDisplayNameModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveDisplayName}
            className="w-full max-w-md rounded-xl bg-white shadow-xl"
          >
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-lg font-bold text-slate-900">Change display name</h2>
              <p className="mt-1 text-xs text-slate-500">This name will appear in your profile and activity records.</p>
            </div>
            <div className="px-5 py-4">
              <label className="block text-xs font-semibold text-slate-600">
                Display name
                <input
                  value={displayNameDraft}
                  onChange={(event) => setDisplayNameDraft(event.target.value)}
                  maxLength={80}
                  autoFocus
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={displayNameBusy}
                onClick={() => setDisplayNameModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={displayNameBusy}
                className="rounded-lg bg-[#115E34] px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-400"
              >
                {displayNameBusy ? 'Saving...' : 'Save Name'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable CRV Modal */}
      {selectedCrv && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 shadow-xl space-y-4">
            <div id="printable-crv-voucher" className="border-2 border-slate-800 p-6 space-y-4">
              <div className="text-center border-b-2 border-slate-800 pb-3">
                <div className="text-xs font-bold tracking-widest uppercase">Boy Scouts of the Philippines</div>
                <div className="text-lg font-black text-[#0A361E]">AGUSAN COUNCIL</div>
                <div className="text-xs text-slate-600">{settings.jamboreeName} • {settings.venue}</div>
                <div className="mt-2 inline-block px-3 py-1 bg-slate-900 text-white font-bold text-xs tracking-wider uppercase">
                  Cash Release Voucher ({selectedCrv.type})
                </div>
              </div>

              <div className="flex justify-between text-sm">
                <div><span className="font-semibold">Serial No.:</span> <span className="font-mono font-bold text-rose-700">{selectedCrv.crvNo}</span></div>
                <div><span className="font-semibold">Date Issued:</span> {selectedCrv.date}</div>
              </div>

              <div className="space-y-2 text-sm border-y border-slate-300 py-3">
                <div><span className="font-semibold">Received From / Payee:</span> {selectedCrv.party}</div>
                <div><span className="font-semibold">Amount in Figures:</span> <span className="font-mono font-bold text-base">{formatPHP(selectedCrv.amount)}</span></div>
                <div><span className="font-semibold">Amount in Words:</span> <span className="italic">{numberToWordsPHP(selectedCrv.amount)}</span></div>
                <div><span className="font-semibold">Particulars:</span> {selectedCrv.description}</div>
                <div><span className="font-semibold">Payment Method:</span> {selectedCrv.method} (Ref: {selectedCrv.refNo})</div>
              </div>

              <div className="grid grid-cols-2 gap-6 pt-6 text-xs text-center">
                <div>
                  <div className="border-b border-slate-800 pb-1 font-semibold">{selectedCrv.issuedBy}</div>
                  <div className="text-slate-500 mt-1">Issued By / Authorized Signature</div>
                </div>
                <div>
                  <div className="border-b border-slate-800 pb-1 font-semibold">&nbsp;</div>
                  <div className="text-slate-500 mt-1">Received / Acknowledged By</div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button onClick={() => setSelectedCrv(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">
                Close
              </button>
              <button onClick={() => window.print()} className="px-4 py-2 text-sm bg-[#115E34] text-white font-semibold rounded-lg flex items-center gap-2">
                <Printer className="w-4 h-4" /> Print / Save PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
