import type { ValidateFunction } from "ajv";
import type { ErrorCode } from "../../../contracts/v1/types.js";

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: ErrorCode) {
    super(code);
  }
}

export function validInput<T>(validator: ValidateFunction<T>, input: unknown): T {
  if (!validator(input)) throw new ApiError(422, "invalid_request");
  return input;
}

export function validOutput<T>(validator: ValidateFunction<T>, payload: T): T {
  if (!validator(payload)) throw new Error("Response does not match the published contract");
  return payload;
}
