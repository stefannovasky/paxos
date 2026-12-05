import { Acceptor, Proposer } from "./consensus";
import { createApi } from "./http-api";
import { HttpPeer } from "./http-peer";
import { isPositiveInteger } from "./protocol";

const port = Number(process.env.PORT);
const proposerId = Number(process.env.PROPOSER_ID ?? port);
if (!isPositiveInteger(port) || port > 65535 || !isPositiveInteger(proposerId)) {
  throw new Error("Set PORT (1–65535) and use a unique positive integer PROPOSER_ID (defaults to PORT)");
}

const composePeers = [3001, 3002, 3003].map((peerPort: number): string => `http://paxos_${peerPort}:${peerPort}`);
const peerUrls = (process.env.PEER_URLS?.split(",") ?? composePeers).map((address: string): string => {
  const url = new URL(address.trim());
  if (!["http:", "https:"].includes(url.protocol) || url.href !== `${url.origin}/`) {
    throw new Error("PEER_URLS must contain HTTP(S) origins");
  }
  return url.origin;
});
if (new Set(peerUrls).size !== peerUrls.length) throw new Error("Duplicate peer origins");

const peers = peerUrls.map((url: string): HttpPeer => new HttpPeer(url, 1_000, fetch));
const app = createApi(new Proposer(proposerId, peers), new Acceptor());
app.listen(port, "0.0.0.0", (): void => console.log(`Listening on port ${port}`));
