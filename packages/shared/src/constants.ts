export const ROLES = ['guest', 'customer', 'rider', 'admin', 'staff'] as const;
export type Role = (typeof ROLES)[number];

export const AUTH_ROLES = ['customer', 'rider', 'admin', 'staff'] as const;
export type AuthRole = (typeof AUTH_ROLES)[number];

export const ORDER_TYPES = ['delivery', 'walk_in'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const PRODUCT_KINDS = ['refill', 'new'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const CONTAINER_SHAPES = ['slim', 'round', 'square'] as const;
export type ContainerShape = (typeof CONTAINER_SHAPES)[number];

export const ORDER_STATUSES = [
  'Pending',
  'Assigned',
  'Accepted',
  'Processing',
  'Out for Delivery',
  'Ready to Go',
  'Delivered',
  'Cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const TRIP_LEGS = ['pickup', 'to_station', 'deliver'] as const;
export type TripLeg = (typeof TRIP_LEGS)[number];

export const PAYMENT_MODES = ['cod', 'online', 'walk_in', 'ledger'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const;
export type Gender = (typeof GENDERS)[number];

export const CURRENT_TERMS_VERSION = '1.0.0';

/** Default store pin — Lapu-Lapu City, Cebu */
export const DEFAULT_STORE = {
  name: 'AguaDoc Refilling Station',
  address: 'Lapu-Lapu City, Cebu, Philippines',
  lat: 10.3157,
  lng: 123.974,
} as const;

/** Liters consumed per ordered gallon (seed) */
export const DEFAULT_LITERS_PER_GALLON = 19;

/** Seed catalog prices in centavos */
export const SEED_PRICES = {
  refill_slim: 2500,
  refill_round: 2500,
  refill_square: 3000,
  new_slim: 20000,
  new_round: 20000,
  new_square: 22000,
  delivery_fee: 2000,
} as const;

export const DELIVERY_STATUSES_FOR_TRACKING: OrderStatus[] = ['Out for Delivery'];
