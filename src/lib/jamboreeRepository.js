import { supabase } from './supabase';
import { computeAge } from './utils';

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return supabase;
}

function unwrap(result) {
  if (result.error) throw result.error;
  return result.data;
}

export async function loadJamboreeData(profile) {
  const client = requireSupabase();
  const [
    settingsResult,
    ratesResult,
    groupsResult,
    participantsResult,
    paymentsResult,
    crvsResult,
    donationsResult,
    externalFundsResult,
    cashAvailableEntriesResult,
    tokensResult,
    issuancesResult,
    accountsResult,
    advancesResult,
    liquidationsResult,
    liquidationItemsResult,
    cashAdvanceTransactionsResult,
    cashAdvanceReimbursementsResult,
    cashAdvanceHistoryResult,
    auditLogsResult,
    palaroRatesResult,
    palaroRegistrationsResult,
    palaroRegistrationGroupsResult,
    staffMembersResult,
    serviceTeamMembersResult,
    safeFromHarmNamesResult,
    accompanyingAdultCarPassesResult,
  ] = await Promise.all([
    client.from('jamboree_settings').select('*').eq('id', 1).single(),
    client.from('fee_rates').select('category, amount'),
    client.from('registration_groups').select('*').order('created_at', { ascending: false }),
    client.from('participants').select('*').order('created_at', { ascending: false }),
    client.from('payments').select('participant_id, amount, payment_date, voided_at'),
    client.from('crv_vouchers').select('*').order('created_at', { ascending: false }),
    client.from('donations').select('*').order('created_at', { ascending: false }),
    client.from('external_funds').select('*').order('date_received', { ascending: false }),
    client.from('cash_available_entries').select('*').order('received_date', { ascending: false }),
    client.from('token_categories').select('*').order('created_at', { ascending: true }),
    client.from('token_issuances').select('token_category_id, quantity_issued'),
    client.from('cash_accounts').select('*').order('account_name', { ascending: true }),
    client.from('cash_advances').select('*').order('created_at', { ascending: false }),
    client.from('liquidations').select('*').order('created_at', { ascending: false }),
    client.from('liquidation_items').select('*'),
    client.from('cash_advance_transactions').select('*').order('created_at', { ascending: false }),
    client.from('cash_advance_reimbursements').select('*').order('created_at', { ascending: false }),
    client.from('cash_advance_history').select('*').order('created_at', { ascending: false }),
    client.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
    client.from('palaro_fee_rates').select('category, amount').order('category'),
    client.from('palaro_registrations').select('*').is('archived_at', null).order('created_at', { ascending: false }),
    client.from('palaro_registration_groups').select('*').order('created_at', { ascending: false }),
    client.from('staff_members').select('id_number, full_name, designation, car_pass_issued, car_pass_deactivated').order('full_name'),
    client.from('service_team_members').select('id_number, full_name, designation').order('full_name'),
    client.from('safe_from_harm_names').select('id, full_name').order('full_name'),
    client.from('accompanying_adult_car_passes').select('*').order('created_at', { ascending: false }),
  ]);

  const settings = unwrap(settingsResult);
  const ratesRows = unwrap(ratesResult);
  const groupsRows = unwrap(groupsResult);
  const participantsRows = unwrap(participantsResult);
  const paymentsRows = unwrap(paymentsResult);
  const crvsRows = unwrap(crvsResult);
  const donationsRows = unwrap(donationsResult);
  const externalFundsRows = unwrap(externalFundsResult);
  const cashAvailableEntriesRows = unwrap(cashAvailableEntriesResult);
  const tokensRows = unwrap(tokensResult);
  const issuancesRows = unwrap(issuancesResult);
  const accountsRows = unwrap(accountsResult);
  const advancesRows = unwrap(advancesResult);
  const liquidationsRows = unwrap(liquidationsResult);
  const liquidationItemsRows = unwrap(liquidationItemsResult);
  const cashAdvanceTransactionsRows = unwrap(cashAdvanceTransactionsResult);
  const cashAdvanceReimbursementsRows = unwrap(cashAdvanceReimbursementsResult);
  const cashAdvanceHistoryRows = unwrap(cashAdvanceHistoryResult);
  const auditLogsRows = unwrap(auditLogsResult);
  const palaroRatesRows = unwrap(palaroRatesResult);
  const palaroRegistrationsRows = unwrap(palaroRegistrationsResult);
  const palaroRegistrationGroupsRows = unwrap(palaroRegistrationGroupsResult);
  const staffMembersRows = unwrap(staffMembersResult);
  const serviceTeamMembersRows = unwrap(serviceTeamMembersResult);
  const safeFromHarmNamesRows = unwrap(safeFromHarmNamesResult);
  const accompanyingAdultCarPassRows = unwrap(accompanyingAdultCarPassesResult);
  const palaroRegistrations = palaroRegistrationsRows.map((registration) => ({
    id: registration.participant_code || registration.id,
    dbId: registration.id,
    groupId: registration.group_id,
    participantCode: registration.participant_code || registration.id,
    fullName: registration.full_name,
    division: registration.division || '',
    district: registration.district || '',
    age: registration.age,
    sex: registration.sex,
    category: registration.category,
    school: registration.school || '',
    fee: Number(registration.fee_snapshot),
    paymentMethod: registration.payment_method,
    paymentReference: registration.payment_reference || '',
    registrationDate: registration.registration_date,
  }));
  const palaroRegistrationGroups = palaroRegistrationGroupsRows.map((group) => {
    const groupParticipants = palaroRegistrations.filter((participant) => participant.groupId === group.id);
    return {
      id: group.id,
      refNo: group.group_ref_no,
      division: group.division,
      district: group.district,
      paymentMethod: group.payment_method,
      paymentReference: group.payment_reference || '',
      registrationDate: group.registration_date,
      participants: groupParticipants,
      totalCollected: groupParticipants.reduce((sum, participant) => sum + participant.fee, 0),
    };
  });

  const activePaymentsRows = paymentsRows.filter((payment) => !payment.voided_at);
  const paymentTotals = activePaymentsRows.reduce((totals, payment) => {
    totals.set(payment.participant_id, (totals.get(payment.participant_id) || 0) + Number(payment.amount));
    return totals;
  }, new Map());
  const profileNames = new Map([[profile.id, profile.full_name]]);
  const cashAdvanceReleaseNames = new Map(
    advancesRows
      .filter((advance) => advance.crv_serial && advance.released_by_name)
      .map((advance) => [advance.crv_serial, advance.released_by_name]),
  );
  const activeGroupsRows = groupsRows.filter((group) => !group.archived_at);
  const groupMap = new Map(activeGroupsRows.map((group) => [group.id, group]));
  const nextGroupNumber = groupsRows.reduce((highest, group) => {
    const match = group.group_ref_no.match(/^AGU-(\d+)$/);
    return Math.max(highest, Number(match?.[1] || 0));
  }, 0) + 1;
  const advancesMap = new Map(advancesRows.map((advance) => [advance.id, advance]));
  const issuedTotals = issuancesRows.reduce((totals, issuance) => {
    totals.set(
      issuance.token_category_id,
      (totals.get(issuance.token_category_id) || 0) + Number(issuance.quantity_issued),
    );
    return totals;
  }, new Map());

  return {
    settings: {
      jamboreeName: settings.jamboree_name,
      theme: settings.description || '',
      venue: settings.venue,
      startDate: settings.start_date,
      endDate: settings.end_date,
      status: settings.status,
    },
    rates: Object.fromEntries(ratesRows.map((rate) => [rate.category, Number(rate.amount)])),
    registrationCollections: activePaymentsRows.reduce((sum, payment) => sum + Number(payment.amount), 0),
    palaroRates: Object.fromEntries(palaroRatesRows.map((rate) => [rate.category, Number(rate.amount)])),
    palaroRegistrationGroups,
    palaroRegistrations,
    staffMembers: staffMembersRows.map((member) => ({
      idNumber: member.id_number,
      fullName: member.full_name,
      designation: member.designation,
      carPassIssued: member.car_pass_issued,
      carPassDeactivated: member.car_pass_deactivated,
    })),
    serviceTeamMembers: serviceTeamMembersRows.map((member) => ({
      idNumber: member.id_number,
      fullName: member.full_name,
      designation: member.designation,
    })),
    safeFromHarmNames: safeFromHarmNamesRows.map((entry) => ({
      id: entry.id,
      fullName: entry.full_name,
    })),
    accompanyingAdultCarPasses: accompanyingAdultCarPassRows.map((pass) => ({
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
    })),
    palaroCollections: palaroRegistrationsRows.reduce((sum, registration) => sum + Number(registration.fee_snapshot), 0),
    registrationPayments: [
      ...activePaymentsRows.map((payment) => ({
        date: payment.payment_date,
        amount: Number(payment.amount),
      })),
      ...palaroRegistrationsRows.map((registration) => ({
        date: registration.registration_date,
        amount: Number(registration.fee_snapshot),
      })),
    ],
    participantHistory: participantsRows.map((participant) => ({
      id: participant.participant_code,
      fullName: participant.full_name,
    })),
    nextGroupNumber,
    groups: activeGroupsRows.map((group) => ({
      id: group.id,
      refNo: group.group_ref_no,
      division: group.division,
      district: group.district,
      school: group.school,
      bankReference: group.bank_reference,
      regDate: group.registration_date,
      personnel: group.registered_by ? (profileNames.get(group.registered_by) || 'Staff member') : 'Staff member',
    })),
    participants: participantsRows
      .filter((participant) =>
        !participant.archived_at && groupMap.has(participant.group_id)
      )
      .map((participant) => ({
        id: participant.participant_code,
        dbId: participant.id,
        groupId: participant.group_id,
        fullName: participant.full_name,
        sex: participant.sex,
        age: participant.age ?? computeAge(participant.date_of_birth),
        dob: participant.date_of_birth,
        category: participant.category,
        feeSnapshot: Number(participant.fee_snapshot),
        division: groupMap.get(participant.group_id)?.division || '',
        district: groupMap.get(participant.group_id)?.district || '',
        school: participant.school || groupMap.get(participant.group_id)?.school || '',
        regDate: participant.registration_date,
        paidAmount: paymentTotals.get(participant.id) || 0,
      })),
    crvs: crvsRows.map((voucher) => ({
      crvNo: voucher.crv_serial,
      type: voucher.transaction_type,
      date: voucher.issued_date,
      party: voucher.received_from_or_payee,
      amount: Number(voucher.amount),
      method: voucher.payment_method,
      refNo: voucher.reference_number || '-',
      description: voucher.description,
      issuedBy: voucher.issued_by === profile.id
        ? profile.full_name
        : cashAdvanceReleaseNames.get(voucher.crv_serial) || 'Authorized Staff',
      status: voucher.is_voided ? 'Voided' : 'Active',
    })),
    donations: donationsRows.map((donation) => ({
      id: donation.id,
      donor: donation.donor_name,
      date: donation.donation_date,
      purpose: donation.purpose,
      refNo: donation.reference_number || '-',
      amount: Number(donation.amount),
    })),
    externalFunds: externalFundsRows.map((fund) => ({
      id: fund.id,
      fundType: fund.fund_type,
      amount: Number(fund.amount),
      sourceReference: fund.source_reference,
      dateReceived: fund.date_received,
      notes: fund.notes || '',
      status: fund.status,
      createdBy: fund.created_by,
      createdAt: fund.created_at,
      updatedAt: fund.updated_at,
      voidedBy: fund.voided_by,
      voidedAt: fund.voided_at,
      voidReason: fund.void_reason || '',
    })),
    cashAvailableEntries: cashAvailableEntriesRows.map((entry) => ({
      id: entry.id,
      amount: Number(entry.amount),
      source: entry.source,
      receivedDate: entry.received_date,
      isOpeningBalance: entry.is_opening_balance,
      externalFundId: entry.external_fund_id || '',
      notes: entry.notes || '',
      status: entry.status,
      voidedBy: entry.voided_by,
      voidedAt: entry.voided_at,
      voidReason: entry.void_reason || '',
      createdBy: entry.created_by,
      createdAt: entry.created_at,
    })),
    tokens: tokensRows.map((token) => ({
      id: token.id,
      name: token.name,
      description: token.description || '',
      totalStock: Number(token.total_quantity),
      issued: issuedTotals.get(token.id) || 0,
    })),
    accounts: accountsRows.map((account) => ({
      id: account.id,
      name: account.account_name,
      type: account.account_type,
      balance: Number(account.current_balance),
    })),
    advances: advancesRows.map((advance) => ({
      id: advance.request_no,
      dbId: advance.id,
      requesterId: advance.requester_id,
      requester: advance.recipient_name || profileNames.get(advance.requester_id) || `Staff (${advance.requester_id.slice(0, 8)})`,
      category: advance.expense_category,
      purpose: advance.purpose,
      amount: Number(advance.requested_amount),
      dateNeeded: advance.date_needed,
      requestDate: advance.request_date,
      supportingDocument: advance.supporting_document_url,
      releaseReceipt: advance.release_receipt_url,
      remarks: advance.remarks || '',
      reviewedBy: advance.reviewed_by,
      reviewedByName: advance.reviewed_by_name,
      reviewedAt: advance.reviewed_at,
      releasedBy: advance.released_by,
      releasedByName: advance.released_by_name,
      releasedAt: advance.released_at,
      status: advance.status,
      crvNo: advance.crv_serial,
      accountId: advance.cash_account_id,
      cashReturned: Number(advance.cash_returned || 0),
      liquidatedAt: advance.liquidated_on,
    })),
    liquidations: liquidationsRows.map((liquidation) => {
      const advance = advancesMap.get(liquidation.cash_advance_id);
      return {
        id: liquidation.id,
        advanceDbId: liquidation.cash_advance_id,
        advanceId: advance?.request_no || liquidation.cash_advance_id,
        crvNo: liquidation.crv_serial,
        requester: advance
          ? (profileNames.get(advance.requester_id) || `Staff (${advance.requester_id.slice(0, 8)})`)
          : 'Staff member',
        advanceAmount: Number(advance?.requested_amount || 0),
        status: liquidation.status,
        cashReturned: Number(liquidation.cash_returned || 0),
        dateSubmitted: liquidation.liquidation_date,
        submittedAt: liquidation.submitted_at,
        submittedBy: liquidation.submitted_by,
        submittedByName: liquidation.submitted_by_name,
        reviewedAt: liquidation.reviewed_at,
        reviewedBy: liquidation.reviewed_by,
        reviewedByName: liquidation.reviewed_by_name,
        returnProof: liquidation.return_proof_url,
        returnReceivedBy: liquidation.return_received_by,
        differenceExplanation: liquidation.difference_explanation,
        differenceFlagged: liquidation.difference_flagged,
        excessAmount: Number(liquidation.excess_amount || 0),
        excessSettlementMethod: liquidation.excess_settlement_method,
        reimbursementStatus: liquidation.reimbursement_status,
        remarks: liquidation.remarks || '',
        items: liquidationItemsRows
          .filter((item) => item.liquidation_id === liquidation.id)
          .map((item) => ({
            id: item.id,
            date: item.expense_date,
            category: item.expense_category,
            description: item.description,
            amount: Number(item.amount),
            receipt: item.receipt_url,
            remarks: item.remarks || '',
            status: item.review_status,
          })),
      };
    }),
    cashAdvanceTransactions: cashAdvanceTransactionsRows.map((transaction) => ({
      id: transaction.id,
      advanceId: transaction.cash_advance_id,
      liquidationId: transaction.liquidation_id,
      type: transaction.transaction_type,
      amount: Number(transaction.amount),
      notes: transaction.notes,
      actorId: transaction.actor_id,
      actorName: transaction.actor_name,
      createdAt: transaction.created_at,
    })),
    cashAdvanceReimbursements: cashAdvanceReimbursementsRows.map((reimbursement) => ({
      id: reimbursement.id,
      advanceId: reimbursement.cash_advance_id,
      liquidationId: reimbursement.liquidation_id,
      amount: Number(reimbursement.amount),
      status: reimbursement.status,
      requestedBy: reimbursement.requested_by,
      reviewedBy: reimbursement.reviewed_by,
      reviewedByName: reimbursement.reviewed_by_name,
      reviewedAt: reimbursement.reviewed_at,
      remarks: reimbursement.remarks || '',
      createdAt: reimbursement.created_at,
    })),
    cashAdvanceHistory: cashAdvanceHistoryRows.map((history) => ({
      id: history.id,
      advanceId: history.cash_advance_id,
      event: history.event,
      details: history.details || {},
      actorId: history.actor_id,
      actorName: history.actor_name,
      createdAt: history.created_at,
    })),
    auditLogs: auditLogsRows.map((log) => ({
      id: log.id,
      timestamp: log.created_at.replace('T', ' ').slice(0, 19),
      actor: log.actor_id === profile.id ? profile.full_name : (log.actor_id || 'System'),
      action: log.action,
      details: typeof log.details === 'string' ? log.details : JSON.stringify(log.details || ''),
    })),
  };
}

export async function registerContingent({ division, district, school, bankReference, participants }) {
  const client = requireSupabase();
  const result = await client.rpc('register_contingent', {
    p_division: division,
    p_district: district,
    p_school: school,
    p_bank_reference: bankReference,
    p_participants: participants.map(({ fullName, sex, age, category, school }) => ({
      fullName,
      sex,
      age: Number(age),
      category,
      school: school || null,
    })),
  });
  return unwrap(result);
}

export async function searchRegistrationId(idNumber) {
  const client = requireSupabase();
  const results = unwrap(await client.rpc('search_registration_id', {
    p_id_number: idNumber.trim(),
  }));
  if (results?.length) return results;
  return unwrap(await client.rpc('lookup_palaro_participant', {
    p_participant_code: idNumber.trim(),
  }));
}

export async function addSafeFromHarmName(fullName) {
  const client = requireSupabase();
  return unwrap(await client.from('safe_from_harm_names').insert({
    full_name: fullName.trim(),
    updated_at: new Date().toISOString(),
  }).select('id, full_name').single());
}

export async function deleteSafeFromHarmName(id) {
  const client = requireSupabase();
  return unwrap(await client.from('safe_from_harm_names').delete()
    .eq('id', id)
    .select('id')
    .single());
}

export async function saveStaffMembers(members) {
  const client = requireSupabase();
  const rows = members.map(({ fullName, designation, idNumber }) => ({
    id_number: idNumber.trim().toLocaleUpperCase(),
    full_name: fullName.trim(),
    designation: designation.trim(),
    updated_at: new Date().toISOString(),
  }));
  return unwrap(await client.from('staff_members').upsert(rows, { onConflict: 'id_number' }).select(
    'id_number, full_name, designation, car_pass_issued, car_pass_deactivated',
  ));
}

export async function updateStaffMember(currentIdNumber, { fullName, designation, idNumber }) {
  const client = requireSupabase();
  return unwrap(await client.from('staff_members').update({
    id_number: idNumber.trim().toLocaleUpperCase(),
    full_name: fullName.trim(),
    designation: designation.trim(),
    updated_at: new Date().toISOString(),
  }).eq('id_number', currentIdNumber).select(
    'id_number, full_name, designation, car_pass_issued, car_pass_deactivated',
  ).single());
}

export async function issueStaffCarPass(idNumber) {
  const client = requireSupabase();
  return unwrap(await client.from('staff_members').update({
    car_pass_issued: true,
    car_pass_deactivated: false,
    updated_at: new Date().toISOString(),
  }).eq('id_number', idNumber).select(
    'id_number, car_pass_issued, car_pass_deactivated',
  ).single());
}

export async function setStaffCarPassDeactivated(idNumber, isDeactivated) {
  const client = requireSupabase();
  return unwrap(await client.from('staff_members').update({
    car_pass_deactivated: isDeactivated,
    updated_at: new Date().toISOString(),
  }).eq('id_number', idNumber).eq('car_pass_issued', true).select(
    'id_number, car_pass_issued, car_pass_deactivated',
  ).single());
}

export async function createAccompanyingAdultCarPass({
  fullName, contactNumber, vehiclePlate, scoutParticipantCodes,
}) {
  const client = requireSupabase();
  return unwrap(await client.rpc('create_accompanying_adult_car_pass', {
    p_full_name: fullName.trim(),
    p_contact_number: contactNumber.trim() || null,
    p_vehicle_plate: vehiclePlate.trim().toLocaleUpperCase(),
    p_scout_participant_codes: scoutParticipantCodes,
  }));
}

export async function issueAccompanyingAdultCarPass(passId) {
  const client = requireSupabase();
  return unwrap(await client.rpc('issue_accompanying_adult_car_pass', {
    p_pass_id: passId,
  }));
}

export async function setAccompanyingAdultRestrictionExempt(passId, isExempt) {
  const client = requireSupabase();
  return unwrap(await client.rpc('set_accompanying_adult_restriction_exempt', {
    p_pass_id: passId,
    p_is_exempt: isExempt,
  }));
}

export async function setAccompanyingAdultCarPassValidity(passId, validFrom, validUntil) {
  const client = requireSupabase();
  return unwrap(await client.rpc('set_accompanying_adult_car_pass_validity', {
    p_pass_id: passId,
    p_valid_from: validFrom,
    p_valid_until: validUntil,
  }));
}

export async function deleteStaffMember(idNumber) {
  const client = requireSupabase();
  return unwrap(await client.from('staff_members').delete()
    .eq('id_number', idNumber)
    .select('id_number')
    .single());
}

export async function saveServiceTeamMembers(members) {
  const client = requireSupabase();
  const rows = members.map(({ fullName, designation, idNumber }) => ({
    id_number: idNumber.trim().toLocaleUpperCase(),
    full_name: fullName.trim(),
    designation: designation.trim(),
    updated_at: new Date().toISOString(),
  }));
  return unwrap(await client.from('service_team_members').upsert(rows, { onConflict: 'id_number' }).select(
    'id_number, full_name, designation',
  ));
}

export async function updateServiceTeamMember(currentIdNumber, { fullName, designation, idNumber }) {
  const client = requireSupabase();
  return unwrap(await client.from('service_team_members').update({
    id_number: idNumber.trim().toLocaleUpperCase(),
    full_name: fullName.trim(),
    designation: designation.trim(),
    updated_at: new Date().toISOString(),
  }).eq('id_number', currentIdNumber).select(
    'id_number, full_name, designation',
  ).single());
}

export async function deleteServiceTeamMember(idNumber) {
  const client = requireSupabase();
  return unwrap(await client.from('service_team_members').delete()
    .eq('id_number', idNumber)
    .select('id_number')
    .single());
}

export async function updateRegistrationGroup({
  groupId, division, district, school, bankReference, participants,
}) {
  const client = requireSupabase();
  return unwrap(await client.rpc('update_registration_group', {
    p_group_id: groupId,
    p_division: division,
    p_district: district,
    p_school: school,
    p_bank_reference: bankReference,
    p_participants: participants.map((participant) => ({
      id: participant.dbId || null,
      fullName: participant.fullName,
      age: Number(participant.age),
      sex: participant.sex,
      category: participant.category,
      school: participant.school || null,
    })),
  }));
}

export async function updatePalaroRegistrationGroup({
  groupId, division, district, paymentMethod, paymentReference, participants,
}) {
  const client = requireSupabase();
  return unwrap(await client.rpc('update_palaro_registration_group', {
    p_group_id: groupId,
    p_division: division,
    p_district: district,
    p_payment_method: paymentMethod,
    p_payment_reference: paymentReference,
    p_participants: participants.map((participant) => ({
      id: participant.dbId || null,
      fullName: participant.fullName,
      age: Number(participant.age),
      sex: participant.sex,
      category: participant.category,
      school: participant.school || null,
    })),
  }));
}

export async function archiveRegistrationGroup(groupId) {
  const client = requireSupabase();
  return unwrap(await client.rpc('archive_registration_group', {
    p_group_id: groupId,
  }));
}

export async function saveRegistrationRates(rates) {
  const client = requireSupabase();
  return unwrap(await client.from('fee_rates').upsert(
    Object.entries(rates).map(([category, amount]) => ({ category, amount })),
    { onConflict: 'category' },
  ));
}

export async function registerPalaroParticipants({
  division, district, participants, paymentMethod, paymentReference,
}) {
  const client = requireSupabase();
  return unwrap(await client.rpc('register_palaro_participants', {
    p_division: division,
    p_district: district,
    p_participants: participants.map(({ fullName, age, sex, category, school }) => ({
      fullName,
      age: Number(age),
      sex,
      category,
      school: school || null,
    })),
    p_payment_method: paymentMethod,
    p_payment_reference: paymentReference || null,
  }));
}

export async function savePalaroRates(rates) {
  const client = requireSupabase();
  return unwrap(await client.from('palaro_fee_rates').upsert(
    Object.entries(rates).map(([category, amount]) => ({ category, amount: Number(amount) })),
    { onConflict: 'category' },
  ));
}

export async function createExternalFund({ fundType, amount, sourceReference, dateReceived, notes }) {
  const client = requireSupabase();
  return unwrap(await client.from('external_funds').insert({
    fund_type: fundType,
    amount,
    source_reference: sourceReference.trim(),
    date_received: dateReceived,
    notes: notes.trim() || null,
  }).select().single());
}

export async function updateExternalFund(fundId, { fundType, amount, sourceReference, dateReceived, notes }) {
  const client = requireSupabase();
  return unwrap(await client.from('external_funds').update({
    fund_type: fundType,
    amount,
    source_reference: sourceReference.trim(),
    date_received: dateReceived,
    notes: notes.trim() || null,
  }).eq('id', fundId).eq('status', 'active').select().single());
}

export async function voidExternalFund(fundId, { actorId, reason }) {
  const client = requireSupabase();
  return unwrap(await client.from('external_funds').update({
    status: 'voided',
    voided_at: new Date().toISOString(),
    voided_by: actorId,
    void_reason: reason.trim() || null,
  }).eq('id', fundId).eq('status', 'active').select().single());
}

export async function saveJamboreeStatus(status) {
  const client = requireSupabase();
  return unwrap(await client.from('jamboree_settings').update({ status }).eq('id', 1).select().single());
}

export async function saveTokenCategory(tokenId, { name, description, totalQuantity }) {
  const client = requireSupabase();
  return unwrap(await client.from('token_categories')
    .update({ name, description, total_quantity: totalQuantity })
    .eq('id', tokenId)
    .select()
    .single());
}

export async function createCashAdvance({ purpose, amount, dateNeeded, category, recipient, supportingDocument, remarks }) {
  const client = requireSupabase();
  const { data: { user }, error } = await client.auth.getUser();
  if (error) throw error;
  if (!user) throw new Error('You must be signed in to submit a cash advance.');
  return unwrap(await client.from('cash_advances').insert({
    requester_id: user.id,
    recipient_name: recipient,
    requested_amount: amount,
    purpose,
    date_needed: dateNeeded,
    expense_category: category,
    supporting_document_url: supportingDocument || null,
    remarks: remarks || null,
  }).select().single());
}

export async function reviewCashAdvance(advanceId, decision, rejectionReason = null) {
  const client = requireSupabase();
  return unwrap(await client.rpc('review_cash_advance', {
    p_advance_id: advanceId,
    p_decision: decision,
    p_rejection_reason: rejectionReason,
  }));
}

export async function releaseCashAdvance(advanceId, releaseReceipt) {
  const client = requireSupabase();
  return unwrap(await client.rpc('release_cash_advance', {
    p_advance_id: advanceId,
    p_release_receipt_url: releaseReceipt || null,
  }));
}

export async function submitCashAdvanceLiquidation({
  advanceId, items, cashReturned, returnProof, returnReceivedBy,
  differenceExplanation, excessSettlementMethod, reimbursementRequested,
}) {
  const client = requireSupabase();
  return unwrap(await client.rpc('submit_cash_advance_liquidation', {
    p_advance_id: advanceId,
    p_items: items.map((item) => ({
      expenseDate: item.date,
      description: item.description.trim(),
      amount: Number(item.amount),
      category: item.category || '',
      receiptUrl: item.receipt,
      remarks: item.remarks || '',
    })),
    p_cash_returned: cashReturned,
    p_return_proof_url: returnProof || null,
    p_return_received_by: returnReceivedBy || null,
    p_difference_explanation: differenceExplanation || null,
    p_excess_settlement_method: excessSettlementMethod || null,
    p_reimbursement_requested: Boolean(reimbursementRequested),
  }));
}

export async function finalizeCashAdvanceLiquidation(liquidationId, remarks) {
  const client = requireSupabase();
  return unwrap(await client.rpc('finalize_cash_advance_liquidation', {
    p_liquidation_id: liquidationId,
    p_remarks: remarks || '',
  }));
}

export async function updateCashAdvanceReimbursement(reimbursementId, status, remarks) {
  const client = requireSupabase();
  return unwrap(await client.rpc('update_cash_advance_reimbursement', {
    p_reimbursement_id: reimbursementId,
    p_status: status,
    p_remarks: remarks || '',
  }));
}

export async function uploadCashAdvanceDocument(file, folder) {
  const client = requireSupabase();
  if (!file) return '';
  const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Upload a PDF, JPEG, PNG, or WebP document.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Documents must be 10 MB or smaller.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || 'file';
  const path = `cash-advances/${folder}/${crypto.randomUUID()}.${extension}`;
  const { error } = await client.storage.from('jamboree-receipts').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export async function getCashAdvanceDocumentUrl(path) {
  const client = requireSupabase();
  const { data, error } = await client.storage.from('jamboree-receipts').createSignedUrl(path, 60);
  if (error) throw error;
  return data.signedUrl;
}

export async function resetJamboreeRecords() {
  const client = requireSupabase();
  return unwrap(await client.rpc('reset_jamboree_records'));
}

export async function recordContingentPayments({
  participantIds,
  payableAmount = null,
  paymentMethod = 'Bank Transfer',
  referenceNumber = '',
  remarks = '',
  recordedBy,
}) {
  const client = requireSupabase();
  const ids = [...new Set((participantIds || []).filter(Boolean))];
  if (ids.length === 0) {
    throw new Error('Select at least one unpaid participant.');
  }
  if (!recordedBy) {
    throw new Error('Your user session could not be verified.');
  }

  const [participantsResult, paymentsResult] = await Promise.all([
    client.from('participants').select('id, fee_snapshot').in('id', ids).is('archived_at', null),
    client.from('payments').select('participant_id, amount').in('participant_id', ids).is('voided_at', null),
  ]);

  const participantRows = unwrap(participantsResult);
  const existingPayments = unwrap(paymentsResult);
  const paidTotals = existingPayments.reduce((totals, payment) => {
    totals.set(payment.participant_id, (totals.get(payment.participant_id) || 0) + Number(payment.amount));
    return totals;
  }, new Map());

  const participantsById = new Map(participantRows.map((row) => [row.id, row]));
  const unpaidEntries = ids
    .map((id) => participantsById.get(id))
    .filter(Boolean)
    .map((participant) => {
      const paidSoFar = paidTotals.get(participant.id) || 0;
      const balance = Number((Number(participant.fee_snapshot) - paidSoFar).toFixed(2));
      return balance > 0 ? { id: participant.id, balance } : null;
    })
    .filter(Boolean);

  if (unpaidEntries.length === 0) {
    throw new Error('All selected participants are already fully paid.');
  }

  const totalRemaining = Number(
    unpaidEntries.reduce((sum, entry) => sum + entry.balance, 0).toFixed(2),
  );
  const requestedAmount = payableAmount === null || payableAmount === ''
    ? totalRemaining
    : Number(Number(payableAmount).toFixed(2));

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new Error('Enter a payable amount greater than zero.');
  }
  if (requestedAmount > totalRemaining + 0.001) {
    throw new Error(`Payable amount cannot exceed the remaining balance (${totalRemaining.toFixed(2)}).`);
  }

  const paymentDate = new Date().toISOString().slice(0, 10);
  const cleanedMethod = String(paymentMethod || 'Bank Transfer').trim() || 'Bank Transfer';
  const cleanedReference = String(referenceNumber || '').trim() || null;
  const cleanedRemarks = String(remarks || '').trim() || null;

  let remainingToAllocate = requestedAmount;
  const paymentRows = [];
  for (const entry of unpaidEntries) {
    if (remainingToAllocate <= 0) break;
    const allocated = Number(Math.min(entry.balance, remainingToAllocate).toFixed(2));
    if (allocated <= 0) continue;
    paymentRows.push({
      participant_id: entry.id,
      amount: allocated,
      payment_date: paymentDate,
      payment_method: cleanedMethod,
      reference_number: cleanedReference,
      remarks: cleanedRemarks,
      recorded_by: recordedBy,
    });
    remainingToAllocate = Number((remainingToAllocate - allocated).toFixed(2));
  }

  unwrap(await client.from('payments').insert(paymentRows));
  const totalPaid = paymentRows.reduce((sum, row) => sum + Number(row.amount), 0);
  return { count: paymentRows.length, totalPaid };
}

export async function writeAuditLog({ actorId, action, details }) {
  const client = requireSupabase();
  return unwrap(await client.from('audit_logs').insert({
    actor_id: actorId,
    action,
    table_name: 'application',
    details: { message: details },
  }));
}
