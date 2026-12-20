import { createHash, randomInt } from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { badRequest } from '../lib/errors.js';
import { sendSms } from './sms.service.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 45 * 1000;
const MAX_ATTEMPTS = 5;

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return digits;
  const last10 = digits.slice(-10);
  // Prefer PH local mobile format 09xxxxxxxxx when possible
  if (last10.startsWith('9')) return `0${last10}`;
  return digits;
}

function hashOtp(code: string, phone: string) {
  return createHash('sha256').update(`${phone}:${code}`).digest('hex');
}

function generateCode() {
  return String(randomInt(100000, 999999));
}

export async function sendRegistrationOtp(rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (phone.length < 10) throw badRequest('Enter a valid mobile number');

  const phoneTaken = await prisma.user.findFirst({
    where: {
      OR: [
        { phone },
        { phone: rawPhone.trim() },
        { phone: phone.startsWith('0') ? `63${phone.slice(1)}` : phone },
        { phone: phone.startsWith('0') ? `+63${phone.slice(1)}` : phone },
      ],
    },
    select: { id: true },
  });
  if (phoneTaken) throw badRequest('This phone number is already registered — sign in instead');

  const latest = await prisma.otpChallenge.findFirst({
    where: { purpose: 'register', phone },
    orderBy: { createdAt: 'desc' },
  });
  if (latest && Date.now() - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil(
      (RESEND_COOLDOWN_MS - (Date.now() - latest.createdAt.getTime())) / 1000,
    );
    throw badRequest(`Please wait ${waitSec}s before requesting another code`);
  }

  const code = generateCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  await prisma.otpChallenge.create({
    data: {
      purpose: 'register',
      phone,
      codeHash: hashOtp(code, phone),
      expiresAt,
    },
  });

  const message = `Your AguaDoc verification code is ${code}. Valid for 5 minutes. Do not share this code.`;
  const sms = await sendSms(phone, message);
  const skipped = 'reason' in sms && sms.reason === 'SMS not configured';

  return {
    ok: true,
    phone,
    expiresInSec: Math.floor(OTP_TTL_MS / 1000),
    smsSent: Boolean(sms.ok),
    // When Semaphore is not configured, surface the code so local/dev registration still works
    ...(skipped ? { devCode: code } : {}),
  };
}

export async function assertRegistrationOtp(rawPhone: string, code: string) {
  const phone = normalizePhone(rawPhone);
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) throw badRequest('Enter the 6-digit verification code');

  const challenge = await prisma.otpChallenge.findFirst({
    where: {
      purpose: 'register',
      phone,
      consumedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!challenge) throw badRequest('No verification code found — request a new one');
  if (challenge.expiresAt < new Date()) throw badRequest('Verification code expired — request a new one');
  if (challenge.attempts >= MAX_ATTEMPTS) {
    throw badRequest('Too many incorrect attempts — request a new code');
  }

  const valid = challenge.codeHash === hashOtp(trimmed, phone);
  if (!valid) {
    await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    throw badRequest('Incorrect verification code');
  }

  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: {
      verifiedAt: challenge.verifiedAt ?? new Date(),
      consumedAt: new Date(),
    },
  });

  return { phone, challengeId: challenge.id };
}
