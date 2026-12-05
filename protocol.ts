import { Ballot, Proposal, Value } from "./consensus";

export const preparePath = "/acceptor/handle-prepare-message";
export const acceptPath = "/acceptor/handle-propose";

export function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

export function isValue(input: unknown): input is Value {
  return typeof input === "string" || (typeof input === "number" && Number.isFinite(input));
}

export function isPositiveInteger(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input > 0;
}

export function isBallot(input: unknown): input is Ballot {
  return isRecord(input) && isPositiveInteger(input.round) && isPositiveInteger(input.proposer);
}

export function isProposal(input: unknown): input is Proposal {
  return isRecord(input) && isBallot(input.ballot) && isValue(input.value);
}
