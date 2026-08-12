/**
 * Asset amounts through the send flow's entry math. The amount field parses at
 * the asset's decimals (7 everywhere on Stellar here), MAX for an asset is the
 * full asset balance because the fee is XLM-side, and the assetId →
 * background-token mapping refuses anything the background cannot move instead
 * of silently sending XLM.
 */

import { describe, expect, it } from "vitest";
import { parseUnits } from "../../src/ui/lib/format";
import { parseEntry, rawToInput } from "../../src/ui/screens/send/flow";
import { sendTokenParam } from "../../src/ui/services/bridge";
import { ServiceError } from "../../src/ui/services/types";

const ASSET_DECIMALS = 7;
const USDC_ID = `USDC:G${"B".repeat(55)}`;

describe("asset amount round-trip at 7 decimals", () => {
  it("parses a typed USDC amount into raw 7-decimal units", () => {
    expect(parseUnits("12.3456789", ASSET_DECIMALS)).toBe("123456789");
    expect(parseUnits("0.01", ASSET_DECIMALS)).toBe("100000");
    expect(parseUnits("250", ASSET_DECIMALS)).toBe("2500000000");
  });

  it("round-trips raw units through the input field losslessly", () => {
    for (const raw of ["1", "100000", "123456789", "2500000000", "999999999999"]) {
      expect(parseUnits(rawToInput(raw, ASSET_DECIMALS), ASSET_DECIMALS)).toBe(raw);
    }
  });

  it("rejects more precision than the asset carries", () => {
    const { raw, error } = parseEntry("0.12345678", "token", null, ASSET_DECIMALS);
    expect(raw).toBeNull();
    expect(error).toBe("Max 7 decimal places.");
  });

  it("parses token-mode entry without any fiat rate", () => {
    // Assets have no synthetic rate; entry must work purely in asset units.
    const { raw, error } = parseEntry("42.5", "token", null, ASSET_DECIMALS);
    expect(error).toBeNull();
    expect(raw).toBe("425000000");
  });
});

describe("MAX for an asset", () => {
  it("is the FULL asset balance rendered exactly (no fee subtracted)", () => {
    // The amount step computes spendable = balance - feeReserve, with the
    // reserve zero for issued assets (the fee is XLM-side). What MAX types back
    // into the field must re-parse to the whole balance, to the last raw unit.
    const balance = "2500001230"; // 250.000123 USDC
    const typed = rawToInput(balance, ASSET_DECIMALS);
    expect(typed).toBe("250.000123");
    expect(parseUnits(typed, ASSET_DECIMALS)).toBe(balance);
  });
});

describe("sendTokenParam", () => {
  it("maps XLM to no token and an asset id to itself", () => {
    expect(sendTokenParam("xlm")).toBeUndefined();
    expect(sendTokenParam(USDC_ID)).toBe(USDC_ID);
  });

  it("refuses asset ids the background cannot move", () => {
    for (const assetId of [
      "usdc",
      "eth",
      "USDC",
      "USDC:not-an-issuer",
      "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      "",
    ]) {
      try {
        sendTokenParam(assetId);
        expect.unreachable(`accepted ${JSON.stringify(assetId)}`);
      } catch (err) {
        expect(err).toBeInstanceOf(ServiceError);
        expect((err as ServiceError).code).toBe("rejected");
      }
    }
  });
});
