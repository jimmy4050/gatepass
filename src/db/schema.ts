import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Roles
export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  description: text('description'),
  isSystem: boolean('is_system').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Permissions
export const permissions = pgTable('permissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  module: text('module').notNull(),
  description: text('description'),
});

// 3. Role Permissions
export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roleId: uuid('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: uuid('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
    granted: boolean('granted').default(true).notNull(),
  },
  (t) => [uniqueIndex('role_perm_unique_idx').on(t.roleId, t.permissionId)],
);

// 4. Departments
export const departments = pgTable('departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull().unique(),
  hodName: text('hod_name'),
  contactExt: text('contact_ext'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 5. Locations
export const locations = pgTable('locations', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  building: text('building').notNull(),
  floor: text('floor').notNull(),
  wing: text('wing'),
  departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 6. Employees
export const employees = pgTable('employees', {
  id: uuid('id').defaultRandom().primaryKey(),
  employeeCode: text('employee_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  designation: text('designation').notNull(),
  email: text('email'),
  phone: text('phone'),
  departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 7. Profiles (Hospital Staff Accounts with Role-Based Access)
export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').notNull().unique(),
    username: text('username'),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    mustChangePassword: boolean('must_change_password').default(false).notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    roleId: uuid('role_id')
      .references(() => roles.id)
      .notNull(),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    employeeId: uuid('employee_id').references(() => employees.id, { onDelete: 'set null' }),
    isActive: boolean('is_active').default(true).notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('profiles_role_idx').on(t.roleId),
    index('profiles_dept_idx').on(t.departmentId),
    index('profiles_username_idx').on(t.username),
  ],
);

// 8. Vendors
export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vendorCode: text('vendor_code').notNull().unique(),
    name: text('name').notNull(),
    contactPerson: text('contact_person'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    gstNumber: text('gst_number'),
    category: text('category'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('vendors_name_idx').on(t.name)],
);

// 9. Asset Categories
export const assetCategories = pgTable('asset_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  classification: text('classification').notNull(), // 'Fixed' | 'Tangible' | 'Intangible'
  name: text('name').notNull().unique(),
  subcategories: jsonb('subcategories').$type<string[]>().default([]).notNull(),
  custodianRoleCode: text('custodian_role_code').default('IT_DEPARTMENT').notNull(),
  requiresPhysicalGatePass: boolean('requires_physical_gate_pass').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 10. Assets
export const assets = pgTable(
  'assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetCode: text('asset_code').notNull().unique(),
    name: text('name').notNull(),
    classification: text('classification').notNull(), // 'Fixed' | 'Tangible' | 'Intangible'
    categoryId: uuid('category_id')
      .references(() => assetCategories.id)
      .notNull(),
    subcategory: text('subcategory'),
    assetType: text('asset_type').default('Serialized').notNull(), // 'Serialized' | 'Bulk' | 'License'
    description: text('description'),
    manufacturer: text('manufacturer'),
    modelNumber: text('model_number'),
    serialNumber: text('serial_number'),
    qrCodeValue: text('qr_code_value').notNull().unique(),
    purchaseDate: text('purchase_date'), // YYYY-MM-DD (formatted DD-MM-YYYY in UI)
    purchaseCost: numeric('purchase_cost', { precision: 14, scale: 2 }).default('0').notNull(),
    invoiceNumber: text('invoice_number'),
    warrantyStartDate: text('warranty_start_date'),
    warrantyEndDate: text('warranty_end_date'),
    amcDetails: text('amc_details'),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
    assignedEmployeeId: uuid('assigned_employee_id').references(() => employees.id, {
      onDelete: 'set null',
    }),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    condition: text('condition').default('Good').notNull(), // 'Excellent' | 'Good' | 'Fair' | 'Damaged' | 'Faulty'
    status: text('status').default('Active').notNull(), // 'Active' | 'Under Repair' | 'Outward' | 'Partially Outward' | 'Damaged' | 'Scrapped' | 'Disposed' | 'Lost' | 'Transferred'
    totalQuantity: integer('total_quantity').default(1).notNull(),
    availableQuantity: integer('available_quantity').default(1).notNull(),
    outsideQuantity: integer('outside_quantity').default(0).notNull(),
    underRepairQuantity: integer('under_repair_quantity').default(0).notNull(),
    // Intangible / License specific fields
    isIntangible: boolean('is_intangible').default(false).notNull(),
    licenseKey: text('license_key'),
    licenseSeats: integer('license_seats'),
    licenseExpiryDate: text('license_expiry_date'),
    photoUrl: text('photo_url'),
    invoiceUrl: text('invoice_url'),
    createdById: uuid('created_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('assets_name_idx').on(t.name),
    index('assets_serial_idx').on(t.serialNumber),
    index('assets_dept_idx').on(t.departmentId),
    index('assets_status_idx').on(t.status),
    check('assets_qty_non_negative', sql`${t.totalQuantity} >= 0 AND ${t.availableQuantity} >= 0 AND ${t.outsideQuantity} >= 0`),
  ],
);

// 11. Asset Documents
export const assetDocuments = pgTable('asset_documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  documentType: text('document_type').notNull(), // 'Invoice' | 'Photo' | 'Warranty' | 'AMC' | 'Manual' | 'Other'
  fileName: text('file_name').notNull(),
  fileUrl: text('file_url').notNull(),
  uploadedById: uuid('uploaded_by_id').references(() => profiles.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 12. Outward Gate Passes
export const outwardGatePasses = pgTable(
  'outward_gate_passes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gatePassNumber: text('gate_pass_number').notNull().unique(),
    requestDate: timestamp('request_date', { withTimezone: true }).defaultNow().notNull(),
    outwardDate: text('outward_date').notNull(), // YYYY-MM-DD
    requestingDepartmentId: uuid('requesting_department_id')
      .references(() => departments.id)
      .notNull(),
    requestedById: uuid('requested_by_id')
      .references(() => profiles.id)
      .notNull(),
    vendorId: uuid('vendor_id')
      .references(() => vendors.id)
      .notNull(),
    vendorAddress: text('vendor_address'),
    contactPerson: text('contact_person'),
    mobileNumber: text('mobile_number'),
    purpose: text('purpose').notNull(), // 'Repair' | 'AMC Service' | 'Calibration' | 'Warranty Claim' | 'Replacement' | 'Vendor Inspection' | 'Demonstration' | 'Temporary Loan' | 'Department Transfer' | 'Other'
    expectedReturnDate: text('expected_return_date'), // YYYY-MM-DD
    isReturnable: boolean('is_returnable').default(true).notNull(),
    transportDetails: text('transport_details'),
    vehicleNumber: text('vehicle_number'),
    challanNumber: text('challan_number'),
    remarks: text('remarks'),
    photoUrl: text('photo_url'),
    attachmentUrl: text('attachment_url'),
    approvalStatus: text('approval_status').default('PENDING_HOD').notNull(), // 'PENDING_HOD' | 'PENDING_CUSTODIAN' | 'PENDING_ADMIN' | 'PENDING_SECURITY_SUPERVISOR' | 'APPROVED' | 'DISPATCHED' | 'SENT_BACK' | 'REJECTED' | 'CANCELLED'
    currentApprovalStep: integer('current_approval_step').default(2).notNull(),
    approvedById: uuid('approved_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    securityVerifiedById: uuid('security_verified_by_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actualOutwardAt: timestamp('actual_outward_at', { withTimezone: true }),
    totalOutwardQty: integer('total_outward_qty').default(0).notNull(),
    totalReturnedQty: integer('total_returned_qty').default(0).notNull(),
    totalRejectedQty: integer('total_rejected_qty').default(0).notNull(),
    pendingReturnQty: integer('pending_return_qty').default(0).notNull(),
    returnStatus: text('return_status').default('AWAITING_APPROVAL').notNull(), // 'AWAITING_APPROVAL' | 'PENDING_OUTWARD' | 'PENDING_RETURN' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED' | 'CLOSED' | 'CANCELLED' | 'REJECTED'
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedById: uuid('closed_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    cancellationReason: text('cancellation_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('ogp_number_idx').on(t.gatePassNumber),
    index('ogp_vendor_idx').on(t.vendorId),
    index('ogp_dept_idx').on(t.requestingDepartmentId),
    index('ogp_return_status_idx').on(t.returnStatus),
    check(
      'ogp_qty_integrity',
      sql`${t.totalOutwardQty} >= 0 AND ${t.totalReturnedQty} >= 0 AND ${t.pendingReturnQty} >= 0 AND ${t.totalReturnedQty} <= ${t.totalOutwardQty}`,
    ),
  ],
);

// 13. Outward Gate Pass Items
export const outwardGatePassItems = pgTable(
  'outward_gate_pass_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    outwardGatePassId: uuid('outward_gate_pass_id')
      .references(() => outwardGatePasses.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id)
      .notNull(),
    quantity: integer('quantity').notNull(),
    returnedQuantity: integer('returned_quantity').default(0).notNull(),
    rejectedQuantity: integer('rejected_quantity').default(0).notNull(),
    pendingQuantity: integer('pending_quantity').notNull(),
    serialNumbers: jsonb('serial_numbers').$type<string[]>().default([]).notNull(),
    returnedSerialNumbers: jsonb('returned_serial_numbers').$type<string[]>().default([]).notNull(),
    conditionBeforeOutward: text('condition_before_outward').default('Good').notNull(),
    remarks: text('remarks'),
    reconciliationStatus: text('reconciliation_status').default('PENDING').notNull(), // 'PENDING' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED'
  },
  (t) => [
    check(
      'ogp_item_qty_valid',
      sql`${t.quantity} > 0 AND ${t.returnedQuantity} >= 0 AND ${t.pendingQuantity} >= 0 AND ${t.returnedQuantity} <= ${t.quantity}`,
    ),
  ],
);

// 14. Inward Gate Passes
export const inwardGatePasses = pgTable(
  'inward_gate_passes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gatePassNumber: text('gate_pass_number').notNull().unique(),
    inwardDateTime: timestamp('inward_date_time', { withTimezone: true }).defaultNow().notNull(),
    inwardType: text('inward_type').notNull(), // 'New Purchase' | 'Repaired Asset Received' | 'AMC Equipment Received' | 'Calibration Equipment Received' | 'Vendor Delivery' | 'Equipment Demonstration' | 'Asset Return' | 'Other'
    vendorId: uuid('vendor_id')
      .references(() => vendors.id)
      .notNull(),
    vendorContact: text('vendor_contact'),
    vendorChallanNumber: text('vendor_challan_number'),
    invoiceNumber: text('invoice_number'),
    referenceOutwardPassId: uuid('reference_outward_pass_id').references(() => outwardGatePasses.id, {
      onDelete: 'set null',
    }),
    receivingDepartmentId: uuid('receiving_department_id')
      .references(() => departments.id)
      .notNull(),
    receivedById: uuid('received_by_id')
      .references(() => profiles.id)
      .notNull(),
    securityVerifiedById: uuid('security_verified_by_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    remarks: text('remarks'),
    attachmentUrl: text('attachment_url'),
    photoUrl: text('photo_url'),
    approvalStatus: text('approval_status').default('VERIFIED').notNull(), // 'PENDING_RECEIVING_DEPT' | 'PENDING_HOD' | 'VERIFIED' | 'REJECTED'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('igp_number_idx').on(t.gatePassNumber),
    index('igp_ref_outward_idx').on(t.referenceOutwardPassId),
  ],
);

// 15. Inward Gate Pass Items
export const inwardGatePassItems = pgTable(
  'inward_gate_pass_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    inwardGatePassId: uuid('inward_gate_pass_id')
      .references(() => inwardGatePasses.id, { onDelete: 'cascade' })
      .notNull(),
    outwardGatePassItemId: uuid('outward_gate_pass_item_id').references(() => outwardGatePassItems.id, {
      onDelete: 'set null',
    }),
    assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'set null' }),
    assetNameSnapshot: text('asset_name_snapshot').notNull(),
    assetCodeSnapshot: text('asset_code_snapshot').notNull(),
    serialNumbers: jsonb('serial_numbers').$type<string[]>().default([]).notNull(),
    quantityReceived: integer('quantity_received').notNull(),
    quantityAccepted: integer('quantity_accepted').notNull(),
    quantityRejected: integer('quantity_rejected').default(0).notNull(),
    conditionAtArrival: text('condition_at_arrival').default('Good').notNull(),
    repairOutcome: text('repair_outcome'), // 'Repaired' | 'Unrepaired' | 'Replaced' | 'N/A'
    remarks: text('remarks'),
  },
  (t) => [
    check(
      'igp_item_qty_valid',
      sql`${t.quantityReceived} > 0 AND ${t.quantityAccepted} >= 0 AND ${t.quantityRejected} >= 0 AND (${t.quantityAccepted} + ${t.quantityRejected}) <= ${t.quantityReceived}`,
    ),
  ],
);

// 16. Asset Return Transactions (Links Outward Pass & Inward Pass for Partial/Full Return Reconciliation)
export const assetReturnTransactions = pgTable('asset_return_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  outwardGatePassId: uuid('outward_gate_pass_id')
    .references(() => outwardGatePasses.id, { onDelete: 'cascade' })
    .notNull(),
  inwardGatePassId: uuid('inward_gate_pass_id')
    .references(() => inwardGatePasses.id, { onDelete: 'cascade' })
    .notNull(),
  returnDate: timestamp('return_date', { withTimezone: true }).defaultNow().notNull(),
  totalAcceptedQty: integer('total_accepted_qty').notNull(),
  totalRejectedQty: integer('total_rejected_qty').default(0).notNull(),
  cumulativeReturnedAfter: integer('cumulative_returned_after').notNull(),
  pendingRemainingAfter: integer('pending_remaining_after').notNull(),
  recordedById: uuid('recorded_by_id')
    .references(() => profiles.id)
    .notNull(),
  remarks: text('remarks'),
});

// 17. Asset Return Items
export const assetReturnItems = pgTable('asset_return_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  returnTransactionId: uuid('return_transaction_id')
    .references(() => assetReturnTransactions.id, { onDelete: 'cascade' })
    .notNull(),
  outwardItemId: uuid('outward_item_id')
    .references(() => outwardGatePassItems.id, { onDelete: 'cascade' })
    .notNull(),
  inwardItemId: uuid('inward_item_id')
    .references(() => inwardGatePassItems.id, { onDelete: 'cascade' })
    .notNull(),
  assetId: uuid('asset_id')
    .references(() => assets.id)
    .notNull(),
  serialNumber: text('serial_number'),
  quantityAccepted: integer('quantity_accepted').notNull(),
  quantityRejected: integer('quantity_rejected').default(0).notNull(),
  condition: text('condition').notNull(),
  repairStatus: text('repair_status'), // 'Repaired' | 'Unrepaired'
  remarks: text('remarks'),
});

// 18. Approval Workflows
export const approvalWorkflows = pgTable('approval_workflows', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  module: text('module').notNull(), // 'OUTWARD' | 'INWARD' | 'REPAIR' | 'TRANSFER'
  assetClassification: text('asset_classification'),
  purpose: text('purpose'),
  minAssetValue: numeric('min_asset_value', { precision: 14, scale: 2 }).default('0').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 19. Approval Steps
export const approvalSteps = pgTable('approval_steps', {
  id: uuid('id').defaultRandom().primaryKey(),
  workflowId: uuid('workflow_id')
    .references(() => approvalWorkflows.id, { onDelete: 'cascade' })
    .notNull(),
  stepOrder: integer('step_order').notNull(),
  stepName: text('step_name').notNull(),
  requiredRoleCode: text('required_role_code').notNull(),
  isMandatory: boolean('is_mandatory').default(true).notNull(),
});

// 20. Approval Transactions
export const approvalTransactions = pgTable(
  'approval_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    entityType: text('entity_type').notNull(), // 'OUTWARD' | 'INWARD' | 'REPAIR' | 'TRANSFER'
    entityId: uuid('entity_id').notNull(),
    stepOrder: integer('step_order').notNull(),
    stepName: text('step_name').notNull(),
    requiredRoleCode: text('required_role_code').notNull(),
    status: text('status').default('PENDING').notNull(), // 'PENDING' | 'APPROVED' | 'REJECTED' | 'SENT_BACK' | 'SKIPPED'
    actorProfileId: uuid('actor_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    actorName: text('actor_name'),
    remarks: text('remarks'),
    actedAt: timestamp('acted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('approval_tx_entity_idx').on(t.entityType, t.entityId)],
);

// 21. Repair Requests
export const repairRequests = pgTable(
  'repair_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repairNumber: text('repair_number').notNull().unique(),
    assetId: uuid('asset_id')
      .references(() => assets.id)
      .notNull(),
    departmentId: uuid('department_id')
      .references(() => departments.id)
      .notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    outwardGatePassId: uuid('outward_gate_pass_id').references(() => outwardGatePasses.id, {
      onDelete: 'set null',
    }),
    inwardGatePassId: uuid('inward_gate_pass_id').references(() => inwardGatePasses.id, {
      onDelete: 'set null',
    }),
    requestedById: uuid('requested_by_id')
      .references(() => profiles.id)
      .notNull(),
    issueDescription: text('issue_description').notNull(),
    status: text('status').default('Repair Requested').notNull(),
    quotationRef: text('quotation_ref'),
    estimatedCost: numeric('estimated_cost', { precision: 14, scale: 2 }).default('0').notNull(),
    actualCost: numeric('actual_cost', { precision: 14, scale: 2 }).default('0').notNull(),
    warrantyClaim: boolean('warranty_claim').default(false).notNull(),
    completionDate: text('completion_date'),
    remarks: text('remarks'),
    documentUrl: text('document_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('repair_asset_idx').on(t.assetId), index('repair_status_idx').on(t.status)],
);

// 22. Repair History
export const repairHistory = pgTable('repair_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  repairRequestId: uuid('repair_request_id')
    .references(() => repairRequests.id, { onDelete: 'cascade' })
    .notNull(),
  assetId: uuid('asset_id')
    .references(() => assets.id)
    .notNull(),
  status: text('status').notNull(),
  notes: text('notes'),
  changedById: uuid('changed_by_id').references(() => profiles.id, { onDelete: 'set null' }),
  changedByName: text('changed_by_name').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).defaultNow().notNull(),
});

// 23. Asset Transfers
export const assetTransfers = pgTable('asset_transfers', {
  id: uuid('id').defaultRandom().primaryKey(),
  transferNumber: text('transfer_number').notNull().unique(),
  fromDepartmentId: uuid('from_department_id')
    .references(() => departments.id)
    .notNull(),
  toDepartmentId: uuid('to_department_id')
    .references(() => departments.id)
    .notNull(),
  fromLocationId: uuid('from_location_id').references(() => locations.id, { onDelete: 'set null' }),
  toLocationId: uuid('to_location_id').references(() => locations.id, { onDelete: 'set null' }),
  reason: text('reason').notNull(),
  status: text('status').default('PENDING_APPROVAL').notNull(), // 'PENDING_APPROVAL' | 'APPROVED' | 'ACKNOWLEDGED' | 'REJECTED'
  requestedById: uuid('requested_by_id')
    .references(() => profiles.id)
    .notNull(),
  approvedById: uuid('approved_by_id').references(() => profiles.id, { onDelete: 'set null' }),
  handedOverBy: text('handed_over_by'),
  receivedBy: text('received_by'),
  transferDate: text('transfer_date').notNull(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 24. Asset Transfer Items
export const assetTransferItems = pgTable('asset_transfer_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  transferId: uuid('transfer_id')
    .references(() => assetTransfers.id, { onDelete: 'cascade' })
    .notNull(),
  assetId: uuid('asset_id')
    .references(() => assets.id)
    .notNull(),
  quantity: integer('quantity').default(1).notNull(),
  serialNumber: text('serial_number'),
  remarks: text('remarks'),
});

// 25. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientProfileId: uuid('recipient_profile_id').references(() => profiles.id, {
      onDelete: 'cascade',
    }),
    roleTargetCode: text('role_target_code'),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').default('INFO').notNull(), // 'INFO' | 'ACTION' | 'WARNING' | 'CRITICAL' | 'SUCCESS'
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('notif_recipient_idx').on(t.recipientProfileId, t.isRead)],
);

// 26. Audit Logs (Immutable)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    userName: text('user_name').notNull(),
    userRole: text('user_role').notNull(),
    action: text('action').notNull(),
    module: text('module').notNull(),
    recordId: text('record_id').notNull(),
    previousValue: jsonb('previous_value'),
    newValue: jsonb('new_value'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_module_idx').on(t.module), index('audit_created_idx').on(t.createdAt)],
);

// 27. System Settings
export const systemSettings = pgTable('system_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  hospitalName: text('hospital_name').default('HARIA ROTARY HOSPITAL').notNull(),
  hospitalShortName: text('hospital_short_name').default('HRH').notNull(),
  hospitalAddress: text('hospital_address')
    .default('GIDC Industrial Estate, Vapi, Gujarat 396195, India')
    .notNull(),
  timezone: text('timezone').default('Asia/Kolkata').notNull(),
  dateFormat: text('date_format').default('DD-MM-YYYY').notNull(),
  currency: text('currency').default('INR').notNull(),
  outwardPrefix: text('outward_prefix').default('GP-OUT-').notNull(),
  inwardPrefix: text('inward_prefix').default('GP-IN-').notNull(),
  repairPrefix: text('repair_prefix').default('HRH-REP-').notNull(),
  transferPrefix: text('transfer_prefix').default('HRH-TRF-').notNull(),
  emailNotificationsEnabled: boolean('email_notifications_enabled').default(true).notNull(),
  smtpHost: text('smtp_host').default('smtp.hariahospital.org'),
  whatsappModuleEnabled: boolean('whatsapp_module_enabled').default(false).notNull(),
  overdueAlertDays: integer('overdue_alert_days').default(1).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Sequence Counters for atomic, collision-free gate pass / document numbering
export const sequenceCounters = pgTable('sequence_counters', {
  key: text('key').primaryKey(), // 'GP_OUT', 'GP_IN', 'REPAIR', 'TRANSFER'
  lastValue: integer('last_value').default(0).notNull(),
});

// Relations
export const profilesRelations = relations(profiles, ({ one }) => ({
  role: one(roles, { fields: [profiles.roleId], references: [roles.id] }),
  department: one(departments, { fields: [profiles.departmentId], references: [departments.id] }),
}));

export const assetsRelations = relations(assets, ({ one }) => ({
  category: one(assetCategories, { fields: [assets.categoryId], references: [assetCategories.id] }),
  department: one(departments, { fields: [assets.departmentId], references: [departments.id] }),
  location: one(locations, { fields: [assets.locationId], references: [locations.id] }),
  vendor: one(vendors, { fields: [assets.vendorId], references: [vendors.id] }),
}));

export const outwardGatePassesRelations = relations(outwardGatePasses, ({ one, many }) => ({
  department: one(departments, {
    fields: [outwardGatePasses.requestingDepartmentId],
    references: [departments.id],
  }),
  vendor: one(vendors, { fields: [outwardGatePasses.vendorId], references: [vendors.id] }),
  requestedBy: one(profiles, {
    fields: [outwardGatePasses.requestedById],
    references: [profiles.id],
  }),
  items: many(outwardGatePassItems),
}));

export const outwardGatePassItemsRelations = relations(outwardGatePassItems, ({ one }) => ({
  outwardGatePass: one(outwardGatePasses, {
    fields: [outwardGatePassItems.outwardGatePassId],
    references: [outwardGatePasses.id],
  }),
  asset: one(assets, { fields: [outwardGatePassItems.assetId], references: [assets.id] }),
}));
