import { describe, expect, it } from "vitest";
import {
  parseArtemis3Date,
  parseCoinbaseSpot,
  parseCoinGeckoPrices,
  parseKalshiEventProbs,
  parseKalshiMarketProb,
  parsePolymarketEventProbs,
  parseSpaceXLaunchCount,
  parseUsgsCount,
} from "../src/oracle";

describe("oracle parsers", () => {
  it("parses CoinGecko BTC and PAXG prices and Coinbase spot fallback", () => {
    expect(
      parseCoinGeckoPrices({ bitcoin: { usd: 48634.239 }, "pax-gold": { usd: 3522.5 } })
    ).toEqual({ btc: 48634.24, gold: 3522.5 });
    expect(parseCoinbaseSpot({ data: { amount: "49123.45" } })).toBe(49123.45);
  });

  it("parses USGS count, SpaceX launch count, and Artemis III NET date clamping", () => {
    expect(parseUsgsCount({ count: 7 })).toBe(7);
    expect(parseSpaceXLaunchCount({ count: 42 })).toBe(42);
    expect(
      parseArtemis3Date({
        results: [
          { name: "Falcon 9 | Starlink", net: "2027-02-01T10:00:00Z" },
          { name: "SLS Block 1 | Artemis III", net: "2027-08-22T18:00:00Z" },
        ],
      })
    ).toBe("2027-08-22");
    expect(
      parseArtemis3Date({
        results: [{ name: "SLS | Artemis III", net: "2028-04-01T00:00:00Z" }],
      })
    ).toBe("2027-12-31");
  });

  it("parses Polymarket single binary market with JSON-encoded strings", () => {
    const probs = parsePolymarketEventProbs(
      {
        markets: [
          {
            question: "Will something happen?",
            outcomes: '["No","Yes"]',
            outcomePrices: '["0.34","0.66"]',
          },
        ],
      },
      ["Yes", "No"],
      "yes_no"
    );
    expect(probs).toEqual({ Yes: 0.66, No: 0.34 });
  });

  it("parses Polymarket grouped multi-outcome event and buckets unmatched into Other", () => {
    const probs = parsePolymarketEventProbs(
      {
        markets: [
          { groupItemTitle: "Apple", bestBid: 0.46, bestAsk: 0.50 },
          { groupItemTitle: "NVIDIA", bestBid: 0.21, bestAsk: 0.23 },
          { groupItemTitle: "Alphabet", outcomes: '["Yes","No"]', outcomePrices: '["0.16","0.84"]' },
          { groupItemTitle: "Saudi Aramco", outcomes: '["Yes","No"]', outcomePrices: '["0.08","0.92"]' },
        ],
      },
      ["Apple", "NVIDIA", "Alphabet", "Microsoft", "Other"],
      "multiple_choice"
    );
    expect(probs).not.toBeNull();
    expect(probs!.Apple).toBeCloseTo(0.51, 1);
    expect(probs!.Other).toBeGreaterThan(0.05);
    const total = Object.values(probs!).reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1, 2);
  });

  it("parses Kalshi market cents and dollar fields and event matchHint", () => {
    expect(
      parseKalshiMarketProb({ market: { yes_bid: 86, yes_ask: 88 } })
    ).toEqual({ Yes: 0.87, No: 0.13 });

    expect(
      parseKalshiMarketProb({ market: { yes_bid_dollars: "0.40", yes_ask_dollars: "0.44" } })
    ).toEqual({ Yes: 0.42, No: 0.58 });

    const ev = parseKalshiEventProbs(
      {
        markets: [
          { ticker: "KXELECT-27", yes_sub_title: "Before 2027", yes_bid: 1, yes_ask: 3 },
          { ticker: "KXELECT-28", yes_sub_title: "Before 2028", yes_bid: 22, yes_ask: 24 },
        ],
      },
      ["Yes", "No"],
      "yes_no",
      "Before 2028"
    );
    expect(ev).toEqual({ Yes: 0.23, No: 0.77 });

    const nested = parseKalshiEventProbs(
      {
        markets: [],
        event: {
          markets: [
            { ticker: "KXAGICO-COMP-26Q4", yes_sub_title: "Before Jan 1, 2027", yes_bid_dollars: "0.00", yes_ask_dollars: "0.01" },
            { ticker: "KXAGICO-COMP-27Q4", yes_sub_title: "Before Jan 1, 2028", yes_bid_dollars: "0.58", yes_ask_dollars: "0.61" },
          ],
        },
      },
      ["Yes", "No"],
      "yes_no",
      "Before Jan 1, 2028"
    );
    expect(nested).toEqual({ Yes: 0.6, No: 0.4 });
  });
});
