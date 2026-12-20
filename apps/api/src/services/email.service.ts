import net from 'node:net';
import tls from 'node:tls';
import { getSmtpConfig } from './settings.service.js';

export async function isEmailConfigured() {
  const cfg = await getSmtpConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass && cfg.from);
}

function encodeSubject(subject: string) {
  if (/^[\x20-\x7E]*$/.test(subject)) return subject;
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

type SmtpSocket = net.Socket | tls.TLSSocket;

/** Minimal SMTP client (AUTH LOGIN + optional STARTTLS). */
async function smtpSend(input: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
}) {
  const boundary = `aguadoc_${Date.now().toString(16)}`;
  const text = input.text || input.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const payload = [
    `From: ${input.from}`,
    `To: ${input.to}`,
    `Subject: ${encodeSubject(input.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    input.html,
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const fromAddr = /<([^>]+)>/.exec(input.from)?.[1] ?? input.from;

  return new Promise<{ ok: true } | { ok: false; reason: string }>((resolve) => {
    let settled = false;
    let buffer = '';
    let sock: SmtpSocket;
    let step = 0;
    // 0 greet, 1 ehlo, 2 starttls?, 3 ehlo2, 4 auth, 5 user, 6 pass, 7 mail, 8 rcpt, 9 data, 10 body

    const finish = (result: { ok: true } | { ok: false; reason: string }) => {
      if (settled) return;
      settled = true;
      try {
        sock.end();
      } catch {
        /* ignore */
      }
      resolve(result);
    };

    const write = (line: string) => {
      sock.write(`${line}\r\n`);
    };

    const handleLine = (line: string) => {
      if (!/^\d{3}[\s-]/.test(line)) return;
      if (line[3] === '-') return;
      const code = Number(line.slice(0, 3));

      if (step === 0) {
        if (code !== 220) return finish({ ok: false, reason: `SMTP greet failed: ${line}` });
        step = 1;
        return write('EHLO aguadoc');
      }
      if (step === 1) {
        if (code !== 250) return finish({ ok: false, reason: `SMTP EHLO failed: ${line}` });
        if (!input.secure) {
          step = 2;
          return write('STARTTLS');
        }
        step = 4;
        return write('AUTH LOGIN');
      }
      if (step === 2) {
        if (code !== 220) return finish({ ok: false, reason: `STARTTLS failed: ${line}` });
        const plain = sock as net.Socket;
        plain.removeAllListeners('data');
        const upgraded = tls.connect({ socket: plain, host: input.host, servername: input.host });
        sock = upgraded;
        upgraded.on('data', onChunk);
        upgraded.on('error', (err) => finish({ ok: false, reason: err.message }));
        step = 3;
        return write('EHLO aguadoc');
      }
      if (step === 3) {
        if (code !== 250) return finish({ ok: false, reason: `SMTP EHLO2 failed: ${line}` });
        step = 4;
        return write('AUTH LOGIN');
      }
      if (step === 4) {
        if (code !== 334) return finish({ ok: false, reason: `AUTH rejected: ${line}` });
        step = 5;
        return write(Buffer.from(input.user).toString('base64'));
      }
      if (step === 5) {
        if (code !== 334) return finish({ ok: false, reason: `SMTP user rejected: ${line}` });
        step = 6;
        return write(Buffer.from(input.pass).toString('base64'));
      }
      if (step === 6) {
        if (code !== 235) return finish({ ok: false, reason: `SMTP login failed: ${line}` });
        step = 7;
        return write(`MAIL FROM:<${fromAddr}>`);
      }
      if (step === 7) {
        if (code !== 250) return finish({ ok: false, reason: `MAIL FROM failed: ${line}` });
        step = 8;
        return write(`RCPT TO:<${input.to}>`);
      }
      if (step === 8) {
        if (code !== 250 && code !== 251) return finish({ ok: false, reason: `RCPT TO failed: ${line}` });
        step = 9;
        return write('DATA');
      }
      if (step === 9) {
        if (code !== 354) return finish({ ok: false, reason: `DATA failed: ${line}` });
        step = 10;
        return sock.write(`${payload}\r\n.\r\n`);
      }
      if (step === 10) {
        if (code !== 250) return finish({ ok: false, reason: `Send failed: ${line}` });
        write('QUIT');
        return finish({ ok: true });
      }
    };

    const onChunk = (chunk: Buffer | string) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) handleLine(line);
    };

    sock = input.secure
      ? tls.connect({ host: input.host, port: input.port, servername: input.host })
      : net.connect({ host: input.host, port: input.port });

    sock.on('data', onChunk);
    sock.on('error', (err) => finish({ ok: false, reason: err.message }));
    sock.setTimeout(25000, () => {
      sock.destroy();
      finish({ ok: false, reason: 'SMTP connection timed out' });
    });
  });
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}) {
  const cfg = await getSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass || !cfg.from) {
    return { ok: false as const, reason: 'Email (SMTP) is not configured' };
  }

  const result = await smtpSend({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure || cfg.port === 465,
    user: cfg.user,
    pass: cfg.pass,
    from: cfg.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
  });

  if (!result.ok) return { ok: false as const, reason: result.reason };
  return { ok: true as const, messageId: `smtp-${Date.now()}` };
}
