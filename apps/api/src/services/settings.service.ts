import { DEFAULT_STORE, type MapsPublicConfig, type StoreLocationView } from '@aguadoc/shared';
import { env } from '../config.js';
import { prisma } from '../lib/prisma.js';

const KEYS = {
  xenditSecretKey: 'xendit.secret_key',
  xenditWebhookToken: 'xendit.webhook_token',
  backendPublicUrl: 'urls.backend_public',
  frontendUrl: 'urls.frontend',
  semaphoreApiKey: 'semaphore.api_key',
  semaphoreSenderName: 'semaphore.sender_name',
  geoapifyApiKey: 'geoapify.api_key',
  geminiApiKey: 'gemini.api_key',
  smtpHost: 'smtp.host',
  smtpPort: 'smtp.port',
  smtpSecure: 'smtp.secure',
  smtpUser: 'smtp.user',
  smtpPass: 'smtp.pass',
  smtpFrom: 'smtp.from',
  storeName: 'store.name',
  storeAddress: 'store.address',
  storeLat: 'store.lat',
  storeLng: 'store.lng',
  deliveryFeeCentavos: 'pricing.delivery_fee_centavos',
} as const;

async function getRaw(key: string): Promise<string | null> {
  const row = await prisma.setting.findUnique({ where: { key } });
  return row?.value ?? null;
}

async function setRaw(key: string, value: string, isSecret = false) {
  await prisma.setting.upsert({
    where: { key },
    create: { key, value, isSecret },
    update: { value, isSecret },
  });
}

function maskSecret(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

export async function getSetting(key: keyof typeof KEYS, envFallback = ''): Promise<string> {
  const stored = await getRaw(KEYS[key]);
  if (stored != null && stored !== '') return stored;
  return envFallback;
}

export async function getStoreLocation(): Promise<StoreLocationView> {
  const [name, address, lat, lng] = await Promise.all([
    getRaw(KEYS.storeName),
    getRaw(KEYS.storeAddress),
    getRaw(KEYS.storeLat),
    getRaw(KEYS.storeLng),
  ]);
  return {
    name: name || DEFAULT_STORE.name,
    address: address || DEFAULT_STORE.address,
    lat: lat ? Number(lat) : DEFAULT_STORE.lat,
    lng: lng ? Number(lng) : DEFAULT_STORE.lng,
  };
}

export async function getDeliveryFeeCentavos(): Promise<number> {
  const v = await getRaw(KEYS.deliveryFeeCentavos);
  return v ? Number(v) : 2000;
}

export async function getMapsPublicConfig(): Promise<MapsPublicConfig> {
  const [geoapifyApiKey, store] = await Promise.all([
    getSetting('geoapifyApiKey', env.geoapifyApiKey),
    getStoreLocation(),
  ]);
  return {
    geoapifyApiKey: geoapifyApiKey || null,
    store,
  };
}

export async function getAdminSettings() {
  const [
    xenditSecretKey,
    xenditWebhookToken,
    backendPublicUrl,
    frontendUrl,
    semaphoreApiKey,
    semaphoreSenderName,
    geoapifyApiKey,
    geminiApiKey,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    smtpFrom,
    store,
    deliveryFeeCentavos,
  ] = await Promise.all([
    getSetting('xenditSecretKey', env.xenditSecretKey),
    getSetting('xenditWebhookToken', env.xenditWebhookToken),
    getSetting('backendPublicUrl', env.backendPublicUrl),
    getSetting('frontendUrl', env.frontendUrl),
    getSetting('semaphoreApiKey', env.semaphoreApiKey),
    getSetting('semaphoreSenderName', env.semaphoreSenderName),
    getSetting('geoapifyApiKey', env.geoapifyApiKey),
    getSetting('geminiApiKey', env.geminiApiKey),
    getSetting('smtpHost', env.smtpHost),
    getSetting('smtpPort', String(env.smtpPort)),
    getSetting('smtpSecure', env.smtpSecure ? 'true' : 'false'),
    getSetting('smtpUser', env.smtpUser),
    getSetting('smtpPass', env.smtpPass),
    getSetting('smtpFrom', env.smtpFrom),
    getStoreLocation(),
    getDeliveryFeeCentavos(),
  ]);

  return {
    xenditSecretKey: maskSecret(xenditSecretKey),
    xenditWebhookToken: maskSecret(xenditWebhookToken),
    xenditConfigured: Boolean(xenditSecretKey),
    backendPublicUrl,
    frontendUrl,
    semaphoreApiKey: maskSecret(semaphoreApiKey),
    semaphoreSenderName,
    semaphoreConfigured: Boolean(semaphoreApiKey),
    geoapifyApiKey: maskSecret(geoapifyApiKey),
    geoapifyConfigured: Boolean(geoapifyApiKey),
    geminiApiKey: maskSecret(geminiApiKey),
    geminiConfigured: Boolean(geminiApiKey),
    smtpHost,
    smtpPort: Number(smtpPort || 587),
    smtpSecure: smtpSecure === 'true',
    smtpUser: maskSecret(smtpUser),
    smtpPass: maskSecret(smtpPass),
    smtpFrom: smtpFrom || smtpUser,
    smtpConfigured: Boolean(smtpHost && smtpUser && smtpPass),
    store,
    deliveryFeeCentavos,
  };
}

export async function updateSettings(input: {
  xenditSecretKey?: string;
  xenditWebhookToken?: string;
  backendPublicUrl?: string;
  frontendUrl?: string;
  semaphoreApiKey?: string;
  semaphoreSenderName?: string;
  geoapifyApiKey?: string;
  geminiApiKey?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPass?: string;
  smtpFrom?: string;
  store?: StoreLocationView;
  deliveryFeeCentavos?: number;
}) {
  const secretPairs: Array<[keyof typeof KEYS, string | undefined]> = [
    ['xenditSecretKey', input.xenditSecretKey],
    ['xenditWebhookToken', input.xenditWebhookToken],
    ['semaphoreApiKey', input.semaphoreApiKey],
    ['geoapifyApiKey', input.geoapifyApiKey],
    ['geminiApiKey', input.geminiApiKey],
    ['smtpPass', input.smtpPass],
  ];

  for (const [key, value] of secretPairs) {
    if (value !== undefined && value.trim() !== '') {
      await setRaw(KEYS[key], value.trim(), true);
    }
  }

  if (input.backendPublicUrl) await setRaw(KEYS.backendPublicUrl, input.backendPublicUrl);
  if (input.frontendUrl) await setRaw(KEYS.frontendUrl, input.frontendUrl);
  if (input.semaphoreSenderName) await setRaw(KEYS.semaphoreSenderName, input.semaphoreSenderName);
  if (input.smtpHost !== undefined) await setRaw(KEYS.smtpHost, input.smtpHost.trim());
  if (input.smtpPort !== undefined) await setRaw(KEYS.smtpPort, String(input.smtpPort));
  if (input.smtpSecure !== undefined) await setRaw(KEYS.smtpSecure, input.smtpSecure ? 'true' : 'false');
  if (input.smtpUser !== undefined) await setRaw(KEYS.smtpUser, input.smtpUser.trim());
  if (input.smtpFrom !== undefined) await setRaw(KEYS.smtpFrom, input.smtpFrom.trim());
  if (input.deliveryFeeCentavos !== undefined) {
    await setRaw(KEYS.deliveryFeeCentavos, String(input.deliveryFeeCentavos));
  }
  if (input.store) {
    await setRaw(KEYS.storeName, input.store.name);
    await setRaw(KEYS.storeAddress, input.store.address);
    await setRaw(KEYS.storeLat, String(input.store.lat));
    await setRaw(KEYS.storeLng, String(input.store.lng));
  }

  return getAdminSettings();
}

export async function getSmtpConfig() {
  const [host, port, secure, user, pass, from] = await Promise.all([
    getSetting('smtpHost', env.smtpHost),
    getSetting('smtpPort', String(env.smtpPort)),
    getSetting('smtpSecure', env.smtpSecure ? 'true' : 'false'),
    getSetting('smtpUser', env.smtpUser),
    getSetting('smtpPass', env.smtpPass),
    getSetting('smtpFrom', env.smtpFrom),
  ]);
  return {
    host,
    port: Number(port || 587),
    secure: secure === 'true',
    user,
    pass,
    from: from || user,
  };
}

export async function getXenditSecrets() {
  return {
    secretKey: await getSetting('xenditSecretKey', env.xenditSecretKey),
    webhookToken: await getSetting('xenditWebhookToken', env.xenditWebhookToken),
    frontendUrl: await getSetting('frontendUrl', env.frontendUrl),
    backendPublicUrl: await getSetting('backendPublicUrl', env.backendPublicUrl),
  };
}

export async function getSemaphoreConfig() {
  return {
    apiKey: await getSetting('semaphoreApiKey', env.semaphoreApiKey),
    senderName: await getSetting('semaphoreSenderName', env.semaphoreSenderName),
  };
}
