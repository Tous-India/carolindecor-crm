import { NextRequest } from "next/server";
import { handleWhatsAppLog } from "@/lib/whatsappLog";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return handleWhatsAppLog("customers", (await params).id);
}
