import { describe, expect, it } from 'vitest';
import { parseNasdaqRows } from '../../server/adapters/nasdaqOptions.mjs';
import { analyzeOptionBattle, type OptionChainData } from '../../src/core/market/optionBattle';

describe('Nasdaq option chain parser', () => {
  it('按 drillDownURL 解析到期日，保留 OI/成交量并处理 --', () => {
    // 用相对今天的未来日期，避免测试在过期日后因解析器过滤而失败。
    const date1 = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const date2 = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const drill = (d: string, strikeCode: string) => `/market-activity/stocks/aapl/option-chain/call-put-options/aapl--${d.replace(/-/g, '').slice(2)}c${strikeCode}`;
    const rows = [
      { expirygroup: longDate(date1) },
      {
        expirygroup: '',
        expiryDate: shortDate(date1),
        strike: '100.00',
        c_Last: '5.20',
        c_Bid: '5.00',
        c_Ask: '5.40',
        c_Volume: '1,234',
        c_Openinterest: '2,000',
        p_Last: '4.10',
        p_Bid: '3.90',
        p_Ask: '4.30',
        p_Volume: '900',
        p_Openinterest: '--',
        drillDownURL: drill(date1, '00100000'),
      },
      { expirygroup: longDate(date2) },
      {
        expirygroup: '',
        expiryDate: shortDate(date2),
        strike: '105.00',
        c_Last: '3.00',
        c_Bid: '2.90',
        c_Ask: '3.10',
        c_Volume: '--',
        c_Openinterest: '500',
        p_Last: '6.00',
        p_Bid: '5.80',
        p_Ask: '6.20',
        p_Volume: '100',
        p_Openinterest: '300',
        drillDownURL: drill(date2, '00105000'),
      },
    ];
    const expiries = parseNasdaqRows(rows, 100, 2);
    expect(expiries).toHaveLength(2);
    expect(expiries[0].date).toBe(date1);
    expect(expiries[0].calls[0].openInterest).toBe(2000);
    expect(expiries[0].calls[0].volume).toBe(1234);
    expect(expiries[0].puts[0].openInterest).toBeNull();
    expect(expiries[1].date).toBe(date2);
    expect(expiries[1].calls[0].volume).toBeNull();
  });
});

describe('option battle with Nasdaq-style chain (no IV)', () => {
  it('用中间价反解 IV，并仍能给出 max pain 与墙位', () => {
    const expiry = Math.floor((Date.now() + 5 * 86_400_000) / 1000);
    const date = new Date(expiry * 1000).toISOString().slice(0, 10);
    const mk = (strike: number, oi: number, vol: number, bid: number, ask: number, side: 'call' | 'put') => ({
      strike, last: (bid + ask) / 2, bid, ask, volume: vol, openInterest: oi, iv: null, itm: false, expiration: expiry, side,
    });
    const chain: OptionChainData = {
      symbol: 'TEST',
      quote: { spot: 100, time: new Date().toISOString() },
      expirations: [{
        timestamp: expiry,
        date,
        calls: [95, 100, 105, 110].map((k, i) => mk(k, [200, 500, 700, 100][i], 100, [6, 3, 1.5, 0.5][i], [6.4, 3.2, 1.6, 0.6][i], 'call')),
        puts: [90, 95, 100, 105].map((k, i) => mk(k, [100, 600, 500, 200][i], 80, [1, 2.5, 4, 7][i], [1.2, 2.7, 4.2, 7.4][i], 'put')),
      }],
      asOf: new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      source: 'nasdaq-options',
      oiReliable: true,
    };
    const out = analyzeOptionBattle(chain);
    expect(out.available).toBe(true);
    expect(out.maxPain).not.toBeNull();
    expect(out.walls.call?.strike).toBe(105);
    expect(out.walls.put?.strike).toBe(95);
    expect(out.expectedMove?.pct).toBeGreaterThan(0);
    expect(out.strikes.some((s) => s.callIv != null || s.putIv != null)).toBe(true);
  });
});
