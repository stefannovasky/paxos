import express, { Express, NextFunction, Request, Response } from "express";
import { Acceptor, Proposer } from "./consensus";
import { acceptPath, isBallot, isProposal, isRecord, isValue, preparePath } from "./protocol";

export function createApi(proposer: Proposer, acceptor: Acceptor): Express {
  const app = express();
  app.use(express.json());

  app.post("/proposer", async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const body: unknown = request.body;
    if (!isRecord(body) || !isValue(body.value)) {
      response.status(400).json({ error: "Expected a string or finite number in value" });
      return;
    }

    try {
      const outcome = await proposer.propose(body.value);
      response.status(outcome.status === "chosen" ? 200 : 503).json(outcome);
    } catch (error) {
      next(error);
    }
  });

  app.post(preparePath, (request: Request, response: Response): void => {
    const body: unknown = request.body;
    if (!isRecord(body) || !isBallot(body.ballot)) {
      response.status(400).json({ error: "Invalid ballot" });
      return;
    }

    const promise = acceptor.prepare(body.ballot);
    if (promise) response.json(promise);
    else response.status(409).json({ error: "Ballot superseded" });
  });

  app.post(acceptPath, (request: Request, response: Response): void => {
    const body: unknown = request.body;
    if (!isProposal(body)) {
      response.status(400).json({ error: "Invalid proposal" });
      return;
    }

    const accepted = acceptor.accept(body);
    if (accepted) response.json(accepted);
    else response.status(409).json({ error: "Ballot superseded or value conflicts" });
  });

  return app;
}
