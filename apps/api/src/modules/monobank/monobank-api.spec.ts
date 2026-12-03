import { cardName, MonobankApi, MonobankApiError } from './monobank-api';

const card = (type: string, maskedPan: string[] = ['537541******1234']) => ({
  id: 'a',
  balance: 0,
  creditLimit: 0,
  type,
  currencyCode: 980,
  maskedPan,
});

function answer(status: number, body: unknown) {
  return jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe('cardName', () => {
  it('names a card by its kind and the end of its number', () => {
    expect(cardName(card('black'))).toBe('Black ·1234');
    expect(cardName(card('fop'))).toBe('ФОП ·1234');
    expect(cardName(card('white', []))).toBe('White');
    expect(cardName(card('somethingNew'))).toBe('SomethingNew ·1234');
  });
});

describe('MonobankApi', () => {
  const api = new MonobankApi('https://mono.test');
  afterEach(() => jest.restoreAllMocks());

  it('sends the token, and asks for a statement by unix seconds', async () => {
    const fetch = answer(200, [
      { id: 'x', time: 1764936000, description: 'Сільпо', mcc: 5411, hold: false, amount: -12550, operationAmount: -12550, currencyCode: 980, balance: 100000 },
    ]);
    const lines = await api.statement('tok', 'acc', new Date('2025-12-05T00:00:00Z'), new Date('2025-12-05T12:00:00Z'));
    expect(lines).toHaveLength(1);
    expect(lines[0].amount).toBe(-12550);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://mono.test/personal/statement/acc/1764892800/1764936000');
    expect((init?.headers as Record<string, string>)['X-Token']).toBe('tok');
  });

  it('reads a client with cards and jars', async () => {
    answer(200, { clientId: 'c1', name: 'Анна', accounts: [card('black')], jars: [{ id: 'j', title: 'Відпустка', currencyCode: 980, balance: 500 }] });
    const info = await api.clientInfo('tok');
    expect(info.name).toBe('Анна');
    expect(info.jars[0].title).toBe('Відпустка');
  });

  it.each([
    [401, { errorDescription: 'Unknown token' }, 'token'],
    [403, {}, 'token'],
    [400, { errorDescription: "Unknown 'X-Token'" }, 'token'],
    [429, { errorDescription: 'Too many requests' }, 'rate'],
    [500, {}, 'unavailable'],
  ])('tells a %i apart', async (status, body, kind) => {
    answer(status, body);
    await expect(api.clientInfo('tok')).rejects.toMatchObject({ kind });
  });

  it('calls a network failure unavailable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await expect(api.clientInfo('tok')).rejects.toBeInstanceOf(MonobankApiError);
  });
});
