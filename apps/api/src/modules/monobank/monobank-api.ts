import { z } from 'zod';

// Monobank's personal API (api.monobank.ua), as far as the sync uses it: who the token belongs to
// with their cards and jars, and an account's statement. Both answer at most once a minute per
// token, and a statement covers at most 31 days and an hour, newest line first, 500 at most.

export const STATEMENT_MAX_SECONDS = 2_682_000;
export const STATEMENT_PAGE_LIMIT = 500;
const TIMEOUT_MS = 30_000;

const cardSchema = z.object({
  id: z.string(),
  balance: z.number().int(),
  creditLimit: z.number().int().default(0),
  // black, white, platinum, iron, yellow, eAid, fop, …
  type: z.string().default(''),
  currencyCode: z.number().int(),
  maskedPan: z.array(z.string()).default([]),
});

const jarSchema = z.object({
  id: z.string(),
  title: z.string(),
  currencyCode: z.number().int(),
  balance: z.number().int(),
});

const clientInfoSchema = z.object({
  clientId: z.string(),
  name: z.string(),
  accounts: z.array(cardSchema).default([]),
  jars: z.array(jarSchema).default([]),
});

const statementItemSchema = z.object({
  id: z.string(),
  // Unix seconds.
  time: z.number().int(),
  description: z.string().default(''),
  mcc: z.number().int().default(0),
  hold: z.boolean().default(false),
  // In the account's currency, minor units, negative for money out.
  amount: z.number().int(),
  // In the currency of the payment itself.
  operationAmount: z.number().int(),
  currencyCode: z.number().int(),
  balance: z.number().int(),
  comment: z.string().optional(),
});

export type MonobankClientInfo = z.infer<typeof clientInfoSchema>;
export type MonobankCard = z.infer<typeof cardSchema>;
export type MonobankJar = z.infer<typeof jarSchema>;
export type MonobankStatementItem = z.infer<typeof statementItemSchema>;

/**
 * Why a request to monobank failed:
 * - `token`: the token is refused (revoked, or mistyped) — nothing works until a new one is given;
 * - `rate`: asked again within the minute — the next try will do;
 * - `unavailable`: monobank didn't answer, or answered with something that isn't what it sends.
 */
export class MonobankApiError extends Error {
  constructor(
    readonly kind: 'token' | 'rate' | 'unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'MonobankApiError';
  }
}

export class MonobankApi {
  constructor(private readonly baseUrl: string) {}

  async clientInfo(token: string): Promise<MonobankClientInfo> {
    return clientInfoSchema.parse(await this.get(token, '/personal/client-info'));
  }

  /** Lines dated from `from` to `to` (inclusive, by the second), newest first. */
  async statement(token: string, account: string, from: Date, to: Date): Promise<MonobankStatementItem[]> {
    const path = `/personal/statement/${encodeURIComponent(account)}/${seconds(from)}/${seconds(to)}`;
    return z.array(statementItemSchema).parse(await this.get(token, path));
  }

  private async get(token: string, path: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        headers: { 'X-Token': token },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new MonobankApiError('unavailable', `Monobank didn't answer: ${(error as Error).message}`);
    }

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Left null: an error page, or nothing.
    }
    if (response.ok) {
      return body;
    }

    const said = errorDescription(body);
    if (response.status === 429) {
      throw new MonobankApiError('rate', 'Monobank asks to wait a minute between requests');
    }
    if (response.status === 401 || response.status === 403) {
      throw new MonobankApiError('token', said ?? 'Monobank refused the token');
    }
    // A bad token can come back as a 400 too, worded as such.
    if (response.status === 400 && said !== null && /token/i.test(said)) {
      throw new MonobankApiError('token', said);
    }
    throw new MonobankApiError('unavailable', `Monobank answered ${response.status}${said ? `: ${said}` : ''}`);
  }
}

function errorDescription(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'errorDescription' in body) {
    const description = (body as { errorDescription: unknown }).errorDescription;
    return typeof description === 'string' ? description : null;
  }
  return null;
}

function seconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

/** "Black ·1234": what kind of card it is, and the end of its number. */
export function cardName(card: MonobankCard): string {
  const kind = CARD_KINDS[card.type.toLowerCase()] ?? (card.type ? card.type[0].toUpperCase() + card.type.slice(1) : 'Card');
  const pan = card.maskedPan[0];
  const last = pan ? pan.replace(/\D/g, '').slice(-4) : '';
  return last ? `${kind} ·${last}` : kind;
}

const CARD_KINDS: Record<string, string> = {
  black: 'Black',
  white: 'White',
  platinum: 'Platinum',
  iron: 'Iron',
  yellow: 'Yellow',
  eaid: 'єПідтримка',
  fop: 'ФОП',
  madeinukraine: 'Made in Ukraine',
  rebuilding: 'Відновлення',
};
