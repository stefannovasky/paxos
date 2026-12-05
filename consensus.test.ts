import assert from "node:assert/strict";
import { test } from "node:test";
import { Acceptor, Ballot, Peer, Proposal, PromiseReply, Proposer } from "./consensus";

function localPeer(acceptor: Acceptor = new Acceptor()): Peer {
  return {
    prepare: async (ballot: Ballot): Promise<PromiseReply | null> => acceptor.prepare(ballot),
    accept: async (proposal: Proposal): Promise<Proposal | null> => acceptor.accept(proposal),
  };
}

const rejectedPeer: Peer = {
  prepare: async (): Promise<null> => null,
  accept: async (): Promise<null> => null,
};

const unreachablePeer: Peer = {
  prepare: async (): Promise<never> => { throw new Error("unreachable"); },
  accept: async (): Promise<never> => { throw new Error("unreachable"); },
};

test("two of three can choose a value despite a rejection or transport failure", async (): Promise<void> => {
  for (const unavailable of [rejectedPeer, unreachablePeer]) {
    const proposer = new Proposer(1, [unavailable, localPeer(), localPeer()]);
    assert.deepEqual(await proposer.propose(0), { status: "chosen", value: 0 });
  }
});

test("one of three cannot pass either phase; two of four is not a majority", async (): Promise<void> => {
  const proposer = new Proposer(1, [localPeer(), rejectedPeer, unreachablePeer]);
  assert.deepEqual(await proposer.propose("value"), { status: "no-quorum", phase: "prepare" });

  const prepareOnly: Peer = { ...rejectedPeer, prepare: async (): Promise<PromiseReply> => ({ accepted: null }) };
  const prepareQuorum = new Proposer(1, [localPeer(), prepareOnly, unreachablePeer]);
  assert.deepEqual(await prepareQuorum.propose("value"), { status: "no-quorum", phase: "accept" });

  const even = new Proposer(1, [localPeer(), localPeer(), rejectedPeer, unreachablePeer]);
  assert.deepEqual(await even.propose("value"), { status: "no-quorum", phase: "prepare" });
});

test("prepare reports the accepted ballot and proposer adopts the highest accepted value", async (): Promise<void> => {
  for (const reverse of [false, true]) {
    const lower = new Acceptor();
    const higher = new Acceptor();
    const low = { ballot: { round: 1, proposer: 1 }, value: "low" };
    const high = { ballot: { round: 1, proposer: 2 }, value: "" };
    assert.deepEqual(lower.accept(low), low);
    assert.deepEqual(higher.accept(high), high);
    assert.deepEqual(higher.prepare({ round: 1, proposer: 3 }), { accepted: high });
    const peers = [localPeer(lower), localPeer(higher)];
    if (reverse) peers.reverse();
    const proposer = new Proposer(3, [...peers, localPeer()]);
    assert.deepEqual(await proposer.propose("requested"), { status: "chosen", value: "" });
  }
});

test("acceptor rejects a conflicting value at the same ballot and rejects stale ballots", (): void => {
  const acceptor = new Acceptor();
  const proposal = { ballot: { round: 1, proposer: 1 }, value: "original" };
  assert.deepEqual(acceptor.accept(proposal), proposal);
  assert.deepEqual(acceptor.accept(proposal), proposal);
  assert.equal(acceptor.accept({ ...proposal, value: "conflict" }), null);
  const newer = { round: 1, proposer: 2 };
  assert.deepEqual(acceptor.prepare(newer), { accepted: proposal });
  assert.equal(acceptor.prepare(proposal.ballot), null);
  assert.equal(acceptor.accept(proposal), null);
});

test("overlapping proposals keep independent ballots and cannot choose different values", async (): Promise<void> => {
  const observed: Ballot[] = [];
  const peers = [localPeer(), localPeer(), localPeer()].map((peer: Peer): Peer => ({
    ...peer,
    accept: (proposal: Proposal): Promise<Proposal | null> => {
      observed.push(proposal.ballot);
      return peer.accept(proposal);
    },
  }));
  const first = new Proposer(1, peers);
  const second = new Proposer(2, peers);

  assert.deepEqual(await Promise.all([
    first.propose("first"),
    second.propose("second"),
    first.propose("third"),
  ]), [
    { status: "no-quorum", phase: "accept" },
    { status: "no-quorum", phase: "accept" },
    { status: "chosen", value: "third" },
  ]);
  assert.deepEqual(observed, [
    ...Array<Ballot>(3).fill({ round: 1, proposer: 1 }),
    ...Array<Ballot>(3).fill({ round: 1, proposer: 2 }),
    ...Array<Ballot>(3).fill({ round: 2, proposer: 1 }),
  ]);
  assert.ok(observed.every(Object.isFrozen));
  assert.deepEqual(await second.propose("new"), { status: "chosen", value: "third" });
});

test("overlapping successful proposals agree across intersecting quorums", { timeout: 2_000 }, async (): Promise<void> => {
  const firstOnly = localPeer();
  const shared = localPeer();
  const secondOnly = localPeer();
  let signalAccepted!: () => void;
  let releaseReply!: () => void;
  const accepted = new Promise<void>((resolve: () => void): void => { signalAccepted = resolve; });
  const replyGate = new Promise<void>((resolve: () => void): void => { releaseReply = resolve; });
  const first = new Proposer(1, [firstOnly, {
    ...shared,
    accept: async (proposal: Proposal): Promise<Proposal | null> => {
      const reply = await shared.accept(proposal);
      signalAccepted();
      await replyGate;
      return reply;
    },
  }, rejectedPeer]);
  const second = new Proposer(2, [rejectedPeer, shared, secondOnly]);

  const pendingFirst = first.propose("alpha");
  try {
    await accepted;
    assert.deepEqual(await second.propose("beta"), { status: "chosen", value: "alpha" });
  } finally {
    releaseReply();
  }
  assert.deepEqual(await pendingFirst, { status: "chosen", value: "alpha" });
});
