import net from 'net';
import tls from 'tls';
import dns from 'dns';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { notificationLogs, systemSettings } from '../db/schema.ts';

export type ZohoCpaasRegion =
  | 'IN'
  | 'COM'
  | 'EU'
  | 'AU'
  | 'CA'
  | 'JP'
  | 'AE'
  | 'SG'
  | 'UK'
  | 'SA';

export interface TransactionalEmailInput {
  eventType:
    | 'payment.success'
    | 'payment.failed'
    | 'order.created'
    | 'order.cancelled'
    | 'refund.initiated'
    | 'refund.completed'
    | 'refund.failed'
    | 'payment.pending'
    | 'webhook.failure'
    | 'security.alert'
    | 'email.verification'
    | 'admin.login_otp'
    | 'account.login_otp'
    | 'account.welcome'
    | 'subscription.reminder'
    | 'subscription.overdue'
    | 'enterprise.quote';
  recipientEmail: string;
  customerName: string;
  orderNumber: string;
  amountFormatted: string;
  transactionId?: string;
  gatewayName?: string;
  extraNote?: string;
  precomputedStatus?: string;
}

export interface ZohoCpaasMailConfig {
  zohoRegion: ZohoCpaasRegion;
  sendMailToken: string; // Zoho CPaaS / ZeptoMail Send Mail Token (Zoho-enczapikey)
  fromEmail: string;
  fromName: string;
  replyToEmail?: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword?: string;
  testRecipient?: string;
}

export interface DiagnosticStep {
  step: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  latencyMs: number;
  detail: string;
  serverResponse?: string;
}

export interface ZohoCpaasDiagnosticResult {
  overallWorking: boolean;
  apiWorking: boolean;
  smtpWorking: boolean;
  testedAt: string;
  summary: string;
  steps: DiagnosticStep[];
  emailDispatched: boolean;
  requestId?: string;
}

const ZOHO_CPAAS_ENDPOINTS: Record<
  ZohoCpaasRegion,
  { restHost: string; restUrl: string; smtpHost: string }
> = {
  IN: {
    restHost: 'cpaas.zoho.in',
    restUrl: 'https://cpaas.zoho.in/v1.1/email',
    smtpHost: 'smtp.zeptomail.in',
  },
  COM: {
    restHost: 'cpaas.zoho.com',
    restUrl: 'https://cpaas.zoho.com/v1.1/email',
    smtpHost: 'smtp.zeptomail.com',
  },
  EU: {
    restHost: 'cpaas.zoho.eu',
    restUrl: 'https://cpaas.zoho.eu/v1.1/email',
    smtpHost: 'smtp.zeptomail.eu',
  },
  AU: {
    restHost: 'cpaas.zoho.com.au',
    restUrl: 'https://cpaas.zoho.com.au/v1.1/email',
    smtpHost: 'smtp.zeptomail.com.au',
  },
  CA: {
    restHost: 'cpaas.zohocloud.ca',
    restUrl: 'https://cpaas.zohocloud.ca/v1.1/email',
    smtpHost: 'smtp.zeptomail.ca',
  },
  JP: {
    restHost: 'cpaas.zoho.jp',
    restUrl: 'https://cpaas.zoho.jp/v1.1/email',
    smtpHost: 'smtp.zeptomail.jp',
  },
  AE: {
    restHost: 'cpaas.zoho.ae',
    restUrl: 'https://cpaas.zoho.ae/v1.1/email',
    smtpHost: 'smtp.zeptomail.ae',
  },
  SG: {
    restHost: 'cpaas.zoho.sg',
    restUrl: 'https://cpaas.zoho.sg/v1.1/email',
    smtpHost: 'smtp.zeptomail.sg',
  },
  UK: {
    restHost: 'cpaas.zoho.uk',
    restUrl: 'https://cpaas.zoho.uk/v1.1/email',
    smtpHost: 'smtp.zeptomail.uk',
  },
  SA: {
    restHost: 'cpaas.zoho.sa',
    restUrl: 'https://cpaas.zoho.sa/v1.1/email',
    smtpHost: 'smtp.zeptomail.sa',
  },
};

export function normalizeZohoCpaasRegion(raw?: string): ZohoCpaasRegion {
  const upper = String(raw || 'IN').trim().toUpperCase();
  if (upper in ZOHO_CPAAS_ENDPOINTS) {
    return upper as ZohoCpaasRegion;
  }
  if (upper === 'US') return 'COM';
  return 'IN';
}

export function getZohoCpaasEndpoints(region?: string) {
  const r = normalizeZohoCpaasRegion(region);
  return ZOHO_CPAAS_ENDPOINTS[r] || ZOHO_CPAAS_ENDPOINTS.IN;
}

function cleanEnczApiKey(raw?: string): string {
  return String(raw || '')
    .replace(/^Zoho-enczapikey\s+/i, '')
    .trim();
}

function escapeHtml(raw?: string | null): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readSmtpResponse(
  socket: net.Socket | tls.TLSSocket,
  timeoutMs = 7000
): Promise<{ code: number; raw: string }> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`SMTP response timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/).filter((l) => l.length > 0);
      if (lines.length === 0) return;
      const lastLine = lines[lines.length - 1];
      if (/^\d{3}(\s|$)/.test(lastLine)) {
        cleanup();
        const code = parseInt(lastLine.slice(0, 3), 10);
        resolve({ code, raw: buffer.trim() });
      }
    };

    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };

    const onClose = () => {
      cleanup();
      reject(new Error(`SMTP socket closed unexpectedly (${buffer.trim() || 'no response'})`));
    };

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };

    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

async function sendSmtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  timeoutMs = 7000
): Promise<{ code: number; raw: string }> {
  const responsePromise = readSmtpResponse(socket, timeoutMs);
  socket.write(`${command}\r\n`);
  return responsePromise;
}

export class NotificationService {
  static async getSavedZohoCpaasConfig(): Promise<ZohoCpaasMailConfig> {
    const defaultRegion = normalizeZohoCpaasRegion(process.env.ZOHO_CPAAS_REGION || 'IN');
    const defaultEndpoints = getZohoCpaasEndpoints(defaultRegion);

    try {
      const rows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, 'zoho_cpaas_mail_config'));
      if (rows[0]) {
        const parsed = JSON.parse(rows[0].settingValueJson);
        const reg = normalizeZohoCpaasRegion(parsed.zohoRegion || defaultRegion);
        const ep = getZohoCpaasEndpoints(reg);
        return {
          zohoRegion: reg,
          sendMailToken: cleanEnczApiKey(
            parsed.sendMailToken ?? process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN ?? ''
          ),
          fromEmail: (
            parsed.fromEmail ||
            process.env.ZOHO_CPAAS_FROM_EMAIL ||
            'support@allienticlab.in'
          ).trim(),
          fromName: (
            parsed.fromName ||
            process.env.ZOHO_CPAAS_FROM_NAME ||
            'Allientic Checkout'
          ).trim(),
          replyToEmail: (parsed.replyToEmail || process.env.ZOHO_CPAAS_REPLY_TO || '').trim(),
          smtpHost: (parsed.smtpHost || process.env.ZOHO_CPAAS_SMTP_HOST || ep.smtpHost).trim(),
          smtpPort: Number(parsed.smtpPort || process.env.ZOHO_CPAAS_SMTP_PORT || 587),
          smtpUser: (parsed.smtpUser || process.env.ZOHO_CPAAS_SMTP_USER || 'emailapikey').trim(),
          smtpPassword: (parsed.smtpPassword || process.env.ZOHO_CPAAS_SMTP_PASSWORD || '').trim(),
          testRecipient: (parsed.testRecipient || 'admin@allienticlab.in').trim(),
        };
      }
    } catch {
      // Fallback to env defaults
    }

    return {
      zohoRegion: defaultRegion,
      sendMailToken: cleanEnczApiKey(process.env.ZOHO_CPAAS_SEND_MAIL_TOKEN || ''),
      fromEmail: (process.env.ZOHO_CPAAS_FROM_EMAIL || 'support@allienticlab.in').trim(),
      fromName: (process.env.ZOHO_CPAAS_FROM_NAME || 'Allientic Checkout').trim(),
      replyToEmail: (process.env.ZOHO_CPAAS_REPLY_TO || '').trim(),
      smtpHost: (process.env.ZOHO_CPAAS_SMTP_HOST || defaultEndpoints.smtpHost).trim(),
      smtpPort: Number(process.env.ZOHO_CPAAS_SMTP_PORT || 587),
      smtpUser: (process.env.ZOHO_CPAAS_SMTP_USER || 'emailapikey').trim(),
      smtpPassword: (process.env.ZOHO_CPAAS_SMTP_PASSWORD || '').trim(),
      testRecipient: 'admin@allienticlab.in',
    };
  }

  /**
   * Executes live Zoho CPaaS Transactional Email diagnostics & optional live email send:
   * 1. DNS check for Zoho CPaaS REST API host (`cpaas.zoho.{dc}`)
   * 2. Live Zoho CPaaS REST API `/v1.1/email` call (`Authorization: Zoho-enczapikey ...`)
   * 3. Optional live Zoho CPaaS / ZeptoMail SMTP TLS + AUTH LOGIN handshake
   */
  static async runLiveDiagnostics(options: {
    config: ZohoCpaasMailConfig;
    sendTestEmailTo?: string;
    subject?: string;
    htmlBody?: string;
  }): Promise<ZohoCpaasDiagnosticResult> {
    const { config, sendTestEmailTo, subject, htmlBody } = options;
    const region = normalizeZohoCpaasRegion(config.zohoRegion);
    const ep = getZohoCpaasEndpoints(region);
    const token = cleanEnczApiKey(config.sendMailToken);
    const steps: DiagnosticStep[] = [];
    let apiWorking = false;
    let smtpWorking = false;
    let emailDispatched = false;
    let requestId: string | undefined;

    // 1. DNS Resolution Check for Zoho CPaaS REST API host
    const dnsStart = Date.now();
    try {
      const lookup = await dns.promises.lookup(ep.restHost);
      steps.push({
        step: `1. Zoho CPaaS DNS Resolution (${ep.restHost})`,
        status: 'PASS',
        latencyMs: Date.now() - dnsStart,
        detail: `Resolved ${ep.restHost} → ${lookup.address} (IPv${lookup.family})`,
      });
    } catch (err: any) {
      steps.push({
        step: `1. Zoho CPaaS DNS Resolution (${ep.restHost})`,
        status: 'FAIL',
        latencyMs: Date.now() - dnsStart,
        detail: `Failed to resolve ${ep.restHost}: ${err.message}`,
      });
    }

    // 2. Zoho CPaaS HTTP REST API v1.1 (`POST https://cpaas.zoho.{dc}/v1.1/email`)
    const apiStart = Date.now();
    if (!token) {
      steps.push({
        step: `2. Zoho CPaaS REST API (${ep.restUrl})`,
        status: 'FAIL',
        latencyMs: 0,
        detail:
          'Zoho CPaaS Send Mail Token (Zoho-enczapikey) is empty. Paste your token from Zoho CPaaS / ZeptoMail Mail Agents and try again.',
      });
    } else {
      try {
        if (sendTestEmailTo && htmlBody) {
          const payload: Record<string, any> = {
            from: {
              address: config.fromEmail.trim(),
              name: config.fromName?.trim() || 'Allientic Checkout',
            },
            to: [
              {
                email_address: {
                  address: sendTestEmailTo.trim(),
                  name: sendTestEmailTo.split('@')[0] || 'Recipient',
                },
              },
            ],
            subject: subject || '[Allientic Checkout] Zoho CPaaS Live Email Verification',
            htmlbody: htmlBody,
          };
          if (config.replyToEmail?.trim()) {
            payload.reply_to = [{ address: config.replyToEmail.trim() }];
          }

          const resp = await fetch(ep.restUrl, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: `Zoho-enczapikey ${token}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(8000),
          });
          const bodyText = await resp.text();
          let parsed: any = {};
          try {
            parsed = JSON.parse(bodyText);
          } catch {
            parsed = { rawText: bodyText };
          }

          if (resp.ok) {
            apiWorking = true;
            emailDispatched = true;
            requestId = parsed?.request_id || parsed?.data?.[0]?.request_id;
            steps.push({
              step: `2. Zoho CPaaS Live Email Dispatch (${ep.restUrl})`,
              status: 'PASS',
              latencyMs: Date.now() - apiStart,
              detail: `HTTP ${resp.status} OK — Zoho CPaaS queued email to ${sendTestEmailTo}`,
              serverResponse: bodyText.slice(0, 180),
            });
          } else {
            const errMsg =
              parsed?.error?.details?.[0]?.message ||
              parsed?.error?.message ||
              parsed?.message ||
              bodyText;
            steps.push({
              step: `2. Zoho CPaaS Live Email Dispatch (${ep.restUrl})`,
              status: 'FAIL',
              latencyMs: Date.now() - apiStart,
              detail: `HTTP ${resp.status} — Zoho CPaaS rejected request: ${errMsg}`,
              serverResponse: bodyText.slice(0, 180),
            });
          }
        } else {
          // Non-sending token probe: send malformed empty body to test Zoho-enczapikey auth response
          const resp = await fetch(ep.restUrl, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: `Zoho-enczapikey ${token}`,
            },
            body: JSON.stringify({
              from: { address: config.fromEmail.trim() },
            }),
            signal: AbortSignal.timeout(8000),
          });
          const bodyText = await resp.text();
          let parsed: any = {};
          try {
            parsed = JSON.parse(bodyText);
          } catch {
            parsed = { rawText: bodyText };
          }

          const errCode = String(parsed?.error?.code || '');
          const isAuthFailure =
            resp.status === 401 ||
            resp.status === 403 ||
            errCode.toUpperCase().includes('INVALID_APIKEY') ||
            errCode.toUpperCase().includes('UNAUTHOR');

          if (!isAuthFailure && resp.status < 500) {
            apiWorking = true;
            steps.push({
              step: `2. Zoho CPaaS Token Auth Probe (${ep.restUrl})`,
              status: 'PASS',
              latencyMs: Date.now() - apiStart,
              detail: `Zoho CPaaS endpoint reachable & Send Mail Token authenticated (${region} region).`,
              serverResponse: bodyText.slice(0, 180),
            });
          } else {
            steps.push({
              step: `2. Zoho CPaaS Token Auth Probe (${ep.restUrl})`,
              status: 'FAIL',
              latencyMs: Date.now() - apiStart,
              detail: `HTTP ${resp.status} — Zoho CPaaS rejected Send Mail Token in ${region} region.`,
              serverResponse: bodyText.slice(0, 180),
            });
          }
        }
      } catch (apiErr: any) {
        steps.push({
          step: `2. Zoho CPaaS REST API (${ep.restUrl})`,
          status: 'FAIL',
          latencyMs: Date.now() - apiStart,
          detail: `REST API error: ${apiErr.message}`,
        });
      }
    }

    // 3. Optional Zoho CPaaS / ZeptoMail SMTP Relay Check (only when SMTP credentials configured & not already failed)
    const effectiveSmtpHost = (config.smtpHost || ep.smtpHost).trim();
    const effectiveSmtpPort = Number(config.smtpPort || 587);
    const effectiveSmtpPass = (config.smtpPassword || token || '').trim();

    if (emailDispatched && sendTestEmailTo) {
      steps.push({
        step: `3. Zoho SMTP Relay (${effectiveSmtpHost}:${effectiveSmtpPort})`,
        status: 'SKIP',
        latencyMs: 0,
        detail: 'Skipped SMTP socket because Zoho CPaaS HTTPS REST API already delivered the email.',
      });
    } else if (effectiveSmtpHost && config.smtpUser?.trim() && effectiveSmtpPass) {
      const smtpStart = Date.now();
      let activeSocket: net.Socket | tls.TLSSocket | null = null;
      try {
        const isImplicitTls = effectiveSmtpPort === 465;
        const connectedSocket = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
          let sock: net.Socket | tls.TLSSocket | null = null;
          let settled = false;
          const finishResolve = (s: net.Socket | tls.TLSSocket) => {
            if (settled) {
              s.destroy();
              return;
            }
            settled = true;
            clearTimeout(timer);
            resolve(s);
          };
          const finishReject = (err: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (sock) sock.destroy();
            reject(err);
          };
          const timer = setTimeout(() => {
            finishReject(
              new Error(
                `SMTP connection to ${effectiveSmtpHost}:${effectiveSmtpPort} timed out (cloud egress port may be restricted; REST API HTTPS 443 recommended)`
              )
            );
          }, 5000);

          if (isImplicitTls) {
            const tlsSock = tls.connect(
              { host: effectiveSmtpHost, port: effectiveSmtpPort, servername: effectiveSmtpHost },
              () => finishResolve(tlsSock)
            );
            sock = tlsSock;
            tlsSock.on('error', (e) => finishReject(e));
          } else {
            const rawSock = net.createConnection(
              { host: effectiveSmtpHost, port: effectiveSmtpPort },
              () => finishResolve(rawSock)
            );
            sock = rawSock;
            rawSock.on('error', (e) => finishReject(e));
          }
        });

        activeSocket = connectedSocket;
        activeSocket.on('error', () => {
          // Swallow late socket errors after a command/read listener detaches
        });
        const banner = await readSmtpResponse(activeSocket, 5000);
        if (banner.code !== 220) {
          throw new Error(`Unexpected SMTP banner (${banner.code}): ${banner.raw}`);
        }
        const ehlo1 = await sendSmtpCommand(activeSocket, 'EHLO checkout.allienticlab.in', 5000);
        if (!isImplicitTls && ehlo1.raw.toUpperCase().includes('STARTTLS')) {
          const stls = await sendSmtpCommand(activeSocket, 'STARTTLS', 5000);
          if (stls.code !== 220) throw new Error(`STARTTLS failed: ${stls.raw}`);
          const upgraded = await new Promise<tls.TLSSocket>((resolve, reject) => {
            let settled = false;
            const tlsSock = tls.connect(
              { socket: activeSocket as net.Socket, servername: effectiveSmtpHost },
              () => {
                if (settled) {
                  tlsSock.destroy();
                  return;
                }
                settled = true;
                clearTimeout(tlsTimer);
                resolve(tlsSock);
              }
            );
            const tlsTimer = setTimeout(() => {
              if (settled) return;
              settled = true;
              tlsSock.destroy();
              reject(new Error('STARTTLS handshake timed out'));
            }, 6000);
            tlsSock.on('error', (err) => {
              if (settled) return;
              settled = true;
              clearTimeout(tlsTimer);
              tlsSock.destroy();
              reject(err);
            });
          });
          upgraded.on('error', () => {
            // Swallow late TLS socket errors after command listeners detach
          });
          activeSocket = upgraded;
          await sendSmtpCommand(activeSocket, 'EHLO checkout.allienticlab.in', 5000);
        }

        const authInit = await sendSmtpCommand(activeSocket, 'AUTH LOGIN', 5000);
        if (authInit.code !== 334) throw new Error(`AUTH LOGIN rejected: ${authInit.raw}`);
        await sendSmtpCommand(
          activeSocket,
          Buffer.from(config.smtpUser.trim(), 'utf8').toString('base64'),
          5000
        );
        const passStep = await sendSmtpCommand(
          activeSocket,
          Buffer.from(effectiveSmtpPass, 'utf8').toString('base64'),
          5000
        );
        if (passStep.code === 235) {
          smtpWorking = true;
          steps.push({
            step: `3. Zoho SMTP Relay (${effectiveSmtpHost}:${effectiveSmtpPort})`,
            status: 'PASS',
            latencyMs: Date.now() - smtpStart,
            detail: `STARTTLS + SMTP AUTH LOGIN succeeded as ${config.smtpUser}`,
            serverResponse: passStep.raw.split(/\r?\n/)[0],
          });

          if (!emailDispatched && sendTestEmailTo && htmlBody) {
            await sendSmtpCommand(activeSocket, `MAIL FROM:<${config.fromEmail.trim()}>`);
            await sendSmtpCommand(activeSocket, `RCPT TO:<${sendTestEmailTo.trim()}>`);
            await sendSmtpCommand(activeSocket, 'DATA');
            const mime = [
              `From: ${config.fromName ? `"${config.fromName}" ` : ''}<${config.fromEmail.trim()}>`,
              `To: <${sendTestEmailTo.trim()}>`,
              `Subject: ${subject || '[Allientic Checkout] Zoho CPaaS SMTP Verification'}`,
              `MIME-Version: 1.0`,
              `Content-Type: text/html; charset=UTF-8`,
              `Date: ${new Date().toUTCString()}`,
              ``,
              htmlBody.replace(/\r?\n\./g, '\r\n..'),
              `.`,
            ].join('\r\n');
            const done = await sendSmtpCommand(activeSocket, mime, 10000);
            if (done.code === 250) {
              emailDispatched = true;
            }
          }
        } else {
          steps.push({
            step: `3. Zoho SMTP Relay (${effectiveSmtpHost}:${effectiveSmtpPort})`,
            status: apiWorking ? 'SKIP' : 'FAIL',
            latencyMs: Date.now() - smtpStart,
            detail: `SMTP AUTH returned ${passStep.code}: ${passStep.raw.split(/\r?\n/)[0]}`,
          });
        }

        try {
          await sendSmtpCommand(activeSocket, 'QUIT', 1500);
        } catch {
          // ignore
        }
        activeSocket.destroy();
      } catch (smtpErr: any) {
        if (activeSocket) activeSocket.destroy();
        steps.push({
          step: `3. Zoho SMTP Relay (${effectiveSmtpHost}:${effectiveSmtpPort})`,
          status: apiWorking ? 'SKIP' : 'FAIL',
          latencyMs: Date.now() - smtpStart,
          detail: smtpErr.message || 'Zoho SMTP probe failed',
        });
      }
    } else {
      steps.push({
        step: '3. Zoho SMTP Relay Fallback (Optional)',
        status: 'SKIP',
        latencyMs: 0,
        detail: 'Using Zoho CPaaS HTTPS REST API v1.1 primary channel.',
      });
    }

    const overallWorking = apiWorking || smtpWorking;
    const summary = overallWorking
      ? `CONNECTED & VERIFIED: Zoho CPaaS (${region} · ${apiWorking ? ep.restHost : effectiveSmtpHost}) ready.`
      : 'NOT WORKING: Zoho CPaaS Send Mail Token or region authentication failed. Check diagnostic step details below.';

    return {
      overallWorking,
      apiWorking,
      smtpWorking,
      testedAt: new Date().toISOString(),
      summary,
      steps,
      emailDispatched,
      requestId,
    };
  }

  static buildBrandedHtml(input: TransactionalEmailInput): {
    subject: string;
    html: string;
    templateName: string;
  } {
    const titleMap: Record<
      TransactionalEmailInput['eventType'],
      { subject: string; badge: string; color: string; template: string }
    > = {
      'payment.success': {
        subject: `[Allientic Checkout] Payment Confirmed for Order ${input.orderNumber}`,
        badge: 'Payment Confirmed',
        color: '#10b981',
        template: 'payment_confirmed_v1',
      },
      'payment.failed': {
        subject: `[Allientic Checkout] Payment Failed for Order ${input.orderNumber}`,
        badge: 'Payment Failed',
        color: '#ef4444',
        template: 'payment_failed_v1',
      },
      'order.created': {
        subject: `[Allientic Checkout] Order ${input.orderNumber} Created`,
        badge: 'Order Created',
        color: '#3b82f6',
        template: 'order_created_v1',
      },
      'order.cancelled': {
        subject: `[Allientic Checkout] Order ${input.orderNumber} Cancelled`,
        badge: 'Order Cancelled',
        color: '#64748b',
        template: 'order_cancelled_v1',
      },
      'refund.initiated': {
        subject: `[Allientic Checkout] Refund Initiated for Order ${input.orderNumber}`,
        badge: 'Refund Initiated',
        color: '#f59e0b',
        template: 'refund_initiated_v1',
      },
      'refund.completed': {
        subject: `[Allientic Checkout] Refund Processed for Order ${input.orderNumber}`,
        badge: 'Refund Completed',
        color: '#10b981',
        template: 'refund_completed_v1',
      },
      'refund.failed': {
        subject: `[Allientic Checkout] Refund Alert for Order ${input.orderNumber}`,
        badge: 'Refund Failed',
        color: '#ef4444',
        template: 'refund_failed_v1',
      },
      'payment.pending': {
        subject: `[Allientic Checkout] Payment Pending Verification — ${input.orderNumber}`,
        badge: 'Payment Pending',
        color: '#f59e0b',
        template: 'payment_pending_v1',
      },
      'webhook.failure': {
        subject: `[Allientic Security] Webhook Delivery Alert — ${input.orderNumber}`,
        badge: 'Webhook Failure',
        color: '#ef4444',
        template: 'webhook_failure_v1',
      },
      'security.alert': {
        subject: `[Allientic Security] Administrative Security Event`,
        badge: 'Security Alert',
        color: '#ef4444',
        template: 'security_alert_v1',
      },
      'email.verification': {
        subject: `Your Checkout Email Verification Code`,
        badge: 'Email Verification',
        color: '#10b981',
        template: 'email_verification_otp_v1',
      },
      'admin.login_otp': {
        subject: `Your Admin Sign-In Verification Code`,
        badge: 'Admin Security Verification',
        color: '#10b981',
        template: 'admin_login_otp_v1',
      },
      'account.login_otp': {
        subject: `Your Account Portal Sign-In Code`,
        badge: 'Account Verification',
        color: '#2563eb',
        template: 'account_login_otp_v1',
      },
      'account.welcome': {
        subject: `Welcome to Allientic Checkout — Your Merchant Login Is Ready`,
        badge: 'Welcome',
        color: '#2563eb',
        template: 'merchant_welcome_v1',
      },
      'subscription.reminder': {
        subject: `[Allientic Global] Subscription Renewal Reminder — ${input.orderNumber}`,
        badge: 'Renewal Reminder',
        color: '#0ea5e9',
        template: 'subscription_reminder_v1',
      },
      'subscription.overdue': {
        subject: `[Allientic Global] Payment Overdue Notice — ${input.orderNumber}`,
        badge: 'Payment Overdue',
        color: '#f59e0b',
        template: 'subscription_overdue_v1',
      },
      'enterprise.quote': {
        subject: `[Allientic Global] New Enterprise Quote Request — ${input.orderNumber}`,
        badge: 'Enterprise Inquiry',
        color: '#10b981',
        template: 'enterprise_quote_v1',
      },
    };

    const meta = titleMap[input.eventType];
    const safeName = escapeHtml(input.customerName || 'Customer');
    const safeAmount = escapeHtml(input.amountFormatted);
    const safeOrderNumber = escapeHtml(input.orderNumber);
    const safeTx = input.transactionId ? escapeHtml(input.transactionId) : '';
    const safeGateway = input.gatewayName ? escapeHtml(input.gatewayName) : '';
    const safeExtraNote = input.extraNote ? escapeHtml(input.extraNote) : '';

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', sans-serif; background: #090d16; color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 560px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; padding: 32px; }
    .brand { font-size: 18px; font-weight: 700; color: #f8fafc; letter-spacing: -0.02em; margin-bottom: 24px; }
    .status { display: inline-block; font-size: 12px; font-weight: 600; color: ${meta.color}; margin-bottom: 12px; }
    .amount { font-family: 'IBM Plex Mono', monospace; font-size: 28px; font-weight: 700; color: #ffffff; margin: 16px 0; }
    .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #1e293b; font-size: 13px; color: #cbd5e1; }
    .footer { margin-top: 28px; font-size: 12px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">Allientic Global Internet Services</div>
    <div class="status">${meta.badge}</div>
    <p style="font-size: 14px; color: #cbd5e1; margin: 0 0 12px;">Hello ${safeName},</p>
    <div class="amount">${safeAmount}</div>
    <div class="row"><span>Order Reference</span><strong style="color:#f8fafc;">${safeOrderNumber}</strong></div>
    ${safeTx ? `<div class="row"><span>Transaction ID</span><strong style="color:#f8fafc;">${safeTx}</strong></div>` : ''}
    ${safeGateway ? `<div class="row"><span>Payment Gateway</span><strong style="color:#f8fafc;">${safeGateway}</strong></div>` : ''}
    ${safeExtraNote ? `<p style="font-size: 13px; color: #94a3b8; margin-top: 16px;">${safeExtraNote}</p>` : ''}
    <div class="footer">
      Allientic Global Internet Services · Official Transactional Notification<br/>
      All rights reserved · Issued under our unified GSTIN
    </div>
  </div>
</body>
</html>`;

    return { subject: meta.subject, html, templateName: meta.template };
  }

  /**
   * Sends a white-labeled 6-digit verification OTP (Checkout Email or Admin Portal Login)
   * via the configured backend mail channel without revealing the underlying provider.
   */
  static async sendVerificationOtpEmail(input: {
    email: string;
    customerName?: string;
    otp: string;
    expiresInMinutes?: number;
    purpose?: 'checkout' | 'admin_login' | 'account_login';
  }): Promise<{ dispatched: boolean; notConfigured?: boolean; error?: string }> {
    const expiresMin = input.expiresInMinutes ?? 10;
    const isAdminLogin = input.purpose === 'admin_login';
    const isAccountLogin = input.purpose === 'account_login';
    const config = await this.getSavedZohoCpaasConfig();
    const ep = getZohoCpaasEndpoints(config.zohoRegion);
    const brandName = (config.fromName || 'Allientic Global Internet Services').trim();
    const safeBrand = escapeHtml(brandName);
    const safeName = escapeHtml(
      input.customerName?.trim() || (isAdminLogin ? 'Administrator' : 'Customer')
    );
    const safeOtp = escapeHtml(input.otp);

    const badgeLabel = isAdminLogin
      ? 'Admin Portal Sign-In Verification'
      : isAccountLogin
      ? 'Customer Account Portal Sign-In'
      : 'Checkout Email Verification';
    const introCopy = isAdminLogin
      ? 'Use the 6-digit verification code below to complete your Admin Portal sign-in:'
      : isAccountLogin
      ? 'Use the 6-digit verification code below to sign in to your Allientic Global Internet Services subscription portal:'
      : 'Use the 6-digit verification code below to confirm your email address and continue with your secure checkout:';
    const footerSubtitle = isAdminLogin
      ? 'Admin Portal Security Verification'
      : isAccountLogin
      ? 'Customer Subscription Portal'
      : 'Secure Checkout Verification';
    const logEventType: TransactionalEmailInput['eventType'] = isAdminLogin
      ? 'admin.login_otp'
      : isAccountLogin
      ? 'account.login_otp'
      : 'email.verification';
    const logTemplateName = isAdminLogin
      ? 'admin_login_otp_v1'
      : isAccountLogin
      ? 'account_login_otp_v1'
      : 'email_verification_otp_v1';

    const buildOtpHtml = (displayCode: string) => `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', sans-serif; background: #090d16; color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 520px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 32px; }
    .brand { font-size: 18px; font-weight: 700; color: #f8fafc; letter-spacing: -0.02em; margin-bottom: 18px; }
    .badge { display: inline-block; font-size: 11px; font-weight: 600; color: #10b981; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 12px; }
    .otp-box { background: #020617; border: 1px solid #10b981; border-radius: 12px; padding: 20px; text-align: center; margin: 22px 0; }
    .otp-code { font-family: 'IBM Plex Mono', monospace; font-size: 34px; font-weight: 700; letter-spacing: 0.28em; color: #ffffff; margin: 0; }
    .footer { margin-top: 26px; padding-top: 16px; border-top: 1px solid #1e293b; font-size: 12px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">${safeBrand}</div>
    <div class="badge">${badgeLabel}</div>
    <p style="font-size: 14px; color: #cbd5e1; margin: 0 0 10px;">Hello ${safeName},</p>
    <p style="font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 0;">
      ${introCopy}
    </p>
    <div class="otp-box">
      <div class="otp-code">${displayCode}</div>
    </div>
    <p style="font-size: 12px; color: #94a3b8; line-height: 1.6; margin: 0;">
      This code expires in <strong style="color:#f8fafc;">${expiresMin} minutes</strong>. Never share this verification code with anyone. If you did not request this code, you can safely ignore this email.
    </p>
    <div class="footer">
      ${safeBrand} · ${footerSubtitle}<br/>
      https://checkout.allienticlab.in
    </div>
  </div>
</body>
</html>`;

    const subject = isAdminLogin
      ? `Your Admin Sign-In Verification Code — ${brandName}`
      : isAccountLogin
      ? `Your Account Portal Sign-In Code — ${brandName}`
      : `Your Checkout Verification Code — ${brandName}`;
    const liveHtml = buildOtpHtml(safeOtp);
    const maskedPreviewHtml = buildOtpHtml('••••••');

    if (!config.sendMailToken && !config.smtpPassword) {
      try {
        await db.insert(notificationLogs).values({
          eventType: logEventType,
          recipientEmail: input.email,
          subject,
          status: 'Failed (Mail Provider Not Configured)',
          smtpHost: ep.restHost,
          templateName: logTemplateName,
          previewHtml: maskedPreviewHtml,
        });
      } catch {
        // ignore log error
      }
      return {
        dispatched: false,
        notConfigured: true,
        error: isAdminLogin
          ? 'Email delivery is not configured for OTP sign-in. Please verify your mail settings and try again.'
          : 'Email verification service is temporarily unavailable. Please contact support.',
      };
    }

    try {
      const diag = await this.runLiveDiagnostics({
        config,
        sendTestEmailTo: input.email,
        subject,
        htmlBody: liveHtml,
      });

      const deliveryStatus = diag.emailDispatched
        ? diag.apiWorking
          ? 'Delivered (Live REST API)'
          : 'Delivered (Live SMTP 250 OK)'
        : 'Failed (Delivery Rejected)';

      try {
        await db.insert(notificationLogs).values({
          eventType: logEventType,
          recipientEmail: input.email,
          subject,
          status: deliveryStatus,
          smtpHost: ep.restHost,
          templateName: logTemplateName,
          previewHtml: maskedPreviewHtml,
        });
      } catch {
        // ignore log error
      }

      if (diag.emailDispatched) {
        return { dispatched: true };
      }
      const failedSteps = diag.steps
        .filter((s) => s.status === 'FAIL')
        .map((s) => `${s.step}: ${s.detail}`)
        .join(' | ');
      console.warn(`[mail-otp] Dispatch failed for purpose=${input.purpose || 'checkout'}: ${failedSteps || diag.summary}`);
      return {
        dispatched: false,
        error: isAdminLogin
          ? 'We could not deliver the sign-in verification email right now. Check your Easypanel mail logs (Zoho CPaaS token/region/sender or SMTP) and try again.'
          : 'We could not deliver the verification email right now. Please double-check your email address and try again.',
      };
    } catch (err: any) {
      console.warn(`[mail-otp] Exception for purpose=${input.purpose || 'checkout'}:`, err?.message || err);
      return {
        dispatched: false,
        error: isAdminLogin
          ? 'We could not deliver the sign-in verification email right now. Check your Easypanel mail logs and try again.'
          : 'We could not deliver the verification email right now. Please try again in a moment.',
      };
    }
  }

  static async sendAndLog(input: TransactionalEmailInput) {
    try {
      const { subject, html, templateName } = this.buildBrandedHtml(input);
      const config = await this.getSavedZohoCpaasConfig();
      const ep = getZohoCpaasEndpoints(config.zohoRegion);

      let deliveryStatus = input.precomputedStatus || 'Logged (Email Token Not Set)';
      if (!input.precomputedStatus && (config.sendMailToken || config.smtpPassword)) {
        const diag = await this.runLiveDiagnostics({
          config,
          sendTestEmailTo: input.recipientEmail,
          subject,
          htmlBody: html,
        });
        if (diag.emailDispatched) {
          deliveryStatus = diag.apiWorking
            ? 'Delivered (Live REST API)'
            : 'Delivered (Live SMTP 250 OK)';
        } else {
          const failedStep = diag.steps.find((s) => s.status === 'FAIL');
          deliveryStatus = `Failed (${failedStep?.step || 'Mail Delivery Error'})`;
        }
      }

      const inserted = await db
        .insert(notificationLogs)
        .values({
          eventType: input.eventType,
          recipientEmail: input.recipientEmail,
          subject,
          status: deliveryStatus,
          smtpHost: ep.restHost,
          templateName,
          previewHtml: html,
        })
        .returning();
      return inserted[0];
    } catch (error) {
      console.error('Failed to record email notification:', error);
      return null;
    }
  }

  private static escapeHtml(raw: string): string {
    return String(raw || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private static async sendViaDirectSmtp(params: {
    config: ZohoCpaasMailConfig;
    toEmail: string;
    subject: string;
    htmlBody: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const { config, toEmail, subject, htmlBody } = params;
    const ep = getZohoCpaasEndpoints(config.zohoRegion);
    const effectiveSmtpHost = (config.smtpHost || ep.smtpHost).trim();
    const effectiveSmtpPort = Number(config.smtpPort || 587);
    const effectiveSmtpPass = (config.smtpPassword || config.sendMailToken || '').trim();
    const effectiveSmtpUser = (config.smtpUser || '').trim();

    if (!effectiveSmtpHost || !effectiveSmtpUser || !effectiveSmtpPass) {
      return { ok: false, error: 'SMTP host, user, or password is not configured.' };
    }

    let activeSocket: net.Socket | tls.TLSSocket | null = null;
    try {
      const isImplicitTls = effectiveSmtpPort === 465;
      const connectedSocket = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
        let sock: net.Socket | tls.TLSSocket | null = null;
        let settled = false;
        const finishResolve = (s: net.Socket | tls.TLSSocket) => {
          if (settled) {
            s.destroy();
            return;
          }
          settled = true;
          clearTimeout(timer);
          resolve(s);
        };
        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (sock) sock.destroy();
          reject(err);
        };
        const timer = setTimeout(() => {
          finishReject(new Error(`SMTP connection to ${effectiveSmtpHost}:${effectiveSmtpPort} timed out`));
        }, 6000);

        if (isImplicitTls) {
          const tlsSock = tls.connect(
            { host: effectiveSmtpHost, port: effectiveSmtpPort, servername: effectiveSmtpHost },
            () => finishResolve(tlsSock)
          );
          sock = tlsSock;
          tlsSock.on('error', (e) => finishReject(e));
        } else {
          const rawSock = net.createConnection(
            { host: effectiveSmtpHost, port: effectiveSmtpPort },
            () => finishResolve(rawSock)
          );
          sock = rawSock;
          rawSock.on('error', (e) => finishReject(e));
        }
      });

      activeSocket = connectedSocket;
      activeSocket.on('error', () => {
        // Swallow late socket errors after listeners detach
      });
      const banner = await readSmtpResponse(activeSocket, 5000);
      if (banner.code !== 220) {
        throw new Error(`Unexpected SMTP banner (${banner.code})`);
      }

      const ehlo1 = await sendSmtpCommand(activeSocket, 'EHLO checkout.allienticlab.in', 5000);
      if (!isImplicitTls && ehlo1.raw.toUpperCase().includes('STARTTLS')) {
        const stls = await sendSmtpCommand(activeSocket, 'STARTTLS', 5000);
        if (stls.code !== 220) throw new Error('STARTTLS handshake failed');
        const upgraded = await new Promise<tls.TLSSocket>((resolve, reject) => {
          let settled = false;
          const tlsSock = tls.connect(
            { socket: activeSocket as net.Socket, servername: effectiveSmtpHost },
            () => {
              if (settled) {
                tlsSock.destroy();
                return;
              }
              settled = true;
              clearTimeout(tlsTimer);
              resolve(tlsSock);
            }
          );
          const tlsTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            tlsSock.destroy();
            reject(new Error('STARTTLS handshake timed out'));
          }, 6000);
          tlsSock.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(tlsTimer);
            tlsSock.destroy();
            reject(err);
          });
        });
        upgraded.on('error', () => {
          // Swallow late TLS socket errors after listeners detach
        });
        activeSocket = upgraded;
        await sendSmtpCommand(activeSocket, 'EHLO checkout.allienticlab.in', 5000);
      }

      const authInit = await sendSmtpCommand(activeSocket, 'AUTH LOGIN', 5000);
      if (authInit.code !== 334) throw new Error('SMTP AUTH LOGIN rejected');
      await sendSmtpCommand(activeSocket, Buffer.from(effectiveSmtpUser, 'utf8').toString('base64'), 5000);
      const passStep = await sendSmtpCommand(
        activeSocket,
        Buffer.from(effectiveSmtpPass, 'utf8').toString('base64'),
        5000
      );
      if (passStep.code !== 235) {
        throw new Error(`SMTP authentication failed (${passStep.code})`);
      }

      const fromEmail = (config.fromEmail || 'support@allienticlab.in').trim().replace(/[\r\n]/g, '');
      const fromName = (config.fromName || 'Allientic Checkout').trim().replace(/["\r\n]/g, '');
      const safeTo = toEmail.trim().replace(/[\r\n]/g, '');
      const safeSubject = subject.replace(/[\r\n]/g, ' ');

      await sendSmtpCommand(activeSocket, `MAIL FROM:<${fromEmail}>`, 5000);
      await sendSmtpCommand(activeSocket, `RCPT TO:<${safeTo}>`, 5000);
      await sendSmtpCommand(activeSocket, 'DATA', 5000);
      const mime = [
        `From: "${fromName}" <${fromEmail}>`,
        `To: <${safeTo}>`,
        `Subject: ${safeSubject}`,
        `MIME-Version: 1.0`,
        `Content-Type: text/html; charset=UTF-8`,
        `Date: ${new Date().toUTCString()}`,
        ``,
        htmlBody.replace(/\r?\n\./g, '\r\n..'),
        `.`,
      ].join('\r\n');
      const done = await sendSmtpCommand(activeSocket, mime, 10000);
      try {
        await sendSmtpCommand(activeSocket, 'QUIT', 1500);
      } catch {
        // ignore
      }
      activeSocket.destroy();
      if (done.code === 250) {
        return { ok: true };
      }
      return { ok: false, error: `SMTP relay returned status ${done.code}` };
    } catch (err: any) {
      if (activeSocket) activeSocket.destroy();
      return { ok: false, error: err?.message || 'SMTP delivery failed' };
    }
  }

  static async sendWelcomeEmail(input: {
    email: string;
    name: string;
    companyName?: string;
    loginUrl: string;
    accountRole?: string;
  }): Promise<{ dispatched: boolean; via?: 'SMTP' | 'REST_API'; error?: string }> {
    const config = await this.getSavedZohoCpaasConfig();
    const ep = getZohoCpaasEndpoints(config.zohoRegion);
    const brandName = 'Allientic Checkout';
    const safeName = this.escapeHtml(input.name || 'Merchant');
    const safeEmail = this.escapeHtml(input.email);
    const safeCompany = input.companyName ? this.escapeHtml(input.companyName) : '';
    const safeRole = this.escapeHtml(input.accountRole || 'Merchant Admin');
    const safeLoginUrl = /^https?:\/\//i.test(input.loginUrl)
      ? this.escapeHtml(input.loginUrl)
      : 'https://checkout.allienticlab.in/account';

    const subject = `Welcome to ${brandName} — Your Merchant Login Is Ready`;
    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="background:#050912;padding:22px 26px;color:#ffffff;">
      <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;">Allientic Checkout</div>
      <div style="font-size:12px;color:#93c5fd;margin-top:4px;">By Allientic Global Internet Services</div>
    </div>
    <div style="padding:26px;line-height:1.6;font-size:14px;color:#334155;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">Welcome, ${safeName}!</h2>
      <p style="margin:0 0 14px;">Your <strong>${safeRole}</strong> account${safeCompany ? ` for <strong>${safeCompany}</strong>` : ''} has been created on Allientic Checkout.</p>
      <div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin:18px 0;font-size:13px;">
        <div><strong>Login Email:</strong> ${safeEmail}</div>
        <div style="margin-top:4px;"><strong>Role:</strong> ${safeRole}</div>
        <div style="margin-top:4px;"><strong>Portal URL:</strong> <a href="${safeLoginUrl}" style="color:#2563eb;text-decoration:none;">${safeLoginUrl}</a></div>
      </div>
      <p style="margin:0 0 18px;">Sign in anytime using the email and password you created (or one-time email verification code) to build payment pages, generate QR codes, connect your PayU India or Zoho Payments keys, and manage webhooks.</p>
      <a href="${safeLoginUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 22px;border-radius:8px;">Open Merchant Portal</a>
    </div>
    <div style="padding:14px 26px;border-top:1px solid #e2e8f0;background:#f8fafc;font-size:11px;color:#64748b;">
      For your security, passwords are never sent by email. Need help? Contact support@allienticlab.in<br/>
      https://checkout.allienticlab.in
    </div>
  </div>
</body>
</html>`;

    let dispatched = false;
    let via: 'SMTP' | 'REST_API' | undefined;
    let errorMsg: string | undefined;

    // 1. Try direct SMTP relay first as requested
    const smtpAttempt = await this.sendViaDirectSmtp({
      config,
      toEmail: input.email,
      subject,
      htmlBody: html,
    });

    if (smtpAttempt.ok) {
      dispatched = true;
      via = 'SMTP';
    } else if (config.sendMailToken) {
      // 2. Fallback to Zoho REST API if cloud host blocks outbound SMTP ports
      const diag = await this.runLiveDiagnostics({
        config,
        sendTestEmailTo: input.email,
        subject,
        htmlBody: html,
      });
      if (diag.emailDispatched) {
        dispatched = true;
        via = diag.apiWorking ? 'REST_API' : 'SMTP';
      } else {
        errorMsg = smtpAttempt.error || 'Email delivery failed.';
      }
    } else {
      errorMsg = smtpAttempt.error || 'SMTP credentials are not configured yet.';
    }

    try {
      await db.insert(notificationLogs).values({
        eventType: 'account.welcome',
        recipientEmail: input.email,
        subject,
        status: dispatched
          ? via === 'SMTP'
            ? 'Delivered (Live SMTP 250 OK)'
            : 'Delivered (Live REST API)'
          : `Pending / Failed (${errorMsg || 'SMTP Not Configured'})`,
        smtpHost: via === 'SMTP' ? config.smtpHost || ep.smtpHost : ep.restHost,
        templateName: 'MerchantWelcome',
        previewHtml: html,
      });
    } catch {
      // ignore logging errors
    }

    return { dispatched, via, error: errorMsg };
  }

  static async sendSecurityCredentialChangedEmail(input: {
    email: string;
    adminUserId: string;
    actionLabel: string;
  }) {
    const config = await this.getSavedZohoCpaasConfig();
    if (!config.smtpPassword && !config.sendMailToken) return { dispatched: false };

    const safeUser = this.escapeHtml(input.adminUserId);
    const safeAction = this.escapeHtml(input.actionLabel);
    const subject = `[Security Alert] ${input.actionLabel} — Allientic Checkout`;
    const html = `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h3 style="margin:0 0 10px;color:#0f172a;">${safeAction}</h3>
      <p style="font-size:13px;color:#334155;">The administrator credentials for <strong>${safeUser}</strong> on <strong>https://checkout.allienticlab.in/admin</strong> were updated on ${new Date().toUTCString()}.</p>
      <p style="font-size:12px;color:#64748b;">Existing orders, payments, plans, and server data were not modified. If you did not perform this change, contact support@allienticlab.in immediately.</p>
    </div>`;

    const smtpAttempt = await this.sendViaDirectSmtp({
      config,
      toEmail: input.email,
      subject,
      htmlBody: html,
    });
    if (smtpAttempt.ok) return { dispatched: true, via: 'SMTP' };
    if (config.sendMailToken) {
      const diag = await this.runLiveDiagnostics({
        config,
        sendTestEmailTo: input.email,
        subject,
        htmlBody: html,
      });
      return { dispatched: diag.emailDispatched, via: diag.apiWorking ? 'REST_API' : 'SMTP' };
    }
    return { dispatched: false };
  }

  private static async sendBrandedTransactional(params: {
    toEmail: string;
    subject: string;
    htmlBody: string;
    eventType: TransactionalEmailInput['eventType'];
    templateName: string;
  }): Promise<{ dispatched: boolean; via?: 'SMTP' | 'REST_API'; error?: string }> {
    const config = await this.getSavedZohoCpaasConfig();
    const ep = getZohoCpaasEndpoints(config.zohoRegion);
    let dispatched = false;
    let via: 'SMTP' | 'REST_API' | undefined;
    let errorMsg: string | undefined;

    const smtpAttempt = await this.sendViaDirectSmtp({
      config,
      toEmail: params.toEmail,
      subject: params.subject,
      htmlBody: params.htmlBody,
    });

    if (smtpAttempt.ok) {
      dispatched = true;
      via = 'SMTP';
    } else if (config.sendMailToken) {
      const diag = await this.runLiveDiagnostics({
        config,
        sendTestEmailTo: params.toEmail,
        subject: params.subject,
        htmlBody: params.htmlBody,
      });
      if (diag.emailDispatched) {
        dispatched = true;
        via = diag.apiWorking ? 'REST_API' : 'SMTP';
      } else {
        errorMsg = smtpAttempt.error || 'Email delivery failed.';
      }
    } else {
      errorMsg = smtpAttempt.error || 'SMTP credentials are not configured yet.';
    }

    try {
      await db.insert(notificationLogs).values({
        eventType: params.eventType,
        recipientEmail: params.toEmail,
        subject: params.subject,
        status: dispatched
          ? via === 'SMTP'
            ? 'Delivered (Live SMTP 250 OK)'
            : 'Delivered (Live REST API)'
          : `Pending / Failed (${errorMsg || 'SMTP Not Configured'})`,
        smtpHost: via === 'SMTP' ? config.smtpHost || ep.smtpHost : ep.restHost,
        templateName: params.templateName,
        previewHtml: params.htmlBody,
      });
    } catch {
      // ignore logging error
    }

    return { dispatched, via, error: errorMsg };
  }

  static async sendMerchantOrderConfirmationEmail(input: {
    toEmail: string;
    customerName: string;
    businessName: string;
    orderNumber: string;
    trackingCode: string;
    trackingUrl: string;
    itemName: string;
    quantity: number;
    amountLabel: string;
  }) {
    const safeName = this.escapeHtml(input.customerName || 'Customer');
    const safeBiz = this.escapeHtml(input.businessName || 'Merchant Store');
    const safeOrd = this.escapeHtml(input.orderNumber);
    const safeTrk = this.escapeHtml(input.trackingCode);
    const safeItem = this.escapeHtml(input.itemName);
    const safeAmt = this.escapeHtml(input.amountLabel);
    const safeTrackUrl = /^https?:\/\//i.test(input.trackingUrl)
      ? this.escapeHtml(input.trackingUrl)
      : `https://checkout.allienticlab.in/track/${encodeURIComponent(input.trackingCode)}`;

    const subject = `Order Confirmed (${input.orderNumber}) — ${input.businessName}`;
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
          <div style="font-size:16px;font-weight:700;">${safeBiz}</div>
          <div style="font-size:12px;color:#93c5fd;margin-top:2px;">Order Confirmation &amp; Tracking</div>
        </div>
        <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>, thank you for your order!</p>
          <div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin:16px 0;font-size:13px;">
            <div><strong>Order ID:</strong> ${safeOrd}</div>
            <div style="margin-top:4px;"><strong>Tracking Code:</strong> ${safeTrk}</div>
            <div style="margin-top:4px;"><strong>Item:</strong> ${safeItem} (Qty: ${Number(input.quantity || 1)})</div>
            <div style="margin-top:4px;"><strong>Total Paid:</strong> ${safeAmt}</div>
          </div>
          <a href="${safeTrackUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 20px;border-radius:8px;">Track Your Order</a>
        </div>
        <div style="padding:12px 24px;border-top:1px solid #e2e8f0;background:#f8fafc;font-size:11px;color:#64748b;">
          Track anytime at <a href="${safeTrackUrl}" style="color:#2563eb;">${safeTrackUrl}</a>
        </div>
      </div>
    </body></html>`;

    return this.sendBrandedTransactional({
      toEmail: input.toEmail,
      subject,
      htmlBody: html,
      eventType: 'order.created',
      templateName: 'MerchantOrderConfirmation',
    });
  }

  static async sendMerchantOrderStatusEmail(input: {
    toEmail: string;
    customerName: string;
    businessName: string;
    orderNumber: string;
    trackingCode: string;
    trackingUrl: string;
    orderStatus: string;
    courierName?: string | null;
    trackingNumber?: string | null;
    courierUrl?: string | null;
    message?: string | null;
  }) {
    const safeName = this.escapeHtml(input.customerName || 'Customer');
    const safeBiz = this.escapeHtml(input.businessName || 'Merchant Store');
    const safeOrd = this.escapeHtml(input.orderNumber);
    const safeStatus = this.escapeHtml(input.orderStatus);
    const safeCourier = input.courierName ? this.escapeHtml(input.courierName) : '';
    const safeAwb = input.trackingNumber ? this.escapeHtml(input.trackingNumber) : '';
    const safeMsg = input.message ? this.escapeHtml(input.message) : '';
    const safeTrackUrl = /^https?:\/\//i.test(input.trackingUrl)
      ? this.escapeHtml(input.trackingUrl)
      : `https://checkout.allienticlab.in/track/${encodeURIComponent(input.trackingCode)}`;
    const safeCourierUrl = input.courierUrl && /^https?:\/\//i.test(input.courierUrl)
      ? this.escapeHtml(input.courierUrl)
      : '';

    const subject = `Order ${input.orderStatus}: ${input.orderNumber} — ${input.businessName}`;
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
          <div style="font-size:16px;font-weight:700;">${safeBiz}</div>
          <div style="font-size:12px;color:#93c5fd;margin-top:2px;">Shipment &amp; Order Update</div>
        </div>
        <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>, your order <strong>${safeOrd}</strong> is now <strong>${safeStatus}</strong>.</p>
          ${safeMsg ? `<p style="margin:0 0 12px;font-size:13px;color:#475569;">${safeMsg}</p>` : ''}
          ${
            safeCourier || safeAwb
              ? `<div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:12px 16px;margin:14px 0;font-size:13px;">
                  ${safeCourier ? `<div><strong>Courier:</strong> ${safeCourier}</div>` : ''}
                  ${safeAwb ? `<div style="margin-top:4px;"><strong>Tracking / AWB:</strong> ${safeAwb}</div>` : ''}
                </div>`
              : ''
          }
          <div style="margin-top:16px;">
            <a href="${safeTrackUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:8px;margin-right:8px;">View Tracking Page</a>
            ${safeCourierUrl ? `<a href="${safeCourierUrl}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:8px;">Open Courier Site</a>` : ''}
          </div>
        </div>
      </div>
    </body></html>`;

    return this.sendBrandedTransactional({
      toEmail: input.toEmail,
      subject,
      htmlBody: html,
      eventType: 'order.created',
      templateName: 'MerchantOrderStatusUpdate',
    });
  }

  static async sendSubscriptionExpiryReminderEmail(input: {
    toEmail: string;
    subscriberName: string;
    planName: string;
    subscriptionCode: string;
    expiresAt: string | null;
    daysRemaining: number | null;
    expired: boolean;
  }) {
    const safeName = this.escapeHtml(input.subscriberName || 'Subscriber');
    const safePlan = this.escapeHtml(input.planName);
    const safeCode = this.escapeHtml(input.subscriptionCode);
    const expiryLabel = input.expiresAt ? new Date(input.expiresAt).toLocaleDateString() : 'soon';
    const headline = input.expired
      ? `Your ${safePlan} subscription has expired`
      : `Your ${safePlan} subscription renews in ${Math.max(0, input.daysRemaining ?? 0)} day(s)`;
    const subject = input.expired
      ? `Action Required: ${input.planName} Plan Expired — Allientic Checkout`
      : `Renewal Reminder: ${input.planName} Plan Ends ${expiryLabel} — Allientic Checkout`;

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <div style="background:#050912;padding:20px 24px;color:#ffffff;">
          <div style="font-size:16px;font-weight:700;">Allientic Checkout</div>
          <div style="font-size:12px;color:#93c5fd;margin-top:2px;">Subscription Billing Notice</div>
        </div>
        <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <h2 style="margin:0 0 10px;font-size:17px;color:#0f172a;">${headline}</h2>
          <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
          <p style="margin:0 0 16px;font-size:13px;">
            ${
              input.expired
                ? `Your subscription (<strong>${safeCode}</strong>) has expired. Renew your plan to restore full access to your products, private checkout links, orders, tracking, and analytics.`
                : `Your subscription (<strong>${safeCode}</strong>) is scheduled to expire on <strong>${expiryLabel}</strong>. Renew ahead of time to avoid any interruption to your checkout pages and customer tracking.`
            }
          </p>
          <a href="https://checkout.allienticlab.in/account" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 20px;border-radius:8px;">Renew Subscription</a>
        </div>
        <div style="padding:12px 24px;border-top:1px solid #e2e8f0;background:#f8fafc;font-size:11px;color:#64748b;">
          Allientic Global Internet Services · support@allienticlab.in
        </div>
      </div>
    </body></html>`;

    return this.sendBrandedTransactional({
      toEmail: input.toEmail,
      subject,
      htmlBody: html,
      eventType: input.expired ? 'subscription.overdue' : 'subscription.reminder',
      templateName: 'SubscriptionExpiryReminder',
    });
  }
}
