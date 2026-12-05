import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { test } from "node:test";
import { Acceptor, Proposer } from "./consensus";
import { createApi } from "./http-api";
import { HttpPeer } from "./http-peer";
import { acceptPath, preparePath } from "./protocol";

async function withServer(server: Server, run: (baseUrl: string) => Promise<void>): Promise<void> {
  server.listen(0, "0.0.0.0");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
      server.close((error?: Error): void => error ? reject(error) : resolve());
    });
  }
}

test("API rejects invalid input and reports missing quorum", async (): Promise<void> => {
  const api = createApi(new Proposer(1, []), new Acceptor());
  await withServer(createServer(api), async (url: string): Promise<void> => {
    const post = (path: string, body: unknown): Promise<Response> => fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    for (const value of [null, false, {}, []]) {
      assert.equal((await post("/proposer", { value })).status, 400);
    }
    assert.equal((await post(preparePath, { ballot: { round: 0, proposer: 1 } })).status, 400);
    assert.equal((await post(acceptPath, { ballot: { round: 1, proposer: 1 }, value: null })).status, 400);

    const ballot = { round: 1, proposer: 1 };
    const proposal = { ballot, value: 0 };
    const peer = new HttpPeer(url, 1_000, fetch);
    assert.deepEqual(await peer.prepare(ballot), { accepted: null });
    assert.deepEqual(await peer.accept(proposal), proposal);
    assert.equal((await post(acceptPath, { ballot, value: 1 })).status, 409);
    assert.deepEqual(await peer.prepare({ round: 2, proposer: 1 }), { accepted: proposal });

    const response = await post("/proposer", { value: 1 });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: "no-quorum", phase: "prepare" });
  });
});

test("client discards malformed or inconsistent success responses", async (): Promise<void> => {
  const ballot = { round: 1, proposer: 1 };
  const proposal = { ballot, value: "original" };
  for (const body of ["not JSON", "{}", JSON.stringify({ accepted: { ...proposal, ballot: { ...ballot, round: 2 } } })]) {
    const peer = new HttpPeer("http://unused", 100, async (): Promise<Response> => new Response(body));
    assert.equal(await peer.prepare(ballot), null);
  }
  for (const reply of [{ ...proposal, value: "wrong" }, { ...proposal, ballot: { ...ballot, proposer: 2 } }]) {
    const peer = new HttpPeer("http://unused", 100, async (): Promise<Response> => new Response(JSON.stringify(reply)));
    assert.equal(await peer.accept(proposal), null);
  }
});

test("HTTP peers bound waiting for a response body", { timeout: 2_000 }, async (): Promise<void> => {
  const server = createServer((_request: IncomingMessage, response: ServerResponse): void => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.write('{"accepted":');
  });
  await withServer(server, async (url: string): Promise<void> => {
    const peer = new HttpPeer(url, 100, fetch);
    assert.equal(await peer.prepare({ round: 1, proposer: 1 }), null);
  });
});
