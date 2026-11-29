// api/orders.js — 주문 내역 (관리자 전용)
// orders.html 에서 관리자 비밀번호(Vercel 환경변수 ADMIN_TOKEN)를 보내야만 볼 수 있어요.
// 토스의 '거래 조회' API로 최근 결제를 불러와요. 따로 데이터베이스가 필요 없어요.

import crypto from "node:crypto";

const TOSS_API = "https://api.tosspayments.com/v1";
const DETAIL_LIMIT = 30;   // 상세(주문명 등)를 불러올 최근 결제 수

function sameToken(given, expected) {
  const a = crypto.createHash("sha256").update(String(given)).digest();
  const b = crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

// 토스 거래 조회의 날짜 형식: yyyy-MM-ddTHH:mm:ss (한국 시간 기준)
function kst(date) {
  return new Date(date.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET 요청만 가능해요" });
  }
  const adminToken = process.env.ADMIN_TOKEN;
  const secret = process.env.TOSS_SECRET_KEY;
  if (!adminToken || !secret) {
    return res.status(503).json({ error: "ADMIN_TOKEN 또는 TOSS_SECRET_KEY 가 설정되지 않았어요." });
  }
  const given = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!given || !sameToken(given, adminToken)) {
    return res.status(401).json({ error: "관리자 비밀번호가 맞지 않아요." });
  }

  const days = Math.min(Math.max(Number(req.query?.days) || 30, 1), 90);
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 3600 * 1000);
  const auth = "Basic " + Buffer.from(secret + ":").toString("base64");

  try {
    const url = `${TOSS_API}/transactions?startDate=${encodeURIComponent(kst(start))}&endDate=${encodeURIComponent(kst(end))}&limit=200`;
    const txRes = await fetch(url, { headers: { Authorization: auth } });
    const txData = await txRes.json();
    if (!txRes.ok) {
      console.error(txData);
      return res.status(502).json({ error: txData?.message || "거래 내역을 불러오지 못했어요.", code: txData?.code });
    }
    const transactions = Array.isArray(txData) ? txData : [];

    // 결제 1건에 거래(승인·취소)가 여러 개일 수 있어 paymentKey 로 묶고, 최신 순으로
    const byKey = new Map();
    for (const tx of transactions) {
      if (tx.paymentKey && !byKey.has(tx.paymentKey)) byKey.set(tx.paymentKey, tx);
    }
    const latest = [...byKey.values()]
      .sort((a, b) => String(b.transactionAt).localeCompare(String(a.transactionAt)))
      .slice(0, DETAIL_LIMIT);

    const orders = await Promise.all(latest.map(async (tx) => {
      const base = {
        orderId: tx.orderId, paymentKey: tx.paymentKey, status: tx.status, method: tx.method,
        amount: tx.amount, at: tx.transactionAt, receiptUrl: tx.receiptUrl || null, orderName: null,
      };
      try {
        const pRes = await fetch(`${TOSS_API}/payments/${encodeURIComponent(tx.paymentKey)}`, { headers: { Authorization: auth } });
        if (!pRes.ok) return base;
        const p = await pRes.json();
        return {
          ...base,
          orderName: p.orderName ?? null,
          status: p.status ?? base.status,
          method: p.method ?? base.method,
          amount: p.totalAmount ?? base.amount,
          at: p.approvedAt || base.at,
          receiptUrl: p.receipt?.url || base.receiptUrl,
        };
      } catch {
        return base;
      }
    }));

    return res.status(200).json({
      testMode: secret.startsWith("test_"),
      from: kst(start), to: kst(end),
      total: byKey.size,
      orders,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "잠시 후 다시 시도해 주세요." });
  }
}
