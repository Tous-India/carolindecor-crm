import { NextRequest } from "next/server";
import { handleCallLog } from "@/lib/callLog";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleCallLog(request, "customers", id);
}
