import { NextResponse } from "next/server";
import { getGoogleSessionStatus } from "@/lib/google-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = await getGoogleSessionStatus();
  return NextResponse.json(status);
}
