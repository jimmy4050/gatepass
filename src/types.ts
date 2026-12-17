export interface UserProfile {
  id: string;
  firebaseUid: string;
  username?: string | null;
  email: string;
  fullName: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  departmentId: string | null;
  departmentName: string | null;
  isActive: boolean;
  mustChangePassword?: boolean;
  permissions: string[];
}

export interface Department {
  id: string;
  code: string;
  name: string;
  hodName: string | null;
  contactExt: string | null;
  isActive: boolean;
}

export interface LocationItem {
  id: string;
  code: string;
  name: string;
  building: string;
  floor: string;
  wing: string | null;
  departmentId: string | null;
}

export interface EmployeeItem {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  email: string | null;
  phone: string | null;
  departmentId: string | null;
}

export interface VendorItem {
  id: string;
  vendorCode: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstNumber: string | null;
  category: string | null;
}

export interface AssetCategory {
  id: string;
  classification: 'Fixed' | 'Tangible' | 'Intangible';
  name: string;
  subcategories: string[];
  custodianRoleCode: string;
  requiresPhysicalGatePass: boolean;
}

export interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface PermissionItem {
  id: string;
  code: string;
  name: string;
  module: string;
  description: string | null;
}

export interface RolePermissionItem {
  id: string;
  roleId: string;
  permissionId: string;
  granted: boolean;
}

export interface MastersBundle {
  departments: Department[];
  locations: LocationItem[];
  employees: EmployeeItem[];
  vendors: VendorItem[];
  categories: AssetCategory[];
  roles: RoleItem[];
  permissions: PermissionItem[];
  rolePermissions: RolePermissionItem[];
}

export interface AssetRecord {
  id: string;
  assetCode: string;
  name: string;
  classification: 'Fixed' | 'Tangible' | 'Intangible';
  categoryId: string;
  categoryName?: string;
  subcategory: string | null;
  assetType: 'Serialized' | 'Bulk' | 'License';
  description: string | null;
  manufacturer: string | null;
  modelNumber: string | null;
  serialNumber: string | null;
  qrCodeValue: string;
  purchaseDate: string | null;
  purchaseCost: string;
  invoiceNumber: string | null;
  warrantyStartDate: string | null;
  warrantyEndDate: string | null;
  amcDetails: string | null;
  departmentId: string | null;
  departmentName?: string | null;
  locationId: string | null;
  locationName?: string | null;
  assignedEmployeeId: string | null;
  assignedEmployeeName?: string | null;
  vendorId: string | null;
  vendorName?: string | null;
  condition: string;
  status: string;
  totalQuantity: number;
  availableQuantity: number;
  outsideQuantity: number;
  underRepairQuantity: number;
  isIntangible: boolean;
  licenseKey: string | null;
  licenseSeats: number | null;
  licenseExpiryDate: string | null;
  photoUrl: string | null;
  invoiceUrl: string | null;
  createdAt: string;
}

export interface OutwardItemRecord {
  id: string;
  outwardGatePassId: string;
  assetId: string;
  assetName: string;
  assetCode: string;
  assetType?: string;
  masterSerialNumber?: string | null;
  quantity: number;
  returnedQuantity: number;
  rejectedQuantity: number;
  pendingQuantity: number;
  serialNumbers: string[];
  returnedSerialNumbers: string[];
  conditionBeforeOutward: string;
  remarks: string | null;
  reconciliationStatus: string;
}

export interface OutwardPassRecord {
  id: string;
  gatePassNumber: string;
  requestDate: string;
  outwardDate: string;
  requestingDepartmentId: string;
  departmentName: string;
  requestedById: string;
  requestedByName: string;
  vendorId: string;
  vendorName: string;
  vendorAddress: string | null;
  contactPerson: string | null;
  mobileNumber: string | null;
  purpose: string;
  expectedReturnDate: string | null;
  isReturnable: boolean;
  transportDetails: string | null;
  vehicleNumber: string | null;
  challanNumber: string | null;
  remarks: string | null;
  approvalStatus: string;
  currentApprovalStep: number;
  actualOutwardAt: string | null;
  totalOutwardQty: number;
  totalReturnedQty: number;
  totalRejectedQty: number;
  pendingReturnQty: number;
  returnStatus: string;
  closedAt: string | null;
  items?: OutwardItemRecord[];
}

export interface ReturnTrackerRow {
  id: string;
  gatePassNumber: string;
  outwardDate: string;
  vendorName: string;
  departmentName: string;
  assetSummary: string;
  totalOutward: number;
  totalReturned: number;
  totalRejected: number;
  pendingReturn: number;
  expectedReturnDate: string | null;
  daysOutstanding: number;
  isOverdue: boolean;
  returnStatus: string;
  approvalStatus: string;
  displayStatus: string;
  indicatorColor: 'GREEN' | 'YELLOW' | 'RED' | 'BLUE';
  responsiblePerson: string;
  items: OutwardItemRecord[];
}
