// api/order.js — 주문 만들기 (결제 직전)
// 브라우저가 보낸 '항목과 수량'으로 서버가 직접 금액을 계산해요.
// 화면의 금액은 방문자가 바꿀 수 있으므로, 가격은 아래 PRICES 만 믿어요.
// ⚠ index.html 가격표의 data-price 를 바꾸면 여기 PRICES 도 똑같이 바꾸세요.

import crypto from "node:crypto";

const PRICES = {
  logo: { name: "로고", price: 150000 },
  branding: { name: "브랜딩 패키지", price: 350000 },
  web: { name: "웹페이지", price: 500000 },
};
const MAX_QTY = 9;

// 주문번호 = 기본값_금액_서명. 서명(시크릿 키로 만든 HMAC)이 있어서
// 승인 단계에서 '이 주문의 원래 금액'을 위조 없이 다시 확인할 수 있어요.
export function signOrder(base, amount, secret) {
  return crypto.createHmac("sha256", secret).update(`${base}_${amount}`).digest("hex").slice(0, 16);
}

export default function handler(req, res) {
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
    return res.status(400).json({ error: "주문 내용을 읽지 못했어요." });
  }
  const items = body && typeof body.items === "object" && body.items ? body.items : {};

  let amount = 0;
  const names = [];
  for (const [id, rawQty] of Object.entries(items)) {
    const item = PRICES[id];
    const qty = Number(rawQty);
    if (!item || !Number.isInteger(qty) || qty < 0 || qty > MAX_QTY) {
      return res.status(400).json({ error: "주문 항목이 올바르지 않아요." });
    }
    if (qty === 0) continue;
    amount += item.price * qty;
    names.push(qty > 1 ? `${item.name} ×${qty}` : item.name);
  }
  if (amount <= 0) {
    return res.status(400).json({ error: "담긴 항목이 없어요." });
  }

  const base = "m" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
  const orderId = `${base}_${amount}_${signOrder(base, amount, secret)}`;   // 6~64자, 영문·숫자·_ 만 사용
  const orderName = names.join(", ").slice(0, 100);                          // 토스 제한: 100자

  return res.status(200).json({ orderId, orderName, amount });
}
