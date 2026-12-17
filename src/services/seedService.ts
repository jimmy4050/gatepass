import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  approvalSteps,
  approvalTransactions,
  approvalWorkflows,
  assetCategories,
  assetReturnItems,
  assetReturnTransactions,
  assets,
  assetTransferItems,
  assetTransfers,
  departments,
  employees,
  inwardGatePasses,
  inwardGatePassItems,
  locations,
  notifications,
  outwardGatePasses,
  outwardGatePassItems,
  permissions,
  profiles,
  repairHistory,
  repairRequests,
  rolePermissions,
  roles,
  sequenceCounters,
  systemSettings,
  vendors,
} from '../db/schema.ts';
import { recordAuditLog } from './auditService.ts';

let seedPromise: Promise<void> | null = null;

export async function seedInitialDataIfEmpty(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const [{ value: roleCount }] = await db.select({ value: count() }).from(roles);
  if (roleCount > 0) {
    return;
  }

  await db.transaction(async (tx) => {
    const [{ value: existingRoles }] = await tx.select({ value: count() }).from(roles);
    if (existingRoles > 0) return;

    // 1. Seed 10 Hospital Roles
    const roleDefs = [
      {
        code: 'SUPER_ADMIN',
        name: 'Super Administrator',
        description: 'Full system governance, user roles, masters, and audit oversight',
      },
      {
        code: 'HOSPITAL_ADMIN',
        name: 'Hospital Administrator',
        description: 'Executive hospital approvals, master configuration, and asset oversight',
      },
      {
        code: 'IT_DEPARTMENT',
        name: 'IT Department',
        description: 'Custodian for Computers, Servers, Networking, and Software Licenses',
      },
      {
        code: 'ACCOUNTS_DEPARTMENT',
        name: 'Accounts Department',
        description: 'Financial audit, invoice verification, and asset valuation reporting',
      },
      {
        code: 'PURCHASE_DEPARTMENT',
        name: 'Purchase Department',
        description: 'Vendor master management, new purchases, and warranty tracking',
      },
      {
        code: 'DEPARTMENT_HOD',
        name: 'Department HOD',
        description: 'Reviews and approves department outward requests, transfers, and inward receipts',
      },
      {
        code: 'DEPARTMENT_USER',
        name: 'Department User',
        description: 'Creates outward, repair, and transfer requests for their department',
      },
      {
        code: 'SECURITY_SUPERVISOR',
        name: 'Security Supervisor',
        description: 'Verifies authorized gate passes prior to physical dispatch',
      },
      {
        code: 'SECURITY_GATE_OPERATOR',
        name: 'Security Gate Operator',
        description: 'Logs physical inward and outward gate movements and QR scans',
      },
      {
        code: 'MANAGEMENT_AUDITOR',
        name: 'Management / Auditor',
        description: 'Read-only access across dashboards, reports, and immutable audit trail',
      },
    ];

    const insertedRoles = await tx.insert(roles).values(roleDefs).returning();
    const roleByCode = new Map(insertedRoles.map((r) => [r.code, r]));

    // 2. Seed Permissions
    const permDefs = [
      { code: 'VIEW', name: 'View Records', module: 'CORE', description: 'Read dashboards and module records' },
      { code: 'CREATE', name: 'Create Records', module: 'CORE', description: 'Register assets and initiate requests' },
      { code: 'EDIT', name: 'Edit Records', module: 'CORE', description: 'Modify draft records and master data' },
      { code: 'DELETE', name: 'Cancel / Deactivate', module: 'CORE', description: 'Cancel drafts or deactivate masters' },
      { code: 'SUBMIT_APPROVAL', name: 'Submit for Approval', module: 'WORKFLOW', description: 'Submit gate passes and transfers' },
      { code: 'APPROVE', name: 'Approve Requests', module: 'WORKFLOW', description: 'Approve outward, repair, and transfer steps' },
      { code: 'REJECT', name: 'Reject / Send Back', module: 'WORKFLOW', description: 'Reject or return requests for correction' },
      { code: 'VERIFY_INWARD', name: 'Verify Inward', module: 'GATE', description: 'Record physical inward arrival and returns' },
      { code: 'VERIFY_OUTWARD', name: 'Verify Outward', module: 'GATE', description: 'Verify physical outward dispatch at gate' },
      { code: 'GENERATE_REPORTS', name: 'Generate Reports', module: 'REPORTS', description: 'Run analytical and operational reports' },
      { code: 'EXPORT_REPORTS', name: 'Export Reports', module: 'REPORTS', description: 'Export Excel, CSV, and PDF reports' },
      { code: 'MANAGE_USERS', name: 'Manage Users & Roles', module: 'ADMIN', description: 'Assign roles, departments, and permissions' },
      { code: 'CONFIGURE_MASTERS', name: 'Configure Masters', module: 'ADMIN', description: 'Manage vendors, locations, and settings' },
    ];

    const insertedPerms = await tx.insert(permissions).values(permDefs).returning();
    const permByCode = new Map(insertedPerms.map((p) => [p.code, p]));

    const rolePermMatrix: Record<string, string[]> = {
      SUPER_ADMIN: permDefs.map((p) => p.code),
      HOSPITAL_ADMIN: [
        'VIEW', 'CREATE', 'EDIT', 'SUBMIT_APPROVAL', 'APPROVE', 'REJECT',
        'GENERATE_REPORTS', 'EXPORT_REPORTS', 'MANAGE_USERS', 'CONFIGURE_MASTERS',
      ],
      IT_DEPARTMENT: [
        'VIEW', 'CREATE', 'EDIT', 'SUBMIT_APPROVAL', 'APPROVE', 'REJECT',
        'VERIFY_INWARD', 'GENERATE_REPORTS', 'EXPORT_REPORTS', 'CONFIGURE_MASTERS',
      ],
      ACCOUNTS_DEPARTMENT: ['VIEW', 'GENERATE_REPORTS', 'EXPORT_REPORTS'],
      PURCHASE_DEPARTMENT: [
        'VIEW', 'CREATE', 'EDIT', 'VERIFY_INWARD', 'GENERATE_REPORTS', 'EXPORT_REPORTS', 'CONFIGURE_MASTERS',
      ],
      DEPARTMENT_HOD: [
        'VIEW', 'CREATE', 'EDIT', 'SUBMIT_APPROVAL', 'APPROVE', 'REJECT', 'VERIFY_INWARD',
        'GENERATE_REPORTS', 'EXPORT_REPORTS',
      ],
      DEPARTMENT_USER: ['VIEW', 'CREATE', 'EDIT', 'SUBMIT_APPROVAL', 'GENERATE_REPORTS'],
      SECURITY_SUPERVISOR: [
        'VIEW', 'APPROVE', 'REJECT', 'VERIFY_INWARD', 'VERIFY_OUTWARD', 'GENERATE_REPORTS',
      ],
      SECURITY_GATE_OPERATOR: ['VIEW', 'CREATE', 'VERIFY_INWARD', 'VERIFY_OUTWARD'],
      MANAGEMENT_AUDITOR: ['VIEW', 'GENERATE_REPORTS', 'EXPORT_REPORTS'],
    };

    const rpRows: { roleId: string; permissionId: string; granted: boolean }[] = [];
    for (const [rCode, pCodes] of Object.entries(rolePermMatrix)) {
      const roleObj = roleByCode.get(rCode);
      if (!roleObj) continue;
      for (const pCode of pCodes) {
        const permObj = permByCode.get(pCode);
        if (permObj) {
          rpRows.push({ roleId: roleObj.id, permissionId: permObj.id, granted: true });
        }
      }
    }
    await tx.insert(rolePermissions).values(rpRows);

    // 3. Seed 8 Hospital Departments
    const deptDefs = [
      { code: 'IT', name: 'IT', hodName: 'Rajesh Patel', contactExt: '101' },
      { code: 'BME', name: 'Biomedical', hodName: 'Dr. Kavita Mehta', contactExt: '102' },
      { code: 'MNT', name: 'Maintenance', hodName: 'Suresh Desai', contactExt: '103' },
      { code: 'LAB', name: 'Laboratory', hodName: 'Dr. Anand Shah', contactExt: '104' },
      { code: 'RAD', name: 'Radiology', hodName: 'Dr. Priya Nair', contactExt: '105' },
      { code: 'ADM', name: 'Administration', hodName: 'Vikram Joshi', contactExt: '106' },
      { code: 'PHM', name: 'Pharmacy', hodName: 'Neha Kulkarni', contactExt: '107' },
      { code: 'NUR', name: 'Nursing', hodName: 'Matron Sunita Rao', contactExt: '108' },
    ];
    const insertedDepts = await tx.insert(departments).values(deptDefs).returning();
    const deptByName = new Map(insertedDepts.map((d) => [d.name, d]));

    // 4. Seed Locations
    const locDefs = [
      { code: 'LOC-ICU-01', name: 'Central ICU – Wing A', building: 'Main Hospital Block', floor: '2nd Floor', wing: 'Wing A', departmentId: deptByName.get('Biomedical')!.id },
      { code: 'LOC-OT-01', name: 'Modular OT Complex', building: 'Surgical Block', floor: '3rd Floor', wing: 'OT Wing', departmentId: deptByName.get('Nursing')!.id },
      { code: 'LOC-DC-01', name: 'Server & NOC Room', building: 'Admin Annex', floor: '1st Floor', wing: 'East', departmentId: deptByName.get('IT')!.id },
      { code: 'LOC-LAB-01', name: 'Central Pathology Lab', building: 'Diagnostics Block', floor: 'Ground Floor', wing: 'South', departmentId: deptByName.get('Laboratory')!.id },
      { code: 'LOC-RAD-01', name: 'Imaging & CT Suite', building: 'Diagnostics Block', floor: 'Ground Floor', wing: 'North', departmentId: deptByName.get('Radiology')!.id },
      { code: 'LOC-STR-01', name: 'Central Biomedical Store', building: 'Main Hospital Block', floor: 'Basement', wing: 'Stores', departmentId: deptByName.get('Administration')!.id },
    ];
    const insertedLocs = await tx.insert(locations).values(locDefs).returning();
    const locByCode = new Map(insertedLocs.map((l) => [l.code, l]));

    // 5. Seed Employees
    const empDefs = [
      { employeeCode: 'HRH-EMP-001', fullName: 'Rajesh Patel', designation: 'Head of IT', email: 'rajesh.patel@hariahospital.org', phone: '9825011001', departmentId: deptByName.get('IT')!.id },
      { employeeCode: 'HRH-EMP-002', fullName: 'Dr. Kavita Mehta', designation: 'Chief Biomedical Engineer', email: 'kavita.mehta@hariahospital.org', phone: '9825011002', departmentId: deptByName.get('Biomedical')!.id },
      { employeeCode: 'HRH-EMP-003', fullName: 'Suresh Desai', designation: 'Facility Maintenance Lead', email: 'suresh.desai@hariahospital.org', phone: '9825011003', departmentId: deptByName.get('Maintenance')!.id },
      { employeeCode: 'HRH-EMP-004', fullName: 'Vikram Joshi', designation: 'Hospital Administrator', email: 'vikram.joshi@hariahospital.org', phone: '9825011004', departmentId: deptByName.get('Administration')!.id },
      { employeeCode: 'HRH-EMP-005', fullName: 'Ramesh Solanki', designation: 'Chief Security Supervisor', email: 'ramesh.solanki@hariahospital.org', phone: '9825011005', departmentId: deptByName.get('Administration')!.id },
    ];
    const insertedEmps = await tx.insert(employees).values(empDefs).returning();

    // 6. Seed System Users (Staff Directory Profiles for workflow attribution)
    const systemUsers = [
      {
        firebaseUid: 'seed-admin-hrh',
        email: 'admin@hariahospital.org',
        fullName: 'Vikram Joshi (Hospital Admin)',
        phone: '9825011004',
        roleId: roleByCode.get('HOSPITAL_ADMIN')!.id,
        departmentId: deptByName.get('Administration')!.id,
        employeeId: insertedEmps[3].id,
      },
      {
        firebaseUid: 'seed-bme-hod',
        email: 'kavita.mehta@hariahospital.org',
        fullName: 'Dr. Kavita Mehta (BME HOD)',
        phone: '9825011002',
        roleId: roleByCode.get('DEPARTMENT_HOD')!.id,
        departmentId: deptByName.get('Biomedical')!.id,
        employeeId: insertedEmps[1].id,
      },
      {
        firebaseUid: 'seed-security-op',
        email: 'gate.security@hariahospital.org',
        fullName: 'Ramesh Solanki (Security Gate)',
        phone: '9825011005',
        roleId: roleByCode.get('SECURITY_GATE_OPERATOR')!.id,
        departmentId: deptByName.get('Administration')!.id,
        employeeId: insertedEmps[4].id,
      },
    ];
    const insertedProfiles = await tx.insert(profiles).values(systemUsers).returning();
    const adminProfile = insertedProfiles[0];
    const bmeHodProfile = insertedProfiles[1];
    const securityProfile = insertedProfiles[2];

    // 7. Seed Vendors
    const vendorDefs = [
      { vendorCode: 'VND-001', name: 'ABC Engineering', contactPerson: 'Mahesh Verma', phone: '9820144500', email: 'service@abcengineering.in', address: 'Plot 42, GIDC Phase II, Vapi, Gujarat', gstNumber: '24AABCA1234F1Z5', category: 'Biomedical Calibration & Repair' },
      { vendorCode: 'VND-002', name: 'MedTech Systems India Pvt Ltd', contactPerson: 'Anil Kapoor', phone: '9820144501', email: 'support@medtechindia.com', address: 'Andheri East, Mumbai, Maharashtra', gstNumber: '27AABCM5566K1Z2', category: 'ICU & OT Equipment' },
      { vendorCode: 'VND-003', name: 'Apex IT Solutions', contactPerson: 'Kiran Deshmukh', phone: '9820144502', email: 'enterprise@apexitsol.in', address: 'Ring Road, Surat, Gujarat', gstNumber: '24AABCA8899L1Z9', category: 'IT Hardware & Networking' },
      { vendorCode: 'VND-004', name: 'Siemens Healthineers Service', contactPerson: 'Dr. R. Subramanian', phone: '9820144503', email: 'care@siemens-healthineers.in', address: 'Worli, Mumbai, Maharashtra', gstNumber: '27AAACS4421N1Z1', category: 'Radiology & Diagnostics AMC' },
    ];
    const insertedVendors = await tx.insert(vendors).values(vendorDefs).returning();
    const vendorByName = new Map(insertedVendors.map((v) => [v.name, v]));

    // 8. Seed Asset Categories (Fixed, Tangible, Intangible)
    const categoryDefs = [
      // Fixed Assets
      { classification: 'Fixed', name: 'Medical Equipment', subcategories: ['Patient Monitoring', 'Ventilators', 'Infusion Systems'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Biomedical Equipment', subcategories: ['Multiparameter Monitors', 'Defibrillators', 'ECG Machines'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Computers', subcategories: ['Desktops', 'Workstations', 'Thin Clients'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Servers', subcategories: ['Rack Servers', 'HIS Storage SAN', 'Backup Appliances'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Networking Equipment', subcategories: ['Core Switches', 'Firewalls', 'Wi-Fi APs'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Furniture', subcategories: ['ICU Beds', 'OT Tables', 'Office Desks'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Electrical Equipment', subcategories: ['UPS Systems', 'DG Sets', 'Isolation Panels'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Air Conditioning Equipment', subcategories: ['AHU Units', 'Chillers', 'OT Hepa Split'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Laboratory Equipment', subcategories: ['Auto Analyzers', 'Centrifuges', 'Microscopes'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Radiology Equipment', subcategories: ['CT Scanners', 'Digital X-Ray', 'Ultrasound'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'OT Equipment', subcategories: ['Anesthesia Workstations', 'C-Arm', 'OT Lights'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Hospital Infrastructure', subcategories: ['Medical Gas Manifold', 'Lifts', 'RO Plant'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      { classification: 'Fixed', name: 'Vehicles', subcategories: ['ALS Ambulances', 'Utility Vans'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      // Tangible Assets
      { classification: 'Tangible', name: 'Movable Equipment', subcategories: ['Crash Carts', 'Oxygen Concentrators'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Tangible', name: 'Tools', subcategories: ['Biomedical Calibration Kit', 'Electrical Toolkit'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      { classification: 'Tangible', name: 'Instruments', subcategories: ['Surgical Sets', 'Ophthalmic Instruments'], custodianRoleCode: 'DEPARTMENT_HOD', requiresPhysicalGatePass: true },
      { classification: 'Tangible', name: 'Portable Devices', subcategories: ['Handheld Pulse Oximeters', 'Tablets'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: true },
      { classification: 'Tangible', name: 'Office Equipment', subcategories: ['Printers', 'Scanners', 'Barcode Printers'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: true },
      { classification: 'Tangible', name: 'Other Physical Assets', subcategories: ['Signage', 'Safety Gear'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: true },
      // Intangible Assets
      { classification: 'Intangible', name: 'Software Licenses', subcategories: ['Microsoft 365', 'OS Licenses', 'Antivirus'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: false },
      { classification: 'Intangible', name: 'Application Licenses', subcategories: ['HIS / EMR Suite', 'PACS Radiology License'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: false },
      { classification: 'Intangible', name: 'Digital Assets', subcategories: ['SSL Certificates', 'Clinical SOP Library'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: false },
      { classification: 'Intangible', name: 'Intellectual Property', subcategories: ['Hospital Brand Trademarks', 'Patents'], custodianRoleCode: 'HOSPITAL_ADMIN', requiresPhysicalGatePass: false },
      { classification: 'Intangible', name: 'Other Intangible Assets', subcategories: ['Cloud Subscriptions'], custodianRoleCode: 'IT_DEPARTMENT', requiresPhysicalGatePass: false },
    ];
    const insertedCats = await tx.insert(assetCategories).values(categoryDefs).returning();
    const catByName = new Map(insertedCats.map((c) => [c.name, c]));

    // 9. Seed System Settings & Approval Workflows
    await tx.insert(systemSettings).values({
      hospitalName: 'HARIA ROTARY HOSPITAL',
      hospitalShortName: 'HRH',
      hospitalAddress: 'GIDC Industrial Estate, Vapi, Gujarat 396195, India',
      timezone: 'Asia/Kolkata',
      dateFormat: 'DD-MM-YYYY',
      currency: 'INR',
      outwardPrefix: 'GP-OUT-',
      inwardPrefix: 'GP-IN-',
      repairPrefix: 'HRH-REP-',
      transferPrefix: 'HRH-TRF-',
      emailNotificationsEnabled: true,
      whatsappModuleEnabled: false,
      overdueAlertDays: 1,
    });

    const [outwardWf] = await tx
      .insert(approvalWorkflows)
      .values({
        name: 'Standard Outward Asset Movement Workflow',
        module: 'OUTWARD',
        isActive: true,
      })
      .returning();

    await tx.insert(approvalSteps).values([
      { workflowId: outwardWf.id, stepOrder: 1, stepName: 'Department Request Initiated', requiredRoleCode: 'DEPARTMENT_USER', isMandatory: true },
      { workflowId: outwardWf.id, stepOrder: 2, stepName: 'Department HOD Review', requiredRoleCode: 'DEPARTMENT_HOD', isMandatory: true },
      { workflowId: outwardWf.id, stepOrder: 3, stepName: 'Asset Custodian Review (IT/BME)', requiredRoleCode: 'IT_DEPARTMENT', isMandatory: true },
      { workflowId: outwardWf.id, stepOrder: 4, stepName: 'Hospital Administration Approval', requiredRoleCode: 'HOSPITAL_ADMIN', isMandatory: true },
      { workflowId: outwardWf.id, stepOrder: 5, stepName: 'Security Supervisor Authorization', requiredRoleCode: 'SECURITY_SUPERVISOR', isMandatory: true },
      { workflowId: outwardWf.id, stepOrder: 6, stepName: 'Security Gate Physical Outward', requiredRoleCode: 'SECURITY_GATE_OPERATOR', isMandatory: true },
    ]);

    // 10. Seed Assets including the exact Section 19 Demo Scenario: Hospital Monitor (HRH-BME-001, qty 40)
    const assetSeedData = [
      {
        assetCode: 'HRH-BME-001',
        name: 'Hospital Monitor',
        classification: 'Fixed',
        categoryId: catByName.get('Biomedical Equipment')!.id,
        subcategory: 'Multiparameter Monitors',
        assetType: 'Bulk',
        description: '5-Parameter ICU Bedside Patient Monitor with ECG, SpO2, NIBP, Temp & Resp.',
        manufacturer: 'Philips Healthcare',
        modelNumber: 'SureSigns VM6',
        serialNumber: null,
        qrCodeValue: 'HRH-ASSET:HRH-BME-001',
        purchaseDate: '2024-03-15',
        purchaseCost: '185000.00',
        invoiceNumber: 'INV-MT-2024-882',
        warrantyStartDate: '2024-03-15',
        warrantyEndDate: '2027-03-14',
        amcDetails: 'Annual Calibration & Preventive Maintenance with ABC Engineering',
        departmentId: deptByName.get('Biomedical')!.id,
        locationId: locByCode.get('LOC-ICU-01')!.id,
        assignedEmployeeId: insertedEmps[1].id,
        vendorId: vendorByName.get('ABC Engineering')!.id,
        condition: 'Good',
        status: 'Partially Outward',
        totalQuantity: 40,
        availableQuantity: 20, // 40 sent out, 20 returned via GP-IN-0001
        outsideQuantity: 20,
        underRepairQuantity: 20,
        isIntangible: false,
        photoUrl: '/src/assets/images/biomedical_monitor_asset_1797419782304.jpg',
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-RAD-001',
        name: '128-Slice CT Scanner Console',
        classification: 'Fixed',
        categoryId: catByName.get('Radiology Equipment')!.id,
        subcategory: 'CT Scanners',
        assetType: 'Serialized',
        description: 'High-speed diagnostic CT workstation and gantry controller.',
        manufacturer: 'Siemens Healthineers',
        modelNumber: 'SOMATOM go.Top',
        serialNumber: 'SN-SIE-CT-90211',
        qrCodeValue: 'HRH-ASSET:HRH-RAD-001',
        purchaseDate: '2023-06-10',
        purchaseCost: '3450000.00',
        invoiceNumber: 'INV-SIE-2023-114',
        warrantyStartDate: '2023-06-10',
        warrantyEndDate: '2028-06-09',
        amcDetails: 'Comprehensive 5-year AMC with Siemens Healthineers',
        departmentId: deptByName.get('Radiology')!.id,
        locationId: locByCode.get('LOC-RAD-01')!.id,
        vendorId: vendorByName.get('Siemens Healthineers Service')!.id,
        condition: 'Excellent',
        status: 'Active',
        totalQuantity: 1,
        availableQuantity: 1,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: false,
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-LAB-001',
        name: 'Automated Biochemistry Analyzer',
        classification: 'Fixed',
        categoryId: catByName.get('Laboratory Equipment')!.id,
        subcategory: 'Auto Analyzers',
        assetType: 'Serialized',
        description: 'Fully automated clinical chemistry analyzer (400 tests/hr).',
        manufacturer: 'Roche Diagnostics',
        modelNumber: 'Cobas c311',
        serialNumber: 'SN-ROC-44102',
        qrCodeValue: 'HRH-ASSET:HRH-LAB-001',
        purchaseDate: '2024-01-20',
        purchaseCost: '1680000.00',
        invoiceNumber: 'INV-LAB-2024-019',
        warrantyStartDate: '2024-01-20',
        warrantyEndDate: '2026-01-19',
        amcDetails: 'Calibration due quarterly',
        departmentId: deptByName.get('Laboratory')!.id,
        locationId: locByCode.get('LOC-LAB-01')!.id,
        vendorId: vendorByName.get('MedTech Systems India Pvt Ltd')!.id,
        condition: 'Fair',
        status: 'Outward',
        totalQuantity: 1,
        availableQuantity: 0,
        outsideQuantity: 1,
        underRepairQuantity: 1,
        isIntangible: false,
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-IT-001',
        name: 'HIS Core Rack Server',
        classification: 'Fixed',
        categoryId: catByName.get('Servers')!.id,
        subcategory: 'Rack Servers',
        assetType: 'Serialized',
        description: 'Dual Xeon 2U Enterprise Server hosting Hospital Information System.',
        manufacturer: 'Dell Technologies',
        modelNumber: 'PowerEdge R750',
        serialNumber: 'SN-DEL-R750-7712',
        qrCodeValue: 'HRH-ASSET:HRH-IT-001',
        purchaseDate: '2024-05-05',
        purchaseCost: '640000.00',
        invoiceNumber: 'INV-APX-2024-309',
        warrantyStartDate: '2024-05-05',
        warrantyEndDate: '2029-05-04',
        amcDetails: 'ProSupport Plus 24x7',
        departmentId: deptByName.get('IT')!.id,
        locationId: locByCode.get('LOC-DC-01')!.id,
        assignedEmployeeId: insertedEmps[0].id,
        vendorId: vendorByName.get('Apex IT Solutions')!.id,
        condition: 'Excellent',
        status: 'Active',
        totalQuantity: 1,
        availableQuantity: 1,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: false,
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-IT-002',
        name: 'Clinical Workstation Desktops',
        classification: 'Fixed',
        categoryId: catByName.get('Computers')!.id,
        subcategory: 'Desktops',
        assetType: 'Bulk',
        description: 'OPD & Nursing station clinical terminal PCs.',
        manufacturer: 'HP Inc.',
        modelNumber: 'ProDesk 400 G9',
        serialNumber: null,
        qrCodeValue: 'HRH-ASSET:HRH-IT-002',
        purchaseDate: '2024-08-12',
        purchaseCost: '58000.00',
        invoiceNumber: 'INV-APX-2024-512',
        warrantyStartDate: '2024-08-12',
        warrantyEndDate: '2027-08-11',
        departmentId: deptByName.get('IT')!.id,
        locationId: locByCode.get('LOC-DC-01')!.id,
        vendorId: vendorByName.get('Apex IT Solutions')!.id,
        condition: 'Good',
        status: 'Active',
        totalQuantity: 15,
        availableQuantity: 15,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: false,
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-TNG-001',
        name: 'Portable Syringe Infusion Pumps',
        classification: 'Tangible',
        categoryId: catByName.get('Movable Equipment')!.id,
        subcategory: 'Infusion Systems',
        assetType: 'Bulk',
        description: 'Precision ICU & NICU volumetric syringe pumps.',
        manufacturer: 'B. Braun',
        modelNumber: 'Perfusor Space',
        serialNumber: null,
        qrCodeValue: 'HRH-ASSET:HRH-TNG-001',
        purchaseDate: '2025-01-10',
        purchaseCost: '72000.00',
        invoiceNumber: 'INV-MT-2025-044',
        warrantyStartDate: '2025-01-10',
        warrantyEndDate: '2027-01-09',
        departmentId: deptByName.get('Nursing')!.id,
        locationId: locByCode.get('LOC-ICU-01')!.id,
        vendorId: vendorByName.get('MedTech Systems India Pvt Ltd')!.id,
        condition: 'Good',
        status: 'Active',
        totalQuantity: 12,
        availableQuantity: 12,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: false,
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-TNG-002',
        name: 'Biomedical Electrical Safety Analyzer',
        classification: 'Tangible',
        categoryId: catByName.get('Tools')!.id,
        subcategory: 'Biomedical Calibration Kit',
        assetType: 'Serialized',
        description: 'Portable biomedical electrical safety & leakage tester.',
        manufacturer: 'Fluke Biomedical',
        modelNumber: 'ESA615',
        serialNumber: 'SN-FLK-61509',
        qrCodeValue: 'HRH-ASSET:HRH-TNG-002',
        purchaseDate: '2024-02-14',
        purchaseCost: '295000.00',
        invoiceNumber: 'INV-ABC-2024-071',
        departmentId: deptByName.get('Biomedical')!.id,
        locationId: locByCode.get('LOC-STR-01')!.id,
        vendorId: vendorByName.get('ABC Engineering')!.id,
        condition: 'Good',
        status: 'Active',
        totalQuantity: 1,
        availableQuantity: 1,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: false,
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-INT-001',
        name: 'Hospital Information & EMR Suite License',
        classification: 'Intangible',
        categoryId: catByName.get('Application Licenses')!.id,
        subcategory: 'HIS / EMR Suite',
        assetType: 'License',
        description: 'Enterprise 250-concurrent-user clinical EMR, Billing, Pharmacy & Lab software license.',
        manufacturer: 'MedSys Cloud',
        modelNumber: 'Enterprise v8',
        serialNumber: 'LIC-HRH-HIS-2025',
        qrCodeValue: 'HRH-ASSET:HRH-INT-001',
        purchaseDate: '2025-04-01',
        purchaseCost: '1250000.00',
        invoiceNumber: 'INV-HIS-2025-001',
        warrantyStartDate: '2025-04-01',
        warrantyEndDate: '2027-03-31',
        departmentId: deptByName.get('IT')!.id,
        vendorId: vendorByName.get('Apex IT Solutions')!.id,
        condition: 'Good',
        status: 'Active',
        totalQuantity: 250,
        availableQuantity: 250,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: true,
        licenseKey: 'HRH-EMR-8841-9920-VAPI',
        licenseSeats: 250,
        licenseExpiryDate: '2027-03-31',
        createdById: adminProfile.id,
      },
      {
        assetCode: 'HRH-INT-002',
        name: 'PACS Radiology Viewing & Archiving License',
        classification: 'Intangible',
        categoryId: catByName.get('Software Licenses')!.id,
        subcategory: 'PACS Radiology License',
        assetType: 'License',
        description: 'DICOM imaging PACS server and diagnostic workstation software seats.',
        manufacturer: 'Siemens Healthineers',
        modelNumber: 'Syngo.via',
        serialNumber: 'LIC-HRH-PACS-09',
        qrCodeValue: 'HRH-ASSET:HRH-INT-002',
        purchaseDate: '2024-09-01',
        purchaseCost: '480000.00',
        invoiceNumber: 'INV-SIE-2024-890',
        departmentId: deptByName.get('Radiology')!.id,
        vendorId: vendorByName.get('Siemens Healthineers Service')!.id,
        condition: 'Good',
        status: 'Active',
        totalQuantity: 15,
        availableQuantity: 15,
        outsideQuantity: 0,
        underRepairQuantity: 0,
        isIntangible: true,
        licenseKey: 'SYNGO-HRH-2024-15SEAT',
        licenseSeats: 15,
        licenseExpiryDate: '2026-12-31',
        createdById: adminProfile.id,
      },
    ];

    const insertedAssets = await tx.insert(assets).values(assetSeedData).returning();
    const assetByCode = new Map(insertedAssets.map((a) => [a.assetCode, a]));

    // 11. Seed Outward Gate Pass GP-OUT-0001 (40 Hospital Monitors -> ABC Engineering, Expected Return 20-12-2026)
    const monitorAsset = assetByCode.get('HRH-BME-001')!;
    const labAsset = assetByCode.get('HRH-LAB-001')!;
    const infusionAsset = assetByCode.get('HRH-TNG-001')!;
    const abcVendor = vendorByName.get('ABC Engineering')!;
    const medtechVendor = vendorByName.get('MedTech Systems India Pvt Ltd')!;

    const [gpOut1] = await tx
      .insert(outwardGatePasses)
      .values({
        gatePassNumber: 'GP-OUT-0001',
        outwardDate: '2026-12-05',
        requestingDepartmentId: deptByName.get('Biomedical')!.id,
        requestedById: bmeHodProfile.id,
        vendorId: abcVendor.id,
        vendorAddress: abcVendor.address,
        contactPerson: abcVendor.contactPerson,
        mobileNumber: abcVendor.phone,
        purpose: 'Repair',
        expectedReturnDate: '2026-12-20',
        isReturnable: true,
        transportDetails: 'Vendor Pick-up Van',
        vehicleNumber: 'GJ-15-XX-4821',
        challanNumber: 'CH-HRH-2026-019',
        remarks: 'Annual repair & SpO2 module calibration for 40 ICU Patient Monitors.',
        approvalStatus: 'DISPATCHED',
        currentApprovalStep: 6,
        approvedById: adminProfile.id,
        securityVerifiedById: securityProfile.id,
        actualOutwardAt: new Date('2026-12-05T10:30:00+05:30'),
        totalOutwardQty: 40,
        totalReturnedQty: 20,
        totalRejectedQty: 0,
        pendingReturnQty: 20,
        returnStatus: 'PARTIALLY_RETURNED',
      })
      .returning();

    const [gpOut1Item] = await tx
      .insert(outwardGatePassItems)
      .values({
        outwardGatePassId: gpOut1.id,
        assetId: monitorAsset.id,
        quantity: 40,
        returnedQuantity: 20,
        rejectedQuantity: 0,
        pendingQuantity: 20,
        serialNumbers: [],
        returnedSerialNumbers: [],
        conditionBeforeOutward: 'Fair',
        remarks: 'Calibration & battery replacement',
        reconciliationStatus: 'PARTIALLY_RETURNED',
      })
      .returning();

    // Seed GP-IN-0001 (First inward transaction: 20 returned, 20 pending)
    const [gpIn1] = await tx
      .insert(inwardGatePasses)
      .values({
        gatePassNumber: 'GP-IN-0001',
        inwardDateTime: new Date('2026-12-12T14:15:00+05:30'),
        inwardType: 'Repaired Asset Received',
        vendorId: abcVendor.id,
        vendorContact: abcVendor.phone,
        vendorChallanNumber: 'ABC-DC-2026-771',
        invoiceNumber: 'ABC-INV-881',
        referenceOutwardPassId: gpOut1.id,
        receivingDepartmentId: deptByName.get('Biomedical')!.id,
        receivedById: bmeHodProfile.id,
        securityVerifiedById: securityProfile.id,
        remarks: 'First batch of 20 repaired & calibrated Hospital Monitors received.',
        approvalStatus: 'VERIFIED',
      })
      .returning();

    const [gpIn1Item] = await tx
      .insert(inwardGatePassItems)
      .values({
        inwardGatePassId: gpIn1.id,
        outwardGatePassItemId: gpOut1Item.id,
        assetId: monitorAsset.id,
        assetNameSnapshot: monitorAsset.name,
        assetCodeSnapshot: monitorAsset.assetCode,
        serialNumbers: [],
        quantityReceived: 20,
        quantityAccepted: 20,
        quantityRejected: 0,
        conditionAtArrival: 'Good',
        repairOutcome: 'Repaired',
        remarks: 'All 20 units passed biomedical test',
      })
      .returning();

    const [retTx1] = await tx
      .insert(assetReturnTransactions)
      .values({
        outwardGatePassId: gpOut1.id,
        inwardGatePassId: gpIn1.id,
        returnDate: new Date('2026-12-12T14:15:00+05:30'),
        totalAcceptedQty: 20,
        totalRejectedQty: 0,
        cumulativeReturnedAfter: 20,
        pendingRemainingAfter: 20,
        recordedById: securityProfile.id,
        remarks: 'Batch 1 return against GP-OUT-0001',
      })
      .returning();

    await tx.insert(assetReturnItems).values({
      returnTransactionId: retTx1.id,
      outwardItemId: gpOut1Item.id,
      inwardItemId: gpIn1Item.id,
      assetId: monitorAsset.id,
      quantityAccepted: 20,
      quantityRejected: 0,
      condition: 'Good',
      repairStatus: 'Repaired',
    });

    // Seed GP-OUT-0002 (Overdue pass for Laboratory Analyzer)
    const [gpOut2] = await tx
      .insert(outwardGatePasses)
      .values({
        gatePassNumber: 'GP-OUT-0002',
        outwardDate: '2026-11-28',
        requestingDepartmentId: deptByName.get('Laboratory')!.id,
        requestedById: bmeHodProfile.id,
        vendorId: medtechVendor.id,
        vendorAddress: medtechVendor.address,
        contactPerson: medtechVendor.contactPerson,
        mobileNumber: medtechVendor.phone,
        purpose: 'Calibration',
        expectedReturnDate: '2026-12-10', // Overdue as of 2026-12-16
        isReturnable: true,
        transportDetails: 'MedTech Logistics',
        vehicleNumber: 'MH-02-CR-9120',
        challanNumber: 'CH-HRH-2026-014',
        remarks: 'Optical bench calibration at Mumbai service center',
        approvalStatus: 'DISPATCHED',
        currentApprovalStep: 6,
        approvedById: adminProfile.id,
        securityVerifiedById: securityProfile.id,
        actualOutwardAt: new Date('2026-11-28T09:45:00+05:30'),
        totalOutwardQty: 1,
        totalReturnedQty: 0,
        totalRejectedQty: 0,
        pendingReturnQty: 1,
        returnStatus: 'PENDING_RETURN',
      })
      .returning();

    await tx.insert(outwardGatePassItems).values({
      outwardGatePassId: gpOut2.id,
      assetId: labAsset.id,
      quantity: 1,
      returnedQuantity: 0,
      rejectedQuantity: 0,
      pendingQuantity: 1,
      serialNumbers: ['SN-ROC-44102'],
      returnedSerialNumbers: [],
      conditionBeforeOutward: 'Fair',
      reconciliationStatus: 'PENDING',
    });

    // Seed GP-OUT-0003 (Pending Approval in Approval Inbox)
    const [gpOut3] = await tx
      .insert(outwardGatePasses)
      .values({
        gatePassNumber: 'GP-OUT-0003',
        outwardDate: '2026-12-16',
        requestingDepartmentId: deptByName.get('Nursing')!.id,
        requestedById: bmeHodProfile.id,
        vendorId: medtechVendor.id,
        vendorAddress: medtechVendor.address,
        contactPerson: medtechVendor.contactPerson,
        mobileNumber: medtechVendor.phone,
        purpose: 'AMC Service',
        expectedReturnDate: '2026-12-26',
        isReturnable: true,
        transportDetails: 'Hospital Courier',
        remarks: 'Preventive AMC checkup for 4 Portable Syringe Infusion Pumps',
        approvalStatus: 'PENDING_HOD',
        currentApprovalStep: 2,
        totalOutwardQty: 4,
        totalReturnedQty: 0,
        totalRejectedQty: 0,
        pendingReturnQty: 4,
        returnStatus: 'AWAITING_APPROVAL',
      })
      .returning();

    await tx.insert(outwardGatePassItems).values({
      outwardGatePassId: gpOut3.id,
      assetId: infusionAsset.id,
      quantity: 4,
      returnedQuantity: 0,
      rejectedQuantity: 0,
      pendingQuantity: 4,
      serialNumbers: [],
      returnedSerialNumbers: [],
      conditionBeforeOutward: 'Good',
      reconciliationStatus: 'PENDING',
    });

    // Seed approval transactions for GP-OUT-0001 and GP-OUT-0003
    await tx.insert(approvalTransactions).values([
      { entityType: 'OUTWARD', entityId: gpOut1.id, stepOrder: 1, stepName: 'Department Request Initiated', requiredRoleCode: 'DEPARTMENT_USER', status: 'APPROVED', actorProfileId: bmeHodProfile.id, actorName: bmeHodProfile.fullName, actedAt: new Date('2026-12-04T09:00:00+05:30') },
      { entityType: 'OUTWARD', entityId: gpOut1.id, stepOrder: 2, stepName: 'Department HOD Review', requiredRoleCode: 'DEPARTMENT_HOD', status: 'APPROVED', actorProfileId: bmeHodProfile.id, actorName: bmeHodProfile.fullName, actedAt: new Date('2026-12-04T11:30:00+05:30') },
      { entityType: 'OUTWARD', entityId: gpOut1.id, stepOrder: 3, stepName: 'Asset Custodian Review', requiredRoleCode: 'IT_DEPARTMENT', status: 'APPROVED', actorProfileId: adminProfile.id, actorName: adminProfile.fullName, actedAt: new Date('2026-12-04T14:00:00+05:30') },
      { entityType: 'OUTWARD', entityId: gpOut1.id, stepOrder: 4, stepName: 'Hospital Administration Approval', requiredRoleCode: 'HOSPITAL_ADMIN', status: 'APPROVED', actorProfileId: adminProfile.id, actorName: adminProfile.fullName, actedAt: new Date('2026-12-04T16:15:00+05:30') },
      { entityType: 'OUTWARD', entityId: gpOut1.id, stepOrder: 5, stepName: 'Security Supervisor Authorization', requiredRoleCode: 'SECURITY_SUPERVISOR', status: 'APPROVED', actorProfileId: securityProfile.id, actorName: securityProfile.fullName, actedAt: new Date('2026-12-05T09:15:00+05:30') },
      { entityType: 'OUTWARD', entityId: gpOut1.id, stepOrder: 6, stepName: 'Security Gate Physical Outward', requiredRoleCode: 'SECURITY_GATE_OPERATOR', status: 'APPROVED', actorProfileId: securityProfile.id, actorName: securityProfile.fullName, actedAt: new Date('2026-12-05T10:30:00+05:30') },

      { entityType: 'OUTWARD', entityId: gpOut3.id, stepOrder: 1, stepName: 'Department Request Initiated', requiredRoleCode: 'DEPARTMENT_USER', status: 'APPROVED', actorProfileId: bmeHodProfile.id, actorName: bmeHodProfile.fullName, actedAt: new Date('2026-12-16T09:00:00+05:30') },
      { entityType: 'OUTWARD', entityId: gpOut3.id, stepOrder: 2, stepName: 'Department HOD Review', requiredRoleCode: 'DEPARTMENT_HOD', status: 'PENDING' },
      { entityType: 'OUTWARD', entityId: gpOut3.id, stepOrder: 3, stepName: 'Asset Custodian Review', requiredRoleCode: 'IT_DEPARTMENT', status: 'PENDING' },
      { entityType: 'OUTWARD', entityId: gpOut3.id, stepOrder: 4, stepName: 'Hospital Administration Approval', requiredRoleCode: 'HOSPITAL_ADMIN', status: 'PENDING' },
      { entityType: 'OUTWARD', entityId: gpOut3.id, stepOrder: 5, stepName: 'Security Supervisor Authorization', requiredRoleCode: 'SECURITY_SUPERVISOR', status: 'PENDING' },
      { entityType: 'OUTWARD', entityId: gpOut3.id, stepOrder: 6, stepName: 'Security Gate Physical Outward', requiredRoleCode: 'SECURITY_GATE_OPERATOR', status: 'PENDING' },
    ]);

    // 12. Seed Repair Requests
    const [rep1] = await tx
      .insert(repairRequests)
      .values({
        repairNumber: 'HRH-REP-0001',
        assetId: monitorAsset.id,
        departmentId: deptByName.get('Biomedical')!.id,
        vendorId: abcVendor.id,
        outwardGatePassId: gpOut1.id,
        inwardGatePassId: gpIn1.id,
        requestedById: bmeHodProfile.id,
        issueDescription: 'SpO2 sensor port & internal backup battery replacement for 40 ICU monitors.',
        status: 'Partially Received',
        quotationRef: 'QTN-ABC-2026-102',
        estimatedCost: '96000.00',
        actualCost: '48000.00',
        warrantyClaim: false,
        remarks: '20 units received back on 12-12-2026; remaining 20 due 20-12-2026.',
      })
      .returning();

    await tx.insert(repairHistory).values([
      { repairRequestId: rep1.id, assetId: monitorAsset.id, status: 'Repair Requested', notes: 'Biomedical inspection logged 40 units needing battery/SpO2 service', changedById: bmeHodProfile.id, changedByName: bmeHodProfile.fullName },
      { repairRequestId: rep1.id, assetId: monitorAsset.id, status: 'Sent to Vendor', notes: 'Dispatched via GP-OUT-0001 to ABC Engineering', changedById: securityProfile.id, changedByName: securityProfile.fullName },
      { repairRequestId: rep1.id, assetId: monitorAsset.id, status: 'Partially Received', notes: '20 units returned via GP-IN-0001', changedById: securityProfile.id, changedByName: securityProfile.fullName },
    ]);

    // 13. Seed Asset Transfer
    const [trf1] = await tx
      .insert(assetTransfers)
      .values({
        transferNumber: 'HRH-TRF-0001',
        fromDepartmentId: deptByName.get('Administration')!.id,
        toDepartmentId: deptByName.get('Nursing')!.id,
        fromLocationId: locByCode.get('LOC-STR-01')!.id,
        toLocationId: locByCode.get('LOC-ICU-01')!.id,
        reason: 'ICU capacity expansion bed allocation',
        status: 'ACKNOWLEDGED',
        requestedById: adminProfile.id,
        approvedById: adminProfile.id,
        handedOverBy: 'Central Store Keeper',
        receivedBy: 'Matron Sunita Rao',
        transferDate: '2026-12-01',
        acknowledgedAt: new Date('2026-12-01T15:30:00+05:30'),
      })
      .returning();

    await tx.insert(assetTransferItems).values({
      transferId: trf1.id,
      assetId: infusionAsset.id,
      quantity: 4,
      remarks: 'Commissioned in ICU Wing A',
    });

    // 14. Seed Sequence Counters so next auto-generated numbers are GP-OUT-0004, GP-IN-0002, HRH-REP-0002, HRH-TRF-0002
    await tx.insert(sequenceCounters).values([
      { key: 'GP_OUT', lastValue: 3 },
      { key: 'GP_IN', lastValue: 1 },
      { key: 'REPAIR', lastValue: 1 },
      { key: 'TRANSFER', lastValue: 1 },
      { key: 'ASSET', lastValue: 9 },
    ]);

    // 15. Seed Initial Notifications & Audit Log
    await tx.insert(notifications).values([
      {
        roleTargetCode: 'DEPARTMENT_HOD',
        departmentId: deptByName.get('Biomedical')!.id,
        title: 'Partial Return Recorded: GP-OUT-0001',
        message: '20 of 40 Hospital Monitors returned via GP-IN-0001. 20 units remain pending return (Due: 20-12-2026).',
        category: 'INFO',
        entityType: 'OUTWARD_GATE_PASS',
        entityId: gpOut1.id,
      },
      {
        roleTargetCode: 'HOSPITAL_ADMIN',
        departmentId: deptByName.get('Laboratory')!.id,
        title: 'Overdue Outward Return Alert: GP-OUT-0002',
        message: 'Automated Biochemistry Analyzer (MedTech Systems) exceeded expected return date 10-12-2026.',
        category: 'CRITICAL',
        entityType: 'OUTWARD_GATE_PASS',
        entityId: gpOut2.id,
      },
      {
        roleTargetCode: 'DEPARTMENT_HOD',
        departmentId: deptByName.get('Nursing')!.id,
        title: 'Approval Required: GP-OUT-0003',
        message: 'Outward request GP-OUT-0003 (4 Portable Syringe Infusion Pumps) is awaiting Department HOD approval.',
        category: 'ACTION',
        entityType: 'OUTWARD_GATE_PASS',
        entityId: gpOut3.id,
      },
    ]);

    await recordAuditLog(tx, {
      userId: adminProfile.id,
      userName: 'System Initializer',
      userRole: 'SUPER_ADMIN',
      action: 'SYSTEM_SEED_COMPLETED',
      module: 'SYSTEM',
      recordId: 'HAM-GPMS-INIT',
      newValue: {
        departments: 8,
        assets: assetSeedData.length,
        demoOutwardPass: 'GP-OUT-0001',
        demoInwardPass: 'GP-IN-0001',
      },
    });
  });
}
