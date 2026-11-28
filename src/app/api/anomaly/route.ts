import { NextRequest, NextResponse } from "next/server";

const LEVEL_PROMPTS: Record<number, string> = {
  1: "Edit this webcam room photo with a very subtle liminal horror shift: make the lighting slightly colder and desaturated cyan-slate, deepen the shadows in the back corners, keep the person and room layout almost identical so the viewer wonders if anything changed.",
  2: "Edit this webcam room photo: keep the person and room identical, but add a very faint, eerie tall dark shadow silhouette standing silently in the darkest background corner or doorway, barely visible in low light.",
  3: "Edit this webcam room photo: keep the person and room identical, but subtly etch faint, unsettling handwritten warning graffiti on the background wall behind the person reading 'DON'T BLINK' in dark faded charcoal, Exit 8 liminal horror aesthetic.",
  4: "Edit this webcam room photo: keep the person and room layout recognizable, darken the background corners significantly, and add a faint pair of ghostly pale eyes subtly peering from the dark background shadow behind the person.",
  5: "Edit this webcam room photo: bathe the background room in eerie dim crimson emergency lighting, keep the person's silhouette sharp, add subtle CCTV surveillance grain and unsettling dark atmosphere.",
  6: "Edit this webcam room photo into a chilling psychological horror CCTV still: dim crimson emergency light, an eerie dark shadow figure looming closer in the background doorway, faint 'DON'T BLINK' wall markings, subtle analog glitch distortion, while keeping the room recognizable.",
};

interface AnomalyRequestBody {
  imageBase64?: string;
  level?: number;
  apiKey?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AnomalyRequestBody;
    const rawKey = (body.apiKey ?? "").trim() || (process.env.GEMINI_API_KEY ?? "").trim();

    if (!rawKey) {
      return NextResponse.json({
        fallback: true,
        reason: "no_api_key",
      });
    }

    const imageBase64 = body.imageBase64;
    if (!imageBase64) {
      return NextResponse.json(
        { fallback: true, reason: "missing_image" },
        { status: 400 }
      );
    }

    const level = Math.max(1, Math.min(6, Number(body.level) || 1));
    const prompt = LEVEL_PROMPTS[level] ?? LEVEL_PROMPTS[1];

    // Strip data URL prefix if present
    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 16000);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${encodeURIComponent(
        rawKey
      )}`;

      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: "image/jpeg",
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ["IMAGE", "TEXT"],
          },
        }),
      });

      clearTimeout(timeout);

      if (!geminiRes.ok) {
        const errText = await geminiRes.text().catch(() => "");
        return NextResponse.json({
          fallback: true,
          reason: `gemini_http_${geminiRes.status}`,
          detail: errText.slice(0, 200),
        });
      }

      const data = (await geminiRes.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
              inline_data?: { mime_type?: string; data?: string };
            }>;
          };
        }>;
      };

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        const inline = part.inlineData ?? part.inline_data;
        if (inline?.data) {
          const mime =
            ("mimeType" in inline ? inline.mimeType : undefined) ||
            ("mime_type" in inline ? inline.mime_type : undefined) ||
            "image/png";
          return NextResponse.json({
            fallback: false,
            level,
            imageDataUrl: `data:${mime};base64,${inline.data}`,
          });
        }
      }

      return NextResponse.json({
        fallback: true,
        reason: "no_image_in_response",
      });
    } catch (fetchErr) {
      clearTimeout(timeout);
      const message = fetchErr instanceof Error ? fetchErr.message : "fetch_failed";
      return NextResponse.json({
        fallback: true,
        reason: "request_error",
        detail: message,
      });
    }
  } catch {
    return NextResponse.json({
      fallback: true,
      reason: "invalid_request",
    });
  }
}
