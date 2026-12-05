import { Ballot, compareBallots, Peer, PromiseReply, Proposal } from "./consensus";
import { acceptPath, isProposal, isRecord, preparePath } from "./protocol";

export class HttpPeer implements Peer {
  public constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly request: typeof fetch
  ) {}

  public async prepare(ballot: Ballot): Promise<PromiseReply | null> {
    const reply = await this.post(preparePath, { ballot });
    if (!isRecord(reply)) return null;
    if (reply.accepted === null) return { accepted: null };
    if (!isProposal(reply.accepted) || compareBallots(reply.accepted.ballot, ballot) > 0) return null;
    return { accepted: reply.accepted };
  }

  public async accept(proposal: Proposal): Promise<Proposal | null> {
    const reply = await this.post(acceptPath, proposal);
    if (!isProposal(reply) || compareBallots(reply.ballot, proposal.ballot) !== 0 ||
        reply.value !== proposal.value) return null;
    return reply;
  }

  private async post(path: string, body: object): Promise<unknown> {
    const controller = new AbortController();
    const deadline = setTimeout((): void => controller.abort(), this.timeoutMs);
    try {
      const response = await this.request(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: controller.signal,
      });
      if (!response.ok) {
        controller.abort();
        return null;
      }
      return await response.json();
    } catch {
      return null;
    } finally {
      clearTimeout(deadline);
    }
  }
}
