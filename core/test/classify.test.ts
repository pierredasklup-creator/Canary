import { describe, expect, it } from "vitest";
import { classifyAddress, classifyScript, extractPubkey, looksLikeSecret, summariseHistory, summariseStats, verdict, type EsploraTx } from "../src/classify.js";

describe("address types (format + checksum)", () => {
  const cases: Array<[string, string, string | null]> = [
    ["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "p2pkh", "mainnet"], // genesis
    ["3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", "p2sh", "mainnet"],
    ["BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4", "p2wpkh", "mainnet"], // BIP-173 vector, uppercase
    ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", "p2wpkh", "mainnet"],
    ["bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3", "p2wsh", "mainnet"], // BIP-173
    ["bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", "p2tr", "mainnet"], // BIP-350
    ["tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", "p2wpkh", "testnet"],
    ["mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn", "p2pkh", "testnet"],
  ];
  for (const [addr, type, net] of cases) {
    it(`${addr.slice(0, 14)}… is ${type}`, () => {
      const a = classifyAddress(addr);
      expect(a.valid).toBe(true);
      expect(a.type).toBe(type);
      expect(a.network).toBe(net);
    });
  }

  it("taproot is exposed by design, hashed types only on spend", () => {
    expect(classifyAddress("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0").baseExposure).toBe("exposed");
    expect(classifyAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa").baseExposure).toBe("exposed_on_spend");
  });

  it("rejects bad checksums and mixed case", () => {
    expect(classifyAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb").valid).toBe(false);
    expect(classifyAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdx").valid).toBe(false);
    expect(classifyAddress("bc1qAr0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq").valid).toBe(false);
    // BIP-350: v1 program with a bech32 (not bech32m) checksum must fail
    expect(classifyAddress("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd").valid).toBe(false);
    expect(classifyAddress("").valid).toBe(false);
    expect(classifyAddress("hello").valid).toBe(false);
  });

  it("refuses seed phrases and private keys loudly", () => {
    const seed = "abandon ability able about above absent absorb abstract absurd abuse access accident";
    expect(looksLikeSecret(seed)).toBe(true);
    expect(classifyAddress(seed).error).toMatch(/Never paste/);
    expect(looksLikeSecret("5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ")).toBe(true);
    expect(looksLikeSecret("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")).toBe(false);
  });
});

describe("scriptPubKey classification", () => {
  const genesisP2PK =
    "4104678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5fac";
  it("detects Satoshi-era P2PK (uncompressed) and extracts the key", () => {
    const s = classifyScript(genesisP2PK);
    expect(s.type).toBe("p2pk");
    expect(s.exposure).toBe("exposed");
    expect(s.pubkeys[0]).toMatch(/^04678afdb0/);
  });
  it("detects compressed P2PK", () => {
    expect(classifyScript("21" + "02" + "ab".repeat(32) + "ac").type).toBe("p2pk");
  });
  it("does not mistake junk for P2PK", () => {
    expect(classifyScript("21" + "05" + "ab".repeat(32) + "ac").type).toBe("unknown");
  });
  it("classifies hashed and taproot templates", () => {
    expect(classifyScript("76a914" + "00".repeat(20) + "88ac").type).toBe("p2pkh");
    expect(classifyScript("a914" + "00".repeat(20) + "87").type).toBe("p2sh");
    expect(classifyScript("0014" + "00".repeat(20)).type).toBe("p2wpkh");
    expect(classifyScript("0020" + "00".repeat(32)).type).toBe("p2wsh");
    const tr = classifyScript("5120" + "11".repeat(32));
    expect(tr.type).toBe("p2tr");
    expect(tr.exposure).toBe("exposed");
    expect(classifyScript("6a0b68656c6c6f").type).toBe("op_return");
  });
  it("detects bare multisig keys", () => {
    const k1 = "02" + "aa".repeat(32);
    const k2 = "03" + "bb".repeat(32);
    const s = classifyScript(`51` + `21${k1}` + `21${k2}` + `52ae`);
    expect(s.type).toBe("p2ms");
    expect(s.pubkeys).toEqual([k1, k2]);
  });
});

describe("reuse detection from tx history", () => {
  const A = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
  const PK = "02" + "cd".repeat(32);
  const fund = (txid: string, h: number, v: number): EsploraTx => ({ txid, status: { confirmed: true, block_height: h }, vin: [{ prevout: { scriptpubkey_address: "bc1qother", value: v + 1000 } }], vout: [{ scriptpubkey_address: A, value: v }] });
  const spend = (txid: string, h: number, v: number, change = 0): EsploraTx => ({
    txid, status: { confirmed: true, block_height: h },
    vin: [{ prevout: { scriptpubkey_address: A, value: v }, witness: ["30" + "44".repeat(35), PK] }],
    vout: [{ scriptpubkey_address: "bc1qdest", value: v - change - 500 }, ...(change ? [{ scriptpubkey_address: A, value: change }] : [])],
  });

  it("never spent: key still hidden", () => {
    const h = summariseHistory(A, [fund("t1", 100, 5000)]);
    expect(h.keyRevealed).toBe(false);
    expect(h.reused).toBe(false);
    expect(h.balanceSats).toBe(5000);
    expect(verdict(classifyAddress(A), h).level).toBe("safe_for_now");
  });

  it("spent to empty: exposed but nothing at risk", () => {
    const h = summariseHistory(A, [spend("t2", 200, 5000), fund("t1", 100, 5000)]);
    expect(h.keyRevealed).toBe(true);
    expect(h.revealedPubkey).toBe(PK);
    expect(h.firstSpendTxid).toBe("t2");
    expect(h.balanceSats).toBe(0);
    expect(h.reused).toBe(false);
    expect(verdict(classifyAddress(A), h).level).toBe("exposed");
  });

  it("change sent back to the same address: reused + critical", () => {
    const h = summariseHistory(A, [spend("t2", 200, 5000, 2000), fund("t1", 100, 5000)]);
    expect(h.reused).toBe(true);
    expect(h.balanceSats).toBe(2000);
    expect(verdict(classifyAddress(A), h).level).toBe("critical");
  });

  it("paid again after a spend: reused", () => {
    const h = summariseHistory(A, [fund("t3", 300, 7000), spend("t2", 200, 5000), fund("t1", 100, 5000)]);
    expect(h.reused).toBe(true);
    expect(h.balanceSats).toBe(7000);
  });

  it("stats-only summary agrees", () => {
    const h = summariseStats({ funded_txo_count: 3, funded_txo_sum: 17000, spent_txo_count: 1, spent_txo_sum: 5000 });
    expect(h.keyRevealed).toBe(true);
    expect(h.reused).toBe(true);
    expect(h.balanceSats).toBe(12000);
  });

  it("extracts pubkey from a legacy scriptSig", () => {
    const sig = "30" + "45".repeat(35);
    const ss = (sig.length / 2).toString(16) + sig + "21" + PK;
    expect(extractPubkey({ scriptsig: ss })).toBe(PK);
  });

  it("taproot verdict is exposed regardless of spend history", () => {
    const tr = classifyAddress("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0");
    expect(verdict(tr, summariseStats({ funded_txo_count: 1, funded_txo_sum: 1000, spent_txo_count: 0, spent_txo_sum: 0 })).level).toBe("exposed");
  });
});

describe("P2PK key → legacy address (how explorers file Satoshi coins)", () => {
  it("genesis pubkey maps to the genesis address", async () => {
    const { p2pkhAddressOfPubkey } = await import("../src/classify.js");
    const pk = "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";
    expect(p2pkhAddressOfPubkey(pk)).toBe("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa");
  });
  it("genesis address is flagged critical even though it never spent", () => {
    const a = classifyAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa");
    expect(verdict(a, summariseStats({ funded_txo_count: 5, funded_txo_sum: 5e9, spent_txo_count: 0, spent_txo_sum: 0 })).level).toBe("critical");
  });
});

describe("known early keys", () => {
  it("block 1 and block 9 keys map to their published addresses", async () => {
    const { p2pkhAddressOfPubkey, KNOWN_P2PK_ADDRESSES } = await import("../src/classify.js");
    const b1 = p2pkhAddressOfPubkey("0496b538e853519c726a2c91e61ec11600ae1390813a627c66fb8be7947be63c52da7589379515d4e0a604f8141781e62294721166bf621e73a82cbf2342c858ee");
    const b9 = p2pkhAddressOfPubkey("0411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3");
    expect(KNOWN_P2PK_ADDRESSES.has(b1)).toBe(true);
    expect(KNOWN_P2PK_ADDRESSES.has(b9)).toBe(true);
  });
});
