import { NextRequest } from "next/server";
import { handleActivityChange } from "@/lib/activityEdit.server";

type Params = { params: Promise<{ id: string; entryId: string }> };

async function change(request: NextRequest, { params }: Params) {
  const { id, entryId } = await params;
  return handleActivityChange(request, "customers", id, entryId);
}

export { change as PATCH, change as DELETE };
