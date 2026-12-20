import type { OrderStatus as ApiOrderStatus } from '@aguadoc/shared';
import type { OrderStatus as DbOrderStatus } from '@prisma/client';

const API_TO_DB: Record<ApiOrderStatus, DbOrderStatus> = {
  Pending: 'Pending',
  Assigned: 'Assigned',
  Accepted: 'Accepted',
  Processing: 'Processing',
  'Out for Delivery': 'Out_for_Delivery',
  'Ready to Go': 'Ready_to_Go',
  Delivered: 'Delivered',
  Cancelled: 'Cancelled',
};

const DB_TO_API: Record<DbOrderStatus, ApiOrderStatus> = {
  Pending: 'Pending',
  Assigned: 'Assigned',
  Accepted: 'Accepted',
  Processing: 'Processing',
  Out_for_Delivery: 'Out for Delivery',
  Ready_to_Go: 'Ready to Go',
  Delivered: 'Delivered',
  Cancelled: 'Cancelled',
};

export function toDbStatus(status: ApiOrderStatus): DbOrderStatus {
  return API_TO_DB[status];
}

export function toApiStatus(status: DbOrderStatus): ApiOrderStatus {
  return DB_TO_API[status];
}
