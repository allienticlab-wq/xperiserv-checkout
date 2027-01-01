export type PolicyId =
  | 'privacy-policy'
  | 'terms-and-conditions'
  | 'refund-and-cancellation'
  | 'shipping-and-delivery'
  | 'payment-terms'
  | 'saas-sla'
  | 'acceptable-use'
  | 'disclaimer'
  | 'contact-information';

export interface XperiservPolicy {
  id: PolicyId;
  title: string;
  shortLabel: string;
  url: string;
  version: string;
  effectiveDate: string;
  summary: string;
  sections: Array<{
    heading: string;
    body: string;
  }>;
}

export const COMPANY_LEGAL_NAME = 'Allientic Global Internet Services';
export const COMPANY_SHORT_NAME = 'Allientic Global';
export const COMPANY_DOMAIN = 'https://checkout.allienticlab.in';
export const COMPANY_SUPPORT_EMAIL = 'support@allienticlab.in';
export const COMPANY_BILLING_EMAIL = 'support@allienticlab.in';
export const COMPANY_REGISTERED_ADDRESS =
  'Allientic Global Internet Services, Beside of Kathajodi River, Samsundarpur, Gopalpur, Cuttack Sadar, Odisha, India — 753011';
export const COMPANY_COPYRIGHT =
  '© 2026 Allientic Global Internet Services. All rights reserved.';

export const XPERISERV_POLICY_VERSION = 'AGIS-POL-2026.12-V3.0';

export const XPERISERV_POLICIES: XperiservPolicy[] = [
  {
    id: 'terms-and-conditions',
    title: 'Terms & Conditions — Allientic Global Internet Services',
    shortLabel: 'Terms & Conditions',
    url: '/policies/terms-and-conditions',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Governs all SaaS subscriptions, hosted checkout sessions, private payment links, digital products, APIs, and managed services owned and operated by Allientic Global Internet Services under a single GSTIN.',
    sections: [
      {
        heading: '1. Ownership, Legal Entity & Unified GSTIN',
        body: 'This entire platform—including the pricing portal (/), SaaS subscription billing, multi-gateway checkout (/checkout), private payment links (/pay/{token}), product catalog (/products), order tracking (/track-order), APIs, and Superadmin systems—is solely owned, operated, and administered by Allientic Global Internet Services. All invoices, subscriptions, and payment collections are issued under the same registered legal entity and unified GSTIN of Allientic Global Internet Services.',
      },
      {
        heading: '2. Binding Agreement & Governing Law',
        body: 'By browsing this website, selecting a subscription plan, opening a private payment link, or initiating a transaction, you agree to be legally bound by these Terms & Conditions, our Privacy Policy, Refund & Cancellation Policy, and SaaS SLA. All agreements are governed by the laws of India, with exclusive jurisdiction in the courts of Cuttack, Odisha.',
      },
      {
        heading: '3. SaaS Subscriptions, Server-Side Pricing & Taxes',
        body: 'All pricing plans, usage quotas, seat limits, and recurring billing intervals (Monthly or Yearly) are displayed in Indian Rupees (INR) unless otherwise converted for reference. Final payable totals and applicable Goods and Services Tax (GST) are calculated and locked strictly on the server from our active database plan catalog. Orders and subscriptions activate only after cryptographic server-side payment verification.',
      },
      {
        heading: '4. Private Payment Links & Access Controls',
        body: 'Dedicated payment links (/pay/{token}) are issued solely for authorized recipients and enforce server-side expiry timestamps and purchase caps. Sharing private link tokens publicly, attempting enumeration, or automating unauthorized requests is strictly prohibited and may result in immediate revocation.',
      },
      {
        heading: '5. Intellectual Property — All Rights Reserved',
        body: 'All source code, platform interfaces, cloud architectures, documentation, trademarks, service names, pricing structures, and operational workflows are the exclusive intellectual property of Allientic Global Internet Services. All rights reserved. No part of this system may be reproduced, resold, reverse-engineered, or redistributed without prior written authorization.',
      },
    ],
  },
  {
    id: 'privacy-policy',
    title: 'Privacy Policy (DPDP Act 2023) — Allientic Global Internet Services',
    shortLabel: 'Privacy Policy',
    url: '/policies/privacy-policy',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Explains how Allientic Global Internet Services collects, secures, retains, and protects personal and billing data under India’s Digital Personal Data Protection Act, 2023 (DPDP Act).',
    sections: [
      {
        heading: '1. Data Fiduciary & Scope',
        body: 'Allientic Global Internet Services acts as the Data Fiduciary for all personal data submitted across our pricing pages, SaaS subscriptions, checkout portals, private links, order tracking, and support desks—operated uniformly under our single legal entity and unified GSTIN.',
      },
      {
        heading: '2. Information We Collect',
        body: 'We collect only the data necessary to verify identities, process orders, issue GST invoices, and deliver subscribed services: full name, email address, mobile number, organization/company name, customer GSTIN (optional for B2B invoicing), billing/shipping address, and essential security session records (IP address, consent timestamps, and verification hashes).',
      },
      {
        heading: '3. Zero Raw Payment Instrument Storage (PCI-DSS)',
        body: 'Allientic Global Internet Services never stores, logs, or retains full card numbers (PAN), CVV/CVC codes, UPI PINs, or internet banking passwords. All payment authorizations occur directly through PCI-DSS certified payment partners using cryptographic signature verification.',
      },
      {
        heading: '4. Purpose Limitation & Retention',
        body: 'Personal data is processed strictly for email OTP verification, subscription provisioning, payment reconciliation, statutory GST tax recordkeeping, transactional notices, and fraud prevention. We never sell, rent, or broker customer data to third-party advertisers.',
      },
      {
        heading: '5. Your Rights & Grievance Contact',
        body: 'Under the DPDP Act 2023, you may request access, correction, updating, or deletion of personal data where not superseded by Indian statutory tax retention laws. Submit requests to our Data Protection & Grievance Desk at support@allienticlab.in.',
      },
    ],
  },
  {
    id: 'refund-and-cancellation',
    title: 'Refund & Subscription Cancellation Policy',
    shortLabel: 'Refund & Cancellation',
    url: '/policies/refund-and-cancellation',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Details order cancellation windows, recurring SaaS subscription cancellation, UPI AutoPay mandate revocation, and our 7-business-day refund timeline.',
    sections: [
      {
        heading: '1. Order Cancellation Window (48 Hours)',
        body: 'One-time order cancellation requests are accepted within 48 hours of placement, provided cloud provisioning, dedicated onboarding, custom engineering work, or physical dispatch has not commenced.',
      },
      {
        heading: '2. SaaS Subscription & AutoPay Cancellation',
        body: 'Active Monthly or Yearly SaaS subscriptions and authorized recurring payment mandates (including UPI AutoPay) may be cancelled or paused prior to the next billing cycle date by contacting support@allienticlab.in. Access remains active through the end of the already-paid billing period unless terminated for policy violations.',
      },
      {
        heading: '3. Refund Verification & Caps',
        body: 'Every refund request is reviewed by the Allientic Global Internet Services Finance Desk against verified captured balances. Issued refunds (full or partial) can never exceed the net remaining captured transaction value.',
      },
      {
        heading: '4. Settlement Timeline (7 Business Days)',
        body: 'Approved refunds are initiated back to the original payment method through the authorized payment gateway and typically reflect within 7 business days, subject to customer bank and NPCI settlement cycles.',
      },
    ],
  },
  {
    id: 'shipping-and-delivery',
    title: 'Service Provisioning & Delivery Policy',
    shortLabel: 'Service & Delivery',
    url: '/policies/shipping-and-delivery',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Covers automated SaaS workspace activation, managed digital service provisioning, GST invoice delivery, and physical kit dispatches.',
    sections: [
      {
        heading: '1. Instant & SLA SaaS Provisioning',
        body: 'Upon verified payment capture, SaaS subscriptions automatically transition to Active status and generate tracked service delivery items (Cloud Setup, API Access, Onboarding, Managed Ops, or Support SLA). Standard digital activation completes within 2 to 24 business hours.',
      },
      {
        heading: '2. GST Invoices & Transactional Receipts',
        body: 'Official GST Tax Invoices issued under Allientic Global Internet Services’ unified GSTIN are generated automatically upon verified payment capture and remain available for download via the confirmation screen and /track-order.',
      },
      {
        heading: '3. Optional Physical / Edge Hardware Dispatch',
        body: 'Where an order includes physical hardware or edge devices, insured courier dispatch occurs within 3–5 business days of order confirmation. Any applicable shipping charges are clearly itemized before payment.',
      },
      {
        heading: '4. Live Order & Provisioning Tracking',
        body: 'Customers can inspect real-time order, payment, invoice, and fulfillment status anytime at /track-order using their Order ID with email OTP verification.',
      },
    ],
  },
  {
    id: 'payment-terms',
    title: 'Payment Terms, AutoPay & Unified GST Billing Policy',
    shortLabel: 'Payment & GST Policy',
    url: '/policies/payment-terms',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Explains authorized gateways, cryptographic callback verification, recurring UPI AutoPay mandates, and unified GSTIN tax invoicing.',
    sections: [
      {
        heading: '1. Single Legal Entity & Unified GSTIN Billing',
        body: 'Every payment collected through this platform—whether for SaaS subscriptions, one-time digital products, private payment links, or managed enterprise services—is billed under Allientic Global Internet Services using the exact same registered GSTIN and HSN/SAC tax classification.',
      },
      {
        heading: '2. Authorized Gateways & Server-Side Verification',
        body: 'Browser redirects never serve as standalone proof of payment. Transactions are marked Paid only after our backend validates cryptographic hashes/HMAC webhook signatures directly from our integrated payment gateways (PayU India, Zoho Payments, Easebuzz, PayPal, and PayGlocal as enabled).',
      },
      {
        heading: '3. Recurring Billing & UPI AutoPay Mandates',
        body: 'When a customer authorizes a recurring UPI AutoPay mandate, pre-debit notifications are dispatched in accordance with RBI e-Mandate guidelines prior to scheduled execution. Maximum mandate limits, frequencies, and validity dates are disclosed explicitly before authorization.',
      },
      {
        heading: '4. B2B GST Input Tax Credit (ITC)',
        body: 'Business buyers may enter their valid 15-digit customer GSTIN during checkout so CGST/SGST or IGST tax splits appear accurately on the downloadable tax invoice generated under Allientic Global Internet Services.',
      },
    ],
  },
  {
    id: 'saas-sla',
    title: 'SaaS Service Level Agreement (SLA) & Uptime Policy',
    shortLabel: 'SaaS SLA',
    url: '/policies/saas-sla',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Defines target platform uptime, support response windows by plan tier, scheduled maintenance notices, and tracked service delivery commitments.',
    sections: [
      {
        heading: '1. Platform Availability Target',
        body: 'Allientic Global Internet Services targets 99.9% monthly availability for production checkout endpoints, subscription management APIs, and order tracking services, excluding announced maintenance windows and upstream banking/NPCI outages.',
      },
      {
        heading: '2. Tiered Support & Onboarding Response',
        body: 'Support response SLAs correspond to your active SaaS tier (Standard, Priority, or Dedicated Enterprise) as displayed on the Pricing page (/) and inside your active subscription service delivery records.',
      },
      {
        heading: '3. Service Provisioning Transparency',
        body: 'Every managed service linked to a subscription is tracked across Queued, Provisioning, Active, Paused, and Completed stages within the Allientic Global Internet Services operations console with immutable audit logs.',
      },
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable Use & Platform Security Policy',
    shortLabel: 'Acceptable Use',
    url: '/policies/acceptable-use',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Establishes permitted usage, anti-abuse standards, credential security, and administrative access protection rules.',
    sections: [
      {
        heading: '1. Lawful & Authorized Usage',
        body: 'Users and subscribers may use Allientic Global Internet Services systems strictly for lawful commercial transactions, verified subscriptions, and authorized API integrations compliant with applicable Indian laws and RBI digital payment norms.',
      },
      {
        heading: '2. Prohibited Activities',
        body: 'Users must not probe, scan, enumerate private link tokens, bypass OTP verification, submit fraudulent chargebacks, tamper with client-side pricing payloads, or transmit malicious traffic against checkout, webhook, or administrative endpoints.',
      },
      {
        heading: '3. Security Enforcement & Audit Trails',
        body: 'Administrative access is enforced with multi-step OTP verification, role-based access control (RBAC), and immutable audit logging. Allientic Global Internet Services reserves the right to suspend accounts or revoke API keys involved in abuse or fraud.',
      },
    ],
  },
  {
    id: 'disclaimer',
    title: 'Legal Disclaimer & Limitation of Liability',
    shortLabel: 'Disclaimer',
    url: '/policies/disclaimer',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Clarifies third-party banking network dependencies, service warranty scope, and liability caps.',
    sections: [
      {
        heading: '1. As-Available Service Provision',
        body: 'While Allientic Global Internet Services implements encrypted transport, automated backups, and server-side verification controls, platform services are provided subject to upstream cloud infrastructure, DNS, and telecom availability.',
      },
      {
        heading: '2. Banking & Payment Network Delays',
        body: 'Allientic Global Internet Services is not liable for 3DS authentication delays, issuing bank declines, NPCI UPI switch maintenance, or inter-bank settlement lags outside our operational control.',
      },
      {
        heading: '3. Limitation of Liability',
        body: 'To the fullest extent permitted by applicable law, the aggregate liability of Allientic Global Internet Services arising from any transaction or SaaS subscription shall not exceed the net fees actually paid for the specific service in the preceding 3 months.',
      },
    ],
  },
  {
    id: 'contact-information',
    title: 'Contact, Registered Office & Grievance Officer',
    shortLabel: 'Contact & Grievance',
    url: '/policies/contact-information',
    version: XPERISERV_POLICY_VERSION,
    effectiveDate: '30 December 2026',
    summary:
      'Official registered entity address, billing escalations, operating hours, and Grievance Redressal Officer contact details.',
    sections: [
      {
        heading: '1. Registered Entity & Operating Address',
        body: 'Allientic Global Internet Services — Beside of Kathajodi River, Samsundarpur, Gopalpur, Cuttack Sadar, Odisha, India — 753011. All platform products, SaaS billing, and payment collections operate under the same entity and GSTIN.',
      },
      {
        heading: '2. Support, Billing & Grievance Desk',
        body: 'All Support, Billing, GST Invoices, Refunds & DPDP Requests: support@allienticlab.in · Primary Website: https://checkout.allienticlab.in · Grievance Acknowledgement: Within 48 business hours (Resolution target: 7–15 business days).',
      },
      {
        heading: '3. Business Hours',
        body: 'Remote Support Desk: Monday – Friday, 9:00 AM – 6:00 PM IST · Office Visits (by prior appointment): Monday – Friday, 12:00 PM – 5:00 PM IST · Sundays & National Holidays: Closed.',
      },
    ],
  },
];

export function findPolicyBySlug(slug?: string | null): XperiservPolicy | null {
  if (!slug) return null;
  const normalized = slug.trim().toLowerCase();
  const aliasMap: Record<string, PolicyId> = {
    terms: 'terms-and-conditions',
    'terms-and-conditions': 'terms-and-conditions',
    privacy: 'privacy-policy',
    'privacy-policy': 'privacy-policy',
    refund: 'refund-and-cancellation',
    cancellation: 'refund-and-cancellation',
    'refund-and-cancellation': 'refund-and-cancellation',
    'cancellation-and-refund-policy': 'refund-and-cancellation',
    delivery: 'shipping-and-delivery',
    shipping: 'shipping-and-delivery',
    'shipping-and-delivery': 'shipping-and-delivery',
    'shipping-and-delivery-policy': 'shipping-and-delivery',
    payments: 'payment-terms',
    'payment-terms': 'payment-terms',
    gst: 'payment-terms',
    sla: 'saas-sla',
    'saas-sla': 'saas-sla',
    aup: 'acceptable-use',
    security: 'acceptable-use',
    'acceptable-use': 'acceptable-use',
    disclaimer: 'disclaimer',
    contact: 'contact-information',
    grievance: 'contact-information',
    'contact-information': 'contact-information',
  };
  const resolved = aliasMap[normalized];
  if (!resolved) return null;
  return XPERISERV_POLICIES.find((p) => p.id === resolved) || null;
}
