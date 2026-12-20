import type {
  CatalogProduct,
  DebtCustomerView,
  DebtLedgerEntryView,
  InventorySkuView,
  NotificationView,
  OrderView,
  PublicUser,
  RiderLocationView,
} from '@aguadoc/shared';
import type {
  DebtCustomer,
  DebtLedgerEntry,
  InventorySku,
  Notification,
  Order,
  OrderLine,
  Product,
  RiderLocation,
  User,
} from '@prisma/client';
import { toApiStatus } from './order-status.js';
import { normalizeUploadUrl } from './uploads.js';

export function mapUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    phone: user.phone,
    fullName: user.fullName,
    address: user.address,
    gender: user.gender,
    role: user.role,
    active: user.active,
    termsVersion: user.termsVersion,
    createdAt: user.createdAt.toISOString(),
  };
}

export function mapProduct(p: Product): CatalogProduct {
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    kind: p.kind,
    shape: p.shape,
    priceCentavos: p.priceCentavos,
    active: p.active,
  };
}

type OrderWithRelations = Order & {
  lines: OrderLine[];
  rider?: User | null;
  customer?: User | null;
};

export function mapOrder(order: OrderWithRelations): OrderView {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    type: order.type,
    status: toApiStatus(order.status),
    paymentMode: order.paymentMode,
    paymentStatus: order.paymentStatus,
    customerId: order.customerId,
    customerName: order.customerName ?? order.customer?.fullName ?? null,
    customerPhone: order.customerPhone ?? order.customer?.phone ?? null,
    address: order.address,
    notes: order.notes,
    lat: order.lat,
    lng: order.lng,
    scheduledFor: order.scheduledFor?.toISOString() ?? null,
    deliveryFeeCentavos: order.deliveryFeeCentavos,
    subtotalCentavos: order.subtotalCentavos,
    totalCentavos: order.totalCentavos,
    riderId: order.riderId,
    riderName: order.rider?.fullName ?? order.rider?.username ?? null,
    tripLeg: order.tripLeg,
    assignedAt: order.assignedAt?.toISOString() ?? null,
    acceptedAt: order.acceptedAt?.toISOString() ?? null,
    outForDeliveryAt: order.outForDeliveryAt?.toISOString() ?? null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    declineReason: order.declineReason,
    podPhotoUrl: normalizeUploadUrl(order.podPhotoUrl),
    podNote: order.podNote,
    codCollectedCentavos: order.codCollectedCentavos,
    balanceDueCentavos: order.balanceDueCentavos ?? 0,
    excessCentavos: order.excessCentavos ?? 0,
    excessRefundedAt: order.excessRefundedAt?.toISOString() ?? null,
    inventoryConsumedAt: order.inventoryConsumedAt?.toISOString() ?? null,
    receiptNumber: order.receiptNumber ?? null,
    receiptToken: order.receiptToken ?? null,
    receiptEmailedAt: order.receiptEmailedAt?.toISOString() ?? null,
    lines: order.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productName: l.productName,
      kind: l.kind,
      shape: l.shape,
      quantity: l.quantity,
      unitPriceCentavos: l.unitPriceCentavos,
      lineTotalCentavos: l.lineTotalCentavos,
    })),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

export function mapSku(sku: InventorySku): InventorySkuView {
  return {
    id: sku.id,
    sku: sku.sku,
    name: sku.name,
    category: sku.category,
    quantity: sku.quantity,
    lowStockThreshold: sku.lowStockThreshold,
    unit: sku.unit,
  };
}

export function mapDebtCustomer(
  c: DebtCustomer & { linkedUser?: Pick<User, 'fullName' | 'username'> | null },
): DebtCustomerView {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    address: c.address,
    balanceCentavos: c.balanceCentavos,
    dueDate: c.dueDate ? c.dueDate.toISOString().slice(0, 10) : null,
    linkedUserId: c.linkedUserId,
    linkedUserName: c.linkedUser?.fullName || c.linkedUser?.username || null,
    notes: c.notes,
    createdAt: c.createdAt.toISOString(),
  };
}

export function mapDebtLedgerEntry(e: DebtLedgerEntry): DebtLedgerEntryView {
  return {
    id: e.id,
    debtCustomerId: e.debtCustomerId,
    kind: e.kind,
    productId: e.productId,
    productName: e.productName,
    quantity: e.quantity,
    unitPriceCentavos: e.unitPriceCentavos,
    amountCentavos: e.amountCentavos,
    note: e.note,
    orderId: e.orderId,
    createdAt: e.createdAt.toISOString(),
  };
}

export function mapNotification(n: Notification): NotificationView {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    read: n.read,
    createdAt: n.createdAt.toISOString(),
    meta: n.metaJson ? (JSON.parse(n.metaJson) as Record<string, unknown>) : null,
  };
}

export function mapRiderLocation(loc: RiderLocation): RiderLocationView {
  return {
    orderId: loc.orderId,
    riderId: loc.riderId,
    lat: loc.lat,
    lng: loc.lng,
    heading: loc.heading,
    speed: loc.speed,
    updatedAt: loc.updatedAt.toISOString(),
  };
}
