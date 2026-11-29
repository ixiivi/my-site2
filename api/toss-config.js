// api/toss-config.js — 결제위젯에 필요한 '클라이언트 키'를 브라우저에 알려 주는 서버 함수
// 키는 Vercel 환경변수 TOSS_CLIENT_KEY 에서 읽어요. (클라이언트 키는 공개돼도 되는 키)
// 시크릿 키(TOSS_SECRET_KEY)는 여기서 절대 내보내지 않아요.

export default function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET 요청만 가능해요" });
  }
  const clientKey = process.env.TOSS_CLIENT_KEY || "";
  if (!clientKey || !process.env.TOSS_SECRET_KEY) {
    return res.status(503).json({ error: "결제가 아직 설정되지 않았어요." });
  }
  return res.status(200).json({
    clientKey,
    testMode: clientKey.startsWith("test_"),   // test_ 키 = 개발자(테스트) 모드: 실제로 돈이 나가지 않아요
  });
}
