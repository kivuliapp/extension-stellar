/**
 * Entry-precedence gate for the onboarding flow. This is the guard that keeps a
 * restore from landing on a live wallet: importVault maps to the background's
 * restoreVault, which overwrites the vault record unconditionally, so a wrong
 * answer here silently destroys an activated wallet's keys. Also covers the
 * phrase validation that must mirror the keyring's accept/reject rules.
 */

import { describe, expect, it } from "vitest";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import {
  importRefusalReason,
  initialStepFor,
} from "../../src/ui/screens/onboarding/OnboardingFlow";
import {
  BACKUP_CHALLENGE_COUNT,
  buildBackupChallenges,
  challengesPassed,
  normalizePhrase,
  phraseProblem,
} from "../../src/ui/screens/onboarding/Recovery";

const FRESH = null;
const CREATED = { initialized: true, unlocked: true, activated: false };
const LIVE = { initialized: true, unlocked: true, activated: true };
const LOCKED = { initialized: true, unlocked: false, activated: true };

/** A published BIP-39 test vector — checksum-valid. */
const VALID = "legal winner thank year wave sausage worth useful legal winner thank yellow";

describe("initialStepFor", () => {
  it("starts a fresh local install at the welcome step", () => {
    expect(initialStepFor(false, FRESH, null)).toBe("welcome");
  });

  it("honors ?start=import on a device with no wallet yet", () => {
    expect(initialStepFor(false, FRESH, "import")).toBe("import");
  });

  it("refuses ?start=import over an activated wallet", () => {
    // The destructive case: restoreVault would overwrite the live vault's keys
    // with none of the ceremony the lock screen and Settings demand.
    expect(initialStepFor(false, LIVE, "import")).toBe("welcome");
    expect(initialStepFor(false, LOCKED, "import")).toBe("welcome");
  });

  it("resumes an interrupted backup ahead of a stale ?start=import", () => {
    // The query is never consumed after first use, so it outliving the import it
    // launched must not divert a user who is mid-create back to restoring.
    expect(initialStepFor(false, CREATED, "import")).toBe("backup");
    expect(initialStepFor(false, CREATED, null)).toBe("backup");
  });

  it("ignores start queries for a model this build lacks", () => {
    // Rendering these would produce a flow whose every service call dead-ends.
    expect(initialStepFor(false, FRESH, "signin")).toBe("welcome");
    expect(initialStepFor(true, FRESH, "import")).toBe("welcome");
  });

  it("keeps the login model out of the phrase ceremony", () => {
    // A login build has nothing to write down; its own resume handles this state.
    expect(initialStepFor(true, CREATED, null)).toBe("welcome");
    expect(initialStepFor(true, FRESH, "signin")).toBe("signin");
  });

  it("ignores unknown start values", () => {
    expect(initialStepFor(false, FRESH, "nonsense")).toBe("welcome");
  });

  it("lets the lock screen's ceremony reach the phrase entry over a live wallet", () => {
    // ?start=recover is only reachable from the locked-out screen, behind an
    // explicit "I have my 12 words". Nothing is destroyed by arriving here —
    // the restore itself needs a valid phrase and a new passcode.
    expect(initialStepFor(false, LIVE, "recover")).toBe("import");
    expect(initialStepFor(false, LOCKED, "recover")).toBe("import");
    expect(initialStepFor(false, FRESH, "recover")).toBe("import");
  });

  it("keeps ?start=recover out of the login model", () => {
    expect(initialStepFor(true, LOCKED, "recover")).toBe("welcome");
  });
});

describe("importRefusalReason", () => {
  it("allows a restore when this device has no live wallet", () => {
    expect(importRefusalReason(null, false)).toBeNull();
    expect(importRefusalReason({ activated: false, unlocked: false }, false)).toBeNull();
  });

  it("refuses to replace a live wallet from an unsanctioned entry", () => {
    // The stale-second-context case: this flow was opened in the expanded tab
    // when the device had no wallet, and one was created in the popup since.
    // restoreVault overwrites without asking, so the mount-time gate is not
    // enough — this check runs against status read at submit time.
    expect(importRefusalReason({ activated: true, unlocked: false }, false)).toMatch(/already has a wallet/i);
  });

  it("allows the lock screen's sanctioned restore over a locked wallet", () => {
    expect(importRefusalReason({ activated: true, unlocked: false }, true)).toBeNull();
  });

  it("refuses the sanctioned route once the wallet is unlocked", () => {
    // ?start=recover outlives its ceremony — Chrome restores tabs, people
    // bookmark. The ceremony only ever meant something for a LOCKED wallet; if
    // this one is open, its owner can clear the device from Settings instead.
    expect(importRefusalReason({ activated: true, unlocked: true }, true)).toMatch(/unlocked/i);
  });
});

describe("phrase validation", () => {
  it("accepts a checksum-valid 12-word phrase", () => {
    expect(phraseProblem(VALID)).toBeNull();
  });

  it("normalizes case and whitespace the way the keyring does", () => {
    expect(normalizePhrase(`  LEGAL\n winner   thank\tyear wave sausage
      worth useful legal winner thank YELLOW  `)).toBe(VALID);
    expect(phraseProblem(normalizePhrase(`  ${VALID.toUpperCase()}  `))).toBeNull();
  });

  it("rejects the wrong word count", () => {
    expect(phraseProblem("")).toMatch(/12 words/);
    expect(phraseProblem(VALID.split(" ").slice(0, 11).join(" "))).toMatch(/11/);
    expect(phraseProblem(`${VALID} extra`)).toMatch(/13/);
  });

  it("names a word that is not in the wordlist", () => {
    const typo = VALID.replace("sausage", "sausige");
    expect(phraseProblem(typo)).toMatch(/sausige/);
  });

  it("rejects a wordlist-valid phrase whose checksum fails", () => {
    // Every word is real, but the order makes the checksum wrong — the exact case
    // a naive word-membership check would wave through.
    const swapped = "legal winner thank year wave sausage worth useful legal winner thank year";
    expect(phraseProblem(swapped)).toMatch(/not a valid phrase/i);
  });
});

/**
 * The backup spot-check is what stands between "ticked a checkbox" and "actually
 * wrote the phrase down" — activation (and with it, real funds) waits on it.
 */
describe("backup verification challenges", () => {
  const WORDS = VALID.split(" ");

  /** Deterministic PRNG (mulberry32) so a challenge layout can be pinned. */
  function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("asks for distinct positions, in reading order", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const challenges = buildBackupChallenges(WORDS, seeded(seed));
      const indices = challenges.map((c) => c.index);
      expect(challenges).toHaveLength(BACKUP_CHALLENGE_COUNT);
      expect(new Set(indices).size).toBe(BACKUP_CHALLENGE_COUNT);
      expect(indices).toEqual([...indices].sort((a, b) => a - b));
      for (const i of indices) expect(i).toBeGreaterThanOrEqual(0);
      for (const i of indices) expect(i).toBeLessThan(WORDS.length);
    }
  });

  it("reaches beyond the first words across runs", () => {
    // A checker that only ever asked for words 1-3 would let a partial backup
    // through; the sampled positions must range over the whole phrase.
    const seen = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      for (const c of buildBackupChallenges(WORDS, seeded(seed))) seen.add(c.index);
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });

  it("hides the true word among wordlist decoys from outside the phrase", () => {
    for (let seed = 1; seed <= 10; seed++) {
      for (const c of buildBackupChallenges(WORDS, seeded(seed))) {
        expect(c.options).toContain(WORDS[c.index]);
        expect(new Set(c.options).size).toBe(c.options.length);
        for (const option of c.options) {
          expect(wordlist.includes(option)).toBe(true);
          // Decoys never come from the phrase: two words the user really wrote
          // down, differing only by position, would be a trick question.
          if (option !== WORDS[c.index]) expect(WORDS).not.toContain(option);
        }
      }
    }
  });

  it("does not always park the answer in the same slot", () => {
    const positions = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      for (const c of buildBackupChallenges(WORDS, seeded(seed))) {
        positions.add(c.options.indexOf(WORDS[c.index]));
      }
    }
    expect(positions.size).toBeGreaterThan(1);
  });

  it("passes only when every pick is the phrase's own word", () => {
    const challenges = buildBackupChallenges(WORDS, seeded(42));
    const right = challenges.map((c) => WORDS[c.index]);
    expect(challengesPassed(WORDS, challenges, right)).toBe(true);

    const oneWrong = [...right];
    oneWrong[1] = challenges[1].options.find((o) => o !== WORDS[challenges[1].index])!;
    expect(challengesPassed(WORDS, challenges, oneWrong)).toBe(false);

    expect(challengesPassed(WORDS, challenges, [right[0], null, right[2]])).toBe(false);
    expect(challengesPassed(WORDS, challenges, [])).toBe(false);
  });

  it("never passes an empty challenge list", () => {
    // A regression here would silently reduce the ceremony back to a checkbox.
    expect(challengesPassed(WORDS, [], [])).toBe(false);
  });
});
