import type {
  AuthRole,
  ContainerShape,
  Gender,
  OrderStatus,
  OrderType,
  PaymentMode,
  PaymentStatus,
  ProductKind,
  TripLeg,
} from './constants.js';

export interface PublicUser {
  id: string;
  username: string;
  email: string;
  phone: string | null;
  fullName: string | null;
  address: string | null;
  gender: Gender | null;
  role: AuthRole;
  active: boolean;
  termsVersion: string | null;
  createdAt: string;
}

export interface CatalogProduct {
  id: string;
  sku: string;
  name: string;
  kind: ProductKind;
  shape: ContainerShape;
  priceCentavos: number;
  active: boolean;
}

export interface FeeBreakdown {
  subtotalCentavos: number;
  deliveryFeeCentavos: number;
  totalCentavos: number;
}

export interface OrderLineView {
  id: string;
  productId: string;
  productName: string;
  kind: ProductKind;
  shape: ContainerShape;
  quantity: number;
  unitPriceCentavos: number;
  lineTotalCentavos: number;
}

export interface OrderView {
  id: string;
  orderNumber: string;
  type: OrderType;
  status: OrderStatus;
  paymentMode: PaymentMode;
  paymentStatus: PaymentStatus;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  address: string | null;
  notes: string | null;
  lat: number | null;
  lng: number | null;
  scheduledFor: string | null;
  deliveryFeeCentavos: number;
  subtotalCentavos: number;
  totalCentavos: number;
  riderId: string | null;
  riderName: string | null;
  tripLeg: TripLeg | null;
  assignedAt: string | null;
  acceptedAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  declineReason: string | null;
  podPhotoUrl: string | null;
  podNote: string | null;
  codCollectedCentavos: number | null;
  balanceDueCentavos: number;
  excessCentavos: number;
  excessRefundedAt: string | null;
  inventoryConsumedAt: string | null;
  receiptNumber: string | null;
  receiptToken: string | null;
  receiptEmailedAt: string | null;
  lines: OrderLineView[];
  createdAt: string;
  updatedAt: string;
}

export interface RiderLocationView {
  orderId: string;
  riderId: string;
  lat: number;
  lng: number;
  heading: number | null;
  speed: number | null;
  updatedAt: string;
}

export interface InventorySkuView {
  id: string;
  sku: string;
  name: string;
  category: string;
  quantity: number;
  lowStockThreshold: number;
  unit: string;
}

export interface TankView {
  capacityLiters: number;
  currentLiters: number;
  /** Total ready gallons (slim + square + round). */
  readyGallons: number;
  readyGallonsSlim: number;
  readyGallonsSquare: number;
  readyGallonsRound: number;
  litersPerGallon: number;
}

export interface DebtCustomerView {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  balanceCentavos: number;
  dueDate: string | null;
  linkedUserId: string | null;
  linkedUserName: string | null;
  notes: string | null;
  createdAt: string;
}

export type DebtEntryKind = 'charge' | 'payment' | 'adjustment' | 'debit_note' | 'credit_note';

export interface DebtLedgerEntryView {
  id: string;
  debtCustomerId: string;
  kind: DebtEntryKind;
  productId: string | null;
  productName: string | null;
  quantity: number | null;
  unitPriceCentavos: number | null;
  amountCentavos: number;
  note: string | null;
  orderId: string | null;
  createdAt: string;
}

export interface DebtLookupMatch {
  label: string;
  registeredUser: {
    id: string;
    fullName: string | null;
    username: string;
    phone: string | null;
    email: string;
    address: string | null;
  } | null;
  debtCustomer: DebtCustomerView | null;
}

export interface DebtUserLookupView {
  query: string;
  queryType: 'phone' | 'name';
  registeredUser: DebtLookupMatch['registeredUser'];
  debtCustomer: DebtCustomerView | null;
  matches: DebtLookupMatch[];
}

export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  meta: Record<string, unknown> | null;
}

export interface StoreLocationView {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

export interface MapsPublicConfig {
  geoapifyApiKey: string | null;
  store: StoreLocationView;
}
