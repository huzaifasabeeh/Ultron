import { NextRequest, NextResponse } from "next/server";
import {
  createSingleServerMemory,
  deleteSingleServerMemory,
  getMemoryStorageMode,
  listServerMemories,
  updateSingleServerMemory,
} from "@/lib/memory-store";
import type { MemoryCategory, MemorySource } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_CATEGORIES = new Set<MemoryCategory>([
  "profile",
  "goal",
  "preference",
  "person",
  "task",
  "meeting",
  "watchlist",
]);

export async function GET() {
  try {
    const data = await listServerMemories();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    let body: {
      category?: string;
      title?: string;
      content?: string;
      importance?: number;
      tags?: string[];
      source?: MemorySource;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body.title?.trim() || !body.content?.trim()) {
      return NextResponse.json(
        { error: "Both title and content are required." },
        { status: 400 }
      );
    }

    const category: MemoryCategory = VALID_CATEGORIES.has(
      body.category as MemoryCategory
    )
      ? (body.category as MemoryCategory)
      : "preference";

    const result = await createSingleServerMemory({
      category,
      title: body.title,
      content: body.content,
      importance: body.importance,
      tags: Array.isArray(body.tags) ? body.tags : [],
      source: body.source ?? "manual",
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    let body: {
      id?: string;
      category?: MemoryCategory;
      title?: string;
      content?: string;
      importance?: number;
      tags?: string[];
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body.id) {
      return NextResponse.json(
        { error: "Memory id is required." },
        { status: 400 }
      );
    }

    const mode = getMemoryStorageMode();
    if (mode === "client-only") {
      return NextResponse.json({
        mode,
        clientManaged: true,
        id: body.id,
      });
    }

    const res = await updateSingleServerMemory(body.id, {
      category:
        body.category && VALID_CATEGORIES.has(body.category)
          ? body.category
          : undefined,
      title: body.title,
      content: body.content,
      importance: body.importance,
      tags: body.tags,
    });

    if (!res.item) {
      return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    }
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json(
        { error: "Query parameter ?id= is required." },
        { status: 400 }
      );
    }
    const mode = getMemoryStorageMode();
    if (mode === "client-only") {
      return NextResponse.json({ mode, clientManaged: true, deleted: true });
    }
    const res = await deleteSingleServerMemory(id);
    if (!res.deleted) {
      return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    }
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
