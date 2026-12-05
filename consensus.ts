export type Value = string | number;
export type Ballot = Readonly<{ round: number; proposer: number }>;
export type Proposal = Readonly<{ ballot: Ballot; value: Value }>;
export type PromiseReply = Readonly<{ accepted: Proposal | null }>;

export interface Peer {
  prepare(ballot: Ballot): Promise<PromiseReply | null>;
  accept(proposal: Proposal): Promise<Proposal | null>;
}

export type Outcome =
  | { status: "chosen"; value: Value }
  | { status: "no-quorum"; phase: "prepare" | "accept" };

export function compareBallots(left: Ballot, right: Ballot): number {
  return left.round - right.round || left.proposer - right.proposer;
}

export class Acceptor {
  private promised: Ballot | null = null;
  private accepted: Proposal | null = null;

  public prepare(ballot: Ballot): PromiseReply | null {
    if (this.promised && compareBallots(ballot, this.promised) < 0) return null;

    this.promised = ballot;
    return { accepted: this.accepted };
  }

  public accept(proposal: Proposal): Proposal | null {
    if (this.promised && compareBallots(proposal.ballot, this.promised) < 0) return null;
    if (this.accepted && compareBallots(proposal.ballot, this.accepted.ballot) === 0 &&
        proposal.value !== this.accepted.value) return null;

    this.promised = proposal.ballot;
    this.accepted = proposal;
    return proposal;
  }
}

async function collectSuccessfulPeerReplies<Reply>(
  peers: readonly Peer[],
  send: (peer: Peer) => Promise<Reply | null>
): Promise<Reply[]> {
  const replies = await Promise.allSettled(peers.map(async (peer: Peer): Promise<Reply | null> => send(peer)));
  const successful: Reply[] = [];
  for (const reply of replies) {
    if (reply.status === "fulfilled" && reply.value !== null) successful.push(reply.value);
  }
  return successful;
}

export class Proposer {
  private round = 0;
  private readonly majority: number;

  public constructor(private readonly id: number, private readonly peers: readonly Peer[]) {
    this.majority = Math.floor(peers.length / 2) + 1;
  }

  public async propose(requestedValue: Value): Promise<Outcome> {
    const ballot: Ballot = Object.freeze({ round: ++this.round, proposer: this.id });
    const promises = await collectSuccessfulPeerReplies(this.peers, (peer: Peer): Promise<PromiseReply | null> => peer.prepare(ballot));
    if (promises.length < this.majority) return { status: "no-quorum", phase: "prepare" };

    let highest: Proposal | null = null;
    for (const { accepted } of promises) {
      if (accepted && (!highest || compareBallots(accepted.ballot, highest.ballot) > 0)) highest = accepted;
    }

    const proposal: Proposal = Object.freeze({ ballot, value: highest?.value ?? requestedValue });
    const accepts = await collectSuccessfulPeerReplies(this.peers, (peer: Peer): Promise<Proposal | null> => peer.accept(proposal));
    if (accepts.length < this.majority) return { status: "no-quorum", phase: "accept" };

    return { status: "chosen", value: proposal.value };
  }
}
