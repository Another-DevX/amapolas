import { z } from 'zod';
import {
  AccountSummary,
  AccountSummarySchema,
  Charge,
  ChargeSchema,
  Contact,
  ContactsResponseSchema,
  EnvMode,
  HistoryResponseSchema,
  LedgerEvent,
  MockRampOrder,
  MockRampOrderSchema,
  MockRampQuote,
  MockRampQuoteSchema,
  Pocket,
  PocketMutationResponseSchema,
  PocketsListResponseSchema,
  ResetDemoResponse,
  ResetDemoResponseSchema,
  TransferBuildResponse,
  TransferBuildResponseSchema,
  TransferSubmitResponse,
  TransferSubmitResponseSchema,
  WalletActivateResponse,
  WalletActivateResponseSchema,
} from './types';

export class EnvDiscrepancyError extends Error {
  readonly code = 'ENV_DISCREPANCY';
  constructor(message = 'Discrepancia de entorno detectada. Operación bloqueada.') {
    super(message);
    this.name = 'EnvDiscrepancyError';
  }
}

export class AccountMismatchError extends Error {
  readonly code = 'ACCOUNT_MISMATCH';
  constructor(message = 'La cuenta de Google no coincide con la wallet vinculada.') {
    super(message);
    this.name = 'AccountMismatchError';
  }
}

export class RealPaymentsBlockedError extends Error {
  readonly code = 'REAL_PAYMENTS_DISABLED_IN_PILOT';
  constructor(message = 'Los pagos reales están bloqueados en este piloto.') {
    super(message);
    this.name = 'RealPaymentsBlockedError';
  }
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

export function parseErrorEnvelope(
  json: unknown,
  status: number,
): { code: string; message: string } {
  if (json && typeof json === 'object') {
    const root = json as Record<string, unknown>;
    const nested =
      root.error && typeof root.error === 'object'
        ? (root.error as Record<string, unknown>)
        : null;

    const code =
      (nested && typeof nested.code === 'string' && nested.code) ||
      (typeof root.code === 'string' && root.code) ||
      'API_ERROR';

    const message =
      (nested && typeof nested.message === 'string' && nested.message) ||
      (typeof root.message === 'string' && root.message) ||
      `Error HTTP ${status}`;

    return { code, message };
  }

  return { code: 'API_ERROR', message: `Error HTTP ${status}` };
}

export interface ApiClientConfig {
  baseUrl?: string;
  userId: string;
  env: EnvMode;
}

export function getDefaultApiBaseUrl(): string {
  return process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:3000';
}

const ReleaseTransferResponseSchema = z.object({
  idempotencyKey: z.string().optional(),
  released: z.boolean(),
});

export class AmapolasApiClient {
  private readonly baseUrl: string;
  private readonly userId: string;
  private readonly env: EnvMode;

  constructor(config: ApiClientConfig) {
    this.baseUrl = (config.baseUrl || getDefaultApiBaseUrl()).replace(/\/$/, '');
    this.userId = config.userId;
    this.env = config.env;
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    init: RequestInit = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      'X-User-Id': this.userId,
      'X-Env': this.env,
    };
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...(init.headers || {}),
      },
    });

    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { message: text };
      }
    }

    if (!response.ok) {
      const { code, message } = parseErrorEnvelope(json, response.status);

      if (code === 'ENV_DISCREPANCY') throw new EnvDiscrepancyError(message);
      if (code === 'ACCOUNT_MISMATCH') throw new AccountMismatchError(message);
      if (
        code === 'REAL_PAYMENTS_DISABLED_IN_PILOT' ||
        code === 'REAL_PAYMENTS_BLOCKED'
      ) {
        throw new RealPaymentsBlockedError(message);
      }
      throw new ApiRequestError(response.status, code, message);
    }

    const parsed = schema.parse(json);

    // Enforce env segregation on every response carrying an env field
    if (
      parsed &&
      typeof parsed === 'object' &&
      'env' in parsed &&
      (parsed as { env?: EnvMode }).env !== this.env
    ) {
      throw new EnvDiscrepancyError(
        `El servidor respondió con entorno ${(parsed as { env?: string }).env} pero la sesión está en ${this.env}.`,
      );
    }

    return parsed;
  }

  getAccountSummary(): Promise<AccountSummary> {
    return this.request('/account/summary', AccountSummarySchema);
  }

  createCharge(input: { amountCents: number; note?: string }): Promise<Charge> {
    return this.request('/charges', ChargeSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getCharge(chargeId: string): Promise<Charge> {
    return this.request(`/charges/${encodeURIComponent(chargeId)}`, ChargeSchema);
  }

  buildTransfer(input: {
    idempotencyKey: string;
    destination: string;
    recipientName?: string;
    amountCents: number;
    memo?: string;
  }): Promise<TransferBuildResponse> {
    return this.request('/transfers/build-xdr', TransferBuildResponseSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  submitTransfer(input: {
    idempotencyKey: string;
    signedXdr: string;
    simulateTimeout?: boolean;
  }): Promise<TransferSubmitResponse> {
    return this.request('/transfers/submit', TransferSubmitResponseSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getTransfer(idempotencyKey: string): Promise<TransferSubmitResponse> {
    return this.request(
      `/transfers/${encodeURIComponent(idempotencyKey)}`,
      TransferSubmitResponseSchema,
    );
  }

  releaseTransfer(idempotencyKey: string): Promise<{ released: boolean }> {
    return this.request(
      `/transfers/${encodeURIComponent(idempotencyKey)}/release`,
      ReleaseTransferResponseSchema,
      { method: 'POST' },
    );
  }

  async getPockets(): Promise<Pocket[]> {
    const res = await this.request('/pockets', PocketsListResponseSchema);
    return res.pockets;
  }

  async createPocket(input: {
    name: string;
    initialDepositCents: number;
  }): Promise<Pocket> {
    const res = await this.request('/pockets', PocketMutationResponseSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.pocket;
  }

  async depositPocket(pocketId: string, amountCents: number): Promise<Pocket> {
    const res = await this.request(
      `/pockets/${encodeURIComponent(pocketId)}/deposit`,
      PocketMutationResponseSchema,
      {
        method: 'POST',
        body: JSON.stringify({ amountCents }),
      },
    );
    return res.pocket;
  }

  async withdrawPocket(pocketId: string, amountCents: number): Promise<Pocket> {
    const res = await this.request(
      `/pockets/${encodeURIComponent(pocketId)}/withdraw`,
      PocketMutationResponseSchema,
      {
        method: 'POST',
        body: JSON.stringify({ amountCents }),
      },
    );
    return res.pocket;
  }

  async getHistory(): Promise<LedgerEvent[]> {
    const res = await this.request('/history', HistoryResponseSchema);
    return res.events;
  }

  createMockRampQuote(input: {
    direction: 'CASH_IN' | 'CASH_OUT';
    amountCents: number;
  }): Promise<MockRampQuote> {
    return this.request('/mockramp/quotes', MockRampQuoteSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  createMockRampOrder(input: {
    direction: 'CASH_IN' | 'CASH_OUT';
    amountCents: number;
  }): Promise<MockRampOrder> {
    return this.request('/mockramp/orders', MockRampOrderSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getMockRampOrder(orderId: string): Promise<MockRampOrder> {
    return this.request(
      `/mockramp/orders/${encodeURIComponent(orderId)}`,
      MockRampOrderSchema,
    );
  }

  advanceMockRampOrder(orderId: string): Promise<MockRampOrder> {
    return this.request(
      `/mockramp/orders/${encodeURIComponent(orderId)}/advance`,
      MockRampOrderSchema,
      {
        method: 'POST',
      },
    );
  }

  activateWallet(signedTrustlineXdr: string): Promise<WalletActivateResponse> {
    return this.request('/wallet/activate', WalletActivateResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ signedTrustlineXdr }),
    });
  }

  async getContacts(): Promise<Contact[]> {
    const res = await this.request('/contacts', ContactsResponseSchema);
    return Array.isArray(res) ? res : res.contacts;
  }

  resetDemo(): Promise<ResetDemoResponse> {
    return this.request('/admin/reset-demo', ResetDemoResponseSchema, {
      method: 'POST',
    });
  }
}
