# Single-value Paxos

This TypeScript/Express demo runs one in-memory Paxos instance. Each node runs a proposer and an acceptor. A proposal needs a majority of the configured acceptors in both the prepare and accept phases. If any prepare reply reports an accepted value, the proposer uses the value from the highest accepted ballot it received. Once a majority accepts a value, later successful proposals return that same value while the cluster retains its state.

## Run the demo

1. Start three nodes with Docker Compose:

   ```sh
   docker compose up --build -d
   ```

2. Submit a value to any node. `value` must be a JSON string or finite number.

   ```sh
   curl -i http://localhost:3001/proposer \
     -H 'Content-Type: application/json' -d '{"value":"alpha"}'
   ```

   On a fresh cluster this returns HTTP `200` and `{"status":"chosen","value":"alpha"}`. Submit `{"value":"beta"}` to port `3002` to see a different proposer return the already-chosen value `alpha`. Invalid input returns `400`. If the proposer cannot confirm a majority, it returns `503` with `{"status":"no-quorum","phase":"prepare"}` or `"phase":"accept"`.

3. Stop the demo:

   ```sh
   docker compose down
   ```

To try quorum loss before stopping the demo, run `docker compose stop paxos_3003` and submit another proposal: two nodes still form a majority. Stop `paxos_3002` as well and submit to port `3001`: one node cannot form a majority.

## Develop locally

Use Node.js 22 and npm. No containers are required for the headless tests.

```sh
npm ci
npm test
npm run build
```

`consensus.ts` implements the protocol without HTTP. `http-api.ts` handles incoming requests, `http-peer.ts` handles outbound requests, and `main.ts` configures and starts a node.

To run nodes without Compose, set `PORT` and `PEER_URLS` and run `node dist/main.js` in a separate terminal for each node. For a three-node local cluster, use ports `3001`, `3002`, and `3003` and set `PEER_URLS=http://localhost:3001,http://localhost:3002,http://localhost:3003` on all three. Include each node exactly once, including the local node. `PROPOSER_ID` defaults to `PORT`; set it explicitly if ports do not uniquely identify proposers across hosts. Use the same fixed acceptor membership on all nodes.

## Limits

- This demo chooses one value, not a log of commands. It has no persistence or crash recovery. Stopping a node loses its promises, accepted value, and proposer counter; do not restart individual nodes and expect the old decision to remain safe. Reset the entire cluster for a new instance.
- Each request makes one attempt. Concurrent proposers can supersede each other's ballots and fail even when every node is reachable. A later request increments only that proposer's counter, so it may take several requests to exceed another proposer's round. There is no leader, round negotiation, or automatic retry.
- Peers are contacted in parallel. Each phase waits for all peer replies or deadlines (one second per peer, including the response body). An accept-phase `503` does not prove that no value was chosen: an acceptor can record a proposal even when the proposer never receives its reply.
- Run this demo only on a trusted network. Peer endpoints are unauthenticated, and the protocol assumes honest peers and distinct acceptor identities.

Reference: [Paxos notes from Rutgers University](https://people.cs.rutgers.edu/~pxk/417/notes/paxos.html).
