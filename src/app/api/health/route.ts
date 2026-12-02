import { NextResponse } from "next/server";
import { getEnvDiagnostics } from "@/lib/env";
import { getMemoryStorageMode } from "@/lib/memory-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const diagnostics = getEnvDiagnostics();
  return NextResponse.json({
    ok: true,
    service: "ULTRON",
    memoryStorageMode: getMemoryStorageMode(),
    diagnostics,
    timestamp: new Date().toISOString(),
  });
}
