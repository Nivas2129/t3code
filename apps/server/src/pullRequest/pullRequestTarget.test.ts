import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { resolveTarget } from "./pullRequestTarget.ts";

// A project whose folder holds several repositories has no remote of its own.
it.effect("finds a pull request however an agent names its repository", () =>
  Effect.gen(function* () {
    for (const repository of [
      "acme/web",
      "github.com/Acme/web",
      "https://github.com/acme/web",
      "https://github.com/acme/web.git",
    ]) {
      const target = yield* resolveTarget({ repository, number: 7 }, undefined);
      assert.strictEqual(target.url, "https://github.com/acme/web/pull/7");
      assert.strictEqual(target.repository, "acme/web");
    }
    const elsewhere = yield* resolveTarget(
      { repository: "https://gitlab.com/acme/tools/web", number: 7 },
      undefined,
    );
    assert.strictEqual(elsewhere.host, "gitlab.com");
    assert.strictEqual(elsewhere.repository, "acme/tools/web");
    const error = yield* resolveTarget({ repository: "web", number: 7 }, undefined).pipe(
      Effect.flip,
    );
    assert.strictEqual(error._tag, "PullRequestHostRequiredError");
  }),
);
