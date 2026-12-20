import { z } from 'zod';
import {
  CONTAINER_SHAPES,
  GENDERS,
  ORDER_STATUSES,
  ORDER_TYPES,
  PAYMENT_MODES,
  PRODUCT_KINDS,
  TRIP_LEGS,
} from './constants.js';

export const loginSchema = z.object({
  identifier: z.string().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

export const registerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_]+$/, 'Username: letters, numbers, and underscore only (no email)'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  email: z.string().email(),
  phone: z.string().min(10).max(20),
  otpCode: z
    .string({ required_error: 'Please verify your phone with the SMS code first' })
    .trim()
    .min(1, 'Please verify your phone with the SMS code first')
    .regex(/^\d{6}$/, 'Enter the 6-digit SMS verification code'),
  fullName: z.string().min(2).max(120),
  address: z.string().min(5).max(500),
  gender: z.enum(GENDERS),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'You must accept the Terms & Agreement' }),
  }),
});

export const registerSendOtpSchema = z.object({
  phone: z.string().min(10, 'Enter a valid phone number').max(20),
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(32, 'Username must be at most 32 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username: letters, numbers, and underscore only (no email)')
    .optional(),
  email: z.string().email('Enter a valid email').optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

export const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(10).max(20).optional(),
  address: z.string().min(5).max(500).optional(),
  gender: z.enum(GENDERS).optional(),
});

export const orderLineInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
});

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().max(max).optional().nullable(),
  );

const optionalAddress = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().min(5).max(500).optional().nullable(),
);

export const createOrderSchema = z
  .object({
    type: z.enum(ORDER_TYPES),
    paymentMode: z.enum(PAYMENT_MODES),
    lines: z.array(orderLineInputSchema).min(1),
    /** Empty string treated as null — walk-in has no delivery address */
    address: optionalAddress,
    notes: optionalText(1000),
    phone: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.string().min(10).max(20).optional().nullable(),
    ),
    lat: z.number().min(-90).max(90).optional().nullable(),
    lng: z.number().min(-180).max(180).optional().nullable(),
    /** ISO datetime — when customer wants service; null/omit = as soon as possible */
    scheduledFor: z.string().datetime().optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'delivery') {
      if (data.lat == null || data.lng == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Delivery requires a map pin',
          path: ['lat'],
        });
      }
      if (!data.address || data.address.trim().length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Delivery requires an address',
          path: ['address'],
        });
      }
      if (data.paymentMode !== 'cod' && data.paymentMode !== 'online') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Delivery payment must be COD or online',
          path: ['paymentMode'],
        });
      }
    }
    if (data.type === 'walk_in' && data.paymentMode === 'online') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Walk-in does not use online checkout',
        path: ['paymentMode'],
      });
    }
    if (data.scheduledFor) {
      const when = new Date(data.scheduledFor);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Schedule must be in the future',
          path: ['scheduledFor'],
        });
      }
    }
  });

export const assignRiderSchema = z.object({
  riderId: z.string().uuid(),
});

export const declineJobSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const advanceTripLegSchema = z.object({
  tripLeg: z.enum(TRIP_LEGS),
});

export const riderLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  heading: z.number().optional().nullable(),
  speed: z.number().optional().nullable(),
});

export const podSchema = z.object({
  note: z.string().max(1000).optional().nullable(),
  codCollectedCentavos: z.number().int().min(0).optional().nullable(),
});

/** Station actions: prepare (walk-in + delivery), ready/complete (walk-in only). */
export const walkInStationActionSchema = z.object({
  action: z.enum(['prepare', 'ready', 'complete']),
  note: z.string().max(1000).optional().nullable(),
  cashCollectedCentavos: z.number().int().min(0).optional().nullable(),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
});

export const createRiderSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_]+$/),
  fullName: z.string().min(2).max(120),
  phone: z.string().min(10).max(20),
  email: z.string().email().optional(),
  password: z.string().min(8).optional(),
});

const dueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD')
  .optional()
  .nullable();

export const debtCustomerSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(10).max(20).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  dueDate: dueDateSchema,
  linkedUserId: z.string().uuid().optional().nullable(),
});

export const debtCreditSaleLineSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive().max(500),
});

export const debtCreditSaleSchema = z.object({
  debtCustomerId: z.string().uuid().optional().nullable(),
  name: z.string().min(2).max(120).optional(),
  phone: z.string().min(10).max(20).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  dueDate: dueDateSchema,
  linkedUserId: z.string().uuid().optional().nullable(),
  lines: z.array(debtCreditSaleLineSchema).min(1).max(20),
});

/** Debit note = add to debt; credit note = reduce debt (mistake correction) */
export const debtNoteSchema = z.object({
  type: z.enum(['debit_note', 'credit_note']),
  amountCentavos: z.number().int().positive(),
  reason: z.string().min(3).max(500),
});

export const recordPaymentSchema = z
  .object({
    debtCustomerId: z.string().uuid().optional().nullable(),
    orderId: z.string().uuid().optional().nullable(),
    amountCentavos: z.number().int().positive(),
    method: z.enum(['cash', 'gcash', 'maya', 'online', 'other']),
    referenceNo: z.string().min(2).max(120).optional().nullable(),
    note: z.string().max(500).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const needsRef = data.method === 'online' || data.method === 'gcash' || data.method === 'maya';
    if (needsRef && !data.referenceNo?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Reference number is required for online / GCash / Maya payments',
        path: ['referenceNo'],
      });
    }
  });

export const restockSchema = z.object({
  skuId: z.string().uuid(),
  quantityDelta: z.number().int(),
  notes: z.string().max(500).optional().nullable(),
});

export const tankUpdateSchema = z.object({
  capacityLiters: z.number().positive().optional(),
  currentLiters: z.number().min(0).optional(),
  /** @deprecated Prefer per-shape fields. */
  readyGallons: z.number().int().min(0).optional(),
  readyGallonsSlim: z.number().int().min(0).optional(),
  readyGallonsSquare: z.number().int().min(0).optional(),
  readyGallonsRound: z.number().int().min(0).optional(),
  litersPerGallon: z.number().positive().optional(),
});

export const storeLocationSchema = z.object({
  name: z.string().min(2).max(120),
  address: z.string().min(5).max(500),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const settingsUpdateSchema = z.object({
  xenditSecretKey: z.string().optional(),
  xenditWebhookToken: z.string().optional(),
  backendPublicUrl: z.string().url().optional(),
  frontendUrl: z.string().url().optional(),
  semaphoreApiKey: z.string().optional(),
  semaphoreSenderName: z.string().optional(),
  geoapifyApiKey: z.string().optional(),
  geminiApiKey: z.string().optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.number().int().positive().optional(),
  smtpSecure: z.boolean().optional(),
  smtpUser: z.string().optional(),
  smtpPass: z.string().optional(),
  smtpFrom: z.string().optional(),
  store: storeLocationSchema.optional(),
  deliveryFeeCentavos: z.number().int().min(0).optional(),
});

export const smsSendSchema = z.object({
  recipientIds: z.array(z.string()).optional(),
  /** Ad-hoc numbers (e.g. debt reminder) not tied to an open order */
  directRecipients: z
    .array(
      z.object({
        phone: z.string().min(10).max(20),
        name: z.string().max(120).optional().nullable(),
        /** Formatted balance label (e.g. ₱1,250.00) for [Balance] / [Amount] */
        balance: z.string().max(40).optional().nullable(),
        /** Formatted due date for [DUE] / [DueDate] */
        due: z.string().max(40).optional().nullable(),
      }),
    )
    .optional(),
  sendAllPending: z.boolean().optional(),
  template: z.string().min(1).max(1000),
});

export const productUpdateSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  priceCentavos: z.number().int().positive().optional(),
  active: z.boolean().optional(),
  kind: z.enum(PRODUCT_KINDS).optional(),
  shape: z.enum(CONTAINER_SHAPES).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type SettingsUpdateInput = z.infer<typeof settingsUpdateSchema>;
