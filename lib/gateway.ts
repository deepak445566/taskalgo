/**
 * A fake payment gateway with its own books. The rest of the app talks to it the way it
 * would talk to a real one: an order id going out, a signed callback and a status query
 * coming back.
 */
import { secret } from "./config";
import { db } from "./db";
import { newToken, sign } from "./security";

export type Callback = { orderId: string; chargeId?: string; amountPaise: number; status: "SUCCESS" | "FAILED" };

/** Takes the money. Charging the same order again returns the first charge. */
export async function gatewayCharge(orderId: string, amountPaise: number) {
  await db.gatewayCharge.createMany({
    data: [{ orderId, amountPaise, chargeId: `ch_${newToken()}` }],
    skipDuplicates: true,
  });
  return db.gatewayCharge.findUniqueOrThrow({ where: { orderId } });
}

export const gatewayStatus = (orderId: string) => db.gatewayCharge.findUnique({ where: { orderId } });

/** Refunding with the same refund id again does nothing. */
export async function gatewayRefund(refundId: string, chargeId: string, amountPaise: number) {
  await db.gatewayRefund.createMany({ data: [{ refundId, chargeId, amountPaise }], skipDuplicates: true });
}

export const callbackSignature = (body: string) => sign(body, secret("GATEWAY_SECRET"));

export function signedCallback(callback: Callback) {
  const body = JSON.stringify(callback);
  return { body, signature: callbackSignature(body) };
}
