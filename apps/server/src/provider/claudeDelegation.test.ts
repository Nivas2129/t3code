import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { assert, describe, it } from "vite-plus/test";

import { claudeHelperModel, leadDelegationInstructions } from "./claudeDelegation.ts";
import { BUNDLED_CLAUDE_MODEL_CATALOG } from "./ClaudeModelCatalog.ts";

describe("claudeDelegation", () => {
  it("only ever moves helpers to a cheaper model than the thread's", () => {
    const helperOn = (model: string, helperModel: "sonnet" | "haiku" | "same" = "sonnet") =>
      claudeHelperModel({ helperModel }, model);
    assert.equal(helperOn("claude-opus-5-6"), "sonnet");
    assert.equal(helperOn("claude-fable-5-2[1m]", "haiku"), "haiku");
    assert.isUndefined(helperOn("claude-sonnet-5-6"));
    assert.isUndefined(helperOn("claude-haiku-5-5"));
    assert.isUndefined(helperOn("my-gateway-model"));
    assert.isUndefined(helperOn("claude-opus-5-6", "same"));
  });

  it("tells a lead only about models and skills its account has", () => {
    const forLead = (helperModel: "sonnet" | "same", skills: ReadonlyArray<string>) =>
      leadDelegationInstructions({
        instanceId: ProviderInstanceId.make("work"),
        model: "claude-opus-5-6",
        settings: { helperModel },
        catalog: BUNDLED_CLAUDE_MODEL_CATALOG,
        skills: skills.map((name) => ({ name })),
      });
    const both = forLead("sonnet", ["pstack:tdd", "pstack:bro", "tdd"]);
    assert.match(both, /\{"instanceId":"work","model":"claude-sonnet-[\d-]+"\}/);
    assert.include(both, "- `$pstack:tdd`:");
    assert.notInclude(both, "$pstack:bro");
    assert.notInclude(both, "$pstack:how");
    assert.equal(forLead("same", ["tdd"]), "");
  });
});
