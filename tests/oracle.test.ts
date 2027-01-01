import { describe, expect, it } from "vitest";
import {
  parseArtemis3Date,
  parseCoinbaseSpot,
  parseCoinGeckoPrices,
  parseDatosGovTrm,
  parseKalshiEventProbs,
  parseKalshiMarketProb,
  parseKalshiNumericForecast,
  parseOpenErApiRate,
  parsePolymarketEventProbs,
  parsePolymarketNumericForecast,
  parseSpaceXLaunchCount,
  parseUsgsCount,
  parseWikipediaHurricaneForecast,
} from "../src/oracle";

describe("oracle parsers", () => {
  it("parses CoinGecko BTC and PAXG prices and Coinbase spot fallback", () => {
    expect(
      parseCoinGeckoPrices({ bitcoin: { usd: 48634.239 }, "pax-gold": { usd: 3522.5 } })
    ).toEqual({ btc: 48634.24, gold: 3522.5 });
    expect(parseCoinbaseSpot({ data: { amount: "49123.45" } })).toBe(49123.45);
  });

  it("parses Banco de la República TRM and OpenER COP fallback", () => {
    expect(
      parseDatosGovTrm([
        { valor: "3466.66", unidad: "COP", vigenciadesde: "2026-12-31T00:00:00.000" },
      ])
    ).toBe(3466.66);
    expect(parseDatosGovTrm([{ valor: "99999" }])).toBeNull();
    expect(parseOpenErApiRate({ rates: { COP: 3417.3465, CAD: 1.4419 } }, "COP")).toBe(3417.35);
    expect(parseOpenErApiRate({}, "COP")).toBeNull();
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

  it("parses Polymarket single binary market and matchHint for date sub-markets", () => {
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

    const matched = parsePolymarketEventProbs(
      {
        markets: [
          { groupItemTitle: "December 31, 2026", bestBid: 0.0, bestAsk: 0.01, outcomes: '["Yes","No"]', outcomePrices: '["0.001","0.999"]' },
          { groupItemTitle: "December 31, 2027", bestBid: 0.61, bestAsk: 0.63, outcomes: '["Yes","No"]', outcomePrices: '["0.62","0.38"]' },
          { groupItemTitle: "June 30, 2027", bestBid: 0.41, bestAsk: 0.42, outcomes: '["Yes","No"]', outcomePrices: '["0.415","0.585"]' },
        ],
      },
      ["Yes", "No"],
      "yes_no",
      "December 31, 2027"
    );
    expect(matched).toEqual({ Yes: 0.62, No: 0.38 });
  });

  it("parses Polymarket grouped multi-outcome events with Other and 4+ catch-all buckets", () => {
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
    expect(Object.values(probs!).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 2);

    const fed = parsePolymarketEventProbs(
      {
        markets: [
          { groupItemTitle: "0", bestBid: 0.022, bestAsk: 0.048 },
          { groupItemTitle: "1", bestBid: 0.24, bestAsk: 0.25 },
          { groupItemTitle: "2", bestBid: 0.44, bestAsk: 0.45 },
          { groupItemTitle: "3", bestBid: 0.19, bestAsk: 0.21 },
          { groupItemTitle: "4", bestBid: 0.039, bestAsk: 0.083 },
          { groupItemTitle: "5", bestBid: 0.008, bestAsk: 0.009 },
          { groupItemTitle: "6", bestBid: 0.007, bestAsk: 0.019 },
          { groupItemTitle: "8+", bestBid: 0.003, bestAsk: 0.004 },
        ],
      },
      ["0", "1", "2", "3", "4+"],
      "multiple_choice"
    );
    expect(fed).not.toBeNull();
    expect(fed!["0"]).toBeCloseTo(0.03, 1);
    expect(fed!["1"]).toBeCloseTo(0.24, 1);
    expect(fed!["2"]).toBeCloseTo(0.44, 1);
    expect(fed!["3"]).toBeCloseTo(0.20, 1);
    expect(fed!["4+"]).toBeGreaterThan(0.07);
    expect(Object.values(fed!).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 2);

    const q13 = parsePolymarketEventProbs(
      {
        markets: [
          { groupItemTitle: "Apple", bestBid: 0.49, bestAsk: 0.50, active: true, closed: false },
          { groupItemTitle: "Alphabet", bestBid: 0.21, bestAsk: 0.22, active: true, closed: false },
          { groupItemTitle: "NVIDIA", bestBid: 0.16, bestAsk: 0.17, active: true, closed: false },
          { groupItemTitle: "Microsoft", bestBid: 0.016, bestAsk: 0.026, active: true, closed: false },
          { groupItemTitle: "SpaceX", bestBid: 0.036, bestAsk: 0.044, active: true, closed: false },
          { groupItemTitle: "Anthropic", bestBid: 0.064, bestAsk: 0.067, active: true, closed: false },
          { groupItemTitle: "Other", bestBid: 0, bestAsk: 1, outcomes: '["Yes","No"]', outcomePrices: '["0.5","0.5"]', active: false, closed: false },
        ],
      },
      ["Apple", "NVIDIA", "Alphabet", "Microsoft", "SpaceX", "Other"],
      "multiple_choice"
    );
    expect(q13).not.toBeNull();
    expect(q13!.Apple).toBeGreaterThan(q13!.Other);
    expect(q13!.Apple).toBeCloseTo(0.49, 1);
    expect(q13!.Other).toBeCloseTo(0.07, 1);
    expect(Object.values(q13!).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 2);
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

describe("external full-year forecast parsers", () => {
  it("computes Kalshi survival median for SpaceX launches, noisy Measles strikes, settled markets, and boundaries", () => {
    const spacex = parseKalshiNumericForecast({
      markets: [
        { floor_strike: 115, cap_strike: null, yes_bid_dollars: "0.76", yes_ask_dollars: "0.82" },
        { floor_strike: 125, cap_strike: null, yes_bid_dollars: "0.64", yes_ask_dollars: "0.66" },
        { floor_strike: 135, cap_strike: null, yes_bid_dollars: "0.58", yes_ask_dollars: "0.63" },
        { floor_strike: 145, cap_strike: null, yes_bid_dollars: "0.44", yes_ask_dollars: "0.47" },
        { floor_strike: 155, cap_strike: null, yes_bid_dollars: "0.29", yes_ask_dollars: "0.30" },
      ],
    });
    expect(spacex).toBe(142);

    const measles = parseKalshiNumericForecast({
      event: {
        markets: [
          { floor_strike: 14000, cap_strike: null, yes_bid_dollars: "0.65", yes_ask_dollars: "0.75" }, // 0.70
          { floor_strike: 16000, cap_strike: null, yes_bid_dollars: "0.54", yes_ask_dollars: "0.61" }, // 0.575
          { floor_strike: 18000, cap_strike: null, yes_bid_dollars: "0.51", yes_ask_dollars: "0.64" }, // 0.575
          { floor_strike: 20000, cap_strike: null, yes_bid_dollars: "0.44", yes_ask_dollars: "0.47" }, // 0.455
          { floor_strike: 22000, cap_strike: null, yes_bid_dollars: "0.37", yes_ask_dollars: "0.43" }, // 0.40
          { floor_strike: 24000, cap_strike: null, yes_bid_dollars: "0.38", yes_ask_dollars: "0.46" }, // 0.42 (noise)
        ],
      },
    });
    expect(measles).toBe(19250);

    // Settled markets using result field
    const settled = parseKalshiNumericForecast({
      markets: [
        { floor_strike: 100, cap_strike: null, result: "yes" },
        { floor_strike: 110, cap_strike: null, result: "yes" },
        { floor_strike: 120, cap_strike: null, result: "no" },
      ],
    });
    expect(settled).toBe(115);

    // Boundary cases: all > 0.5 and all < 0.5
    expect(
      parseKalshiNumericForecast({
        markets: [
          { floor_strike: 10, cap_strike: null, yes_bid_dollars: "0.80", yes_ask_dollars: "0.84" },
          { floor_strike: 20, cap_strike: null, yes_bid_dollars: "0.60", yes_ask_dollars: "0.64" },
        ],
      })
    ).toBe(20);
    expect(
      parseKalshiNumericForecast({
        markets: [
          { floor_strike: 10, cap_strike: null, yes_bid_dollars: "0.20", yes_ask_dollars: "0.30" },
        ],
      })
    ).toBe(7);
  });

  it("computes Polymarket numeric forecasts for disjoint buckets, cumulative thresholds, and resolved winners", () => {
    const quakes = parsePolymarketNumericForecast({
      markets: [
        { groupItemTitle: "<5", outcomePrices: '["0.145","0.855"]', bestBid: 0.03, bestAsk: 0.26 },
        { groupItemTitle: "5-7", outcomePrices: '["0.33","0.67"]', bestBid: 0.03, bestAsk: 0.63 },
        { groupItemTitle: "8-10", outcomePrices: '["0.38","0.62"]', bestBid: 0.08, bestAsk: 0.68 },
        { groupItemTitle: "11-13", outcomePrices: '["0.385","0.615"]', bestBid: 0.03, bestAsk: 0.74 },
        { groupItemTitle: "14-16", outcomePrices: '["0.51","0.49"]', bestBid: 0.21, bestAsk: 0.81 },
        { groupItemTitle: "17-19", outcomePrices: '["0.385","0.615"]', bestBid: 0.03, bestAsk: 0.74 },
        { groupItemTitle: "20+", outcomePrices: '["0.34","0.66"]', bestBid: null, bestAsk: 0.68 },
      ],
    });
    expect(quakes).toBe(13);

    const cumulative = parsePolymarketNumericForecast({
      markets: [
        { groupItemTitle: "↑1k", outcomePrices: '["0.95","0.05"]', closed: false },
        { groupItemTitle: "↑3.5k", outcomePrices: '["0.80","0.20"]', closed: false },
        { groupItemTitle: "↑6k", outcomePrices: '["0.60","0.40"]', closed: false },
        { groupItemTitle: "↑8k", outcomePrices: '["0.40","0.60"]', closed: false },
      ],
    });
    expect(cumulative).toBe(7000);

    const resolved = parsePolymarketNumericForecast({
      markets: [
        { groupItemTitle: "11-13", outcomePrices: '["0","1"]', closed: true },
        { groupItemTitle: "14-16", outcomePrices: '["1","0"]', closed: true },
        { groupItemTitle: "17-19", outcomePrices: '["0","1"]', closed: true },
      ],
    });
    expect(resolved).toBe(15);
  });

  it("parses Wikipedia seasonal hurricane forecast tables without letting actual=0 override forecasts", () => {
    const wiki2027 = parseWikipediaHurricaneForecast({
      parse: {
        wikitext: {
          "*": `== Seasonal forecasts ==
{| class="toccolours"
|-
|align="center"|'''Source'''
|align="center"|'''Date'''
|align="center"|'''Named storms'''
|align="center"|'''Hurricanes'''
|align="center"|'''Major'''
|align="center"|'''Ref'''
|-
|align="center" colspan="2"|''Average (1991–2020)'' || 14.4 || 7.2 || 3.2 ||<ref name="bg">{{cite web|title=bg|url=https://example.com}}</ref>
|-
|align="center" colspan="2"|''Record high activity''
|[[2020|30]]
|15
|7
|<ref name="rh"/>
|-
| colspan="6" style="text-align:center;"| <hr/>
|-
|align="left" |TSR
|align="left" |December 16, 2026
|16
|8
|4
||<ref name="tsr">{{cite web |title=TSR |url=https://example.com}}</ref>
|-
|
|align="left"|'''Actual activity'''
|0
|0
|0
|}`,
        },
      },
    });
    expect(wiki2027).toEqual({ forecast: 16, actual: 0, sourceCount: 1 });

    const wiki2026 = parseWikipediaHurricaneForecast({
      parse: {
        wikitext: {
          "*": `== Seasonal forecasts ==
{| class="toccolours"
|-
|align="left" |TSR
|align="left" |December 11, 2025
|14
|7
|3
|<ref>{{cite web|a=1|b=2}}</ref>
|-
|align="left" |CSU
|align="left" |April 9, 2026
|13
|6
|2
|<ref>{{cite web|a=1}}</ref>
|-
|align="left" |UKMO*
|align="left" |May 28, 2026
|9
|5
|2
|<ref/>
|-
|align="left" |UA
|align="left" |June 14, 2026
|13
|5
|3
|<ref/>
|-
|align="left" |CSU
|align="left" |July 8, 2026
|9
|4
|1
|<ref/>
|-
|align="left" |NOAA
|align="left" |August 6, 2026
|7–13
|2–6
|0–2
|<ref/>
|-
|
|align="left"|'''Actual activity'''
|10
|1
|1
|}`,
        },
      },
    });
    expect(wiki2026).toEqual({ forecast: 10, actual: 10, sourceCount: 4 });

    // Late-season actual exceeding forecast median floors at actual
    const exceeded = parseWikipediaHurricaneForecast({
      parse: {
        wikitext: {
          "*": `== Seasonal forecasts ==
{|
|-
| TSR || June 1, 2027 || 12 || 6 || 3
|-
| || '''Actual activity''' || 18 || 9 || 4
|}`,
        },
      },
    });
    expect(exceeded).toEqual({ forecast: 18, actual: 18, sourceCount: 1 });
  });
});
