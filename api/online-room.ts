import type { IncomingMessage, ServerResponse } from "node:http";
import { handleOnlineRoom, handleOnlineRoomRequest } from "../server/onlineRoomApi.ts";

export const config = { runtime: "nodejs" };

// Grok serverless entry for GET and POST /api/online-room
export default async function handler(
  req: IncomingMessage | Request,
  res?: ServerResponse,
): Promise<Response | void> {
  if (res && typeof res.end === "function") {
    await handleOnlineRoom(req as IncomingMessage, res);
    return;
  }
  return handleOnlineRoomRequest(req as Request);
}

// Answer a Web GET for the online-room route
export async function GET(request: Request): Promise<Response> {
  return handleOnlineRoomRequest(request);
}

// Answer a Web POST for the online-room route
export async function POST(request: Request): Promise<Response> {
  return handleOnlineRoomRequest(request);
}
