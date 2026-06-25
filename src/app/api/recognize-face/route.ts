import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json({
    match: "person_lakshmi",
    confidence: 0.91,
    fallback: true,
    note: "Demo fallback match. Browser-side SmritiLens can use @vladmandic/human when camera/model loading succeeds."
  });
}
