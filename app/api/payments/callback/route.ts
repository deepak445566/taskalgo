import { UserError } from "@/lib/config";
import { handleCallback } from "@/lib/payments";

/** The payment gateway calls this. It may call twice, late, or out of order. */
export async function POST(request: Request) {
  const body = await request.text();
  try {
    return Response.json({ result: await handleCallback(body, request.headers.get("x-signature") ?? "") });
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: 400 });
    console.error(error);
    // 500 asks the gateway to try again later.
    return Response.json({ error: "Try again later" }, { status: 500 });
  }
}
