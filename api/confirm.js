// api/confirm.js — 결제 승인 (토스 결제창에서 돌아온 뒤 호출)
// 1) 주문번호의 서명으로 '원래 금액'을 확인하고  2) 시크릿 키로 토스 승인 API를 호출해요.
// 시크릿 키는 Vercel 환경변수 TOSS_SECRET_KEY 에서만 읽어요.

import crypto from "node:crypto";
import { signOrder } from "./order.js";

const TOSS_API = "https://api.tosspayments.com/v1";

export function verifyOrder(orderId, amount, secret) {
  const parts = String(orderId).split("_");
  if (parts.length !== 3) return false;
  const [base, amountInId, sig] = parts;
  if (String(amount) !== amountInId) return false;               // 돌아온 금액 = 주문 때 금액?
  const expected = signOrder(base, amountInId, secret);
  return sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));   // 서명이 진짜인지
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST 요청만 가능해요" });
  }
  const secret = process.env.TOSS_SECRET_KEY;
  if (!secret) {
    return res.status(503).json({ error: "결제가 아직 설정되지 않았어요." });
  }

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body);
  } catch {
    return res.status(400).json({ error: "요청을 읽지 못했어요." });
  }
  const paymentKey = String(body?.paymentKey || "");
  const orderId = String(body?.orderId || "");
  const amount = Number(body?.amount);

  if (!paymentKey || !orderId || !Number.isInteger(amount) || amount <= 0) {
    return res.status(400).json({ error: "결제 정보가 부족해요." });
  }
  if (!verifyOrder(orderId, amount, secret)) {
    return res.status(400).json({ error: "주문 금액이 일치하지 않아요. 결제를 승인하지 않았어요." });
  }

  try {
    const tossRes = await fetch(`${TOSS_API}/payments/confirm`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(secret + ":").toString("base64"),   // '시크릿키:' 를 base64 로
        "Content-Type": "application/json",
        "Idempotency-Key": orderId,                                               // 같은 주문을 두 번 승인하지 않게
      },
      body: JSON.stringify({ paymentKey, orderId, amount }),
    });
    const data = await tossRes.json();
    if (!tossRes.ok) {
      console.error(data);
      return res.status(400).json({ error: data?.message || "결제 승인에 실패했어요.", code: data?.code });
    }
    return res.status(200).json({
      orderId: data.orderId,
      orderName: data.orderName,
      status: data.status,
      method: data.method,
      totalAmount: data.totalAmount,
      approvedAt: data.approvedAt,
      receiptUrl: data.receipt?.url || null,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "잠시 후 다시 시도해 주세요." });
  }
}
