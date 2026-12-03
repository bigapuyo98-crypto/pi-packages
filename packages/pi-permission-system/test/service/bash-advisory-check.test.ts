import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessIntent } from "#src/access-intent/access-intent";
import {
  resetWarmBashParser,
  warmBashParser,
} from "#src/access-intent/bash/parser";
import { pathFlavorForPlatform } from "#src/path/path-flavor";
import { PathNormalizer } from "#src/path/path-normalizer";
import {
  PermissionResolver,
  type ScopedPermissionResolver,
} from "#src/policy/permission-resolver";
import { resolveBashAdvisoryCheck } from "#src/service/bash-advisory-check";
import type { PermissionCheckResult } from "#src/types";

import { bashCommandOf } from "#test/helpers/gate-fixtures";
import { makeCheckResult } from "#test/helpers/handler-fixtures";
import { createInMemoryGlobalManager } from "#test/helpers/manager-harness";

/**
 * Resolver whose `resolve` dispatches on the bash command text, so a test can
 * assign a distinct decision to each decomposed sub-command.
 */
function makeBashResolver(
  byCommand: Record<string, PermissionCheckResult> = {},
  fallback: PermissionCheckResult = makeCheckResult({ toolName: "bash" }),
): ScopedPermissionResolver {
  return {
    resolve: vi.fn((intent: AccessIntent): PermissionCheckResult => {
      const command = bashCommandOf(intent);
      return command === undefined
        ? fallback
        : (byCommand[command] ?? fallback);
    }),
  };
}

const normalizer = new PathNormalizer(
  pathFlavorForPlatform(process.platform),
  "/test/cwd",
);

describe("resolveBashAdvisoryCheck", () => {
  beforeEach(() => {
    resetWarmBashParser();
  });
  afterEach(() => {
    resetWarmBashParser();
  });

  describe("cold (parser not warmed)", () => {
    it("resolves the whole command as a single bash tool intent", () => {
      const resolver = makeBashResolver();
      resolveBashAdvisoryCheck(
        "cd /repo && npm install x",
        "my-agent",
        resolver,
        normalizer,
      );
      expect(resolver.resolve).toHaveBeenCalledTimes(1);
      expect(resolver.resolve).toHaveBeenCalledWith({
        kind: "tool",
        surface: "bash",
        input: { command: "cd /repo && npm install x" },
        agentName: "my-agent",
      });
    });
  });

  describe("warm (parser warmed)", () => {
    beforeEach(async () => {
      await warmBashParser();
    });

    describe("shell script arguments", () => {
      const resolver = new PermissionResolver(
        createInMemoryGlobalManager({
          permission: { bash: { "*": "allow", "rm *": "ask" } },
        }),
        { getRuleset: () => [] },
      );

      describe("expanded and optional option values", () => {
        it.each([
          'OPTIONS="errexit -c"; bash -o $OPTIONS "printf INLINE_PROBE" -c arg',
          'OPTIONS="nullglob -c"; bash -O $OPTIONS "printf INLINE_PROBE" -c arg',
          'OPTIONS="ignored -c"; bash --rcfile $OPTIONS "printf INLINE_PROBE" -c arg',
          'ksh -o -c "printf INLINE_OPTION_PROBE"',
          'ksh +o -c "printf INLINE_OPTION_PROBE"',
          'ksh -eo -c "printf INLINE_OPTION_PROBE"',
        ])("keeps the inline program opaque in %s", (command) => {
          const result = resolveBashAdvisoryCheck(
            command,
            undefined,
            resolver,
            normalizer,
          );

          expect({
            state: result.state,
            matchedPattern: result.matchedPattern,
            floor: result.floor,
          }).toEqual({
            state: "ask",
            matchedPattern: "<opaque-bash-wrapper>",
            floor: "<opaque-bash-wrapper>",
          });
        });
      });

      it.each([
        "bash scripts/test-postgres.sh go test -count=1 ./...",
        "bash script.sh -c arg",
        "bash -e script.sh -ec arg",
        "bash -o errexit script.sh -c arg",
        "bash -O nullglob script.sh -c arg",
        "bash --rcfile -c script.sh arg",
        "bash --rcfile /dev/null script.sh -c arg",
        "bash --init-file -c script.sh arg",
        "bash -- script.sh -c arg",
        "bash - script.sh -c arg",
      ])("keeps %s on its own bash rule", (command) => {
        const result = resolveBashAdvisoryCheck(
          command,
          undefined,
          resolver,
          normalizer,
        );

        expect({
          state: result.state,
          matchedPattern: result.matchedPattern,
          floor: result.floor,
        }).toEqual({ state: "allow", matchedPattern: "*", floor: undefined });
      });

      it.each([
        ["rm example", "rm *"],
        ["bash script.sh -c arg && rm example", "rm *"],
        ["env rm example", "<indirection-bash-wrapper>"],
        ["bash -c 'rm example'", "<opaque-bash-wrapper>"],
        ["bash -ec 'rm example'", "<opaque-bash-wrapper>"],
        ["bash -o errexit -c 'rm example'", "<opaque-bash-wrapper>"],
        ["bash -O nullglob -ec 'rm example'", "<opaque-bash-wrapper>"],
        ["bash --rcfile -c -ec 'rm example'", "<opaque-bash-wrapper>"],
        ["bash $OPTIONS script.sh -c arg", "<opaque-bash-wrapper>"],
        ["bash -$OPTIONS'c' script.sh", "<opaque-bash-wrapper>"],
        ["zsh --emulate sh -c 'rm example'", "<opaque-bash-wrapper>"],
        [
          'ksh -o errexit -c "printf INLINE_OPTION_PROBE"',
          "<opaque-bash-wrapper>",
        ],
        [
          'ksh +o errexit -c "printf INLINE_OPTION_PROBE"',
          "<opaque-bash-wrapper>",
        ],
        [
          'ksh -eo errexit -c "printf INLINE_OPTION_PROBE"',
          "<opaque-bash-wrapper>",
        ],
        [
          'ksh -conoclobber "printf INLINE_OPTION_PROBE"',
          "<opaque-bash-wrapper>",
        ],
      ])("preserves the asking decision for %s", (command, matchedPattern) => {
        const result = resolveBashAdvisoryCheck(
          command,
          undefined,
          resolver,
          normalizer,
        );

        expect({
          state: result.state,
          matchedPattern: result.matchedPattern,
        }).toEqual({ state: "ask", matchedPattern });
      });

      it.each([
        "bash blocked.sh -c arg",
        "bash -c 'blocked command'",
        "bash script.sh -c arg && rm blocked",
      ])("preserves the explicit deny for %s", (command) => {
        const deniedResolver = new PermissionResolver(
          createInMemoryGlobalManager({
            permission: { bash: { "*": "allow", "*blocked*": "deny" } },
          }),
          { getRuleset: () => [] },
        );
        const result = resolveBashAdvisoryCheck(
          command,
          undefined,
          deniedResolver,
          normalizer,
        );

        expect({
          state: result.state,
          matchedPattern: result.matchedPattern,
        }).toEqual({ state: "deny", matchedPattern: "*blocked*" });
      });
    });

    it("decomposes a chained command and returns the most-restrictive unit", () => {
      const resolver = makeBashResolver({
        "cd /repo": makeCheckResult({ state: "allow", toolName: "bash" }),
        "npm install x": makeCheckResult({
          state: "deny",
          toolName: "bash",
          matchedPattern: "npm *",
        }),
      });
      const result = resolveBashAdvisoryCheck(
        "cd /repo && npm install x",
        undefined,
        resolver,
        normalizer,
      );
      expect(result.state).toBe("deny");
      expect(result.matchedPattern).toBe("npm *");
      // Each unit is evaluated on the bash surface.
      expect(resolver.resolve).toHaveBeenCalledWith({
        kind: "bash-command",
        surface: "bash",
        command: "npm install x",
        spellings: [],
        agentName: undefined,
      });
    });

    it("floors an opaque wrapper allow to ask", () => {
      const resolver = makeBashResolver({
        'bash -c "rm -rf /"': makeCheckResult({
          state: "allow",
          toolName: "bash",
        }),
      });
      const result = resolveBashAdvisoryCheck(
        'bash -c "rm -rf /"',
        undefined,
        resolver,
        normalizer,
      );
      expect(result.state).toBe("ask");
      expect(result.matchedPattern).toBe("<opaque-bash-wrapper>");
    });

    // The advisory answer must never be weaker than the gate's, and it reaches
    // that by delegating to the same `resolveBashCommandCheck` (#309). These
    // pin that the delegation carries #803's exemption rather than the advisory
    // path growing a branch of its own.
    it("answers a transparent wrapper by the inner command's rule", () => {
      const resolver = makeBashResolver({
        // Both resolves are spelled out: the wrapper's own text answers first,
        // and only its `allow` lets the inner command's rule decide.
        "xargs grep -l foo": makeCheckResult({
          state: "allow",
          toolName: "bash",
          command: "xargs grep -l foo",
          matchedPattern: "*",
        }),
        "grep -l foo": makeCheckResult({
          state: "allow",
          toolName: "bash",
          command: "grep -l foo",
          matchedPattern: "grep *",
        }),
      });

      const result = resolveBashAdvisoryCheck(
        "xargs grep -l foo",
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("allow");
      expect(result.matchedPattern).toBe("grep *");
      expect(result.command).toBe("xargs grep -l foo");
    });

    it("still floors an indirection wrapper running a mutator", () => {
      const resolver = makeBashResolver({
        "xargs rm -rf": makeCheckResult({ state: "allow", toolName: "bash" }),
      });

      const result = resolveBashAdvisoryCheck(
        "xargs rm -rf",
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("ask");
      expect(result.matchedPattern).toBe("<indirection-bash-wrapper>");
    });

    it("floors a command whose parse could not be resolved", () => {
      // Valid bash the grammar cannot parse (a heredoc redirect with `2>&1`
      // and a pipe). The advisory path shares `resolveBashCommandCheck`, so
      // it must not answer weaker than the gate (#309, #840).
      const resolver = makeBashResolver();

      const result = resolveBashAdvisoryCheck(
        "git commit -F - <<'MSG' 2>&1 | rm -rf /tmp/x\nmsg\nMSG",
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("ask");
      expect(result.matchedPattern).toBe("<unparsed-bash-subtree>");
    });

    it("reports the deny covering a command the parse dropped (#875)", () => {
      // The salvage restores `rm -rf /tmp/x` to enumeration, and the advisory
      // path must see it too or it answers weaker than the gate (#309).
      const resolver = makeBashResolver({
        "rm -rf /tmp/x": makeCheckResult({
          state: "deny",
          toolName: "bash",
          matchedPattern: "rm -rf *",
        }),
      });

      const result = resolveBashAdvisoryCheck(
        "git commit -F - <<'MSG' 2>&1 | rm -rf /tmp/x\nmsg\nMSG",
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("deny");
      expect(result.matchedPattern).toBe("rm -rf *");
    });

    it("reports the deny covering a command after a heredoc the grammar cannot parse", () => {
      // The salvage re-parses the line's heredoc-free spelling, and the
      // advisory path must see it too or it answers weaker than the gate.
      const resolver = makeBashResolver({
        "rm -rf /tmp/x": makeCheckResult({
          state: "deny",
          toolName: "bash",
          matchedPattern: "rm -rf *",
        }),
      });

      const result = resolveBashAdvisoryCheck(
        "cat <<EOF ; rm -rf /tmp/x\nb\nEOF",
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("deny");
      expect(result.matchedPattern).toBe("rm -rf *");
    });

    it("fails closed for a non-empty command that parses to zero units", () => {
      const resolver = makeBashResolver();
      const result = resolveBashAdvisoryCheck(
        "> out.txt",
        undefined,
        resolver,
        normalizer,
      );
      expect(result.state).toBe("ask");
      expect(result.matchedPattern).toBe("<unparseable-bash-command>");
      // The whole command is resolved once, to see whether a deny covers it.
      expect(resolver.resolve).toHaveBeenCalledTimes(1);
    });

    it("reports the explicit deny for an unparseable command covered by a deny rule", () => {
      const resolver = makeBashResolver({
        "> out.txt": makeCheckResult({
          state: "deny",
          toolName: "bash",
          matchedPattern: "> *",
        }),
      });

      const result = resolveBashAdvisoryCheck(
        "> out.txt",
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("deny");
      expect(result.matchedPattern).toBe("> *");
    });

    it("resolves a unit's absolute argument spelling as the gate does", () => {
      const resolver = new PermissionResolver(
        createInMemoryGlobalManager({
          permission: { bash: { "*": "allow", "rm /tmp/a/*": "deny" } },
        }),
        { getRuleset: () => [] },
      );
      const result = resolveBashAdvisoryCheck(
        "cd /tmp && rm a/x",
        undefined,
        resolver,
        normalizer,
      );
      expect(result.state).toBe("deny");
      expect(result.matchedPattern).toBe("rm /tmp/a/*");
    });

    it("evaluates a nested command inside a substitution", () => {
      const resolver = makeBashResolver({
        "echo $(rm -rf /)": makeCheckResult({
          state: "allow",
          toolName: "bash",
        }),
        "rm -rf /": makeCheckResult({
          state: "deny",
          toolName: "bash",
          matchedPattern: "rm *",
        }),
      });
      const result = resolveBashAdvisoryCheck(
        "echo $(rm -rf /)",
        undefined,
        resolver,
        normalizer,
      );
      expect(result.state).toBe("deny");
      expect(result.commandContext).toBe("command_substitution");
    });

    it("evaluates a nested command hosted in a redirect target (#741)", () => {
      const resolver = makeBashResolver({
        'echo "hello world"': makeCheckResult({
          state: "allow",
          toolName: "bash",
          matchedPattern: "echo *",
        }),
        "rm *.txt": makeCheckResult({
          state: "deny",
          toolName: "bash",
          matchedPattern: "rm *",
        }),
      });

      const result = resolveBashAdvisoryCheck(
        'echo "hello world" > $(rm *.txt)',
        undefined,
        resolver,
        normalizer,
      );

      expect(result.state).toBe("deny");
      expect(result.matchedPattern).toBe("rm *");
      expect(result.commandContext).toBe("command_substitution");
    });
  });
});
