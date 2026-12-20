const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const dashboard = pathToFileURL(`${__dirname}/../`);

test("bulk Mine resolves transaction keys and Undo removes only reviews inserted by that action", async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.ts`, dashboard).href, context);
      if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
      if (specifier === "next/server") return next("next/server.js", context);
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";

  const first = "00000000-0000-0000-0000-000000000001";
  const second = "00000000-0000-0000-0000-000000000002";
  const missing = "00000000-0000-0000-0000-000000000003";
  const txns = [
    { id: first, external_id: null, pending_id: null },
    { id: second, external_id: "posted-test", pending_id: "pending-test" },
  ];
  const existingKey = `row:${first}`;
  const stored = new Set([existingKey]);
  t.mock.method(globalThis, "fetch", async (input, { method, body, headers }) => {
    const url = new URL(input);
    const filter = (name) => url.searchParams.get(name).slice(4, -1).split(",");
    assert.equal(url.host, "supabase.invalid");
    if (url.pathname.endsWith("/transactions")) {
      assert.equal(method, "GET");
      assert.equal(url.searchParams.get("amount"), "lt.0");
      return Response.json(txns.filter(({ id }) => filter("id").includes(id)));
    }
    assert.ok(url.pathname.endsWith("/fraud_reviews"));
    if (method === "POST") {
      assert.match(headers.get("prefer"), /resolution=ignore-duplicates/);
      const inserted = [];
      for (const { kind, review_key } of JSON.parse(body)) {
        assert.equal(kind, "mine");
        if (stored.has(review_key)) continue;
        stored.add(review_key);
        inserted.push({ review_key });
      }
      return Response.json(inserted);
    }
    assert.equal(method, "DELETE");
    assert.equal(url.searchParams.get("kind"), "eq.mine");
    filter("review_key").forEach((key) => stored.delete(key));
    return new Response(null, { status: 204 });
  });

  const { POST } = await import(new URL("app/api/fraud-reviews/route.ts", dashboard));
  const review = (body) => POST(new Request("http://vault.test/api/fraud-reviews", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  assert.equal((await review({ kind: "mine", ids: [second, missing] })).status, 404);
  assert.deepEqual([...stored], [existingKey]);
  const result = await review({ kind: "mine", ids: [first, second, first] });
  assert.equal(result.status, 200);
  const { keys } = await result.json();
  assert.deepEqual(keys, ["external:pending-test"]);
  assert.deepEqual([...stored], [existingKey, ...keys]);
  assert.equal((await review({ kind: "mine", undo: true, keys })).status, 200);
  assert.deepEqual([...stored], [existingKey]);
});
