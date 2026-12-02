import { RoomAgentDispatch, RoomConfiguration } from "@livekit/protocol";
import { AccessToken } from "livekit-server-sdk";

// A second copy of Pablo can run beside the designer's own, with an agent of another name.
const AGENT_NAME = process.env.PABLO_AGENT_NAME ?? "pablo";

// Every page load gets its own room, and the token dispatches the Pablo agent into it.
export async function POST() {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    return Response.json({ error: "LiveKit credentials are missing from web/.env.local" }, { status: 500 });
  }
  const suffix = crypto.randomUUID().slice(0, 8);
  const room = `pablo-${suffix}`;
  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: `designer-${suffix}`,
    ttl: "4h",
  });
  token.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true });
  token.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME })],
  });
  return Response.json({ url: LIVEKIT_URL, token: await token.toJwt(), room });
}
