import { NextRequest } from "next/server";
import { handleMessageSent } from "@/lib/messageSent.server";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return handleMessageSent("customers", (await params).id, request);
}
